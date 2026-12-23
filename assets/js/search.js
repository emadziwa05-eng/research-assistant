// Searches open research indexes directly from the browser.
import { prefs } from "./db.js";
import { safeUrl } from "./util.js";

const PER_SOURCE = 20;
const strip = (html) => new DOMParser().parseFromString(html || "", "text/html").body.textContent.replace(/\s+/g, " ").trim();
export const cleanDoi = (doi) => (doi || "").trim().replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, "").toLowerCase();

async function json(url, signal) {
  const response = await fetch(url, { signal, referrerPolicy: "no-referrer" });
  if (response.status === 429) throw new Error("daily or rate limit reached");
  if (!response.ok) throw new Error(`error ${response.status}`);
  return response.json();
}

const splitName = (name) => {
  const parts = (name || "").trim().split(/\s+/);
  return parts.length > 1 ? { given: parts.slice(0, -1).join(" "), family: parts.at(-1) } : { family: parts[0] || "" };
};

function unInvert(index) {
  const words = [];
  for (const [word, spots] of Object.entries(index || {})) spots.forEach((n) => { words[n] = word; });
  return words.join(" ").trim();
}

function fromCrossref(w) {
  const issued = w.issued?.["date-parts"]?.[0]?.[0];
  return {
    title: strip(w.title?.[0]), authors: (w.author || []).map((a) => (a.family ? { given: a.given || "", family: a.family } : { family: a.name || "" })),
    year: issued || null, venue: strip(w["container-title"]?.[0]), publisher: w.publisher || "", volume: w.volume || "", issue: w.issue || "", page: w.page || "",
    doi: cleanDoi(w.DOI), url: `https://doi.org/${w.DOI}`, abstract: strip(w.abstract), type: w.type || "article", cited: w["is-referenced-by-count"] ?? null,
  };
}

const INDEXES = {
  openalex: {
    name: "OpenAlex",
    async find(q, from, signal) {
      const url = new URL("https://api.openalex.org/works");
      url.search = new URLSearchParams({
        search: q, "per-page": PER_SOURCE,
        ...(from && { filter: `from_publication_date:${from}-01-01` }),
        select: "id,doi,display_name,authorships,publication_year,primary_location,open_access,cited_by_count,abstract_inverted_index,type,biblio",
        ...(prefs().openalexKey && { api_key: prefs().openalexKey }),
      });
      return (await json(url, signal)).results.map((w) => ({
        title: strip(w.display_name), authors: (w.authorships || []).map((a) => splitName(a.author?.display_name)), year: w.publication_year,
        venue: w.primary_location?.source?.display_name || "", publisher: w.primary_location?.source?.host_organization_name || "",
        volume: w.biblio?.volume || "", issue: w.biblio?.issue || "", page: [w.biblio?.first_page, w.biblio?.last_page].filter(Boolean).join("-"),
        doi: cleanDoi(w.doi), url: w.doi || w.primary_location?.landing_page_url || w.id, open: safeUrl(w.open_access?.oa_url),
        abstract: unInvert(w.abstract_inverted_index), type: w.type, cited: w.cited_by_count,
      }));
    },
  },
  crossref: {
    name: "Crossref",
    async find(q, from, signal) {
      const url = new URL("https://api.crossref.org/works");
      url.search = new URLSearchParams({
        "query.bibliographic": q, rows: PER_SOURCE, ...(from && { filter: `from-pub-date:${from}` }),
        select: "DOI,title,author,issued,container-title,publisher,abstract,type,volume,issue,page,is-referenced-by-count",
      });
      return (await json(url, signal)).message.items.filter((w) => w.title?.[0]).map(fromCrossref);
    },
  },
  doaj: {
    name: "DOAJ",
    async find(q, from, signal) {
      const terms = from ? `(${q}) AND bibjson.year:[${from} TO 2100]` : q;
      return (await json(`https://doaj.org/api/search/articles/${encodeURIComponent(terms)}?pageSize=${PER_SOURCE}`, signal)).results.map(({ bibjson: b }) => ({
        title: strip(b.title), authors: (b.author || []).map((a) => splitName(a.name)), year: Number(b.year) || null, venue: b.journal?.title || "", publisher: b.journal?.publisher || "",
        volume: b.journal?.volume || "", issue: b.journal?.number || "", page: [b.start_page, b.end_page].filter(Boolean).join("-"),
        doi: cleanDoi(b.identifier?.find((i) => i.type === "doi")?.id), url: b.link?.[0]?.url, open: safeUrl(b.link?.[0]?.url), abstract: strip(b.abstract), type: "journal-article", cited: null,
      }));
    },
  },
  hal: {
    name: "HAL",
    async find(q, from, signal) {
      const url = new URL("https://api.archives-ouvertes.fr/search/");
      url.search = new URLSearchParams({ q, rows: PER_SOURCE, wt: "json", ...(from && { fq: `producedDateY_i:[${from} TO *]` }), fl: "title_s,authFullName_s,producedDateY_i,journalTitle_s,doiId_s,uri_s,abstract_s,fileMain_s,docType_s" });
      return (await json(url, signal)).response.docs.map((d) => ({
        title: strip(d.title_s?.[0]), authors: (d.authFullName_s || []).map(splitName), year: d.producedDateY_i, venue: d.journalTitle_s || "", publisher: "", volume: "", issue: "", page: "",
        doi: cleanDoi(d.doiId_s), url: d.uri_s, open: safeUrl(d.fileMain_s), abstract: strip(d.abstract_s?.[0]), type: d.docType_s === "ART" ? "journal-article" : "report", cited: null,
      }));
    },
  },
  zenodo: {
    name: "Zenodo",
    async find(q, from, signal) {
      const url = new URL("https://zenodo.org/api/records");
      url.search = new URLSearchParams({ q: from ? `(${q}) AND publication_date:[${from}-01-01 TO *]` : q, size: PER_SOURCE, type: "publication" });
      return (await json(url, signal)).hits.hits.map(({ metadata: m, doi, links }) => ({
        title: strip(m.title), authors: (m.creators || []).map((c) => { const [family, given = ""] = (c.name || "").split(/,\s*/); return given ? { given, family } : splitName(c.name); }),
        year: Number((m.publication_date || "").slice(0, 4)) || null, venue: m.journal?.title || "", publisher: "Zenodo", volume: m.journal?.volume || "", issue: m.journal?.issue || "", page: m.journal?.pages || "",
        doi: cleanDoi(doi), url: links?.self_html || (doi && `https://doi.org/${doi}`), open: safeUrl(links?.self_html), abstract: strip(m.description), type: "report", cited: null,
      }));
    },
  },
  federal: {
    name: "US Federal Register",
    async find(q, from, signal) {
      const url = new URL("https://www.federalregister.gov/api/v1/documents.json");
      url.search = new URLSearchParams({ per_page: 15, order: "relevance", "conditions[term]": q, ...(from && { "conditions[publication_date][gte]": `${from}-01-01` }) });
      return ((await json(url, signal)).results || []).map((d) => ({
        title: strip(d.title), authors: (d.agencies || []).slice(0, 2).map((a) => ({ family: a.name || a.raw_name || "" })), year: Number(d.publication_date?.slice(0, 4)) || null,
        venue: "Federal Register", publisher: "", volume: "", issue: "", page: "", doi: "", url: d.html_url, open: safeUrl(d.pdf_url), abstract: strip(d.abstract), type: "official", cited: null,
      }));
    },
  },
};

export const LENSES = {
  all: { label: "All", use: ["openalex", "crossref", "doaj", "hal"] },
  legal: { label: "Legal", use: ["openalex", "crossref", "doaj", "hal"], hint: "Journals and working papers. Use the direct links below for treaties, cases and UN documents." },
  policy: { label: "Policy", use: ["openalex", "crossref", "zenodo", "federal"], hint: "Reports, policy papers and US federal documents." },
  technical: { label: "Technical", use: ["openalex", "crossref", "zenodo", "hal"], hint: "Computer science and engineering, including preprints." },
};

export const titleKey = (t) => (t || "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 90);
export const sameWork = (a, b) => Boolean((a.doi && a.doi === b.doi) || (titleKey(a.title) && titleKey(a.title) === titleKey(b.title)));

/** Returns merged results plus what each index did, so a failed index is never hidden. */
export async function search(q, { lens = "all", from = "", signal } = {}) {
  const ids = LENSES[lens].use;
  const settled = await Promise.allSettled(ids.map((id) => INDEXES[id].find(q, from, signal)));
  if (signal?.aborted) return null;
  const report = settled.map((s, i) => ({ name: INDEXES[ids[i]].name, count: s.value?.length ?? 0, error: s.status === "rejected" ? (s.reason instanceof TypeError ? "could not be reached" : s.reason.message) : null }));
  const merged = [];
  const deepest = Math.max(0, ...settled.map((s) => s.value?.length || 0));
  for (let rank = 0; rank < deepest; rank += 1) {
    settled.forEach((s, i) => {
      const work = s.value?.[rank];
      if (!work?.title) return;
      const twin = merged.find((m) => sameWork(m, work));
      if (twin) {
        for (const key of ["abstract", "open", "doi", "venue", "volume", "issue", "page", "publisher"]) twin[key] ||= work[key];
        twin.cited = Math.max(twin.cited ?? 0, work.cited ?? 0) || twin.cited;
        if (!twin.found.includes(report[i].name)) twin.found.push(report[i].name);
      } else merged.push({ ...work, url: safeUrl(work.url), found: [report[i].name] });
    });
  }
  return { works: merged, report };
}

export async function byDoi(doi) {
  const clean = cleanDoi(doi);
  if (!/^10\.\d{4,9}\/\S+$/.test(clean)) throw new Error("That does not look like a DOI. DOIs start with 10. and contain a slash.");
  const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(clean)}`, { referrerPolicy: "no-referrer" });
  if (response.status === 404) throw new Error("Crossref has no record of that DOI. Add the source by hand instead.");
  if (!response.ok) throw new Error("Crossref could not be reached. Try again in a moment.");
  return fromCrossref((await response.json()).message);
}

/** Reads RIS files exported from Zotero, Mendeley, EndNote and most journals. */
export function parseRis(text) {
  const works = [];
  let now = null;
  const types = { JOUR: "journal-article", BOOK: "book", CHAP: "book-chapter", RPRT: "report", CONF: "proceedings-article", CPAPER: "proceedings-article", THES: "thesis" };
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/);
    if (!m) continue;
    const [, key, raw] = m;
    const value = raw.trim();
    if (key === "TY") now = { title: "", authors: [], year: null, venue: "", publisher: "", volume: "", issue: "", page: "", doi: "", url: "", abstract: "", type: types[value] || "other", cited: null };
    else if (!now) continue;
    else if (key === "ER") { if (now.title) works.push(now); now = null; }
    else if (["TI", "T1"].includes(key)) now.title = value;
    else if (["AU", "A1"].includes(key)) { const [family, given = ""] = value.split(/,\s*/); now.authors.push({ family, given }); }
    else if (["PY", "Y1"].includes(key)) now.year = Number(value.slice(0, 4)) || null;
    else if (["JO", "JF", "T2"].includes(key)) now.venue ||= value;
    else if (key === "PB") now.publisher = value;
    else if (key === "VL") now.volume = value;
    else if (key === "IS") now.issue = value;
    else if (key === "SP") now.page = value;
    else if (key === "EP" && value) now.page = [now.page, value].filter(Boolean).join("-");
    else if (key === "DO") now.doi = cleanDoi(value);
    else if (key === "UR") now.url ||= safeUrl(value);
    else if (["AB", "N2"].includes(key)) now.abstract = value;
  }
  return works;
}

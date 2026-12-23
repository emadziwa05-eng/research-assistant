// Formats references. Always check the result against the style guide before publishing.
export const STYLES = { oscola: "OSCOLA", chicago: "Chicago (notes)", apa: "APA 7" };

const full = (a) => [a.given, a.family].filter(Boolean).join(" ");
const initials = (a) => (a.given ? `${a.family}, ${a.given.split(/[\s-]+/).filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).join(" ")}` : a.family);
const listed = (names, joiner) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")}${joiner}${names.at(-1)}`);
const link = (p) => (p.doi ? `https://doi.org/${p.doi}` : p.url || "");
const isArticle = (p) => Boolean(p.venue) && !["book", "report", "official", "instrument"].includes(p.type);
const stop = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);

/** Plain text, with *asterisks* around italics. */
export function cite(p, style = "oscola") {
  const authors = p.authors || [];
  const year = p.year || "n.d.";
  const pages = (p.page || "").replace(/-+/g, "–");
  if (p.type === "instrument") return `${p.title} (${year})`;
  if (style === "apa") {
    const who = authors.length > 20 ? `${authors.slice(0, 19).map(initials).join(", ")}, … ${initials(authors.at(-1))}` : listed(authors.map(initials), ", & ");
    const issue = p.volume ? `, *${p.volume}*${p.issue ? `(${p.issue})` : ""}` : "";
    const rest = isArticle(p) ? `${stop(p.title)} *${p.venue}*${issue}${pages ? `, ${pages}` : ""}.` : `*${p.title}*.${p.publisher ? ` ${p.publisher}.` : ""}`;
    return `${who ? `${stop(who)} (${year}).` : `(${year}).`} ${rest} ${link(p)}`.trim();
  }
  const who = authors.length > 3 ? `${full(authors[0])} ${style === "oscola" ? "and others" : "et al."}` : listed(authors.map(full), " and ");
  if (style === "chicago") {
    const title = isArticle(p) ? `“${p.title},” *${p.venue}*${p.volume ? ` ${p.volume}` : ""}${p.issue ? `, no. ${p.issue}` : ""} (${year})${pages ? `: ${pages}` : ""}` : `*${p.title}* (${[p.publisher, year].filter(Boolean).join(", ")})`;
    return `${[who, title].filter(Boolean).join(", ")}${link(p) ? `, ${link(p)}` : ""}.`;
  }
  const first = pages.split("–")[0];
  const title = isArticle(p)
    ? `‘${p.title}’ ${p.volume ? `(${year}) ${p.volume}${p.issue ? `(${p.issue})` : ""}` : `[${year}]`} ${p.venue}${first ? ` ${first}` : ""}`
    : `*${p.title}* (${[p.publisher, year].filter(Boolean).join(" ")})`;
  return `${[who, title].filter(Boolean).join(", ")}${link(p) ? ` <${link(p)}>` : ""}`;
}

export const short = (p) => {
  const names = (p.authors || []).map((a) => a.family).filter(Boolean);
  const who = names.length > 2 ? `${names[0]} et al.` : names.join(" and ");
  return `${who || p.title.split(" ").slice(0, 5).join(" ")} (${p.year || "n.d."})`;
};

const RIS_TYPES = { "journal-article": "JOUR", article: "JOUR", book: "BOOK", "book-chapter": "CHAP", report: "RPRT", "proceedings-article": "CPAPER" };
export const ris = (papers) => papers.map((p) => [
  `TY  - ${RIS_TYPES[p.type] || "GEN"}`, ...(p.authors || []).map((a) => `AU  - ${a.given ? `${a.family}, ${a.given}` : a.family}`),
  `TI  - ${p.title}`, p.year && `PY  - ${p.year}`, p.venue && `JO  - ${p.venue}`, p.publisher && `PB  - ${p.publisher}`, p.volume && `VL  - ${p.volume}`, p.issue && `IS  - ${p.issue}`,
  p.page && `SP  - ${p.page}`, p.doi && `DO  - ${p.doi}`, link(p) && `UR  - ${link(p)}`, p.abstract && `AB  - ${p.abstract.replace(/\s+/g, " ")}`, "ER  - ",
].filter(Boolean).join("\r\n")).join("\r\n\r\n");

export const bibtex = (papers) => {
  const used = new Set();
  const safe = (v) => String(v).replace(/[\\{}]/g, "").replace(/([&%$#_])/g, "\\$1");
  return papers.map((p) => {
    const base = `${(p.authors?.[0]?.family || p.title).toLowerCase().replace(/[^a-z]/g, "").slice(0, 20) || "source"}${p.year || ""}`;
    let key = base;
    for (let n = 1; used.has(key); n += 1) key = `${base}${String.fromCharCode(96 + n)}`;
    used.add(key);
    const fields = { title: p.title, author: (p.authors || []).map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join(" and "), year: p.year, [isArticle(p) ? "journal" : "publisher"]: isArticle(p) ? p.venue : p.publisher, volume: p.volume, number: p.issue, pages: p.page, doi: p.doi, url: link(p) };
    return `@${isArticle(p) ? "article" : p.type === "book" ? "book" : "misc"}{${key},\n${Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `  ${k} = {${k === "url" || k === "doi" ? v : safe(v)}}`).join(",\n")}\n}`;
  }).join("\n\n");
};

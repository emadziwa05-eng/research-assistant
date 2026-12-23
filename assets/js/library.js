// Saved sources and reviews.
import { all, get, put, del, prefs, setPrefs } from "./db.js";
import { uid } from "./util.js";
import { sameWork, titleKey } from "./search.js";

export const STATUS = { unread: "To read", reading: "Reading", included: "Included", excluded: "Excluded" };
export const LENS = { legal: "Legal", policy: "Policy", technical: "Technical" };
export const REVIEW_FIELDS = [
  ["question", "Question or aim"], ["method", "Method and evidence"], ["framework", "Legal or policy framework"],
  ["findings", "Main findings"], ["limits", "Limits"], ["relevance", "Relevance to the review"],
];

export const papers = async () => (await all("papers")).sort((a, b) => b.added.localeCompare(a.added));
export const projects = async () => (await all("projects")).sort((a, b) => a.title.localeCompare(b.title));
export const currentProject = () => prefs().project || "";
export const setProject = (id) => setPrefs({ project: id });

const fresh = (work, lens = "") => ({
    id: uid(), title: work.title, authors: work.authors || [], year: work.year || null, venue: work.venue || "", publisher: work.publisher || "", volume: work.volume || "", issue: work.issue || "", page: work.page || "",
    doi: work.doi || "", url: work.url || "", open: work.open || "", abstract: work.abstract || "", type: work.type || "other", lens: LENS[lens] ? lens : "", status: "unread", projects: [], notes: "", review: {}, chars: 0, added: new Date().toISOString(), ...(work.zotero && { zotero: work.zotero }),
});

export async function savePaper(work, { lens = "", project = currentProject(), text = "" } = {}) {
  const known = (await all("papers")).find((p) => sameWork(p, work));
  if (project && !(await get("projects", project))) project = "";
  const paper = known || fresh(work, lens);
  if (project && !paper.projects.includes(project)) paper.projects.push(project);
  if (text) await setText(paper, text);
  await put("papers", paper);
  return { paper, known: Boolean(known) };
}

/** Saves many at once and fills gaps in sources you already have. Returns the saved sources, in order. */
export async function saveMany(works, { project = currentProject() } = {}) {
  if (project && !(await get("projects", project))) project = "";
  const index = new Map();
  const remember = (p) => { if (p.doi) index.set(p.doi, p); const t = titleKey(p.title); if (t) index.set(`t:${t}`, p); };
  (await all("papers")).forEach(remember);
  const result = { papers: [], added: 0, known: 0 };
  for (const work of works) {
    let paper = (work.doi && index.get(work.doi)) || index.get(`t:${titleKey(work.title)}`);
    if (paper) {
      result.known += 1;
      for (const key of ["doi", "url", "abstract", "venue", "publisher", "volume", "issue", "page", "year", "zotero"]) paper[key] ||= work[key];
      if (!paper.authors?.length) paper.authors = work.authors || [];
    } else { paper = fresh(work); result.added += 1; }
    if (project && !paper.projects.includes(project)) paper.projects.push(project);
    remember(paper);
    await put("papers", paper);
    result.papers.push(paper);
  }
  return result;
}

export async function setText(paper, text) {
  await put("texts", { id: paper.id, text });
  paper.chars = text.length;
}

export const textOf = async (id) => (await get("texts", id))?.text || "";
export async function removePaper(id) { await del("papers", id); await del("texts", id); }

/** Gives Claude the full text when there is one, otherwise the abstract, and says which. */
export async function material(paper) {
  const text = paper.chars ? await textOf(paper.id) : "";
  if (text) return { body: text, scope: "Full text" };
  const parts = [paper.abstract && `Abstract: ${paper.abstract}`, paper.notes && `Researcher's notes: ${paper.notes}`].filter(Boolean);
  return { body: parts.join("\n\n"), scope: paper.abstract ? "Abstract only" : "Notes only" };
}

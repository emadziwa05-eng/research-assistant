// Reads from and writes to a Zotero library through the Zotero Web API, straight from this browser.
import { cleanDoi, sameWork } from "./search.js";
import { safeUrl, uid } from "./util.js";

const API = "https://api.zotero.org";
const KEY = "aps-zotero";
export const NEW_KEY = `https://www.zotero.org/settings/keys/new?${new URLSearchParams({ name: "AI Peace Security Monitor", library_access: 1, notes_access: 1, write_access: 1, all_groups: "read" })}`;

export const account = () => { try { return JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY)); } catch { return null; } };
export function disconnect() { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); }

const wait = (seconds) => new Promise((done) => { setTimeout(done, seconds * 1000); });
async function call(path, { key = account()?.key, tries = 3, ...options } = {}) {
  let response;
  try {
    response = await fetch(`${API}${path}`, { ...options, referrerPolicy: "no-referrer", headers: { "Zotero-API-Key": key, "Zotero-API-Version": "3", ...options.headers } });
  } catch { throw new Error("Zotero could not be reached. Check your connection and try again."); }
  if ((response.status === 429 || response.status === 503) && tries > 1) {
    await wait(Math.min(Number(response.headers.get("Retry-After")) || 5, 30));
    return call(path, { key, tries: tries - 1, ...options });
  }
  if (response.status === 403) throw new Error("Zotero refused that key. Create a new one with library access.");
  if (!response.ok && response.status !== 404) throw new Error(`Zotero reported a problem (${response.status}). Try again in a minute.`);
  const pause = Number(response.headers.get("Backoff"));
  if (pause) await wait(Math.min(pause, 30));
  return response;
}

export async function connect(key, remember = true) {
  const response = await call("/keys/current", { key });
  if (response.status === 404) throw new Error("Zotero does not recognise that key. Copy it again from zotero.org.");
  const { userID, username, access } = await response.json();
  if (!access?.user?.library) throw new Error("That key cannot read your library. Create one with library access ticked.");
  disconnect();
  const saved = { key, userID, username, write: Boolean(access.user.write) };
  (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(saved));
  return saved;
}

/** Follows paging and returns every record. */
async function every(path, onCount) {
  const out = [];
  for (let start = 0; ; start += 100) {
    const response = await call(`${path}${path.includes("?") ? "&" : "?"}format=json&limit=100&start=${start}`);
    if (response.status === 404) return out;
    const page = await response.json();
    out.push(...page);
    const total = Number(response.headers.get("Total-Results")) || out.length;
    onCount?.(out.length, total);
    if (!page.length || out.length >= total) return out;
  }
}

/** Personal library first, then groups. Each has { path, name, write }. */
export async function libraries() {
  const { userID, write } = account();
  const groups = await every(`/users/${userID}/groups`);
  return [{ path: `/users/${userID}`, name: "My library", write }, ...groups.map((g) => ({ path: `/groups/${g.id}`, name: g.data.name, write: false }))];
}

export async function collections(library) {
  const flat = (await every(`${library}/collections`)).map(({ key, data }) => ({ key, name: data.name, parent: data.parentCollection || "" }));
  const tree = [];
  const walk = (parent, depth) => flat.filter((c) => c.parent === parent).sort((a, b) => a.name.localeCompare(b.name)).forEach((c) => { tree.push({ key: c.key, name: `${"\u2003".repeat(depth)}${c.name}` }); walk(c.key, depth + 1); });
  walk("", 0);
  return tree;
}

const FROM = { journalArticle: "journal-article", magazineArticle: "journal-article", newspaperArticle: "journal-article", preprint: "preprint", book: "book", bookSection: "book-chapter", conferencePaper: "proceedings-article", report: "report", thesis: "thesis", statute: "instrument", case: "official", bill: "official", hearing: "official" };

export function toWork({ key, version, data: d, meta }, library) {
  const spare = (d.extra || "").match(/^\s*DOI:\s*(\S+)/im)?.[1];
  return {
    title: (d.title || d.caseName || d.nameOfAct || d.subject || "").trim(), authors: (d.creators || []).filter((c) => c.creatorType !== "editor" || !d.creators.some((x) => x.creatorType === "author")).map((c) => (c.lastName ? { given: c.firstName || "", family: c.lastName } : { family: c.name || c.firstName || "" })),
    year: Number((meta?.parsedDate || d.date || d.dateEnacted || d.dateDecided || "").match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[0]) || null,
    venue: d.publicationTitle || d.bookTitle || d.proceedingsTitle || d.websiteTitle || d.reporter || "", publisher: d.publisher || d.institution || d.university || d.court || d.repository || "",
    volume: d.volume || d.reporterVolume || "", issue: d.issue || "", page: d.pages || d.firstPage || "", doi: cleanDoi(d.DOI || spare), url: safeUrl(d.url), abstract: d.abstractNote || "", type: FROM[d.itemType] || "other",
    zotero: { library, key, version }, children: meta?.numChildren || 0,
  };
}

export async function items(library, collection, onCount) {
  const found = await every(`${library}${collection ? `/collections/${collection}` : ""}/items/top`, onCount);
  return found.filter((i) => !["attachment", "note", "annotation"].includes(i.data.itemType)).map((i) => toWork(i, library)).filter((w) => w.title);
}

/** Text Zotero has already indexed from an attached PDF. Returns "" when there is none. */
export async function fullText({ library, key }) {
  const files = (await every(`${library}/items/${key}/children`)).filter((c) => c.data.itemType === "attachment" && /pdf|html|epub|text/.test(c.data.contentType || "")).sort((a, b) => Number(/pdf/.test(b.data.contentType)) - Number(/pdf/.test(a.data.contentType)));
  for (const file of files) {
    const response = await call(`${library}/items/${file.key}/fulltext`);
    if (response.status === 404) continue;
    const { content } = await response.json();
    if (content?.trim()) return content.includes("\f") ? content.split("\f").filter((p) => p.trim()).map((p, i) => `[Page ${i + 1}]\n${p.trim()}`).join("\n\n") : content.trim();
  }
  return "";
}

// ---------- Sending ----------

const TO = {
  "journal-article": ["journalArticle", { venue: "publicationTitle", publisher: "publisher", volume: "volume", issue: "issue", page: "pages", doi: "DOI" }],
  "book-chapter": ["bookSection", { venue: "bookTitle", publisher: "publisher", volume: "volume", page: "pages", doi: "DOI" }],
  "proceedings-article": ["conferencePaper", { venue: "proceedingsTitle", publisher: "publisher", volume: "volume", page: "pages", doi: "DOI" }],
  book: ["book", { publisher: "publisher", volume: "volume", doi: "DOI" }],
  report: ["report", { publisher: "institution", page: "pages", doi: "DOI" }],
  thesis: ["thesis", { publisher: "university", doi: "DOI" }],
  preprint: ["preprint", { publisher: "repository", doi: "DOI" }],
  other: ["document", { publisher: "publisher", doi: "DOI" }],
};
TO.article = TO["journal-article"];
TO.official = TO.report;
TO.instrument = TO.other;

export function toItem(p, collection) {
  const [itemType, map] = TO[p.type] || TO.other;
  const item = { itemType, title: p.title, creators: (p.authors || []).filter((a) => a.family).map((a) => (a.given ? { creatorType: "author", firstName: a.given, lastName: a.family } : { creatorType: "author", name: a.family })), date: p.year ? String(p.year) : "", url: p.url || "", abstractNote: p.abstract || "", collections: collection ? [collection] : [], tags: [] };
  for (const [ours, theirs] of Object.entries(map)) if (p[ours]) item[theirs] = p[ours];
  return item;
}

const post = async (library, list) => (await call(`${library}/items`, { method: "POST", headers: { "Content-Type": "application/json", "Zotero-Write-Token": uid().replace(/-/g, "") }, body: JSON.stringify(list) })).json();
const safeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Sends sources that are not in Zotero yet. Returns what happened to each, and sets `zotero` on the ones now there. */
export async function send(library, collection, papers, onStep) {
  const result = { sent: 0, there: 0, failed: [] };
  const fresh = [];
  for (const [i, p] of papers.entries()) {
    onStep?.(`Checking ${i + 1} of ${papers.length}`);
    if (p.zotero?.library === library && p.zotero.key) { result.there += 1; continue; }
    const response = await call(`${library}/items/top?format=json&limit=10&qmode=titleCreatorYear&q=${encodeURIComponent(p.title.slice(0, 120))}`);
    const twin = response.ok && (await response.json()).map((x) => toWork(x, library)).find((w) => sameWork(w, p));
    if (twin) { p.zotero = twin.zotero; result.there += 1; } else fresh.push(p);
  }
  for (let i = 0; i < fresh.length; i += 50) {
    onStep?.(`Sending ${Math.min(i + 50, fresh.length)} of ${fresh.length}`);
    const batch = fresh.slice(i, i + 50);
    const answer = await post(library, batch.map((p) => toItem(p, collection)));
    for (const [n, saved] of Object.entries(answer.successful || {})) { batch[n].zotero = { library, key: saved.key, version: saved.version }; result.sent += 1; }
    for (const [n, problem] of Object.entries(answer.failed || {})) result.failed.push(`${batch[n].title}: ${problem.message}`);
    const notes = batch.filter((p) => p.zotero && p.notes?.trim()).map((p) => ({ itemType: "note", parentItem: p.zotero.key, note: p.notes.split(/\n{2,}/).map((x) => `<p>${safeHtml(x).replace(/\n/g, "<br>")}</p>`).join(""), tags: [], collections: undefined }));
    if (notes.length) await post(library, notes);
  }
  return result;
}

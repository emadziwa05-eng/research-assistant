// Reads reference files exported from Zotero, Mendeley, EndNote and journal websites.
import { parseRis, cleanDoi } from "./search.js";
import { safeUrl } from "./util.js";

const blank = () => ({ title: "", authors: [], year: null, venue: "", publisher: "", volume: "", issue: "", page: "", doi: "", url: "", abstract: "", type: "other", cited: null });
const yearOf = (s) => Number(String(s || "").match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[0]) || null;
const person = (name) => {
  const n = name.replace(/\s+/g, " ").trim();
  if (n.includes(",")) { const [family, given = ""] = n.split(/,\s*/); return { family, given }; }
  const parts = n.split(" ");
  return parts.length > 1 ? { given: parts.slice(0, -1).join(" "), family: parts.at(-1) } : { family: n };
};

// ---------- BibTeX ----------

const ACCENTS = { "'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "=": "\u0304", ".": "\u0307", c: "\u0327", v: "\u030c", u: "\u0306", H: "\u030b", k: "\u0328", r: "\u030a" };
const LETTERS = { ss: "ß", o: "ø", O: "Ø", l: "ł", L: "Ł", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", i: "i", j: "j" };
const detex = (s) => s
  .replace(/\\"(?![A-Za-z{\\])/g, '"')
  .replace(/\\(['`^"~=.])\s*\{?\\?([A-Za-z])\}?/g, (found, mark, letter) => {
    const joined = (letter + ACCENTS[mark]).normalize("NFC");
    return joined.length === 1 ? joined : found.slice(1); // no such letter, so it was only a quotation mark
  })
  .replace(/\\([cvuHkr])(?:\s+|\s*\{)\\?([A-Za-z])\}?/g, (_, mark, letter) => (letter + ACCENTS[mark]).normalize("NFC"))
  .replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i|j)(?![A-Za-z])\s?/g, (_, name) => LETTERS[name])
  .replace(/\\(?:textit|textbf|emph|textsc|text|url|href)\s*/g, "").replace(/\\([&%$#_{}])/g, "$1").replace(/---?/g, "–").replace(/[{}]/g, "").replace(/~/g, " ").replace(/\s+/g, " ").trim();
const BIB_TYPES = { article: "journal-article", book: "book", incollection: "book-chapter", inbook: "book-chapter", inproceedings: "proceedings-article", conference: "proceedings-article", techreport: "report", report: "report", phdthesis: "thesis", mastersthesis: "thesis", thesis: "thesis" };

export function parseBib(text) {
  const works = [];
  const strings = {};
  let i = 0;
  const space = () => { while (/\s/.test(text[i] || "")) i += 1; };
  const braced = () => { // reads {...} with nested braces
    let depth = 0;
    const start = i + 1;
    for (; i < text.length; i += 1) {
      if (text[i] === "\\") { i += 1; continue; }
      if (text[i] === "{") depth += 1;
      else if (text[i] === "}" && (depth -= 1) === 0) { i += 1; return text.slice(start, i - 1); }
    }
    return text.slice(start);
  };
  const quoted = () => {
    const start = (i += 1);
    for (let depth = 0; i < text.length; i += 1) {
      if (text[i] === "\\") { i += 1; continue; }
      if (text[i] === "{") depth += 1;
      else if (text[i] === "}") depth -= 1;
      else if (text[i] === '"' && depth === 0) break;
    }
    return text.slice(start, (i += 1) - 1);
  };
  const value = () => {
    let out = "";
    for (;;) {
      space();
      if (text[i] === "{") out += braced();
      else if (text[i] === '"') out += quoted();
      else { const word = text.slice(i).match(/^[^\s,#{}"]+/)?.[0] || ""; i += word.length; out += strings[word.toLowerCase()] ?? word; }
      space();
      if (text[i] !== "#") return out;
      i += 1;
    }
  };
  const entry = /@\s*(\w+)\s*[{(]/g;
  for (let m; (m = entry.exec(text));) {
    i = entry.lastIndex;
    const kind = m[1].toLowerCase();
    if (kind === "comment" || kind === "preamble") { i -= 1; braced(); entry.lastIndex = i; continue; }
    if (kind !== "string") { const key = text.slice(i).match(/^[^,}]*/)[0]; i += key.length; if (text[i] === ",") i += 1; }
    const f = {};
    for (;;) {
      space();
      const name = text.slice(i).match(/^([\w-]+)\s*=/);
      if (!name) break;
      i += name[0].length;
      f[name[1].toLowerCase()] = value();
      space();
      if (text[i] === ",") i += 1;
    }
    entry.lastIndex = i;
    if (kind === "string") { Object.assign(strings, f); continue; }
    if (!f.title) continue;
    const get = (...names) => detex(names.map((n) => f[n]).find(Boolean) || "");
    works.push({ ...blank(), title: get("title"), authors: (f.author || f.editor || "").split(/\s+and\s+/i).filter((a) => a.trim() && a.trim() !== "others").map((a) => (/^\{.*\}$/.test(a.trim()) ? { family: detex(a) } : person(detex(a)))),
      year: yearOf(f.year || f.date), venue: get("journal", "journaltitle", "booktitle"), publisher: get("publisher", "institution", "school", "organization"), volume: get("volume"), issue: get("number", "issue"), page: get("pages").replace(/\s*[–-]+\s*/g, "-"),
      doi: cleanDoi(get("doi")), url: safeUrl((f.url || "").replace(/\\/g, "").trim()), abstract: get("abstract"), type: BIB_TYPES[kind] || "other" });
  }
  return works;
}

// ---------- EndNote ----------

const EN_TYPES = [[/journal|magazine|newspaper/i, "journal-article"], [/section|chapter/i, "book-chapter"], [/conference/i, "proceedings-article"], [/book/i, "book"], [/report|document/i, "report"], [/thesis/i, "thesis"]];
const enType = (name) => EN_TYPES.find(([test]) => test.test(name || ""))?.[1] || "other";

export function parseEndnoteXml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("That EndNote file is damaged. Export it again.");
  return [...doc.querySelectorAll("record")].map((r) => {
    const get = (path) => (r.querySelector(path)?.textContent || "").replace(/\s+/g, " ").trim();
    return { ...blank(), title: get("titles > title"), authors: [...r.querySelectorAll("contributors > authors > author")].map((a) => person(a.textContent)), year: yearOf(get("dates > year")), venue: get("titles > secondary-title") || get("periodical > full-title"), publisher: get("publisher"),
      volume: get("volume"), issue: get("number"), page: get("pages"), doi: cleanDoi(get("electronic-resource-num")), url: safeUrl(get("urls url")), abstract: get("abstract"), type: enType(r.querySelector("ref-type")?.getAttribute("name")) };
  }).filter((w) => w.title);
}

export function parseEnw(text) {
  return text.split(/\r?\n\s*\r?\n(?=%0)/).map((record) => {
    const w = blank();
    for (const line of record.split(/\r?\n/)) {
      const [, key, value] = line.match(/^%(.)\s+(.*)$/) || [];
      if (!key) continue;
      const v = value.trim();
      if (key === "0") w.type = enType(v);
      else if (key === "A") w.authors.push(person(v));
      else if (key === "R") w.doi = cleanDoi(v);
      else if (key === "U") w.url ||= safeUrl(v);
      else if (key === "D") w.year = yearOf(v);
      else if (key === "J" || key === "B") w.venue ||= v;
      else if ({ T: 1, V: 1, N: 1, P: 1, I: 1, X: 1 }[key]) w[{ T: "title", V: "volume", N: "issue", P: "page", I: "publisher", X: "abstract" }[key]] = v;
    }
    return w;
  }).filter((w) => w.title);
}

// ---------- Any file ----------

export function readReferences(text) {
  const start = text.replace(/^\ufeff/, "").trimStart();
  const works = start.startsWith("<") ? parseEndnoteXml(start) : /^%0\s/m.test(start) ? parseEnw(start) : /^TY\s{1,2}-/m.test(start) ? parseRis(start) : /@\s*\w+\s*[{(]/.test(start) ? parseBib(start) : [];
  if (!works.length) throw new Error("No references were found in that file. Export it as RIS, BibTeX or EndNote XML and try again.");
  return works;
}

/** Finds every DOI in pasted text: bare DOIs, links, or a whole reference list. */
export function findDois(text) {
  const found = decodeSafely(text).match(/\b10\.\d{4,9}\/[^\s"<>{}|\\^]+/g) || [];
  return [...new Set(found.map((d) => {
    let doi = d.replace(/[.,;:'”’\]]+$/, "");
    while (doi.endsWith(")") && doi.split(")").length > doi.split("(").length) doi = doi.slice(0, -1).replace(/[.,;:]+$/, "");
    return cleanDoi(doi);
  }))];
}
function decodeSafely(text) { try { return decodeURIComponent(text); } catch { return text; } }

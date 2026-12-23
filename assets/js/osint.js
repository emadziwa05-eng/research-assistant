import { all, get, put, del } from "./db.js";
import { h, ext, field, select, button, busy, toast, copy, download, csv, modal, confirmBox, empty, plural, uid, day, debounce, slug, safeUrl, sha256 } from "./util.js";
import { house } from "./ai.js";
import { load } from "./data.js";
import { render } from "./markdown.js";
import { run, draftActions } from "./runner.js";

export const tabs = [["cases", "Investigations"], ["search", "Search builder"], ["tools", "Tools"]];

const RELIABILITY = { A: "A: Completely reliable", B: "B: Usually reliable", C: "C: Fairly reliable", D: "D: Not usually reliable", E: "E: Unreliable", F: "F: Cannot be judged" };
const CREDIBILITY = { 1: "1: Confirmed by other sources", 2: "2: Probably true", 3: "3: Possibly true", 4: "4: Doubtful", 5: "5: Improbable", 6: "6: Cannot be judged" };
const CHECKS = { source: "Original source found", date: "Date confirmed", place: "Location confirmed", corroborated: "Corroborated independently", altered: "Checked for editing or AI generation" };
const KINDS = ["Article", "Official document", "Social media post", "Photo or video", "Satellite image", "Dataset", "Company or procurement record", "Other"];
const FIT = { "": "Not rated", C: "Consistent", N: "Neutral", I: "Inconsistent", II: "Strongly inconsistent" };
const WEIGHT = { I: 1, II: 2 };
const grade = (e) => `${e.reliability || "F"}${e.credibility || "6"}`;

// ---------- Investigations ----------

function caseForm(record, done) {
  const f = {
    title: h("input", { type: "text", value: record?.title || "", placeholder: "e.g. Reported use of loitering munitions with autonomous targeting" }),
    question: h("textarea", { rows: 3, value: record?.question || "", placeholder: "What exactly do you need to establish?" }),
    scope: h("textarea", { rows: 2, value: record?.scope || "", placeholder: "Period, places, actors, and what is out of scope" }),
    care: h("textarea", { rows: 3, value: record?.care || "", placeholder: "Risks to people, personal data, legal limits, and how you will reduce harm" }),
  };
  modal(record ? "Edit investigation" : "New investigation", [field("Title", f.title), field("Question", f.question), field("Scope", f.scope), field("Law, ethics and safety", f.care, "Collect only public information. Do not identify private individuals unless it is necessary and lawful.")], [{ label: record ? "Save" : "Create investigation", cls: "primary", run: async (close) => {
    if (!f.title.value.trim()) { f.title.focus(); toast("Give the investigation a title"); return; }
    const saved = await put("cases", { id: uid(), created: new Date().toISOString(), hypotheses: [], judgement: "", ...record, ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()])) });
    close(); done(saved);
  } }]);
}

async function casesView([id, section = "evidence"], refresh) {
  const cases = (await all("cases")).sort((a, b) => b.created.localeCompare(a.created));
  const items = await all("evidence");
  if (!id) {
    const start = () => caseForm(null, (c) => { location.hash = `#/osint/cases/${c.id}`; });
    if (!cases.length) return [empty("Start an investigation", "Log each piece of evidence with its source, grade it, check it, and test it against competing explanations.", button("New investigation", start, "primary"))];
    return [h("div", { class: "row end" }, button("New investigation", start, "primary")), h("ul", { class: "list" }, cases.map((c) => h("li", { class: "item" }, h("h3", {}, h("a", { href: `#/osint/cases/${c.id}` }, c.title)), c.question && h("p", {}, c.question),
      h("p", { class: "meta" }, `${plural(items.filter((e) => e.case === c.id).length, "item")} of evidence · opened ${day(c.created)}`))))];
  }
  const record = cases.find((c) => c.id === id);
  if (!record) return [empty("Investigation not found", "It may have been deleted.", h("a", { class: "btn", href: "#/osint/cases" }, "All investigations"))];
  const evidence = items.filter((e) => e.case === id).sort((a, b) => a.added.localeCompare(b.added)).map((e, i) => ({ ...e, ref: `E${i + 1}` }));
  const parts = { evidence: "Evidence", timeline: "Timeline", hypotheses: "Hypotheses", report: "Report" };
  const views = { evidence: evidencePart, timeline: timelinePart, hypotheses: hypothesesPart, report: reportPart };
  return [
    h("p", {}, h("a", { href: "#/osint/cases" }, "All investigations")),
    h("div", { class: "row between top" }, h("h1", {}, record.title), button("Edit", () => caseForm(record, refresh), "quiet")),
    record.question && h("p", { class: "lead" }, record.question),
    (record.scope || record.care) && h("details", { class: "fold" }, h("summary", {}, "Scope and safeguards"), record.scope && h("p", {}, h("strong", {}, "Scope. "), record.scope), record.care && h("p", {}, h("strong", {}, "Law, ethics and safety. "), record.care)),
    h("nav", { class: "subtabs", "aria-label": "Investigation sections" }, Object.entries(parts).map(([k, l]) => h("a", { href: `#/osint/cases/${id}/${k}`, "aria-current": k === section ? "page" : null }, l))),
    ...await (views[section] || evidencePart)(record, evidence, refresh),
  ];
}

function evidenceForm(caseId, item, done) {
  const e = item ? { ...item } : { checks: {}, reliability: "F", credibility: "6", kind: KINDS[0] };
  delete e.ref;
  const input = (key, props) => h("input", { type: "text", value: e[key] || "", ...props });
  const f = {
    title: input("title"), url: input("url", { type: "url", placeholder: "https://" }), kind: select(KINDS.map((k) => [k, k]), e.kind), origin: input("origin", { placeholder: "Publisher, account or agency" }),
    published: input("published", { type: "date" }), happened: input("happened", { type: "date" }), place: input("place"), coords: input("coords", { placeholder: "e.g. 59.3293, 18.0686" }),
    reliability: select(Object.entries(RELIABILITY), e.reliability), credibility: select(Object.entries(CREDIBILITY), String(e.credibility)),
    archive: input("archive", { type: "url", placeholder: "https://web.archive.org/…" }), notes: h("textarea", { rows: 4, value: e.notes || "", placeholder: "What it shows, how you found it, what is uncertain" }),
  };
  const checks = Object.entries(CHECKS).map(([k, label]) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: e.checks[k], onchange: (ev) => { e.checks[k] = ev.target.checked; } }), label));
  const hash = h("p", { class: "hint mono" }, e.hash ? `${e.fileName}\nSHA-256 ${e.hash}` : "");
  const file = h("input", { type: "file", onchange: async () => { const chosen = file.files[0]; if (!chosen) return; hash.textContent = "Working…"; Object.assign(e, { hash: await sha256(await chosen.arrayBuffer()), fileName: chosen.name, fileSize: chosen.size, hashedAt: new Date().toISOString() }); hash.textContent = `${e.fileName}\nSHA-256 ${e.hash}`; } });
  const look = button("Find an archived copy", null, "quiet");
  look.onclick = busy(look, async () => {
    if (!safeUrl(f.url.value.trim())) { toast("Add the link first"); return; }
    const data = await (await fetch(`https://archive.org/wayback/available?url=${encodeURIComponent(f.url.value.trim())}`)).json().catch(() => { throw new Error("The Internet Archive could not be reached."); });
    const found = data.archived_snapshots?.closest?.url;
    if (found) { f.archive.value = found.replace(/^http:/, "https:"); toast("Archived copy found"); } else toast("No archived copy yet. Use Archive this page.");
  }, "Looking…");
  const keep = button("Archive this page", () => { const url = safeUrl(f.url.value.trim()); if (url) window.open(`https://web.archive.org/save/${url}`, "_blank", "noopener"); else toast("Add the link first"); }, "quiet");
  modal(item ? `Edit evidence ${item.ref}` : "Add evidence", [
    field("What is it?", f.title), field("Link", f.url), h("div", { class: "row fields" }, field("Kind", f.kind), field("Source", f.origin)),
    h("div", { class: "row fields" }, field("Published", f.published), field("Event date", f.happened)), h("div", { class: "row fields" }, field("Place", f.place), field("Coordinates", f.coords)),
    h("div", { class: "row fields" }, field("Reliability of the source", f.reliability), field("Credibility of the information", f.credibility)),
    h("fieldset", {}, h("legend", {}, "Checks done"), checks), field("Notes", f.notes),
    field("Archived copy", f.archive, "Archiving sends the link to the Internet Archive and makes the copy public."), h("div", { class: "row" }, look, keep),
    field("Fingerprint a saved file", file, "Records a SHA-256 hash so you can later show the file has not changed. The file itself is not stored."), hash,
  ], [{ label: item ? "Save" : "Add evidence", cls: "primary", run: async (close) => {
    if (!f.title.value.trim()) { f.title.focus(); toast("Describe the evidence first"); return; }
    for (const [k, el] of Object.entries(f)) e[k] = el.value.trim();
    e.url = safeUrl(e.url); e.archive = safeUrl(e.archive);
    await put("evidence", { id: uid(), case: caseId, added: new Date().toISOString(), ...e });
    close(); done();
  } }]);
}

async function evidencePart(record, evidence, refresh) {
  const mapLink = (e) => { const m = (e.coords || "").match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/); return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? `https://www.openstreetmap.org/?mlat=${m[1]}&mlon=${m[2]}#map=14/${m[1]}/${m[2]}` : ""; };
  const addBtn = button("Add evidence", () => evidenceForm(record.id, null, refresh), "primary");
  if (!evidence.length) return [empty("No evidence yet", "Add the first item. Record the link and an archived copy straight away, because posts and pages disappear.", addBtn)];
  return [
    h("div", { class: "row end" }, addBtn, button("Export log", () => download(`${slug(record.title)}-evidence.csv`, csv([["Ref", "Title", "Kind", "Source", "Link", "Archived copy", "Published", "Event date", "Place", "Coordinates", "Grade", ...Object.values(CHECKS), "Notes", "File", "SHA-256", "Added"], ...evidence.map((e) => [e.ref, e.title, e.kind, e.origin, e.url, e.archive, e.published, e.happened, e.place, e.coords, grade(e), ...Object.keys(CHECKS).map((k) => (e.checks[k] ? "Yes" : "No")), e.notes, e.fileName, e.hash, e.added])]), "text/csv;charset=utf-8"), "quiet")),
    h("ul", { class: "list" }, evidence.map((e) => h("li", { class: "item" },
      h("div", { class: "row between top" }, h("h3", {}, `${e.ref}. `, ext(e.url, e.title)), h("span", { class: "grade", title: `${RELIABILITY[e.reliability]}. ${CREDIBILITY[e.credibility]}.` }, grade(e))),
      h("p", { class: "meta" }, [e.kind, e.origin, e.published && `published ${day(e.published)}`, e.place].filter(Boolean).join(" · ")),
      e.notes && h("p", {}, e.notes),
      h("p", { class: "meta" }, `${Object.keys(CHECKS).filter((k) => e.checks[k]).length} of ${Object.keys(CHECKS).length} checks done`, e.archive && [" · ", ext(e.archive, "Archived copy")], mapLink(e) && [" · ", ext(mapLink(e), "Map")]),
      h("div", { class: "row" }, button("Edit", () => evidenceForm(record.id, e, refresh), "quiet"), button("Delete", () => confirmBox(`Delete ${e.ref}?`, "This removes it from the log. Later items are renumbered.", "Delete", async () => { await del("evidence", e.id); refresh(); }), "quiet"))))),
    button("Delete investigation", () => confirmBox("Delete this investigation?", `This also deletes ${plural(evidence.length, "item")} of evidence.`, "Delete", async () => { for (const e of evidence) await del("evidence", e.id); await del("cases", record.id); location.hash = "#/osint/cases"; }), "danger"),
  ];
}

async function timelinePart(record, evidence) {
  const dated = evidence.filter((e) => e.happened || e.published).sort((a, b) => (a.happened || a.published).localeCompare(b.happened || b.published));
  if (!dated.length) return [empty("No dates yet", "Add an event date or publication date to your evidence to build a timeline.")];
  return [h("ol", { class: "timeline" }, dated.map((e) => h("li", {}, h("p", { class: "when" }, day(e.happened || e.published), !e.happened && h("span", { class: "hint" }, " (published)")), h("p", {}, ext(e.url, e.title), ` (${e.ref}, ${grade(e)})`), e.place && h("p", { class: "meta" }, e.place)))),
    evidence.length > dated.length && h("p", { class: "hint" }, `${plural(evidence.length - dated.length, "item")} without a date not shown.`)];
}

const against = (hyp, evidence) => evidence.reduce((n, e) => n + (WEIGHT[hyp.ratings?.[e.id]] || 0), 0);

async function hypothesesPart(record, evidence, refresh) {
  const text = h("input", { type: "text", placeholder: "e.g. The system selected targets without human approval" });
  const addOne = async (event) => { event.preventDefault(); if (!text.value.trim()) return; record.hypotheses.push({ id: uid(), text: text.value.trim(), ratings: {} }); await put("cases", record); refresh(); };
  const form = h("form", { class: "row fields", onsubmit: addOne }, field("Add a possible explanation", text), h("button", { class: "btn", type: "submit" }, "Add"));
  const intro = h("p", {}, "List every plausible explanation, including ones you doubt. Rate how each item of evidence fits. The strongest explanation is the one with the least evidence against it, not the most in favour.");
  if (!record.hypotheses.length || !evidence.length) return [intro, form, record.hypotheses.length > 0 && h("ul", {}, record.hypotheses.map((x) => h("li", {}, x.text))), !evidence.length && h("p", { class: "hint" }, "Add evidence to start rating.")];
  const scores = record.hypotheses.map((x) => against(x, evidence));
  const cells = record.hypotheses.map((_, i) => h("td", { class: "score" }, String(scores[i])));
  return [intro, form, h("div", { class: "scroll" }, h("table", { class: "ach" },
    h("thead", {}, h("tr", {}, h("th", {}, "Evidence"), record.hypotheses.map((x, i) => h("th", {}, h("span", {}, `H${i + 1}. ${x.text}`), button("Remove", () => confirmBox("Remove this explanation?", x.text, "Remove", async () => { record.hypotheses.splice(i, 1); await put("cases", record); refresh(); }), "tiny"))))),
    h("tbody", {}, evidence.map((e) => h("tr", {}, h("th", { scope: "row" }, `${e.ref}. ${e.title} (${grade(e)})`), record.hypotheses.map((x, i) => h("td", {}, select(Object.entries(FIT), x.ratings[e.id] || "", { "aria-label": `${e.ref} against H${i + 1}`, onchange: async (ev) => { x.ratings[e.id] = ev.target.value; await put("cases", record); cells[i].textContent = String(against(x, evidence)); } }))))), h("tr", { class: "total" }, h("th", { scope: "row" }, "Evidence against"), cells)))),
  h("p", { class: "hint" }, "Inconsistent counts 1 and strongly inconsistent counts 2. Weak evidence should not decide the result: check the grades too.")];
}

function dossier(record, evidence) {
  const line = (e) => [`**${e.ref}. ${e.title}**`, `Grade ${grade(e)}. ${[e.kind, e.origin, e.published && `published ${day(e.published)}`, e.happened && `event ${day(e.happened)}`, e.place].filter(Boolean).join("; ")}.`,
    `Checks done: ${Object.entries(CHECKS).filter(([k]) => e.checks[k]).map(([, l]) => l.toLowerCase()).join(", ") || "none"}.`, e.notes, e.url && `Link: ${e.url}`, e.archive && `Archived: ${e.archive}`, e.hash && `File hash (SHA-256): ${e.hash}`].filter(Boolean).join(" ");
  return [
    "## Question", record.question || "Not set.", record.scope && `## Scope\n\n${record.scope}`, record.care && `## Law, ethics and safety\n\n${record.care}`,
    record.judgement && `## Assessment\n\n${record.judgement}`,
    record.hypotheses.length && `## Competing explanations\n\n${record.hypotheses.map((x, i) => `- H${i + 1}. ${x.text} (evidence against: ${against(x, evidence)})`).join("\n")}`,
    `## Evidence\n\n${evidence.map(line).join("\n\n") || "None logged."}`,
    "## Grading\n\nSources are graded A (completely reliable) to F (cannot be judged). Information is graded 1 (confirmed) to 6 (cannot be judged).",
  ].filter(Boolean).join("\n\n");
}

async function reportPart(record, evidence) {
  const panel = h("div", {});
  const judgement = h("textarea", { rows: 6, value: record.judgement, placeholder: "Your own assessment, with how confident you are and why", oninput: debounce(async () => { record.judgement = judgement.value; await put("cases", record); }) });
  const ratings = () => record.hypotheses.map((x, i) => `H${i + 1}. ${x.text}: ${evidence.map((e) => `${e.ref} ${FIT[x.ratings[e.id] || ""].toLowerCase()}`).join("; ")}`).join("\n");
  const material = () => `<evidence_log>\n${dossier(record, evidence)}\n\n${ratings()}\n</evidence_log>`;
  const TASKS = {
    assess: ["OSINT assessment", "Write an intelligence-style assessment from this evidence log. Open with the key judgements, each with likelihood (almost certain, likely, roughly even, unlikely, remote) and confidence (high, moderate, low). Refer to evidence by its number. Weigh the grades and the checks that have not been done. Test each hypothesis, giving most weight to evidence against it. Say what would change the assessment. Do not go beyond the log."],
    plan: ["Collection plan", "Review this evidence log and produce a collection plan: the gaps that matter most, what public information could fill each, where to look, specific search strings, how to verify what is found, and the legal, ethical and safety risks. Use only lawful collection of public information, and do not propose identifying private individuals."],
    challenge: ["Challenge review", "Act as a sceptical reviewer of this evidence log. Identify weak links, circular sourcing, possible deception or AI-generated material, alternative explanations not yet listed, and assumptions doing hidden work. Rank them by how much they could change the conclusion."],
  };
  const start = (key) => { const [title, task] = TASKS[key]; const text = `${material()}\n\n${task}`; return run(panel, { title: `${title}: ${record.title}`, kind: title, system: house(), messages: [{ role: "user", content: text }], prompt: `${house()}\n\n${text}`, effort: "high" }); };
  const preview = h("div", { class: "panel" });
  const show = () => preview.replaceChildren(render(dossier(record, evidence)));
  judgement.addEventListener("change", show);
  show();
  return [
    field("Your assessment", judgement),
    h("div", { class: "row" }, Object.entries(TASKS).map(([k, [l]]) => { const b = button(l, null, k === "assess" ? "primary" : ""); b.disabled = !evidence.length && k !== "plan"; b.onclick = busy(b, () => start(k)); return b; })),
    h("p", { class: "hint" }, "These send this investigation's log to Claude. Leave out anything confidential."),
    panel, h("div", { class: "row between" }, h("h2", {}, "Report"), h("div", { class: "row" }, draftActions(() => ({ title: record.title, md: dossier(record, evidence) })))), preview,
  ];
}

// ---------- Search builder ----------

const PLACES = [["", "Anywhere"], ["un.org", "United Nations"], ["docs-library.unoda.org", "UN disarmament documents"], ["sipri.org", "SIPRI"], ["gov", "US government (.gov)"], ["mil", "US military (.mil)"], ["gov.uk", "UK government"], ["europa.eu", "European Union"], ["nato.int", "NATO"], ["ted.europa.eu", "EU tenders"], ["sam.gov", "US contracts"], ["github.com", "GitHub"], ["reddit.com", "Reddit"]];
const ENGINES = {
  Google: (q) => `https://www.google.com/search?q=${q}`, Bing: (q) => `https://www.bing.com/search?q=${q}`, DuckDuckGo: (q) => `https://duckduckgo.com/?q=${q}`, "Google News": (q) => `https://news.google.com/search?q=${q}`,
  "Google Images": (q) => `https://www.google.com/search?tbm=isch&q=${q}`, YouTube: (q) => `https://www.youtube.com/results?search_query=${q}`, X: (q) => `https://x.com/search?q=${q}&f=live`, Yandex: (q) => `https://yandex.com/search/?text=${q}`,
};

async function searchView() {
  const f = {
    words: h("input", { type: "text", placeholder: "loitering munition procurement" }), exact: h("input", { type: "text", placeholder: "autonomous target recognition" }), any: h("input", { type: "text", placeholder: "drone, UAV, uncrewed" }), not: h("input", { type: "text", placeholder: "toy, game" }),
    site: select(PLACES, ""), own: h("input", { type: "text", placeholder: "example.org", autocapitalize: "off" }), type: select([["", "Any file"], ["pdf", "PDF"], ["pptx", "PowerPoint"], ["xlsx", "Excel"], ["docx", "Word"]], ""), after: h("input", { type: "date" }), before: h("input", { type: "date" }),
  };
  const out = h("output", { class: "query" });
  const links = h("div", { class: "chips" });
  const split = (v) => v.split(",").map((x) => x.trim()).filter(Boolean).map((x) => (/\s/.test(x) ? `"${x}"` : x));
  const query = () => [f.words.value.trim(), f.exact.value.trim() && `"${f.exact.value.trim().replace(/"/g, "")}"`, split(f.any.value).length > 1 ? `(${split(f.any.value).join(" OR ")})` : split(f.any.value)[0], ...split(f.not.value).map((x) => `-${x}`),
    (f.own.value.trim() || f.site.value) && `site:${f.own.value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "") || f.site.value}`, f.type.value && `filetype:${f.type.value}`, f.after.value && `after:${f.after.value}`, f.before.value && `before:${f.before.value}`].filter(Boolean).join(" ");
  const draw = () => {
    const q = query();
    out.textContent = q || "Your search appears here.";
    links.replaceChildren(...(q ? Object.entries(ENGINES).map(([name, url]) => ext(url(encodeURIComponent(q)), name, "chip")) : []));
  };
  Object.values(f).forEach((el) => el.addEventListener("input", draw));
  draw();
  return [h("div", { class: "cols even" },
    h("div", {}, field("All of these words", f.words), field("This exact phrase", f.exact), field("Any of these", f.any, "Separate with commas."), field("None of these", f.not, "Separate with commas.")),
    h("div", {}, field("On this site", f.site), field("Or another site", f.own), field("File type", f.type), h("div", { class: "row fields" }, field("After", f.after), field("Before", f.before)))),
  h("div", { class: "panel" }, h("div", { class: "row between" }, h("h2", {}, "Your search"), button("Copy", () => copy(query()), "quiet")), out, links),
  h("p", { class: "hint" }, "Date, site and file filters work fully in Google. Other engines may ignore some of them.")];
}

async function toolsView() {
  const { tools } = await load("catalogue.json");
  return [h("p", { class: "lead" }, "Public tools for collecting and checking evidence."), h("div", { class: "toolgrid" }, tools.map((g) => h("section", { class: "block" }, h("h2", {}, g.group), h("dl", {}, g.items.map((t) => [h("dt", {}, ext(t.url, t.name)), h("dd", {}, t.use)])))))];
}

export async function view([tab = "cases", ...rest], refresh) {
  const pages = { cases: casesView, search: searchView, tools: toolsView };
  return { title: "OSINT", tab, plain: rest.length > 0, body: await (pages[tab] || casesView)(rest, refresh) };
}

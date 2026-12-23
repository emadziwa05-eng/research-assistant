import { get, put, del, prefs, setPrefs } from "./db.js";
import { h, ext, field, select, button, busy, toast, copy, download, csv, modal, confirmBox, empty, plural, uid, debounce, slug, safeUrl } from "./util.js";
import { search, byDoi, LENSES } from "./search.js";
import { readReferences, findDois } from "./formats.js";
import * as zotero from "./zotero.js";
import { cite, short, ris, bibtex, STYLES } from "./cite.js";
import { papers, projects, savePaper, saveMany, setText, textOf, removePaper, material, currentProject, setProject, STATUS, LENS, REVIEW_FIELDS } from "./library.js";
import { ask, plainText, house, hasKey, askInApp } from "./ai.js";
import { readFile } from "./pdf.js";
import { load } from "./data.js";
import { run } from "./runner.js";
import { render } from "./markdown.js";

export const tabs = [["search", "Search"], ["add", "Add papers"], ["library", "Library"], ["passages", "Find passages"], ["reviews", "Reviews"], ["synthesis", "Synthesis"]];
const last = { q: "", lens: "all", from: "", sort: "relevance", results: null };
const nameOf = (a) => [a.given, a.family].filter(Boolean).join(" ");
const byline = (p) => [(p.authors || []).slice(0, 4).map(nameOf).join(", ") + (p.authors?.length > 4 ? " and others" : ""), p.venue || p.publisher, p.year].filter(Boolean).join(" · ");
const style = () => prefs().cite || "oscola";

async function projectPicker(onchange, { none = "All sources" } = {}) {
  const list = await projects();
  const value = list.some((p) => p.id === currentProject()) ? currentProject() : "";
  return select([["", none], ...list.map((p) => [p.id, p.title])], value, { onchange: (e) => { setProject(e.target.value); onchange?.(e.target.value); } });
}

// ---------- Search ----------

async function searchView() {
  const [catalogue, saved] = await Promise.all([load("catalogue.json"), papers()]);
  const results = h("div", {});
  const direct = h("div", {});
  const box = h("input", { type: "search", value: last.q, placeholder: "e.g. human control autonomous weapons", required: true, enterkeyhint: "search" });
  const lens = select(Object.entries(LENSES).map(([k, v]) => [k, v.label]), last.lens, { onchange: () => { last.lens = lens.value; drawDirect(); } });
  const from = h("input", { type: "number", min: "1900", max: "2100", inputmode: "numeric", value: last.from, placeholder: "Any" });
  const go = h("button", { class: "btn primary", type: "submit" }, "Search");
  const picker = await projectPicker(null, { none: "Library only" });
  let controller;

  const drawDirect = () => {
    const q = box.value.trim();
    const links = catalogue.searchers.filter((s) => lens.value === "all" || s.lens === lens.value || s.lens === "all");
    direct.replaceChildren(h("h2", {}, "Search these directly"),
      h("p", { class: "hint" }, LENSES[lens.value].hint || "These open in a new tab with your search filled in."),
      h("div", { class: "chips" }, links.map((s) => ext(s.site ? `https://www.google.com/search?q=${encodeURIComponent(`site:${s.site} ${q}`)}` : s.url.replace("{q}", encodeURIComponent(q)), s.name, "chip"))));
  };

  const drawResults = () => {
    const r = last.results;
    if (!r) { results.replaceChildren(shelf(catalogue, saved)); return; }
    const sorted = [...r.works];
    if (last.sort === "newest") sorted.sort((a, b) => (b.year || 0) - (a.year || 0));
    if (last.sort === "cited") sorted.sort((a, b) => (b.cited || 0) - (a.cited || 0));
    const failed = r.report.filter((x) => x.error);
    results.replaceChildren(
      h("div", { class: "row between" }, h("h2", {}, plural(r.works.length, "result")),
        select([["relevance", "Most relevant"], ["newest", "Newest"], ["cited", "Most cited"]], last.sort, { "aria-label": "Sort results", onchange: (e) => { last.sort = e.target.value; drawResults(); } })),
      h("p", { class: "hint" }, r.report.filter((x) => !x.error).map((x) => `${x.name} ${x.count}`).join(" · ")),
      failed.length > 0 && h("p", { class: "note-warn" }, `Not searched: ${failed.map((x) => `${x.name} (${x.error})`).join(", ")}.`),
      sorted.length ? h("ul", { class: "list" }, sorted.map((w) => resultItem(w, saved))) : empty("Nothing found", "Try fewer or broader words, or use the direct links below."),
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    controller?.abort();
    controller = new AbortController();
    Object.assign(last, { q: box.value.trim(), lens: lens.value, from: from.value });
    go.disabled = true;
    results.replaceChildren(h("p", { class: "status", role: "status" }, "Searching…"));
    drawDirect();
    try {
      const found = await search(last.q, { lens: last.lens, from: last.from, signal: controller.signal });
      if (found) { last.results = found; drawResults(); }
    } finally { go.disabled = false; }
  };
  box.addEventListener("input", debounce(drawDirect, 300));
  drawDirect();
  drawResults();
  return [
    h("form", { class: "searchbar", onsubmit: submit }, field("Search papers, reports and official documents", box),
      h("div", { class: "row fields" }, field("Focus", lens), field("From year", from), field("Save into", picker), go)),
    results, h("section", { class: "block" }, direct),
  ];
}

function resultItem(work, saved, lens = last.lens) {
  const known = saved.some((p) => (p.doi && p.doi === work.doi) || p.title === work.title);
  const btn = button(known ? "Saved" : "Save", async () => {
    const { paper, known: before } = await savePaper(work, { lens });
    btn.textContent = "Saved";
    btn.classList.add("done");
    saved.push(paper);
    toast(before ? "Already in your library" : currentProject() ? "Saved to your review" : "Saved to your library");
  }, known ? "done" : "");
  return h("li", { class: "item" },
    h("div", { class: "row between top" }, h("h3", {}, ext(work.url, work.title)), btn),
    h("p", { class: "meta" }, byline(work)),
    h("p", { class: "meta" }, [work.cited != null && plural(work.cited, "citation"), work.found?.join(", ")].filter(Boolean).join(" · "), work.open && [" · ", ext(work.open, "Open access copy")]),
    work.abstract && h("details", {}, h("summary", {}, "Abstract"), h("p", {}, work.abstract)));
}

function shelf(catalogue, saved) {
  const groups = catalogue.instruments.reduce((m, i) => m.set(i.group, [...(m.get(i.group) || []), i]), new Map());
  return h("section", { class: "block" }, h("h2", {}, "Key instruments"),
    h("p", { class: "hint" }, "Treaties, resolutions and declarations you are likely to cite. Check the current text and status at the source."),
    [...groups].map(([group, items]) => h("details", { class: "fold", open: group === "Military AI and autonomy" }, h("summary", {}, group),
      h("ul", { class: "list" }, items.map((i) => {
        const work = { title: i.title, year: i.year, url: i.url, type: "instrument", abstract: i.note };
        const known = saved.some((p) => p.title === i.title);
        const btn = button(known ? "Saved" : "Save", async () => { await savePaper(work, { lens: "legal" }); btn.textContent = "Saved"; btn.classList.add("done"); toast("Saved to your library"); }, known ? "done" : "");
        return h("li", { class: "item" }, h("div", { class: "row between top" }, h("h3", {}, ext(i.url, i.title)), btn), h("p", {}, i.note));
      })))));
}

// ---------- Library ----------

async function libraryView(_, refresh) {
  const everything = await papers();
  const state = { status: "", text: "" };
  const list = h("div", {});
  const visible = () => everything.filter((p) => (!currentProject() || p.projects.includes(currentProject())) && (!state.status || p.status === state.status)
    && (!state.text || `${p.title} ${byline(p)} ${p.notes}`.toLowerCase().includes(state.text)));
  const draw = () => {
    const shown = visible();
    list.replaceChildren(shown.length ? h("ul", { class: "list" }, shown.map((p) => h("li", { class: "item" },
      h("div", { class: "row between top" }, h("h3", {}, h("a", { href: `#/literature/paper/${p.id}` }, p.title)), h("span", { class: `state ${p.status}` }, STATUS[p.status])),
      h("p", { class: "meta" }, byline(p)),
      h("p", { class: "meta" }, [LENS[p.lens], p.chars ? "Full text" : p.abstract ? "Abstract only" : "No text", p.notes && "Notes", p.zotero && "In Zotero"].filter(Boolean).join(" · ")))))
      : everything.length ? empty("No sources match", "Change the review, status or filter.") : empty("Your library is empty", "Search for sources, or add your own PDFs and references.", h("a", { class: "btn primary", href: "#/literature/add" }, "Add papers"), h("a", { class: "btn", href: "#/literature/search" }, "Search")));
  };
  draw();
  const exportAs = () => {
    const shown = visible();
    if (!shown.length) { toast("There is nothing to export"); return; }
    const linked = zotero.account();
    const step = h("p", { class: "status", role: "status" });
    const send = button("Send to Zotero", null, "primary");
    const target = select([["", "Library, no collection"]], "");
    if (linked?.write) zotero.collections(`/users/${linked.userID}`).then((list) => target.append(...list.map((c) => h("option", { value: c.key }, c.name)))).catch((error) => { step.textContent = error.message; });
    send.onclick = busy(send, async () => {
      const outcome = await zotero.send(`/users/${linked.userID}`, target.value, shown, (t) => { step.textContent = t; });
      for (const p of shown) await put("papers", p);
      step.textContent = [`${plural(outcome.sent, "source")} sent.`, outcome.there && `${outcome.there} already in Zotero.`, outcome.failed.length && `Not accepted: ${outcome.failed.join("; ")}`].filter(Boolean).join(" ");
      draw();
    }, "Sending…");
    const close = modal("Export sources", [h("p", {}, `${plural(shown.length, "source")} from the current view.`),
      h("section", { class: "block" }, h("h3", {}, "Zotero"), linked?.write ? h("div", { class: "row fields" }, field("Put into", target), send)
        : h("p", {}, linked ? "Your Zotero key is read only. Reconnect with write access to send sources." : "Connect your library once and send sources with a tap. ", h("a", { href: "#/literature/add/zotero", onclick: () => close() }, "Connect Zotero")), step),
      h("section", { class: "block" }, h("h3", {}, "Mendeley and EndNote"), h("p", { class: "hint" }, "Download the RIS file, then import it. In Mendeley choose Add new and pick the file. In EndNote choose File, Import, with the option Reference Manager (RIS)."), h("div", { class: "row" }, button("Download RIS", () => download("sources.ris", ris(shown), "application/x-research-info-systems")), button("Download BibTeX", () => download("sources.bib", bibtex(shown), "application/x-bibtex"), "quiet"))),
      h("section", { class: "block" }, h("h3", {}, "Reference list"), button(`Copy in ${STYLES[style()]}`, () => copy(shown.map((p) => cite(p, style()).replace(/\*/g, "")).sort((a, b) => a.localeCompare(b)).join("\n"), "References copied"))),
    ]);
  };
  return [
    h("div", { class: "row fields" }, field("Review", await projectPicker(draw)),
      field("Status", select([["", "Any status"], ...Object.entries(STATUS)], "", { onchange: (e) => { state.status = e.target.value; draw(); } })),
      field("Filter", h("input", { type: "search", placeholder: "Title, author or note", oninput: debounce((e) => { state.text = e.target.value.toLowerCase().trim(); draw(); }, 150) })),
      h("a", { class: "btn primary", href: "#/literature/add" }, "Add papers"), button("Export", exportAs)),
    list,
  ];
}

// ---------- Add papers ----------

async function importFiles(files, say) {
  const problems = [];
  const added = [];
  for (const file of files) {
    try {
      say(`Reading ${file.name}…`);
      const { text, title: inside, pages } = await readFile(file, (n, of) => say(`Reading ${file.name}, page ${n} of ${of}…`));
      const [found] = findDois(text.slice(0, 6000));
      let work = found ? await byDoi(found).catch(() => null) : null;
      const letters = (s) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}]/gu, "");
      if (work && !letters(text.slice(0, 9000)).includes(letters(work.title).slice(0, 25))) work = null; // the DOI belonged to a cited work
      const { paper } = await savePaper(work || { title: inside.length > 8 ? inside : file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "), type: pages ? "report" : "other" }, { text });
      added.push(paper);
    } catch (error) { problems.push(`${file.name}: ${error.message}`); }
  }
  return { added, problems };
}

const savedList = (list) => h("ul", { class: "added" }, list.slice(0, 40).map((p) => h("li", {}, h("a", { href: `#/literature/paper/${p.id}` }, p.title), h("span", { class: "meta" }, ` ${short(p)}${p.chars ? ", full text read" : ""}`))), list.length > 40 && h("li", {}, `and ${list.length - 40} more in your library`));

async function addView([focus]) {
  const picker = await projectPicker(null, { none: "Library only" });

  // PDFs
  const pdfOut = h("div", { "aria-live": "polite" });
  const files = h("input", { type: "file", multiple: true, id: "pdfs", accept: ".pdf,.txt,.md,.html,application/pdf,text/plain" });
  const read = async (list) => {
    if (!list.length) return;
    const status = h("p", { class: "status" });
    pdfOut.replaceChildren(status);
    const { added, problems } = await importFiles(list, (t) => { status.textContent = t; });
    files.value = "";
    pdfOut.replaceChildren(...[added.length && h("p", {}, `${plural(added.length, "paper")} added. Check the titles and authors.`), added.length && savedList(added), problems.length && h("p", { class: "note-warn" }, problems.join(" "))].filter(Boolean));
  };
  files.onchange = () => read([...files.files]);
  const drop = h("label", { class: "drop", for: "pdfs" }, h("strong", {}, "Choose PDFs"), h("span", {}, "or drop them here. Add as many as you like."), files);
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); read([...e.dataTransfer.files]); });

  // DOIs
  const dois = h("textarea", { rows: 5, placeholder: "10.1017/S1816383120000…\nhttps://doi.org/10.1093/…", autocapitalize: "off", spellcheck: "false" });
  const doiOut = h("div", { "aria-live": "polite" });
  const lookup = button("Find and add", null, "primary");
  lookup.onclick = busy(lookup, async () => {
    const list = findDois(dois.value);
    if (!list.length) { toast("No DOIs found. A DOI starts with 10. and contains a slash."); return; }
    const works = [];
    const missing = [];
    for (let i = 0; i < list.length; i += 4) {
      doiOut.replaceChildren(h("p", { class: "status" }, `Looking up ${Math.min(i + 4, list.length)} of ${list.length}…`));
      const answers = await Promise.allSettled(list.slice(i, i + 4).map(byDoi));
      answers.forEach((a, n) => (a.status === "fulfilled" ? works.push(a.value) : missing.push(`${list[i + n]}: ${a.reason.message}`)));
    }
    const { papers: added, known } = await saveMany(works);
    dois.value = missing.map((m) => m.split(": ")[0]).join("\n");
    doiOut.replaceChildren(...[added.length && h("p", {}, `${plural(added.length, "paper")} added${known ? `, ${known} of them already in your library` : ""}.`), added.length && savedList(added), missing.length && h("p", { class: "note-warn" }, missing.join(" "))].filter(Boolean));
  }, "Looking up…");

  // Mendeley and EndNote
  const refOut = h("div", { "aria-live": "polite" });
  const refs = h("input", { type: "file", multiple: true, accept: ".ris,.bib,.xml,.enw,.txt,application/x-research-info-systems,application/x-bibtex,text/xml,text/plain" });
  refs.onchange = async () => {
    try {
      const works = [];
      for (const file of refs.files) works.push(...readReferences(await file.text()));
      const { papers: all, added, known } = await saveMany(works);
      refOut.replaceChildren(h("p", {}, `${plural(added, "reference")} imported${known ? `, ${known} already in your library` : ""}.`), savedList(all));
    } catch (error) { refOut.replaceChildren(h("p", { class: "note-warn" }, error.message)); }
    refs.value = "";
  };

  // By hand
  const f = { title: h("input", { type: "text" }), who: h("input", { type: "text", placeholder: "Separate names with semicolons" }), year: h("input", { type: "number", inputmode: "numeric" }), publisher: h("input", { type: "text" }), url: h("input", { type: "url", placeholder: "https://" }) };
  const byHand = async () => {
    if (!f.title.value.trim()) { f.title.focus(); toast("Add a title first"); return; }
    const { paper } = await savePaper({ title: f.title.value.trim(), authors: people(f.who.value), year: Number(f.year.value) || null, publisher: f.publisher.value.trim(), url: safeUrl(f.url.value.trim()), type: "report" });
    location.hash = `#/literature/paper/${paper.id}`;
  };

  const zoteroBox = h("section", { class: "card", id: "zotero" });
  drawZotero(zoteroBox);
  if (focus === "zotero") setTimeout(() => zoteroBox.scrollIntoView({ block: "center" }), 60);
  return [
    h("div", { class: "row fields narrow" }, field("Save into", picker)),
    h("div", { class: "cards" },
      h("section", { class: "card" }, h("h2", {}, "PDFs"), drop, h("p", { class: "hint" }, "Read on this device and never uploaded. The title and authors are looked up when the PDF contains a DOI."), pdfOut),
      h("section", { class: "card" }, h("h2", {}, "DOIs"), field("Paste DOIs, links or a whole reference list", dois), lookup, doiOut),
      zoteroBox,
      h("section", { class: "card" }, h("h2", {}, "Mendeley and EndNote"), h("p", {}, "Export your library to a file, then open the file here."),
        h("dl", { class: "steps" }, h("dt", {}, "Mendeley"), h("dd", {}, "Select your references, choose Export, then BibTeX or RIS."), h("dt", {}, "EndNote"), h("dd", {}, "Choose File, Export, then save as XML or with the RIS output style.")),
        field("RIS, BibTeX or EndNote file", refs), refOut, h("p", { class: "hint" }, "To send sources the other way, open your Library and choose Export."))),
    h("details", { class: "fold narrow" }, h("summary", {}, "Enter the details yourself"), field("Title", f.title), field("Authors", f.who), h("div", { class: "row fields" }, field("Year", f.year), field("Publisher", f.publisher)), field("Link", f.url), button("Add source", byHand, "primary")),
  ];
}

function drawZotero(box) {
  const linked = zotero.account();
  const status = h("div", { "aria-live": "polite" });
  if (!linked) {
    const key = h("input", { type: "password", autocomplete: "off", placeholder: "Paste the key here" });
    const go = button("Connect", null, "primary");
    go.onclick = busy(go, async () => {
      if (!key.value.trim()) { key.focus(); toast("Paste your Zotero key first"); return; }
      const { username } = await zotero.connect(key.value.trim());
      toast(`Connected to Zotero as ${username}`);
      drawZotero(box);
    }, "Connecting…");
    box.replaceChildren(h("h2", {}, "Zotero"), h("p", {}, "Link your library to bring in collections, the text of your PDFs, and send sources back."),
      h("ol", { class: "steps" }, h("li", {}, ext(zotero.NEW_KEY, "Create a key on zotero.org"), ". The right boxes are already ticked. Choose Save Key."), h("li", {}, "Copy the key and paste it here.")),
      field("Zotero key", key), go, h("p", { class: "hint" }, "Kept in this browser and sent only to Zotero."));
    return;
  }
  const library = h("select", {});
  const collection = h("select", {});
  const withText = h("input", { type: "checkbox", checked: true });
  const bring = button("Import", null, "primary");
  const loadCollections = async () => {
    collection.replaceChildren(h("option", { value: "" }, "Everything"));
    try { collection.append(...(await zotero.collections(library.value)).map((c) => h("option", { value: c.key }, c.name))); } catch (error) { status.replaceChildren(h("p", { class: "note-warn" }, error.message)); }
  };
  library.onchange = loadCollections;
  zotero.libraries().then((list) => { library.append(...list.map((l) => h("option", { value: l.path }, l.name))); return loadCollections(); }).catch((error) => status.replaceChildren(h("p", { class: "note-warn" }, error.message)));
  bring.onclick = busy(bring, async () => {
    const line = h("p", { class: "status" }, "Reading your library…");
    status.replaceChildren(line);
    try {
      const works = await zotero.items(library.value, collection.value, (n, of) => { line.textContent = `Reading ${n} of ${of}…`; });
      const { papers: saved, added, known } = await saveMany(works);
      let texts = 0;
      if (withText.checked) {
        const wanted = saved.map((p, i) => [p, works[i]]).filter(([p, w]) => !p.chars && w.children);
        for (const [i, [p, w]] of wanted.entries()) {
          line.textContent = `Fetching PDF text, ${i + 1} of ${wanted.length}…`;
          const text = await zotero.fullText(w.zotero);
          if (text) { await setText(p, text); await put("papers", p); texts += 1; }
        }
      }
      status.replaceChildren(h("p", {}, [`${plural(added, "source")} imported${known ? `, ${known} already here` : ""}.`, texts && `PDF text added to ${texts}.`].filter(Boolean).join(" ")), savedList(saved));
    } catch (error) { status.replaceChildren(h("p", { class: "note-warn" }, error.message)); }
  }, "Importing…");
  box.replaceChildren(h("h2", {}, "Zotero"), h("p", {}, "Connected as ", h("strong", {}, linked.username), linked.write ? "." : ", read only. "),
    field("Library", library), field("Collection", collection), h("label", { class: "check" }, withText, "Bring in the text of attached PDFs"),
    h("div", { class: "row" }, bring, button("Disconnect", () => { zotero.disconnect(); drawZotero(box); }, "quiet")), status, h("p", { class: "hint" }, "To send sources to Zotero, open your Library and choose Export."));
}

// ---------- Find passages ----------

const spot = { q: "" };
async function passagesView() {
  const pool = (await papers()).filter((p) => p.chars);
  const box = h("input", { type: "search", value: spot.q, placeholder: "e.g. meaningful human control", required: true, enterkeyhint: "search" });
  const out = h("div", { "aria-live": "polite" });
  const find = async () => {
    spot.q = box.value.trim();
    if (spot.q.length < 3) { toast("Type at least three letters"); return; }
    const phrase = new RegExp(spot.q.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "giu");
    const hits = [];
    for (const p of pool.filter((x) => !currentProject() || x.projects.includes(currentProject()))) {
      const text = await textOf(p.id);
      const found = [];
      for (const m of text.matchAll(phrase)) {
        const near = found.at(-1);
        if (near && m.index < near.end) { near.count += 1; continue; }
        const from = Math.max(0, m.index - 220);
        const to = Math.min(text.length, m.index + m[0].length + 260);
        const page = text.slice(0, m.index).match(/\[Page (\d+)\](?![\s\S]*\[Page \d+\])/)?.[1] || "";
        const clean = (s) => s.replace(/\[Page \d+\]/g, " ").replace(/\s+/g, " ");
        found.push({ page, end: to, count: 1, before: clean(text.slice(from, m.index)).replace(from ? /^\S*\s/ : /^/, ""), hit: clean(m[0]), after: clean(text.slice(m.index + m[0].length, to)).replace(to < text.length ? /\s\S*$/ : /$/, "") });
      }
      if (found.length) hits.push({ p, found, total: found.reduce((n, x) => n + x.count, 0) });
    }
    hits.sort((a, b) => b.total - a.total);
    out.replaceChildren(h("p", { class: "status" }, hits.length ? `${plural(hits.reduce((n, x) => n + x.total, 0), "mention")} in ${plural(hits.length, "paper")}` : "No paper in this selection uses those words."), ...hits.map(({ p, found, total }) => h("section", { class: "block" }, h("h2", {}, h("a", { href: `#/literature/paper/${p.id}` }, p.title)), h("p", { class: "meta" }, `${short(p)} · ${plural(total, "mention")}`),
      found.slice(0, 12).map((x) => h("blockquote", { class: "passage" }, h("p", {}, x.before, h("mark", {}, x.hit), x.after), h("div", { class: "row between" }, h("span", { class: "meta" }, x.page ? `Page ${x.page}` : "Page not known"), button("Add to notes", async (e) => {
        const now = await get("papers", p.id);
        now.notes = `${now.notes ? `${now.notes.trimEnd()}\n\n` : ""}“…${`${x.before}${x.hit}${x.after}`.trim()}…”${x.page ? ` (p. ${x.page} of the PDF)` : ""}`;
        await put("papers", now); e.target.textContent = "Added"; e.target.disabled = true;
      }, "tiny")))), found.length > 12 && h("p", { class: "hint" }, `${found.length - 12} more passages in this paper.`))));
  };
  if (!pool.length) return [empty("No full texts yet", "Add PDFs, or import them from Zotero, and search the words inside every paper at once.", h("a", { class: "btn primary", href: "#/literature/add" }, "Add papers"))];
  if (spot.q) find();
  return [h("form", { class: "searchbar", onsubmit: (e) => { e.preventDefault(); find(); } }, field("Search inside your papers", box), h("div", { class: "row fields" }, field("Papers from", await projectPicker(() => spot.q && find())), h("button", { class: "btn primary", type: "submit" }, "Find"))), out];
}

const people = (text) => text.split(/;|\n/).map((n) => n.trim()).filter(Boolean).map((n) => {
  if (n.includes(",")) { const [family, given = ""] = n.split(/,\s*/); return { family, given }; }
  const parts = n.split(/\s+/);
  return parts.length > 1 ? { given: parts.slice(0, -1).join(" "), family: parts.at(-1) } : { family: n };
});

// ---------- One source ----------

async function paperView([id], refresh) {
  const p = await get("papers", id);
  if (!p) return [empty("Source not found", "It may have been removed.", h("a", { class: "btn", href: "#/literature/library" }, "Back to the library"))];
  const list = await projects();
  const save = debounce(async () => { await put("papers", p); saved.textContent = "Saved"; }, 300);
  const saved = h("span", { class: "hint", role: "status" });
  const edit = (key, target = p) => (e) => { target[key] = e.target.value; saved.textContent = ""; save(); };
  const refText = h("p", { class: "reference" });
  const drawRef = () => refText.replaceChildren(render(cite(p, style())));
  drawRef();
  const text = h("input", { type: "file", accept: ".pdf,.txt,.md,.html,application/pdf,text/plain" });
  text.onchange = async () => {
    try { await setText(p, (await readFile(text.files[0], (n, of) => { saved.textContent = `Reading page ${n} of ${of}…`; })).text); await put("papers", p); toast("Full text added"); refresh(); } catch (error) { saved.textContent = ""; toast(error.message); }
  };
  const fill = button("Fill with Claude", null, "");
  fill.onclick = busy(fill, async () => { if (await extract(p)) refresh(); }, "Reading…");
  return [
    h("p", {}, h("a", { href: "#/literature/library" }, "Library")),
    h("h1", { class: "paper-title" }, p.title), h("p", { class: "meta" }, byline(p)),
    h("div", { class: "row" }, safeUrl(p.url) && ext(p.url, "Open source", "btn"), safeUrl(p.open) && p.open !== p.url && ext(p.open, "Open access copy", "btn"), saved),
    h("div", { class: "cols" },
      h("div", {},
        h("section", { class: "block" }, h("h2", {}, "Notes"), h("textarea", { rows: 6, value: p.notes, oninput: edit("notes"), "aria-label": "Notes" })),
        h("section", { class: "block" }, h("div", { class: "row between" }, h("h2", {}, "Review notes"), fill),
          REVIEW_FIELDS.map(([key, label]) => field(label, h("textarea", { rows: 3, value: p.review[key] || "", oninput: edit(key, p.review) })))),
        p.abstract && h("section", { class: "block" }, h("h2", {}, p.type === "instrument" ? "Summary" : "Abstract"), h("p", {}, p.abstract))),
      h("aside", {},
        h("section", { class: "block" }, h("h2", {}, "Status"),
          h("div", { class: "field" }, select(Object.entries(STATUS), p.status, { "aria-label": "Status", onchange: async (e) => { p.status = e.target.value; await put("papers", p); refresh(); } })),
          p.status === "excluded" && field("Reason for exclusion", h("input", { type: "text", value: p.reason || "", oninput: edit("reason") })),
          field("Type of source", select([["", "Not set"], ...Object.entries(LENS)], p.lens, { onchange: edit("lens") })),
          h("fieldset", {}, h("legend", {}, "Reviews"), list.length ? list.map((r) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: p.projects.includes(r.id), onchange: async (e) => { p.projects = e.target.checked ? [...p.projects, r.id] : p.projects.filter((x) => x !== r.id); await put("papers", p); } }), r.title)) : h("p", { class: "hint" }, "No reviews yet."))),
        h("section", { class: "block" }, h("h2", {}, "Reference"),
          select(Object.entries(STYLES), style(), { "aria-label": "Reference style", onchange: (e) => { setPrefs({ cite: e.target.value }); drawRef(); } }), refText,
          h("div", { class: "row" }, button("Copy", () => copy(cite(p, style()).replace(/\*/g, ""), "Reference copied")), button("Edit details", () => editDetails(p, refresh), "quiet"))),
        h("section", { class: "block" }, h("h2", {}, "Full text"), h("p", {}, p.chars ? `${plural(Math.round(p.chars / 6), "word")}, roughly.` : "None yet. With only an abstract, Claude has far less to work with."), field(p.chars ? "Replace the file" : "Add a PDF or text file", text)),
        button("Remove from library", () => confirmBox("Remove this source?", "This deletes its notes and full text from this browser.", "Remove", async () => { await removePaper(p.id); toast("Source removed"); location.hash = "#/literature/library"; }), "danger"))),
  ];
}

function editDetails(p, refresh) {
  const inputs = Object.fromEntries([["title", "Title"], ["authors", "Authors"], ["year", "Year"], ["venue", "Journal"], ["publisher", "Publisher"], ["volume", "Volume"], ["issue", "Issue"], ["page", "Pages"], ["doi", "DOI"], ["url", "Link"]]
    .map(([k, label]) => [k, { label, el: h("input", { type: "text", value: k === "authors" ? (p.authors || []).map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join("; ") : p[k] ?? "" }) }]));
  modal("Edit details", Object.values(inputs).map((i) => field(i.label, i.el)), [{ label: "Save", cls: "primary", run: async (close) => {
    for (const [k, { el }] of Object.entries(inputs)) p[k] = k === "authors" ? people(el.value) : k === "year" ? Number(el.value) || null : el.value.trim();
    p.url = safeUrl(p.url);
    if (p.type === "other" && p.venue) p.type = "journal-article";
    await put("papers", p); close(); refresh();
  } }]);
}

const EXTRACT = { type: "object", additionalProperties: false, required: REVIEW_FIELDS.map(([k]) => k), properties: Object.fromEntries(REVIEW_FIELDS.map(([k, label]) => [k, { type: "string", description: label }])) };

async function reviewQuestion() {
  const project = currentProject() && await get("projects", currentProject());
  return project?.question ? `\n\nThe review question is: ${project.question}` : "";
}
const FORM_RULES = "Give one to three sentences per field, with page numbers where the text shows them. Write \"Not stated\" where the source does not say.";

/** Without a key, one request covers every source, and the pasted answer is split back into the forms. */
async function extractInApp(list) {
  const ready = [];
  for (const p of list) { const m = await material(p); if (m.body) ready.push({ p, ...m }); }
  if (!ready.length) { toast("Add the full text or an abstract first"); return false; }
  const prompt = `${house()}\n\nComplete a review form for ${ready.length > 1 ? "each source" : "the source"} below. ${FORM_RULES}${await reviewQuestion()}\n\nAnswer in exactly this layout, with these headings and nothing before or after:\n\n# Source 1\n${REVIEW_FIELDS.map(([, l]) => `## ${l}\n…`).join("\n")}\n\n${ready.map((x, i) => `<source number="${i + 1}" title="${x.p.title.replace(/"/g, "'")}" available="${x.scope.toLowerCase()}">\n${x.body}\n</source>`).join("\n\n")}`;
  return askInApp({ title: ready.length > 1 ? `Review notes for ${ready.length} sources` : `Review notes: ${ready[0].p.title}`, kind: "Review notes", prompt, back: location.hash, papers: ready.map((x) => x.p.id) });
}

async function extract(p) {
  if (!hasKey()) return extractInApp([p]);
  const { body, scope } = await material(p);
  if (!body) { toast("Add the full text or an abstract first"); return false; }
  const prompt = `Complete the review form for the source below. ${FORM_RULES} You have: ${scope.toLowerCase()}.${await reviewQuestion()}\n\n<source title="${p.title.replace(/"/g, "'")}">\n${body}\n</source>`;
  const { content } = await ask({ system: house(), messages: [{ role: "user", content: prompt }], schema: EXTRACT, effort: "low" });
  let form;
  try { form = JSON.parse(plainText(content)); } catch { throw new Error("Claude's answer was incomplete. Try again."); }
  for (const [key] of REVIEW_FIELDS) if (!p.review[key]?.trim() && typeof form[key] === "string") p.review[key] = form[key];
  await put("papers", p);
  return true;
}

// ---------- Reviews ----------

function reviewForm(review, done) {
  const f = {
    title: h("input", { type: "text", value: review?.title || "", placeholder: "e.g. Human control over AI-enabled targeting" }), question: h("textarea", { rows: 3, value: review?.question || "" }),
    include: h("textarea", { rows: 3, value: review?.include || "" }), exclude: h("textarea", { rows: 3, value: review?.exclude || "" }),
  };
  modal(review ? "Edit review" : "New review", [field("Title", f.title), field("Research question", f.question), field("Include sources that", f.include), field("Exclude sources that", f.exclude)], [{ label: review ? "Save" : "Create review", cls: "primary", run: async (close) => {
    if (!f.title.value.trim()) { f.title.focus(); toast("Give the review a title"); return; }
    const record = { id: uid(), created: new Date().toISOString(), ...review, ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()])) };
    await put("projects", record); setProject(record.id); close(); done(record);
  } }]);
}

async function reviewsView([id], refresh) {
  const [list, everything] = await Promise.all([projects(), papers()]);
  const start = () => reviewForm(null, (r) => { location.hash = `#/literature/reviews/${r.id}`; });
  if (!id) {
    if (!list.length) return [empty("Start a literature review", "A review holds your question, your screening rules and the sources you collect for it.", button("New review", start, "primary"))];
    return [h("div", { class: "row end" }, button("New review", start, "primary")), h("ul", { class: "list" }, list.map((r) => {
      const mine = everything.filter((p) => p.projects.includes(r.id));
      return h("li", { class: "item" }, h("h3", {}, h("a", { href: `#/literature/reviews/${r.id}` }, r.title)), r.question && h("p", {}, r.question), h("p", { class: "meta" }, `${plural(mine.length, "source")} · ${mine.filter((p) => p.status === "included").length} included`));
    }))];
  }
  const review = list.find((r) => r.id === id);
  if (!review) return [empty("Review not found", "It may have been deleted.", h("a", { class: "btn", href: "#/literature/reviews" }, "All reviews"))];
  setProject(id);
  const mine = everything.filter((p) => p.projects.includes(id));
  const included = mine.filter((p) => p.status === "included");
  const count = (s) => mine.filter((p) => p.status === s).length;
  const table = included.length ? h("div", { class: "scroll" }, h("table", { class: "matrix" },
    h("thead", {}, h("tr", {}, h("th", {}, "Source"), REVIEW_FIELDS.map(([, l]) => h("th", {}, l)))),
    h("tbody", {}, included.map((p) => h("tr", {}, h("th", { scope: "row" }, h("a", { href: `#/literature/paper/${p.id}` }, short(p)), h("span", { class: "meta" }, p.title)), REVIEW_FIELDS.map(([k]) => h("td", {}, p.review[k] || h("span", { class: "hint" }, "Empty"))))))))
    : empty("No included sources yet", "Open a source and set its status to Included. It then appears here to compare.");
  const gaps = included.filter((p) => REVIEW_FIELDS.some(([k]) => !p.review[k]?.trim()) && (p.chars || p.abstract));
  const fill = button(`Fill ${plural(gaps.length, "source")} with Claude`);
  fill.onclick = busy(fill, async () => { if (!hasKey()) { await extractInApp(gaps); return; } for (const p of gaps) { fill.textContent = `Reading ${short(p)}…`; if (!await extract(p)) return; } refresh(); });
  return [
    h("p", {}, h("a", { href: "#/literature/reviews" }, "All reviews")),
    h("div", { class: "row between top" }, h("h1", {}, review.title), button("Edit", () => reviewForm(review, refresh), "quiet")),
    review.question && h("p", { class: "lead" }, review.question),
    (review.include || review.exclude) && h("div", { class: "cols even" }, review.include && h("div", {}, h("h3", {}, "Include"), render(review.include)), review.exclude && h("div", {}, h("h3", {}, "Exclude"), render(review.exclude))),
    h("dl", { class: "figures" }, [["Found", mine.length], ["To read", count("unread")], ["Reading", count("reading")], ["Included", included.length], ["Excluded", count("excluded")]].map(([l, n]) => h("div", {}, h("dt", {}, l), h("dd", {}, n)))),
    h("section", { class: "block" }, h("div", { class: "row between" }, h("h2", {}, "Comparison table"), h("div", { class: "row" }, gaps.length > 0 && fill,
      included.length > 0 && button("Export table", () => download(`${slug(review.title)}.csv`, csv([["Source", "Title", ...REVIEW_FIELDS.map(([, l]) => l), "Reference"], ...included.map((p) => [short(p), p.title, ...REVIEW_FIELDS.map(([k]) => p.review[k]), cite(p, style()).replace(/\*/g, "")])]), "text/csv;charset=utf-8"), "quiet"))), table),
    h("div", { class: "row" }, h("a", { class: "btn primary", href: "#/literature/synthesis" }, "Write a synthesis"), included.length > 0 && button("Build a draft from my notes", async () => { const now = new Date().toISOString(); const d = await put("drafts", { id: uid(), title: review.title, kind: "From review notes", md: outline(review, included), created: now, updated: now }); location.hash = `#/assistant/draft/${d.id}`; }), h("a", { class: "btn", href: "#/literature/library" }, "Sources in this review"),
      button("Delete review", () => confirmBox("Delete this review?", "The sources stay in your library.", "Delete", async () => { for (const p of mine) { p.projects = p.projects.filter((x) => x !== id); await put("papers", p); } await del("projects", id); setProject(""); location.hash = "#/literature/reviews"; }), "danger")),
  ];
}

/** Arranges your own notes by theme, with references. Uses no AI. */
function outline(review, included) {
  const names = (p) => short(p);
  const themes = REVIEW_FIELDS.map(([key, label]) => [label, included.filter((p) => p.review[key]?.trim()).map((p) => `**${names(p)}**: ${p.review[key].trim().replace(/\s*\n+\s*/g, " ")}`)]).filter(([, rows]) => rows.length);
  const notes = included.filter((p) => p.notes?.trim()).map((p) => `### ${p.title}\n\n${p.notes.trim()}`);
  return [review.question && `**Question:** ${review.question}`, `This draft covers ${plural(included.length, "included source")}.`, ...themes.map(([label, rows]) => `## ${label}\n\n${rows.map((r) => `- ${r}`).join("\n")}`), notes.length && `## Notes on each source\n\n${notes.join("\n\n")}`, `## References\n\n${included.map((p) => cite(p, style())).sort((a, b) => a.replace(/\*/g, "").localeCompare(b.replace(/\*/g, ""))).map((r) => `- ${r}`).join("\n")}`].filter(Boolean).join("\n\n");
}

// ---------- Synthesis ----------

const OUTPUTS = {
  review: ["Literature review", "Write a thematic literature review. Organise it by argument, not source by source. For each theme set out where authors agree, where they differ and why, and how strong the evidence is. End with the gaps that matter for the review question."],
  legal: ["Legal assessment", "Write a legal assessment. For each issue state the question, the applicable rules and their status (treaty, custom, non-binding), how the sources apply them, the counter-arguments, and a reasoned conclusion with its degree of certainty. Cover international humanitarian law, human rights law, arms control and state responsibility only where relevant."],
  policy: ["Policy brief", "Write a policy brief of about two pages: key messages, why it matters now, what the evidence shows, options with their trade-offs, and specific recommendations naming who should act."],
  technical: ["Technical risk assessment", "Write a technical risk assessment: what the system or capability does and its maturity, how it can fail or be misused, consequences for international peace and security, existing safeguards and their limits, and the confidence of each judgement."],
  gaps: ["Themes and research gaps", "Set out the main themes in a table with the sources supporting each, then list the most important research gaps and, for each, a researchable question and a suitable method."],
  compare: ["Comparison of positions", "Compare the positions of the states, institutions or authors in the sources. Use a table for the main points, then explain the most consequential disagreements."],
};

async function synthesisView() {
  const everything = await papers();
  const chosen = new Set();
  const list = h("div", {});
  const panel = h("div", {});
  const kind = select(Object.entries(OUTPUTS).map(([k, [l]]) => [k, l]), "review");
  const extra = h("textarea", { rows: 3, placeholder: "Optional: length, audience, points to cover" });
  const size = h("p", { class: "hint", role: "status" });
  const readable = (p) => p.chars || p.abstract || p.notes;
  const update = () => {
    const picked = everything.filter((p) => chosen.has(p.id));
    const thin = picked.filter((p) => !p.chars).length;
    size.textContent = picked.length ? `${plural(picked.length, "source")} selected.${thin ? ` ${thin} without full text.` : ""}` : "Select at least one source.";
  };
  const draw = () => {
    const pool = everything.filter((p) => !currentProject() || p.projects.includes(currentProject()));
    chosen.clear();
    const included = pool.filter((p) => p.status === "included" && readable(p));
    (included.length ? included : pool.filter((p) => p.status !== "excluded" && readable(p)).slice(0, 25)).forEach((p) => chosen.add(p.id));
    list.replaceChildren(pool.length ? h("div", { class: "picklist" }, pool.map((p) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: chosen.has(p.id), disabled: !readable(p), onchange: (e) => { if (e.target.checked) chosen.add(p.id); else chosen.delete(p.id); update(); } }),
      h("span", {}, p.title, h("span", { class: "meta" }, [short(p), p.chars ? "Full text" : p.abstract ? "Abstract only" : p.notes ? "Notes only" : "No text yet"].join(" · ")))))) : empty("No sources to work with", "Save some sources first.", h("a", { class: "btn", href: "#/literature/search" }, "Search")));
    update();
  };
  draw();
  const build = async () => {
    const picked = everything.filter((p) => chosen.has(p.id));
    if (!picked.length) { toast("Select at least one source"); return null; }
    const project = currentProject() && await get("projects", currentProject());
    const parts = await Promise.all(picked.map(async (p) => ({ p, ...await material(p), label: `${short(p)}, ${p.title}` })));
    const task = [OUTPUTS[kind.value][1], project?.question && `The review question is: ${project.question}`, extra.value.trim() && `Further instructions: ${extra.value.trim()}`,
      "Use only the sources supplied. Support every substantive claim with a citation. Name authors in the text. Some sources are abstracts or notes only: say so where a point rests on them. If the sources do not answer something important, state that rather than filling the gap.",
      "Finish with a short section on the limits of this set of sources."].filter(Boolean).join("\n\n");
    const total = parts.reduce((n, x) => n + x.body.length, 0);
    const limit = (prefs().model?.input || 1000000) * 3;
    if (total > limit) { toast("These sources are too long for one request. Select fewer."); return null; }
    return { task, parts, title: `${OUTPUTS[kind.value][0]}: ${project?.title || picked[0].title}`.slice(0, 140) };
  };
  const asPrompt = ({ task, parts }) => `${house()}\n\n${parts.map((x, i) => `<source number="${i + 1}" reference="${cite(x.p, style()).replace(/[*"]/g, "")}" available="${x.scope}">\n${x.body}\n</source>`).join("\n\n")}\n\n${task}`;
  const write = button("Write with Claude", null, "primary");
  write.onclick = busy(write, async () => {
    const job = await build();
    if (!job) return;
    await run(panel, {
      title: job.title, kind: OUTPUTS[kind.value][0], system: house(), prompt: asPrompt(job), sources: job.parts, effort: "high",
      messages: [{ role: "user", content: [...job.parts.map((x) => ({ type: "document", title: x.label.slice(0, 250), context: `${cite(x.p, style()).replace(/\*/g, "")}. Available: ${x.scope}.`, citations: { enabled: true }, source: { type: "text", media_type: "text/plain", data: x.body } })), { type: "text", text: job.task }] }],
    });
  });
  return [
    h("p", { class: "lead" }, hasKey() ? "Claude reads the sources you select and cites the exact passage behind each claim." : "Pick your sources and the kind of text you need. The full request, with your sources inside, is prepared for you to paste into the Claude app."),
    h("div", { class: "cols" }, h("div", {}, h("div", { class: "row fields" }, field("Sources from", await projectPicker(draw))), list),
      h("aside", {}, field("Write a", kind), field("Instructions", extra), size, write)),
    panel,
  ];
}

export async function view([tab = "search", ...rest], refresh) {
  const pages = { search: searchView, add: addView, library: libraryView, passages: passagesView, reviews: reviewsView, synthesis: synthesisView, paper: paperView };
  return { title: "Literature", tab: tab === "paper" ? "library" : tab, plain: tab === "paper" || rest.length > 0, body: await (pages[tab] || searchView)(rest, refresh) };
}

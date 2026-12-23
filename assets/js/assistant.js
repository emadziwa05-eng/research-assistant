import { all, get, put, del, prefs } from "./db.js";
import { h, field, select, button, toast, download, slug, confirmBox, copy, empty, plural, uid, day, debounce } from "./util.js";
import { ask, toMarkdown, house, hasKey, askInApp } from "./ai.js";
import { render } from "./markdown.js";
import { readFile } from "./pdf.js";
import { load } from "./data.js";
import { papers, projects, material, REVIEW_FIELDS } from "./library.js";
import { cite } from "./cite.js";
import { draftActions } from "./runner.js";

export const tabs = [["chat", "Chat"], ["history", "Past chats"], ["drafts", "Drafts"]];

const TASKS = {
  "Summarise a document": "Summarise the attached document in half a page: what it argues, the evidence, what is new, and why it matters for arms control and disarmament. Then list three questions it leaves open.",
  "Research a development": "Research this development and give me a sourced briefing of one page: [what happened]. Cover the facts and their dates, the main actors' positions, the relevant legal framework, and what to watch next.",
  "Concept note for an event": "Draft a one-page concept note for a [workshop, side event or panel] on [topic], for [audience], on [date and place]. Include background, objectives, format, draft agenda, guiding questions and expected outputs.",
  "Event plan and checklist": "Make a working plan for this event: [name, date, place, number of participants]. Give a timeline counting back from the date, the logistics checklist, who does what, and the main risks.",
  "Meeting minutes": "Turn these notes into minutes with the decisions, action points (owner and deadline) and open questions. Mark anything unclear instead of guessing.\n\nNotes:\n",
  "Check a funding call": "Read this funding call and tell me whether it fits our work on [topic]. Set out eligibility, deadline, amounts, what the funder wants, how our work matches, the gaps, and a first outline of a proposal.\n\nCall:\n",
  "Promote a publication": "Write material to promote this publication: a 60-word web summary, one LinkedIn post, three short posts for X or Bluesky, and a two-sentence version for a newsletter. Keep every claim faithful to the text.",
  "Reply to an email": "Draft a reply to the email below. I want to say: [main point]. Keep it courteous and brief.\n\nEmail:\n",
  "Plan my week": "Help me plan the week from my task list. Group related work, put the most important first, and flag anything at risk of missing its deadline.",
};
const WEB = [["", "Off"], ["trusted", "Trusted institutions"], ["open", "Whole web"]];

async function contextFor(value) {
  const [kind, id] = value.split(":");
  if (kind === "brief") {
    const index = await load("briefs/index.json");
    const brief = await load(`briefs/${index[0].id}.json`);
    const items = [...brief.leading, ...Object.values(brief.sections).flat()];
    return { name: "This week’s brief", text: items.map((i) => `- ${i.title} (${i.name}, ${i.date.slice(0, 10)}) ${i.link}\n  ${i.summary}`).join("\n") };
  }
  if (kind === "review") {
    const project = await get("projects", id);
    const mine = (await papers()).filter((p) => p.projects.includes(id) && p.status !== "excluded");
    const parts = await Promise.all(mine.map(async (p) => { const m = await material(p); return `### ${cite(p, prefs().cite).replace(/\*/g, "")}\n(${m.body ? m.scope : "No text available"})\n${m.body}`; }));
    return { name: `Review: ${project.title}`, text: `Question: ${project.question || "not set"}\n\n${parts.join("\n\n")}` };
  }
  if (kind === "case") {
    const record = await get("cases", id);
    const log = (await all("evidence")).filter((e) => e.case === id);
    return { name: `Investigation: ${record.title}`, text: `Question: ${record.question || "not set"}\n\n${log.map((e) => `- ${e.title} | ${e.kind} | ${e.origin} | grade ${e.reliability}${e.credibility} | ${e.happened || e.published} | ${e.url}\n  ${e.notes}`).join("\n")}` };
  }
  const open = (await all("tasks")).filter((t) => !t.done);
  return { name: "My task list", text: `Today is ${day(new Date().toISOString())}.\n${open.map((t) => `- ${t.text}${t.due ? ` (due ${day(t.due)})` : ""}`).join("\n") || "No open tasks."}` };
}

const bubble = (turn) => h("article", { class: `turn ${turn.role}` }, h("h2", { class: "who" }, turn.role === "user" ? "You" : "Claude"),
  turn.files?.length > 0 && h("p", { class: "meta" }, `With ${turn.files.join(", ")}`), turn.role === "user" ? h("p", { class: "pre" }, turn.md) : render(turn.md),
  turn.role === "assistant" && h("div", { class: "row" }, button("Copy", () => copy(turn.md), "tiny"), button("Save as draft", async () => {
    const now = new Date().toISOString();
    const heading = turn.md.match(/^#+\s+(.+)$/m)?.[1] || turn.md.split("\n")[0];
    await put("drafts", { id: uid(), title: heading.replace(/[*#[\]]/g, "").slice(0, 120), kind: "From chat", md: turn.md, created: now, updated: now });
    toast("Saved to drafts");
  }, "tiny")));

async function chatView([id], refresh) {
  const chat = (id && await get("chats", id)) || { id: uid(), title: "", created: new Date().toISOString(), web: "", system: "", messages: [], view: [] };
  const [reviews, cases] = await Promise.all([projects(), all("cases")]);
  const attached = [];
  const log = h("div", { class: "chatlog", "aria-live": "polite" }, chat.view.map(bubble));
  const text = h("textarea", { rows: 4, placeholder: "Ask a question or describe a task", "aria-label": "Message" });
  const chips = h("div", { class: "chips" });
  const drawChips = () => chips.replaceChildren(...attached.map((a, i) => h("span", { class: "chip" }, `${a.name} `, button("Remove", () => { attached.splice(i, 1); drawChips(); }, "tiny"))));
  const attach = (item) => { attached.push(item); drawChips(); };
  const file = h("input", { type: "file", accept: ".pdf,.txt,.md,.csv,.html,application/pdf,text/plain", multiple: true, onchange: async () => {
    for (const f of file.files) { try { attach({ name: f.name, text: (await readFile(f)).text }); } catch (error) { toast(error.message); } }
    file.value = "";
  } });
  const context = select([["", "Choose…"], ["brief", "This week’s brief"], ["tasks", "My task list"], ...reviews.map((r) => [`review:${r.id}`, `Review: ${r.title}`]), ...cases.map((c) => [`case:${c.id}`, `Investigation: ${c.title}`])], "", { onchange: async () => {
    if (!context.value) return;
    try { attach(await contextFor(context.value)); } catch (error) { toast(error.message); }
    context.value = "";
  } });
  const web = select(WEB, chat.web, { disabled: chat.messages.length > 0 });
  const send = h("button", { class: "btn primary", type: "submit" }, hasKey() ? "Send" : "Prepare for Claude");
  let controller = null;

  const submit = async (event) => {
    event.preventDefault();
    if (controller) { controller.abort(); return; }
    const message = text.value.trim();
    if (!message) { text.focus(); return; }
    const parts = attached.map((a) => ({ type: "text", text: `<attachment name="${a.name.replace(/"/g, "'")}">\n${a.text}\n</attachment>` }));
    if (!hasKey()) { await askInApp({ title: message.replace(/\s+/g, " ").slice(0, 90), kind: "From Claude", prompt: [house(), ...parts.map((p) => p.text), message, web.value === "trusted" && "Research this on the web. Prefer UN bodies, treaty organisations, governments and established research institutes, and link every source.", web.value === "open" && "Research this on the web and link every source."].filter(Boolean).join("\n\n"), back: "#/assistant/chat" }); return; }
    // The instructions and web setting are fixed when a chat starts, so later messages stay consistent.
    chat.system ||= `${house()}\n\nThis conversation began on ${day(new Date().toISOString())}.`;
    if (!chat.messages.length) chat.web = web.value;
    const mine = { role: "user", md: message, files: attached.map((a) => a.name) };
    const question = { role: "user", content: [...parts, { type: "text", text: message }] };
    controller = new AbortController();
    const status = h("p", { class: "status", role: "status" }, "Thinking…");
    const output = h("div", {});
    const pending = h("div", {}, bubble(mine), h("article", { class: "turn assistant" }, h("h2", { class: "who" }, "Claude"), status, output));
    log.append(pending);
    text.value = "";
    send.textContent = "Stop";
    web.disabled = true;
    starters?.remove();
    pending.scrollIntoView({ behavior: "smooth", block: "end" });
    let next = 0;
    try {
      const result = await ask({ system: chat.system, messages: [...chat.messages, question], web: chat.web || null, cache: true, signal: controller.signal, onStatus: (s) => { status.textContent = s; },
        onText: (t) => { if (Date.now() > next) { next = Date.now() + 200; output.replaceChildren(render(t)); } } });
      const reply = { role: "assistant", md: `${toMarkdown(result.content)}${result.stop === "max_tokens" ? "\n\n*Claude ran out of room. Ask it to continue.*" : ""}` };
      chat.messages.push(question, ...result.turns);
      chat.view.push(mine, reply);
      chat.title ||= message.replace(/\s+/g, " ").slice(0, 90);
      chat.updated = new Date().toISOString();
      await put("chats", chat);
      pending.replaceWith(bubble(mine), bubble(reply));
      attached.length = 0;
      drawChips();
      if (!id) history.replaceState(null, "", `#/assistant/chat/${chat.id}`);
    } catch (error) {
      pending.replaceWith(h("div", { class: "panel warn" }, h("p", {}, error.message)));
      text.value = message;
      if (!chat.messages.length) web.disabled = false;
    } finally { controller = null; send.textContent = "Send"; }
  };
  const starters = chat.view.length ? null : h("section", { class: "block" }, h("h2", {}, "Start from a task"), h("div", { class: "chips" }, Object.entries(TASKS).map(([label, prompt]) => h("button", { type: "button", class: "chip", onclick: async () => {
    text.value = prompt;
    if (label === "Plan my week") attach(await contextFor("tasks"));
    if (label === "Research a development") web.value = "trusted";
    text.focus();
    const gap = prompt.indexOf("[");
    if (gap >= 0) text.setSelectionRange(gap, prompt.indexOf("]") + 1);
  } }, label))));
  return [
    await waiting(),
    chat.view.length > 0 && h("div", { class: "row end" }, button("New chat", () => { if (location.hash === "#/assistant/chat") refresh(); else location.hash = "#/assistant/chat"; })),
    starters, log,
    h("form", { class: "composer", onsubmit: submit }, text, chips, h("div", { class: "row fields" }, field("Attach a file", file), field("Add from this site", context), field("Web research", web), send),
      h("p", { class: "hint" }, hasKey() ? "Messages and attachments go to Claude under your API key. Leave out confidential material unless your employer allows it." : "The next page gives you the full request to paste into the Claude app, then saves the answer here. Leave out confidential material unless your employer allows it.")),
  ];
}

// ---------- Asking in the Claude app ----------

/** Splits a pasted answer back into review forms. Tolerates bold, numbering and missing hash marks. */
export function readForms(text, count) {
  const forms = Array.from({ length: count }, () => ({}));
  let source = 0;
  let key = null;
  for (const line of text.split(/\r?\n/)) {
    const plain = line.replace(/^[\s#>*\d.-]+/, "").replace(/\*\*/g, "").trim();
    const next = line.match(/^[\s#*]*Source\s+(\d+)\b/i);
    if (next && plain.length < 200) { source = Number(next[1]) - 1; key = null; continue; }
    const hit = REVIEW_FIELDS.find(([, label]) => plain.toLowerCase().startsWith(label.toLowerCase()) && /^\s*(:|$)/.test(plain.slice(label.length)));
    if (hit) { key = hit[0]; if (forms[source]) forms[source][key] = plain.slice(hit[1].length).replace(/^\s*:\s*/, ""); continue; }
    if (key && forms[source]) forms[source][key] = `${forms[source][key]}\n${line}`;
  }
  return forms.map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)));
}

async function askView([id]) {
  const request = id && await get("kv", `ask:${id}`);
  if (!request) return [empty("This request is finished", "Its answer is in your drafts or review notes.", h("a", { class: "btn", href: "#/assistant/drafts" }, "Drafts"))];
  const answer = h("textarea", { rows: 12, placeholder: "Paste Claude’s answer here" });
  const done = async () => {
    const text = answer.value.trim();
    if (!text) { answer.focus(); toast("Paste the answer first"); return; }
    if (request.papers) {
      const forms = readForms(text, request.papers.length);
      if (!forms.some((f) => Object.keys(f).length)) { toast("The headings were not found. Copy Claude’s whole answer and try again."); return; }
      let filled = 0;
      for (const [i, pid] of request.papers.entries()) {
        const p = await get("papers", pid);
        if (!p || !Object.keys(forms[i]).length) continue;
        for (const [k, v] of Object.entries(forms[i])) if (!p.review[k]?.trim()) p.review[k] = v;
        await put("papers", p); filled += 1;
      }
      await del("kv", request.id);
      toast(`Review notes filled for ${plural(filled, "source")}`);
      location.hash = request.back || "#/literature/library";
      return;
    }
    const now = new Date().toISOString();
    const draft = await put("drafts", { id: uid(), title: request.title, kind: request.kind, md: text, created: now, updated: now });
    await del("kv", request.id);
    toast("Saved to drafts");
    location.hash = `#/assistant/draft/${draft.id}`;
  };
  return [
    h("div", { class: "narrow" }, h("h1", { class: "paper-title" }, request.title), h("p", { class: "meta" }, `${request.kind} · prepared ${day(request.created)}`),
      h("ol", { class: "handoff" },
        h("li", {}, h("h2", {}, "Copy the request"), h("p", {}, request.prompt.length > 60000 ? "This one is long, so a file works better. Attach it in Claude and write “Follow the instructions in this file”." : "It holds your instructions and your sources."), h("div", { class: "row" }, button("Copy request", () => copy(request.prompt, "Copied. Now open Claude and paste."), request.prompt.length > 60000 ? "" : "primary"), button("Save as a file", () => download(`${slug(request.title)}.txt`, request.prompt), request.prompt.length > 60000 ? "primary" : "quiet"))),
        h("li", {}, h("h2", {}, "Ask Claude"), h("p", {}, "Paste it into a new chat in the Claude app. It uses your normal Claude plan."), h("a", { class: "btn", href: "https://claude.ai/new", target: "_blank", rel: "noopener noreferrer" }, "Open Claude")),
        h("li", {}, h("h2", {}, "Bring the answer back"), h("p", {}, request.papers ? "Copy Claude’s whole answer. It is split into the review forms for you." : "Copy the answer and save it as a draft you can edit and export to Word."), field("Claude’s answer", answer), button(request.papers ? "Fill the review notes" : "Save as draft", done, "primary"))),
      h("details", { class: "fold" }, h("summary", {}, "Read the request"), h("p", { class: "pre" }, request.prompt.length > 20000 ? `${request.prompt.slice(0, 20000)}…` : request.prompt)),
      button("Discard this request", async () => { await del("kv", request.id); location.hash = request.back || "#/assistant/chat"; }, "quiet")),
  ];
}

async function waiting() {
  const open = (await all("kv")).filter((r) => r.id.startsWith("ask:")).sort((a, b) => b.created.localeCompare(a.created));
  return open.length > 0 && h("section", { class: "block shaded" }, h("h2", {}, "Waiting for an answer"), h("ul", { class: "list" }, open.map((r) => h("li", { class: "item" }, h("h3", {}, h("a", { href: `#/assistant/ask/${r.id.slice(4)}` }, r.title)), h("p", { class: "meta" }, `${r.kind} · ${day(r.created)}`)))));
}

async function historyView(_, refresh) {
  const chats = (await all("chats")).sort((a, b) => b.updated.localeCompare(a.updated));
  if (!chats.length) return [empty("No past chats", "Chats are saved in this browser as you go.", h("a", { class: "btn primary", href: "#/assistant/chat" }, "Start a chat"))];
  return [h("ul", { class: "list" }, chats.map((c) => h("li", { class: "item" }, h("div", { class: "row between top" }, h("h3", {}, h("a", { href: `#/assistant/chat/${c.id}` }, c.title)), button("Delete", () => confirmBox("Delete this chat?", c.title, "Delete", async () => { await del("chats", c.id); refresh(); }), "tiny")), h("p", { class: "meta" }, `${day(c.updated)} · ${plural(c.view.length / 2, "question")}`))))];
}

async function draftsView([id], refresh) {
  if (id) {
    const draft = await get("drafts", id);
    if (!draft) return [empty("Draft not found", "It may have been deleted.", h("a", { class: "btn", href: "#/assistant/drafts" }, "All drafts"))];
    const state = h("span", { class: "hint", role: "status" });
    const save = debounce(async () => { draft.updated = new Date().toISOString(); await put("drafts", draft); state.textContent = "Saved"; });
    const page = h("div", { class: "panel" }, render(draft.md));
    const editor = h("textarea", { class: "editor", rows: 24, value: draft.md, "aria-label": "Draft text", oninput: () => { draft.md = editor.value; state.textContent = ""; save(); } });
    editor.hidden = true;
    const toggle = button("Edit", () => { editor.hidden = !editor.hidden; page.hidden = !page.hidden; toggle.textContent = editor.hidden ? "Edit" : "Done"; if (editor.hidden) page.replaceChildren(render(draft.md)); }, "primary");
    return [h("p", {}, h("a", { href: "#/assistant/drafts" }, "All drafts")), h("input", { class: "title-input", type: "text", value: draft.title, "aria-label": "Title", oninput: (e) => { draft.title = e.target.value; save(); } }),
      h("div", { class: "row between" }, h("p", { class: "meta" }, `${draft.kind} · ${day(draft.updated)} `, state), h("div", { class: "row" }, toggle, draftActions(() => draft), button("Delete", () => confirmBox("Delete this draft?", draft.title, "Delete", async () => { await del("drafts", id); location.hash = "#/assistant/drafts"; }), "quiet"))), editor, page];
  }
  const drafts = (await all("drafts")).sort((a, b) => b.updated.localeCompare(a.updated));
  const blank = button("New draft", async () => { const now = new Date().toISOString(); const d = await put("drafts", { id: uid(), title: "Untitled", kind: "Note", md: "", created: now, updated: now }); location.hash = `#/assistant/draft/${d.id}`; });
  if (!drafts.length) return [empty("No drafts yet", "Reviews, assessments and newsletters you write with Claude are saved here.", blank)];
  return [h("div", { class: "row end" }, blank), h("ul", { class: "list" }, drafts.map((d) => h("li", { class: "item" }, h("h3", {}, h("a", { href: `#/assistant/draft/${d.id}` }, d.title)), h("p", { class: "meta" }, `${d.kind} · ${day(d.updated)}`))))];
}

export async function view([tab = "chat", ...rest], refresh) {
  const pages = { chat: chatView, ask: askView, history: historyView, drafts: draftsView, draft: draftsView };
  return { title: "Assistant", tab: tab === "draft" ? "drafts" : tab === "ask" ? "chat" : tab, plain: ["draft", "ask"].includes(tab), body: await (pages[tab] || chatView)(rest, refresh) };
}

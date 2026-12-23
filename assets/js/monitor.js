import { all, put, del, get } from "./db.js";
import { h, ext, field, select, button, busy, toast, download, empty, plural, day, range, today, debounce, uid, modal, slug, safeUrl, copy } from "./util.js";
import { load } from "./data.js";
import { savePaper } from "./library.js";
import { house } from "./ai.js";
import { run } from "./runner.js";
import { wordFile } from "./markdown.js";
import { AREAS, areaOf, picture } from "./art.js";
import { horizonView } from "./horizon.js";

export const tabs = [["brief", "Weekly brief"], ["updates", "All updates"], ["horizon", "Horizon scanning"], ["events", "Events"], ["sources", "Sources"]];
export const GROUPS = { un: "United Nations and treaty bodies", institute: "Research and policy institutes", law: "Law and humanitarian affairs", papers: "New research papers", news: "Defence and technology news" };

export async function topicNames() { return new Map((await load("topics.json")).map((t) => [t.id, t.label])); }

const pickLabel = (on) => (on ? "In newsletter" : "Add to newsletter");

function story(item, names, picks, image) {
  const saveBtn = button("Save source", async () => {
    await savePaper({ title: item.title, authors: [{ family: item.name }], year: Number(item.date.slice(0, 4)), publisher: item.name, url: item.link, abstract: item.summary, type: item.group === "papers" ? "article" : "report" }, { lens: item.group === "law" ? "legal" : item.group === "papers" ? "technical" : "policy" });
    saveBtn.textContent = "Saved"; toast("Saved to your library");
  }, "tiny");
  const pick = picks && button(pickLabel(picks.has(item.id)), () => { if (picks.has(item.id)) picks.delete(item.id); else picks.add(item.id); pick.textContent = pickLabel(picks.has(item.id)); pick.setAttribute("aria-pressed", picks.has(item.id)); picks.save(); }, "tiny", { "aria-pressed": String(picks.has(item.id)) });
  return h("li", { class: image ? "item pictured" : "item" }, image && picture(image, { sizes: "(max-width: 860px) 100vw, 260px" }), h("div", {}, h("p", { class: "meta" }, `${item.name} · ${day(item.date, { day: "numeric", month: "short" })}`),
    h("h3", {}, ext(item.link, item.title)),
    item.summary && h("p", {}, item.summary),
    h("div", { class: "row small" }, item.topics.slice(0, 3).map((t) => h("span", { class: "tag" }, names.get(t) || t)), saveBtn, pick)));
}

export async function upcoming(days = 400) {
  const [listed, own] = await Promise.all([load("events.json"), all("events")]);
  const limit = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
  return [...listed, ...own.map((e) => ({ ...e, own: true }))].filter((e) => (e.end || e.start) >= today() && e.start <= limit).sort((a, b) => a.start.localeCompare(b.start));
}

async function picksFor(week) {
  const id = `picks-${week}`;
  const set = new Set((await get("kv", id))?.items || []);
  set.save = () => put("kv", { id, items: [...set] });
  return set;
}

// ---------- Weekly brief ----------

async function briefView([week]) {
  const index = await load("briefs/index.json");
  if (!index.length) return [empty("The first brief is on its way", "The monitor collects updates three times a day.")];
  const id = index.some((b) => b.id === week) ? week : index[0].id;
  const [brief, names, events] = await Promise.all([load(`briefs/${id}.json`), topicNames(), upcoming(75)]);
  const picks = await picksFor(id);
  const shown = new Set();
  const note = h("textarea", { rows: 3, placeholder: "Optional opening note, in your own words", value: (await get("kv", `note-${id}`))?.text || "", oninput: debounce(() => put("kv", { id: `note-${id}`, text: note.value })) });
  const panel = h("div", {});
  const everything = [...brief.leading, ...Object.values(brief.sections).flat()];
  const title = `AI, Peace and Security Monitor: ${range(brief.start, brief.end)}`;
  const newsletter = () => {
    const chosen = picks.size ? everything.filter((i) => picks.has(i.id)) : [...brief.leading, ...Object.values(brief.sections).flatMap((s) => s.slice(0, 3))];
    const line = (i) => `- [${i.title.replace(/[[\]]/g, "")}](${i.link}), ${i.name}, ${day(i.date, { day: "numeric", month: "long" })}.${i.summary ? ` ${i.summary}` : ""}`;
    const lead = brief.leading.filter((i) => chosen.includes(i));
    return [note.value.trim(), lead.length && `## Leading stories\n\n${lead.map(line).join("\n")}`,
      ...Object.entries(GROUPS).map(([g, label]) => { const list = brief.sections[g].filter((i) => chosen.includes(i)); return list.length && `## ${label}\n\n${list.map(line).join("\n")}`; }),
      events.length && `## Upcoming events\n\n${events.map((e) => `- ${range(e.start, e.end)}: ${e.link ? `[${e.title}](${e.link})` : e.title}${e.place ? `, ${e.place}` : ""}${e.check ? " (dates to be confirmed)" : ""}`).join("\n")}`].filter(Boolean).join("\n\n");
  };
  const task = () => `Write this week's newsletter from the items below for colleagues who work on armament and disarmament. Structure: a short opening paragraph on what mattered this week; "Leading stories" with two or three sentences each on what happened and why it matters for arms control, disarmament or the governance of AI; short grouped updates; "Upcoming events"; and "To watch". Keep every link. Use only the facts given in the items: many are headlines with a short summary, so do not add detail that is not there. Keep any opening note in the researcher's voice.\n\n<items week="${range(brief.start, brief.end)}">\n${newsletter()}\n</items>`;
  const write = button("Draft newsletter with Claude", null, "primary");
  write.onclick = busy(write, () => run(panel, { title, kind: "Newsletter", system: house(), messages: [{ role: "user", content: task() }], prompt: `${house()}\n\n${task()}` }));
  const top = Object.entries(brief.topics).sort((a, b) => b[1] - a[1]).slice(0, 6);
  return [
    h("div", { class: "row between" }, h("div", {}, h("h1", { class: "brief-title" }, range(brief.start, brief.end)), h("p", { class: "meta" }, `${plural(brief.total, "update")} from ${plural(brief.sources, "source")} · updated ${day(brief.updated, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}`)),
      field("Week", select(index.map((b) => [b.id, range(b.start, b.end)]), id, { onchange: (e) => { location.hash = `#/monitor/brief/${e.target.value}`; } }))),
    h("p", { class: "topics" }, top.map(([t, n]) => h("a", { class: "tag", href: `#/monitor/updates/${t}` }, `${names.get(t)} ${n}`))),
    h("div", { class: "cols" },
      h("div", {}, h("section", { class: "block" }, h("h2", {}, "Leading stories"), brief.leading.length ? h("ol", { class: "list lead-list" }, brief.leading.map((i) => { const { image } = areaOf(i); const first = !shown.has(image); shown.add(image); return story(i, names, picks, first && image); })) : h("p", {}, "No leading stories this week.")),
        Object.entries(GROUPS).filter(([g]) => brief.sections[g].length).map(([g, label]) => {
          const list = brief.sections[g];
          const rest = list.slice(5);
          return h("section", { class: "block" }, h("h2", {}, label), h("ul", { class: "list" }, list.slice(0, 5).map((i) => story(i, names, picks))), rest.length > 0 && h("details", { class: "fold" }, h("summary", {}, `${rest.length} more`), h("ul", { class: "list" }, rest.map((i) => story(i, names, picks)))));
        })),
      h("aside", {},
        h("section", { class: "block" }, h("h2", {}, "Upcoming events"), eventList(events), h("p", {}, h("a", { href: "#/monitor/events" }, "All events"))),
        h("section", { class: "block shaded" }, h("h2", {}, "Newsletter"), h("p", { class: "hint" }, "Uses the items you add. If you add none, it uses the leading stories and the top items in each section."), field("Opening note", note),
          h("div", { class: "row" }, write, button("Copy", () => copy(newsletter(), "Newsletter copied")), button("Word", () => download(`${slug(title)}.doc`, wordFile(title, newsletter()))))))),
    panel,
  ];
}

// ---------- All updates ----------

const PAGE = 40;
async function updatesView([topic = ""]) {
  const [data, names] = await Promise.all([load("monitor.json"), topicNames()]);
  const [same] = Object.entries(AREAS).find(([, a]) => a.topics.length === 1 && a.topics[0] === topic) || []; // an area that is this topic
  const state = { topic: same || (names.has(topic) || AREAS[topic] ? topic : ""), group: "", text: "", shown: PAGE };
  const list = h("div", {});
  const draw = () => {
    const found = data.items.filter((i) => (!state.topic || i.topics.some((t) => (AREAS[state.topic]?.topics || [state.topic]).includes(t))) && (!state.group || i.group === state.group) && (!state.text || `${i.title} ${i.summary} ${i.name}`.toLowerCase().includes(state.text)));
    list.replaceChildren(h("p", { class: "hint", role: "status" }, `${plural(found.length, "update")} from the last 100 days.`), found.length ? h("ul", { class: "list" }, found.slice(0, state.shown).map((i) => story(i, names))) : empty("No updates match", "Change the topic, type or search."),
      found.length > state.shown ? button("Show more", () => { state.shown += PAGE; draw(); }) : "");
  };
  const set = (key) => (e) => { state[key] = key === "text" ? e.target.value.toLowerCase().trim() : e.target.value; state.shown = PAGE; draw(); };
  draw();
  const option = ([value, label]) => h("option", { value }, label);
  const topics = h("select", { onchange: set("topic") }, option(["", "All topics"]), h("optgroup", { label: "Areas" }, Object.entries(AREAS).map(([k, a]) => option([k, a.label]))), h("optgroup", { label: "Topics" }, [...names].filter(([, label]) => !Object.values(AREAS).some((a) => a.label === label)).map(option)));
  topics.value = state.topic;
  return [h("div", { class: "row fields" }, field("Topic", topics), field("Type", select([["", "All types"], ...Object.entries(GROUPS)], "", { onchange: set("group") })), field("Search", h("input", { type: "search", oninput: debounce(set("text"), 150) }))), list];
}

// ---------- Events ----------

function ics(e) {
  const flat = (d) => d.replace(/-/g, "");
  const after = new Date(`${e.end || e.start}T12:00:00Z`);
  after.setUTCDate(after.getUTCDate() + 1); // all-day events end on the following day
  const esc = (s) => String(s || "").replace(/([\\;,])/g, "\\$1").replace(/\n/g, "\\n");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AI Peace and Security Monitor//EN", "BEGIN:VEVENT", `UID:${e.id}@aps-monitor`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`, `DTSTART;VALUE=DATE:${flat(e.start)}`, `DTEND;VALUE=DATE:${flat(after.toISOString().slice(0, 10))}`, `SUMMARY:${esc(e.title)}`, `LOCATION:${esc(e.place)}`, e.link && `URL:${e.link}`, "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
}

export const eventList = (events, actions) => (events.length ? h("ul", { class: "events" }, events.map((e) => h("li", {}, h("p", { class: "when" }, range(e.start, e.end)), h("p", {}, ext(e.link, e.title)), h("p", { class: "meta" }, [e.place, e.check && "Dates to be confirmed"].filter(Boolean).join(" · ")), actions?.(e)))) : h("p", {}, "No events in this period."));

async function eventsView(_, refresh) {
  const [events, { calendars }] = await Promise.all([upcoming(), load("catalogue.json")]);
  const addEvent = () => {
    const f = { title: h("input", { type: "text" }), start: h("input", { type: "date" }), end: h("input", { type: "date" }), place: h("input", { type: "text" }), link: h("input", { type: "url", placeholder: "https://" }) };
    modal("Add an event", [field("Event", f.title), h("div", { class: "row fields" }, field("Starts", f.start), field("Ends", f.end)), field("Place", f.place), field("Link", f.link)], [{ label: "Add event", cls: "primary", run: async (close) => {
      if (!f.title.value.trim() || !f.start.value) { toast("Add a name and a start date"); return; }
      if (f.end.value && f.end.value < f.start.value) { toast("The end date is before the start date"); return; }
      await put("events", { id: uid(), title: f.title.value.trim(), start: f.start.value, end: f.end.value || f.start.value, place: f.place.value.trim(), link: safeUrl(f.link.value.trim()) });
      close(); refresh();
    } }]);
  };
  return [h("div", { class: "row end" }, button("Add an event", addEvent, "primary")), h("div", { class: "cols" },
    h("section", {}, eventList(events, (e) => h("div", { class: "row" }, button("Add to calendar", () => download(`${slug(e.title)}.ics`, ics(e), "text/calendar;charset=utf-8"), "tiny"), e.own && button("Delete", async () => { await del("events", e.id); refresh(); }, "tiny")))),
    h("aside", {}, h("section", { class: "block shaded" }, h("h2", {}, "Official calendars"), h("p", { class: "hint" }, "This list is kept by hand and is not complete. Check dates here before you book travel."), h("ul", {}, calendars.map((c) => h("li", {}, ext(c.url, c.name)))))))];
}

// ---------- Sources ----------

async function sourcesView() {
  const [status, { direct }] = await Promise.all([load("source-status.json"), load("catalogue.json")]);
  const down = status.feeds.filter((f) => !f.ok);
  return [h("p", { class: "lead" }, `Read automatically three times a day. Last run ${day(status.checked, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.`),
    down.length > 0 && h("p", { class: "note-warn" }, `Not read on the last run: ${down.map((f) => f.name).join(", ")}.`),
    h("div", { class: "toolgrid" }, Object.entries(GROUPS).map(([g, label]) => h("section", { class: "block" }, h("h2", {}, label), h("ul", {}, status.feeds.filter((f) => f.group === g).map((f) => h("li", {}, ext(f.home, f.name))))))),
    h("section", { class: "block shaded" }, h("h2", {}, "Check these yourself"), h("p", {}, "These sites do not offer a feed this monitor can read, so their updates are not included."), h("div", { class: "chips" }, direct.map((d) => ext(d.url, d.name, "chip"))))];
}

export async function view([tab = "brief", ...rest], refresh) {
  const signals = async (path) => { const names = await topicNames(); return horizonView(path, (i) => story(i, names)); };
  const pages = { brief: briefView, updates: updatesView, horizon: signals, events: eventsView, sources: sourcesView };
  const area = tab === "updates" && (AREAS[rest[0]] || Object.values(AREAS).find((a) => a.topics.includes(rest[0])));
  return { title: tab === "horizon" ? "Horizon scanning" : "Monitor", tab, image: tab === "horizon" ? "horizon" : area && area.image, line: tab === "horizon" && "Emerging technology and what it could mean for peace and security.", plain: tab === "horizon" && rest.length > 0, body: await (pages[tab] || briefView)(rest, refresh) };
}

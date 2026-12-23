import { all, put, del, prefs } from "./db.js";
import { h, ext, field, button, uid, day, today, plural, asDate } from "./util.js";
import { load } from "./data.js";
import { eventList, upcoming } from "./monitor.js";
import { globe } from "./globe.js";
import { AREAS, areaOf, picture } from "./art.js";
import { NAME } from "./about.js";
import { scan, signalCount } from "./horizon.js";

export const tabs = [];

async function tasks(refresh) {
  const list = (await all("tasks")).sort((a, b) => Number(a.done) - Number(b.done) || (a.due || "9999").localeCompare(b.due || "9999") || a.created.localeCompare(b.created));
  const text = h("input", { type: "text", placeholder: "Add a task" });
  const due = h("input", { type: "date" });
  const form = h("form", { class: "row fields", onsubmit: async (event) => { event.preventDefault(); if (!text.value.trim()) return; await put("tasks", { id: uid(), text: text.value.trim(), due: due.value, done: false, created: new Date().toISOString() }); refresh(); } }, field("Task", text), field("Due", due), h("button", { class: "btn", type: "submit" }, "Add"));
  const late = (t) => !t.done && t.due && t.due < today();
  return h("section", { class: "block" }, h("h2", {}, "Tasks"), list.length > 0 && h("ul", { class: "tasks" }, list.map((t) => h("li", { class: t.done ? "finished" : "" },
    h("label", { class: "check" }, h("input", { type: "checkbox", checked: t.done, onchange: async (e) => { t.done = e.target.checked; await put("tasks", t); refresh(); } }), h("span", {}, t.text, t.due && h("span", { class: late(t) ? "meta late" : "meta" }, late(t) ? `Overdue, was due ${day(t.due)}` : `Due ${day(t.due)}`))),
    button("Delete", async () => { await del("tasks", t.id); refresh(); }, "tiny")))), form);
}

export function leading(items) {
  const used = new Set();
  return h("ol", { class: "stories" }, items.map((i) => {
    const { image } = areaOf(i);
    const show = !used.has(image);
    used.add(image);
    return h("li", { class: show ? "story pictured" : "story" }, show && picture(image, { sizes: "(max-width: 860px) 100vw, 260px" }), h("div", {}, h("p", { class: "meta" }, `${i.name} · ${day(i.date, { day: "numeric", month: "short" })}`), h("h3", {}, ext(i.link, i.title)), i.summary && h("p", {}, i.summary)));
  }));
}

export async function view(_, refresh) {
  const { name } = prefs();
  const hour = new Date().getHours();
  const hello = name ? `Good ${hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, ${name}` : "Your desk today";
  const [papers, cases, drafts, events, monitor, signals] = await Promise.all([all("papers"), all("cases"), all("drafts"), upcoming().catch(() => []), load("monitor.json").catch(() => null), scan().then(({ list }) => signalCount(list)).catch(() => 0)]);
  const unread = papers.filter((p) => p.status === "unread").length;
  const recent = (monitor?.items || []).filter((i) => Date.now() - asDate(i.date) < 30 * 864e5);
  let news;
  try {
    const index = await load("briefs/index.json");
    const brief = await load(`briefs/${index[0].id}.json`);
    news = h("section", {}, h("div", { class: "row between" }, h("h2", {}, "This week’s leading stories"), h("a", { href: "#/monitor/brief" }, "Read the full brief")), leading(brief.leading.slice(0, 5)));
  } catch (error) { news = h("section", {}, h("h2", {}, "This week’s leading stories"), h("p", { class: "note-warn" }, error.message)); }
  const last = prefs().backup;
  const stale = papers.length + cases.length + drafts.length > 4 && (!last || Date.now() - asDate(last) > 14 * 864e5);
  return { title: "Today", tab: "", plain: true, wide: true, body: [
    h("section", { class: "hero" }, h("div", { class: "hero-in" },
      h("div", { class: "hero-text" }, h("h1", {}, "AI, Peace & Security Monitor"), h("p", { class: "lead" }, "Research, open source intelligence and a weekly brief on armament, disarmament and the governance of artificial intelligence."),
        h("div", { class: "row" }, h("a", { class: "btn light", href: "#/monitor/brief" }, "Read this week’s brief"), h("a", { class: "btn ghost", href: "#/literature/search" }, "Search papers")),
        h("a", { class: "byline", href: "#/about" }, h("img", { src: "assets/img/portrait-small.webp", alt: "", width: 240, height: 240 }), h("span", {}, h("strong", {}, NAME), "International Law and Global Affairs Specialist"))),
      globe(events.slice(0, 10)))),
    h("nav", { class: "tiles", "aria-label": "Topics" }, [
      ...["ai", "law", "space", "forces", "peace"].map((id) => [`updates/${id}`, AREAS[id], recent.filter((i) => i.topics.some((t) => AREAS[id].topics.includes(t))).length, "update"]),
      ["horizon", { image: "horizon", label: "Horizon scanning" }, signals, "signal"],
    ].map(([to, { image, label }, n, what]) => h("a", { href: `#/monitor/${to}` }, picture(image, { sizes: "(max-width: 860px) 50vw, 34vw" }), h("span", {}, h("strong", {}, label), n > 0 && `${plural(n, what)} this month`)))),
    h("div", { class: "wrap" },
      h("div", { class: "cols" }, h("div", {}, news),
        h("aside", {}, h("section", { class: "block" }, h("h2", {}, hello), h("p", { class: "meta" }, day(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })),
          h("ul", { class: "links" }, [["#/literature/add", "Add papers", "PDFs, DOIs, Zotero, Mendeley, EndNote"], ["#/literature/library", "Your library", unread ? `${plural(unread, "source")} to read` : papers.length ? plural(papers.length, "source") : "Your saved papers and notes"], ["#/osint/cases", "Investigations", cases.length ? `${cases.length} open` : "Log, grade and test evidence"], ["#/assistant/chat", "Assistant", drafts.length ? `${plural(drafts.length, "draft")} saved` : "Draft, summarise and plan"]].map(([href, label, sub]) => h("li", {}, h("a", { href }, h("strong", {}, label), h("span", {}, sub))))),
          stale && h("p", { class: "note-warn" }, last ? `Your last backup was on ${day(last)}. ` : "You have not backed up your work yet. ", h("a", { href: "#/settings" }, "Back up in Settings"), ".")),
        await tasks(refresh), h("section", { class: "block" }, h("h2", {}, "Next events"), eventList(events.slice(0, 4)), h("p", {}, h("a", { href: "#/monitor/events" }, "All events")))))),
  ] };
}

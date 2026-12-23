// Horizon scanning: technologies that may affect peace and security, the latest signals on each, and your own assessment.
import { get, put } from "./db.js";
import { h, ext, field, select, button, busy, debounce, download, empty, plural, day, slug, copy, asDate } from "./util.js";
import { load } from "./data.js";
import { house } from "./ai.js";
import { run } from "./runner.js";
import { wordFile } from "./markdown.js";

const TIMES = [["", "Not placed yet"], ["now", "Already here"], ["5", "Within 5 years"], ["10", "5 to 10 years"], ["later", "Beyond 10 years"]];
const EFFECTS = [["", "Not set"], ["good", "Mostly stabilising"], ["mixed", "Mixed"], ["bad", "Mostly destabilising"]];
const SURE = [["", "Not set"], ["low", "Low"], ["some", "Moderate"], ["high", "High"]];
const word = (list, value) => list.find(([v]) => v === value)?.[1];
const recent = (items) => items.filter((i) => Date.now() - asDate(i.date) < 30 * 864e5);

/** Same matching as the collector: capitals must match exactly, other keywords in any case. */
function matcher({ topics, keywords }) {
  const group = (list, flags) => list.length && new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}_])`, flags);
  const tests = [group(keywords.filter((k) => k === k.toUpperCase()), "u"), group(keywords.filter((k) => k !== k.toUpperCase()), "iu")].filter(Boolean);
  return (item) => item.topics.some((t) => topics.includes(t)) || tests.some((t) => t.test(`${item.title} ${item.summary}`));
}

export async function scan() {
  const [{ technologies, checked }, { items }] = await Promise.all([load("horizon.json"), load("monitor.json")]);
  const list = await Promise.all(technologies.map(async (t) => ({ ...t, signals: items.filter(matcher(t)), mine: (await get("kv", `horizon-${t.id}`)) || { id: `horizon-${t.id}` } })));
  return { list, checked };
}

export const signalCount = (list) => new Set(list.flatMap((t) => recent(t.signals)).map((i) => i.id)).size;

const line = (i) => `- [${i.title.replace(/[[\]]/g, "")}](${i.link}), ${i.name}, ${day(i.date)}.${i.summary ? ` ${i.summary}` : ""}`;
function brief(t, limit) {
  const { mine } = t;
  const view = [mine.time && `Time horizon: ${word(TIMES, mine.time)}`, mine.effect && `Likely effect: ${word(EFFECTS, mine.effect)}`, mine.sure && `Confidence: ${word(SURE, mine.sure)}`, mine.notes && `Notes: ${mine.notes}`].filter(Boolean);
  return [`## ${t.label}`, `### Why it matters\n\n${t.matters.map((m) => `- ${m}`).join("\n")}`,
    `### Rules and forums\n\n${t.rules.map((r) => `- ${r.force}. ${r.text}${r.url ? ` [${r.name}](${r.url})` : ""}`).join("\n")}`,
    view.length && `### My assessment\n\n${view.map((v) => `- ${v}`).join("\n")}`,
    t.signals.length && `### Recent signals\n\n${t.signals.slice(0, limit).map(line).join("\n")}`].filter(Boolean).join("\n\n");
}

function writer(title, list, limit) {
  const panel = h("div", {});
  const text = () => list.map((t) => brief(t, limit)).join("\n\n");
  const task = () => `Write a horizon scan for readers who work on international peace and security, using only the material below. For each technology with recent signals or an assessment, cover: what is changing; how it could affect peace and security, including possible benefits; which rules already apply and where the gaps are; and what to watch next. Then compare the technologies and say which need attention first and why. Keep every link. Keep apart what the signals show, what the researcher assesses and what you infer. Many signals are headlines with a short summary, so do not add detail that is not there. State how confident each judgement is.\n\n<material>\n${text()}\n</material>`;
  const write = button("Draft with Claude", null, "primary");
  write.onclick = busy(write, () => run(panel, { title, kind: "Horizon scan", system: house(), messages: [{ role: "user", content: task() }], prompt: `${house()}\n\n${task()}` }));
  return [h("div", { class: "row" }, write, button("Copy", () => copy(text(), "Copied")), button("Word", () => download(`${slug(title)}.doc`, wordFile(title, text())))), panel];
}

const signalList = (items, story) => h("ul", { class: "list" }, items.map(story));

function overview(list, story) {
  const card = (t) => {
    const n = recent(t.signals).length;
    const view = [t.mine.effect && word(EFFECTS, t.mine.effect), t.mine.sure && `${word(SURE, t.mine.sure).toLowerCase()} confidence`].filter(Boolean).join(", ");
    return h("a", { class: "tech", href: `#/monitor/horizon/${t.id}` }, h("h3", {}, t.label), h("p", {}, t.line), view && h("p", { class: "view" }, view), h("p", { class: "count" }, n ? `${plural(n, "signal")} this month` : "No signals this month"));
  };
  const placed = list.some((t) => t.mine.time);
  const newest = [...new Map(list.flatMap((t) => t.signals).map((i) => [i.id, i])).values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  return [h("p", { class: "lead" }, "Technologies that could affect international peace and security. Open one to see the law, the latest signals and to add your own assessment."),
    placed ? [...TIMES.slice(1), TIMES[0]].map(([value, label]) => { const here = list.filter((t) => (t.mine.time || "") === value); return here.length > 0 && h("section", { class: "stage" }, h("h2", {}, label), h("div", { class: "techs" }, here.map(card))); }) : h("div", { class: "techs" }, list.map(card)),
    h("div", { class: "cols after" }, h("section", {}, h("h2", {}, "Latest signals"), newest.length ? signalList(newest, story) : empty("No signals yet", "The monitor looks for new ones three times a day.")),
      h("aside", {}, h("section", { class: "block" }, h("h2", {}, "Write it up"), h("p", { class: "hint" }, "Brings together the notes, your assessments and the newest signals on every technology."), writer("Horizon scan", list, 5))))];
}

function detail(t, checked, story) {
  const { mine } = t;
  const save = (key) => (e) => { mine[key] = e.target.value; put("kv", mine); };
  const later = debounce(() => put("kv", mine));
  const more = t.signals.slice(8);
  return [h("p", {}, h("a", { href: "#/monitor/horizon" }, "All technologies")), h("h1", {}, t.label), h("p", { class: "lead" }, t.line),
    h("div", { class: "cols after" }, h("div", {},
      h("section", { class: "block" }, h("h2", {}, "Why it matters"), h("ul", {}, t.matters.map((m) => h("li", {}, m)))),
      h("section", { class: "block" }, h("h2", {}, "Rules and forums"), h("ul", { class: "rules" }, t.rules.map((r) => h("li", {}, h("strong", {}, r.force), h("span", {}, r.text, r.url && [" ", ext(r.url, r.name)]))))),
      h("section", { class: "block" }, h("h2", {}, "What to watch"), h("ul", {}, t.watch.map((w) => h("li", {}, w))), h("p", { class: "hint" }, `Background notes last checked on ${day(checked)}. Confirm them before you cite them.`)),
      h("section", { class: "block" }, h("h2", {}, "Latest signals"), t.signals.length ? signalList(t.signals.slice(0, 8), story) : empty("No signals in the last 100 days", "The monitor looks for new ones three times a day."),
        more.length > 0 && h("details", { class: "fold" }, h("summary", {}, `${more.length} more`), signalList(more, story)))),
    h("aside", {},
      h("section", { class: "block" }, h("h2", {}, "Your assessment"), h("p", { class: "hint" }, "Saved in this browser only."),
        field("Time horizon", select(TIMES, mine.time || "", { onchange: save("time") })), field("Likely effect on peace and security", select(EFFECTS, mine.effect || "", { onchange: save("effect") })), field("Confidence", select(SURE, mine.sure || "", { onchange: save("sure") })),
        field("Notes", h("textarea", { rows: 5, value: mine.notes || "", oninput: (e) => { mine.notes = e.target.value; later(); } }))),
      h("section", { class: "block" }, h("h2", {}, "Write it up"), writer(`Horizon note: ${t.label}`, [t], 15))))];
}

export async function horizonView([id], story) {
  const { list, checked } = await scan();
  const one = list.find((t) => t.id === id);
  return one ? detail(one, checked, story) : overview(list, story);
}

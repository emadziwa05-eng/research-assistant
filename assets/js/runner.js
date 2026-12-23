// Shows a Claude request as it runs, then saves the result as a draft.
import { ask, toMarkdown, hasKey, askInApp } from "./ai.js";
import { put } from "./db.js";
import { h, uid, button, copy, download, slug, plural } from "./util.js";
import { render, wordFile } from "./markdown.js";

/** `current` returns the text as it stands when a button is pressed: { title, md }. */
export const draftActions = (current) => [
  button("Copy", () => copy(current().md), "quiet"),
  button("Word", () => { const d = current(); download(`${slug(d.title)}.doc`, wordFile(d.title, d.md)); }, "quiet"),
  button("Markdown", () => { const d = current(); download(`${slug(d.title)}.md`, `# ${d.title}\n\n${d.md}`, "text/markdown;charset=utf-8"); }, "quiet"),
];

export async function run(panel, { title, kind, system, messages, prompt, sources = [], web = null, effort = "medium" }) {
  if (!hasKey()) return askInApp({ title, kind, prompt, back: location.hash });
  const controller = new AbortController();
  const status = h("p", { class: "status", role: "status" }, "Sending to Claude…");
  const output = h("div", {});
  panel.replaceChildren(h("div", { class: "panel" }, h("div", { class: "row between" }, status, button("Stop", () => controller.abort(), "quiet")), output));
  panel.scrollIntoView({ behavior: "smooth", block: "start" });
  let next = 0;
  try {
    const result = await ask({
      system, messages, web, effort, signal: controller.signal, onStatus: (s) => { status.textContent = s; },
      onText: (text) => { if (Date.now() > next) { next = Date.now() + 200; output.replaceChildren(render(text)); } },
    });
    const now = new Date().toISOString();
    const draft = await put("drafts", { id: uid(), title, kind, md: toMarkdown(result.content, sources), created: now, updated: now });
    const cut = result.stop === "max_tokens";
    panel.replaceChildren(h("div", { class: "panel" },
      h("div", { class: "row between" }, h("p", { class: "status" }, cut ? "Claude ran out of room, so the end is missing. Saved to drafts." : "Saved to drafts."), h("div", { class: "row" }, draftActions(() => draft), h("a", { class: "btn", href: `#/assistant/draft/${draft.id}` }, "Edit"))),
      render(draft.md),
      h("p", { class: "hint" }, `Check every claim and citation before you rely on it. ${plural(result.usage.input + result.usage.output, "token")} used.`)));
    return draft;
  } catch (error) {
    panel.replaceChildren(h("div", { class: "panel warn" }, h("p", {}, error.message)));
    return null;
  }
}

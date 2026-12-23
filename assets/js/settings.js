import { prefs, setPrefs, claudeKey, setClaudeKey, keyRemembered, exportAll, importAll, wipe } from "./db.js";
import { h, field, select, button, busy, toast, download, confirmBox, today, day, debounce, plural } from "./util.js";
import { loadModels } from "./ai.js";
import { STYLES } from "./cite.js";

export const tabs = [];


function claudeSection(refresh) {
  const p = prefs();
  const key = h("input", { type: "password", autocomplete: "off", placeholder: claudeKey() ? "Key saved. Paste a new one to replace it." : "sk-ant-…" });
  const remember = h("input", { type: "checkbox", checked: claudeKey() ? keyRemembered() : true });
  const save = button("Save and check key", null, "primary");
  save.onclick = busy(save, async () => {
    const value = key.value.trim() || claudeKey();
    if (!value) { key.focus(); toast("Paste your key first"); return; }
    const before = [claudeKey(), keyRemembered()];
    setClaudeKey(value, remember.checked);
    try { await loadModels(); } catch (error) { setClaudeKey(...before); throw error; }
    toast("Claude is connected");
    refresh();
  }, "Checking…");
  return h("section", { class: "block" }, h("h2", {}, "Claude API key (optional)"),
    h("p", {}, "You do not need this. Every Claude button already works through your Claude app: it prepares the request, you paste it into a chat, then paste the answer back. If you ever get an API key from the Claude Console, which is billed separately from a Claude plan, add it here and answers will appear on the page instead."),
    field("API key", key, "Kept in this browser and sent only to Anthropic. Set a monthly spending limit in the Console."),
    h("label", { class: "check" }, remember, "Remember on this device. Leave unticked on a shared computer."),
    h("div", { class: "row" }, save, claudeKey() && button("Remove key", () => { setClaudeKey(""); setPrefs({ model: null, models: null }); toast("Key removed"); refresh(); }, "quiet")),
    claudeKey() && p.models && field("Model", select(p.models.map((m) => [m.id, m.name]), p.model?.id, { onchange: (e) => { setPrefs({ model: p.models.find((m) => m.id === e.target.value) }); toast("Model changed"); } }), "Opus models suit legal and analytical work. Smaller models cost less."));
}

export async function view(_, refresh) {
  const p = prefs();
  const keep = (name) => debounce((e) => { setPrefs({ [name]: e.target.value.trim() }); toast("Saved"); }, 700);
  const restore = h("input", { type: "file", accept: ".json,application/json", onchange: async () => {
    try {
      const backup = JSON.parse(await restore.files[0].text());
      const count = await importAll(backup);
      if (backup.prefs) setPrefs(Object.fromEntries(["name", "role", "style", "cite", "project"].filter((k) => typeof backup.prefs[k] === "string").map((k) => [k, backup.prefs[k]])));
      toast(`${plural(count, "record")} restored`); refresh();
    } catch (error) { toast(error instanceof SyntaxError ? "That file is not a backup from this site." : error.message); }
  } });
  const back = button("Download a backup", null, "primary");
  back.onclick = busy(back, async () => {
    const { name, role, style, cite, project } = prefs();
    download(`monitor-backup-${today()}.json`, JSON.stringify({ ...await exportAll(), prefs: { name, role, style, cite, project } }), "application/json");
    setPrefs({ backup: today() }); refresh();
  });
  const safe = await navigator.storage?.persisted?.().catch(() => false);
  return { title: "Settings", tab: "", body: [h("div", { class: "narrow" },
    h("section", { class: "block" }, h("h2", {}, "You"), h("p", { class: "hint" }, "Stored only in this browser and never published. Claude uses it to match your field and voice."),
      field("Name", h("input", { type: "text", value: p.name || "", autocomplete: "given-name", oninput: keep("name") })),
      field("Your work", h("textarea", { rows: 3, value: p.role || "", placeholder: "Your field, current projects and usual readers.", oninput: keep("role") })),
      field("Your writing style", h("textarea", { rows: 5, value: p.style || "", placeholder: "Paste notes on how you write, or a paragraph you are proud of.", oninput: keep("style") })),
      field("Reference style", select(Object.entries(STYLES), p.cite || "oscola", { onchange: (e) => { setPrefs({ cite: e.target.value }); toast("Saved"); } }))),
    claudeSection(refresh),
    h("section", { class: "block" }, h("h2", {}, "OpenAlex"), field("API key (optional)", h("input", { type: "text", value: p.openalexKey || "", autocomplete: "off", oninput: keep("openalexKey") }), "OpenAlex is the largest index the literature search uses. A free key from openalex.org raises your daily limit.")),
    h("section", { class: "block" }, h("h2", {}, "Backup"), h("p", {}, "Your sources, investigations, chats and drafts exist only in this browser. Phones can clear them, and they do not sync between devices. Download a backup often, and restore it on another device to move your work."),
      h("p", { class: "hint" }, `${p.backup ? `Last backup ${day(p.backup)}.` : "No backup yet."} ${safe ? "This browser has agreed to keep your data." : "On an iPhone, add this site to your Home Screen so Safari does not clear it after a week without use."}`),
      h("div", { class: "row" }, back), field("Restore from a backup", restore, "Adds to what is here. Keys are never included in a backup.")),
    h("section", { class: "block" }, h("h2", {}, "Erase"), h("p", {}, "Deletes everything this site has saved in this browser, including your Zotero link and any keys."), button("Erase everything", () => confirmBox("Erase everything?", "This cannot be undone. Download a backup first if you may need your work.", "Erase everything", async () => { await wipe(); toast("Everything erased"); refresh(); }), "danger")))] };
}

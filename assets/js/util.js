// Small DOM and formatting helpers. Text is always inserted as text nodes, never as HTML.

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "class") el.className = value;
    else if (key === "value") el.value = value;
    else if (key === "checked" || key === "disabled" || key === "selected" || key === "open") el[key] = Boolean(value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  add(el, kids);
  return el;
}

export function add(el, kids) {
  for (const kid of [kids].flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

export const safeUrl = (url) => (/^https?:\/\/[^\s]+$/i.test(url || "") ? url : "");

export function ext(url, text, cls) {
  const href = safeUrl(url);
  return href ? h("a", { href, target: "_blank", rel: "noopener noreferrer", class: cls }, text) : h("span", { class: cls }, text);
}

export const uid = () => crypto.randomUUID();
export const today = () => localIso(new Date());
export const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const asDate = (iso) => (iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso));

export function day(iso, opts = { day: "numeric", month: "long", year: "numeric" }) {
  if (!iso) return "";
  const d = asDate(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", opts);
}

export function range(start, end) {
  if (!end || end === start) return day(start);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const first = sameMonth ? { day: "numeric" } : sameYear ? { day: "numeric", month: "long" } : undefined;
  return `${day(start, first)} to ${day(end)}`;
}

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

let toastTimer;
export function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

export async function copy(text, done = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = h("textarea", { class: "offscreen", value: text });
    document.body.append(box);
    box.select();
    document.execCommand("copy");
    box.remove();
  }
  toast(done);
}

export function download(name, content, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const link = h("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const slug = (text) => (text || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "untitled";

export function csv(rows) {
  const cell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops spreadsheets running text as a formula
    return `"${s.replace(/"/g, '""')}"`;
  };
  return "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export const debounce = (fn, ms = 400) => {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

export function field(label, control, hint) {
  const id = control.id || `f-${uid().slice(0, 8)}`;
  control.id = id;
  return h("div", { class: "field" }, h("label", { for: id }, label), control, hint && h("p", { class: "hint" }, hint));
}

export function select(options, value, props = {}) {
  const el = h("select", props, options.map(([v, label]) => h("option", { value: v }, label)));
  if (value != null) el.value = value;
  return el;
}

export const button = (label, onclick, cls = "", props = {}) => h("button", { type: "button", class: `btn ${cls}`, onclick, ...props }, label);

/** Runs an async handler with the button disabled, and reports a failure in plain words. */
export function busy(btn, work, label = "Working…") {
  return async (...args) => {
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = label;
    try { await work(...args); } catch (error) { console.error(error); toast(error.message || "That did not work."); }
    finally { btn.disabled = false; btn.textContent = old; }
  };
}

export function modal(title, body, actions = []) {
  const dialog = h("dialog", { class: "modal", "aria-label": title });
  const close = () => dialog.close();
  add(dialog, [
    h("div", { class: "modal-head" }, h("h2", {}, title), button("Close", close, "quiet")),
    h("div", { class: "modal-body" }, body),
    actions.length > 0 && h("div", { class: "row end" }, actions.map((a) => button(a.label, () => a.run(close), a.cls))),
  ]);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return close;
}

export function confirmBox(title, text, label, run) {
  modal(title, h("p", {}, text), [
    { label: "Cancel", run: (close) => close(), cls: "quiet" },
    { label, cls: "danger", run: async (close) => { close(); await run(); } },
  ]);
}

export const empty = (title, text, ...actions) => h("div", { class: "empty" }, h("h3", {}, title), h("p", {}, text), actions.length > 0 && h("div", { class: "row" }, actions));

export async function sha256(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

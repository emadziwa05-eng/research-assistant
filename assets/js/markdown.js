// Renders a small, safe subset of Markdown to DOM nodes, including footnotes.
import { h, add, safeUrl } from "./util.js";

const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|`[^`\n]+`|\[\^\d+\]|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()\]]+)/g;

function inline(text, notes) {
  return text.split(INLINE).filter(Boolean).map((part) => {
    if (/^\*\*.+\*\*$/.test(part)) return h("strong", {}, inline(part.slice(2, -2), notes));
    if (/^\*.+\*$/.test(part)) return h("em", {}, inline(part.slice(1, -1), notes));
    if (/^`.+`$/.test(part)) return h("code", {}, part.slice(1, -1));
    const note = part.match(/^\[\^(\d+)\]$/);
    if (note) {
      return h("sup", {}, h("button", {
        type: "button", class: "noteref", "aria-label": `Go to note ${note[1]}`,
        onclick: (e) => e.target.closest(".prose").querySelector(`[data-note="${note[1]}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }),
      }, note[1]));
    }
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link) return h("a", { href: safeUrl(link[2]), target: "_blank", rel: "noopener noreferrer" }, link[1]);
    if (/^https?:\/\//.test(part)) {
      const url = part.replace(/[.,;:]+$/, "");
      return [h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url), part.slice(url.length)];
    }
    return part;
  });
}

const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function render(source) {
  const root = h("div", { class: "prose" });
  const notes = [];
  const lines = (source || "").replace(/\r/g, "").split("\n").filter((line) => {
    const m = line.match(/^\[\^(\d+)\]:\s*(.*)$/);
    if (m) notes.push([m[1], m[2]]);
    return !m;
  });
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    const head = line.match(/^(#{1,5})\s+(.*)$/);
    if (head) { root.append(h(`h${Math.min(head[1].length + 1, 5)}`, {}, inline(head[2], notes))); i += 1; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { root.append(h("hr")); i += 1; continue; }
    if (line.includes("|") && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] || "")) {
      const headRow = cells(line);
      const body = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|")) { body.push(cells(lines[i])); i += 1; }
      root.append(h("div", { class: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, headRow.map((c) => h("th", {}, inline(c, notes))))),
        h("tbody", {}, body.map((r) => h("tr", {}, r.map((c) => h("td", {}, inline(c, notes)))))))));
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, "")); i += 1; }
      root.append(h("blockquote", {}, inline(quote.join(" "), notes)));
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const stack = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/);
        if (!m) {
          if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && stack.length) { add(stack.at(-1).list.lastChild, [" ", inline(lines[i].trim(), notes)]); i += 1; continue; }
          if (!lines[i].trim() && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i + 1] || "")) { i += 1; continue; }
          break;
        }
        const depth = m[1].replace(/\t/g, "  ").length;
        while (stack.length > 1 && depth < stack.at(-1).depth) stack.pop();
        if (!stack.length || depth > stack.at(-1).depth + 1) {
          const list = h(m[3] ? "ol" : "ul", { start: m[3] && m[3] !== "1" ? m[3] : null });
          (stack.at(-1)?.list.lastChild || root).append(list);
          stack.push({ depth, list });
        }
        stack.at(-1).list.append(h("li", {}, inline(m[4], notes)));
        i += 1;
      }
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,5}\s|\s*>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) { para.push(lines[i].trim()); i += 1; }
    if (para.length) root.append(h("p", {}, inline(para.join(" "), notes)));
    else { root.append(h("p", {}, inline(line, notes))); i += 1; }
  }
  if (notes.length) {
    root.append(h("div", { class: "notes" }, h("h4", {}, "Notes"),
      h("ol", {}, notes.map(([n, text]) => h("li", { "data-note": n, value: n }, inline(text, notes))))));
  }
  return root;
}

const WORD_CSS = "body{font-family:'Times New Roman',serif;font-size:12pt;line-height:1.4;color:#1b2733}h1,h2,h3,h4{color:#1d4577}table{border-collapse:collapse}td,th{border:1px solid #9aa5b1;padding:4pt;vertical-align:top}blockquote{margin-left:24pt}button{all:unset}";

/** A Word-readable file: Word opens HTML saved with the .doc extension. */
export function wordFile(title, markdown) {
  const page = document.implementation.createHTMLDocument(title);
  const body = render(markdown);
  body.querySelectorAll("button").forEach((b) => b.replaceWith(b.textContent));
  page.body.append(Object.assign(page.createElement("h1"), { textContent: title }), page.importNode(body, true));
  return new Blob([`<!DOCTYPE html>${page.documentElement.outerHTML.replace("</head>", `<style>${WORD_CSS}</style></head>`)}`], { type: "application/msword" });
}

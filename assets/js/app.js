import { h, add } from "./util.js";
import { picture } from "./art.js";

const PAGES = {
  today: () => import("./today.js"), literature: () => import("./literature.js"), osint: () => import("./osint.js"),
  monitor: () => import("./monitor.js"), assistant: () => import("./assistant.js"), settings: () => import("./settings.js"), about: () => import("./about.js"),
};
const BANNERS = {
  literature: ["library", "Find, read and compare legal, policy and technical sources."],
  osint: ["space", "Collect open source evidence, grade it and test it."],
  monitor: ["diplomacy", "Weekly developments in armament and disarmament."],
  assistant: ["ai", "Draft, summarise, research and plan with Claude."],
};
const main = document.getElementById("main");
let turn = 0;

async function show(keepPlace = false) {
  const mine = ++turn;
  const [name = "today", ...rest] = decodeURI(location.hash.replace(/^#\/?/, "")).split("/").filter(Boolean);
  const page = PAGES[name] ? name : "today";
  const place = scrollY;
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  try {
    const module = await PAGES[page]();
    const { title, tab, plain, wide, image: chosen, line: said, body } = await module.view(rest, () => show(true));
    if (mine !== turn) return; // a newer page was opened while this one was loading
    document.querySelectorAll("[data-page]").forEach((a) => (a.dataset.page === page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    const tabs = module.tabs.length > 0 && h("nav", { class: "tabs", "aria-label": title }, h("div", {}, module.tabs.map(([id, label]) => h("a", { href: `#/${page}/${id}`, "aria-current": id === tab ? "page" : null }, label))));
    const [standard, line] = BANNERS[page] || [];
    const image = chosen || standard;
    const top = image && h("header", { class: plain ? "banner slim" : "banner" }, picture(image, { lazy: false }), h("div", {}, plain ? h("p", { class: "banner-name" }, title) : h("h1", {}, title), !plain && h("p", {}, said || line)));
    const paint = () => {
      main.replaceChildren(...add(h("div", {}), [top, tabs, body && wide ? body : add(h("div", { class: "wrap" }), [!plain && !image && h("h1", {}, title), body])]).childNodes);
      main.querySelector(".tabs [aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
      scrollTo(0, keepPlace ? place : 0);
    };
    if (!keepPlace && document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const change = document.startViewTransition(paint);
      for (const part of [change.ready, change.finished, change.updateCallbackDone]) part.catch(() => {}); // a skipped animation is not an error
    } else paint();
    document.title = page === "today" ? "AI, Peace & Security Monitor | Edward Madziwa" : `${title} · AI, Peace & Security Monitor`;
  } catch (error) {
    console.error(error);
    if (mine === turn) main.replaceChildren(h("div", { class: "wrap" }, h("div", { class: "panel warn" }, h("p", {}, error.message || "This page could not be opened."), h("button", { type: "button", class: "btn", onclick: () => show() }, "Try again"))));
  }
}

document.getElementById("skip").addEventListener("click", () => main.focus());
addEventListener("hashchange", () => show());
navigator.storage?.persist?.().catch(() => {});
show();

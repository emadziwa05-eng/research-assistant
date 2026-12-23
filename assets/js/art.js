// Pictures used across the site, and which topics they stand for.
import { h } from "./util.js";

export const picture = (name, { sizes = "100vw", cls = "", alt = "", lazy = true } = {}) => h("img", { src: `assets/img/${name}-800.webp`, srcset: `assets/img/${name}-800.webp 800w, assets/img/${name}-1600.webp 1600w`, sizes, alt, class: cls, width: 1600, height: 900, decoding: "async", ...(lazy && { loading: "lazy" }) });

export const AREAS = {
  ai: { label: "Artificial intelligence", image: "ai", topics: ["ai-military", "ai-governance", "cyber"] },
  law: { label: "International law", image: "law", topics: ["ihl", "law"] },
  space: { label: "Space and missiles", image: "space", topics: ["space-missiles"] },
  emerging: { label: "Emerging technologies", image: "horizon", topics: ["neurotech", "quantum", "sti"] },
  forces: { label: "Armed forces and arms", image: "forces", topics: ["conventional", "transfers", "dual-use", "defence-tech"] },
  weapons: { label: "Nuclear, chemical and biological", image: "diplomacy", topics: ["nuclear", "cbw", "disarmament"] },
  peace: { label: "Peacebuilding and climate", image: "peace", topics: ["peacebuilding", "climate"] },
};
export const areaOf = (item) => Object.values(AREAS).find((a) => a.topics.includes(item.topics?.[0])) || AREAS.weapons;

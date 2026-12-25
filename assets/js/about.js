import { h, ext } from "./util.js";

export const tabs = [];
export const NAME = "Edward Madziwa";
const ORCID = "https://orcid.org/0009-0007-0370-8089";

export async function view() {
  return { title: "About", tab: "", plain: true, body: [
    h("div", { class: "about" },
      h("img", { class: "portrait", src: "assets/img/portrait.webp", alt: "Portrait of Edward Madziwa", width: 720, height: 900 }),
      h("div", { class: "bio" },
        h("h1", {}, NAME), h("p", { class: "lead" }, "International Law and Global Affairs Specialist"),
        h("p", { class: "orcid" }, h("img", { src: "assets/orcid.svg", alt: "ORCID iD", width: 24, height: 24 }), ext(ORCID, ORCID)),
        h("p", {}, "Edward Madziwa works at the intersection of international peace and security with new and emerging technologies."),
        h("p", {}, "He has co-authored work on neurotechnologies in the military domain, examining their implications for international law and for international peace and security, as well as guidelines on the development of national artificial intelligence strategies in security and defence."),
        h("p", {}, "His earlier work was with the Zimbabwe Human Rights Commission, the International Committee of the Red Cross and the International Humanitarian Law Centre. He is a registered Legal Practitioner, Conveyancer and Notary Public of the High Court and Superior Courts of Zimbabwe."),
        h("section", { class: "prize" }, h("h2", {}, "Henry Dunant Prize for Research, 2023"), h("p", {}, "Co-awarded for his thesis, “Advancing honour and dignity in death for victims of armed conflict: exploring the challenges and opportunities of AI and machine learning in humanitarian forensic action under IHL”.")),
        h("h2", {}, "Education"),
        h("ul", { class: "plainlist" }, h("li", {}, h("strong", {}, "LLM in International Humanitarian Law and Human Rights"), "Geneva Academy"), h("li", {}, h("strong", {}, "LLM in Constitutional and Human Rights Law"), "Midlands State University"), h("li", {}, h("strong", {}, "LLB"))))),
  ] };
}

import { h, ext } from "./util.js";

export const tabs = [];
export const NAME = "Edward Madziwa";
const ORCID = "https://orcid.org/0009-0007-0370-8089";

/** A title, linked when there is somewhere to send the reader, with a line of detail under it. */
const entry = (title, detail, url) => h("li", {}, h("strong", {}, url ? ext(url, title) : title), detail);
const section = (title, ...entries) => [h("h2", {}, title), h("ul", { class: "plainlist" }, entries)];

export async function view() {
  return { title: "About", tab: "", plain: true, body: [
    h("div", { class: "about" },
      h("img", { class: "portrait", src: "assets/img/portrait.webp", alt: "Portrait of Edward Madziwa", width: 720, height: 900 }),
      h("div", { class: "bio" },
        h("h1", {}, NAME), h("p", { class: "lead" }, "International Law and Global Affairs Specialist"),
        h("p", { class: "orcid" }, h("img", { src: "assets/orcid.svg", alt: "ORCID iD", width: 24, height: 24 }), ext(ORCID, ORCID)),
        h("p", {}, "Edward Madziwa works at the intersection of international peace and security with new and emerging technologies. His research interests are international law, human rights and humanitarian affairs, and how the law can adapt to artificial intelligence, cyber operations and other new technologies in armed conflict."),
        h("p", {}, "He has co-authored work on neurotechnologies in the military domain, examining their implications for international law and for international peace and security, as well as guidelines on the development of national artificial intelligence strategies in security and defence."),
        h("p", {}, "He has been a registered Legal Practitioner, Conveyancer and Notary Public of the High Court and Superior Courts of Zimbabwe since September 2019. He speaks Shona and English."),
        h("section", { class: "prize" }, h("h2", {}, "Henry Dunant Prize for Research, 2023"),
          h("p", {}, "Awarded jointly with Rodanthi Violaki, for his thesis “Advancing Honour and Dignity in Death for Victims of Armed Conflicts: Exploring the Challenges and Opportunities of Artificial Intelligence and Machine Learning in Humanitarian Forensic Action under International Humanitarian Law”."),
          h("p", {}, "The Geneva Academy said the paper “links tradition and modernity as well as an interdisciplinary approach to bridging the gaps between international humanitarian law, international human rights law and new technologies”. ", ext("https://archives.geneva-academy.ch/news/detail/651-exceptional-academic-work-recognized-with-four-prizes-at-graduation-ceremony.html", "Read the announcement"))),
        section("Publications",
          entry("Guidelines for the Development of a National Strategy on AI in Security and Defence", "With Yasmin Afina and Jan Hendrik Mannsperger. Report, 2026."),
          entry("Neurotechnology in the Military Domain: A Primer", "With Federico Mantellassi. Report, 2025."),
          entry("Advancing honour and dignity in death for victims of armed conflicts: Exploring the challenges and opportunities of AI and machine learning in humanitarian forensic action under IHL", "International Review of the Red Cross, vol. 106, no. 926, 2024, pp. 760–794.", "https://doi.org/10.1017/S181638312400033X"),
          entry("“Penalised for persecution”: The plight of asylum seekers in Zimbabwe", "Dissertation, 2022.", "https://doi.org/10.13140/RG.2.2.10495.93609"),
          entry("“Secessionist Criminals”: An obstruction to the full realisation of the right to self-determination", "Dissertation, 2019.", "https://doi.org/10.13140/RG.2.2.13851.37927")),
        section("Other contributions",
          entry("Zimbabwe: Artificial Intelligence Readiness Assessment Report", "UNESCO, 2025. Named in the report as a researcher, UN AI Policy Hub.", "https://unesdoc.unesco.org/in/rest/annotationSVC/DownloadWatermarkedAttachment/attach_import_f2dd9331-d90b-42e5-9fa0-50306b3f7147?_=394685eng.pdf&to=56&from=1"),
          entry("Democracy is our birth right for every generation", "Article for United Nations Zimbabwe, 15 September 2021.", "https://zimbabwe.un.org/en/144484-democracy-our-birth-right-every-generation")),
        section("Earlier experience",
          entry("Diakonia International Humanitarian Law Centre", "Internship while at the Geneva Academy. Research on how military manuals treat continuous combat function."),
          entry("Zimbabwe Human Rights Commission", "Human Rights Officer, Complaints Handling and Investigations. Received, reviewed and investigated human rights complaints."),
          entry("International Committee of the Red Cross", "Internship. Research on Zimbabwe’s legal framework on missing persons and the management of the dead, and on the 2018 study of customary humanitarian law for Zimbabwe.")),
        section("Education",
          entry("LLM in International Humanitarian Law and Human Rights", "Geneva Academy, 2023"),
          entry("LLM in Constitutional and Human Rights Law", "Midlands State University, 2022"),
          entry("Bachelor of Laws (Honours)", "Midlands State University, 2019")),
        section("In the news",
          entry("Zimbabwean Lawyer Bags Henry Dunant Research Prize", "The Herald, Harare, 23 October 2023, on allAfrica (subscription needed).", "https://allafrica.com/stories/202310230564.html")))),
  ] };
}

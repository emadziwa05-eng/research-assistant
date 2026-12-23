// Reads text from files inside the browser. Files are never uploaded by this module.
let lib;

async function pdfText(buffer, onPage) {
  if (!lib) {
    lib = await import("../../vendor/pdf.min.js");
    lib.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdf.worker.min.js", import.meta.url).href;
  }
  const task = lib.getDocument({ data: buffer });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    const content = await (await doc.getPage(n)).getTextContent();
    let text = "";
    for (const item of content.items) if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
    pages.push(`[Page ${n}]\n${text.replace(/(\p{Ll})-\n(\p{Ll})/gu, "$1$2").replace(/[ \t]+/g, " ").trim()}`);
    onPage?.(n, doc.numPages);
  }
  const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
  const count = doc.numPages;
  await task.destroy();
  return { text: pages.join("\n\n"), pages: count, title: (info?.Title || "").trim() };
}

export async function readFile(file, onPage) {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    let result;
    try { result = await pdfText(await file.arrayBuffer(), onPage); } catch (error) {
      if (error?.name === "PasswordException") throw new Error("That PDF is password protected. Save an unlocked copy first.");
      throw new Error("That PDF could not be read. It may be damaged.");
    }
    if (result.text.replace(/\[Page \d+\]/g, "").trim().length < 40 * Math.min(result.pages, 5)) {
      throw new Error("That PDF has no readable text, so it is probably a scan. Run text recognition (OCR) on it first.");
    }
    return result;
  }
  if (/^text\/|json|xml/.test(file.type) || /\.(txt|md|csv|html?|srt|vtt)$/i.test(file.name)) {
    let text = await file.text();
    if (/\.html?$/i.test(file.name)) text = new DOMParser().parseFromString(text, "text/html").body.innerText;
    return { text: text.trim(), pages: 0, title: "" };
  }
  throw new Error("Use a PDF or plain text file. For Word files, save as PDF first.");
}

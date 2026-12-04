// The text of a PDF with its positions, read with pdf.js (globalThis.pdfjsLib). Used for the cover
// (where each value goes) and for the exam PDFs (page sizes and warnings).
// Coordinates are PDF points in the page's own space, origin at the bottom-left, before /Rotate:
// the same space pdf-lib draws in.
globalThis.EC = globalThis.EC || {};

EC.pdftext = (() => {
  /** bytes: Uint8Array -> {numPages, pages: [{w, h, x0, y0, rotate, items: [{str, x, y, w, size}]}]}
   *  x0, y0: bottom-left corner of the visible page (crop box); x, y: start and baseline of each text item.
   *  Throws (rejects) if the PDF cannot be read. */
  async function read(bytes) {
    // pdf.js takes ownership of the buffer it is given: pass a copy so the caller keeps its bytes.
    // verbosity 0: only errors. Reading text needs no glyphs, so the warning about the standard fonts
    // (Helvetica not embedded, e.g. in a PDF made by pdf-lib) means nothing here.
    const task = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 });
    const doc = await task.promise;
    try {
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const [x0, y0, x1, y1] = page.view;
        const content = await page.getTextContent();
        const items = content.items
          .filter((it) => typeof it.str === "string" && it.str.length > 0)
          .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width,
                          size: Math.hypot(it.transform[0], it.transform[1]) }));
        pages.push({ w: x1 - x0, h: y1 - y0, x0, y0, rotate: page.rotate || 0, items });
        page.cleanup();
      }
      return { numPages: doc.numPages, pages };
    } finally {
      await task.destroy();
    }
  }

  return { read };
})();

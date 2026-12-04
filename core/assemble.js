// The form's checks, and the PDF: the cover filled in, followed by the exam's own pages (copied as they
// are, still text and vectors), with "Page X of N" on every page. pdf-lib (globalThis.PDFLib). No DOM.
globalThis.EC = globalThis.EC || {};

EC.assemble = (() => {
  const LABELS = {
    program: "Program", academicYear: "Academic Year", semester: "Semester", course: "Course",
    programYear: "Program Year", group: "Group", campus: "Campus", examType: "Type of exam",
    otherText: "Other", professor: "Professor", timeAllowed: "Total time allowed", date: "Date",
    numPages: "Num. Pages",
  };
  const TEXT_KEYS = ["program", "academicYear", "semester", "course", "programYear", "group", "campus",
                     "professor", "timeAllowed"];
  const TYPES = ["Quiz", "Midterm", "Final", "Other"];
  // What Helvetica can write in a PDF without embedding a font (WinAnsi): Latin-1 plus a few signs.
  const NOT_WINANSI = /[^\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/u;

  // NFC: an accent typed or pasted as a separate mark ("i" + U+0301, as in Mac file names) becomes one letter.
  const clean = (s) => String(s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

  /** "2026-12-15" -> "15/12/2026"; "" if it is not a yyyy-mm-dd date. By hand: Date() would shift the day
   *  with the time zone. */
  function formatDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(iso));
    if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return "";
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  function badChar(key, s) {
    const m = NOT_WINANSI.exec(s);
    if (!m) return null;
    const code = "U+" + m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0");  // names invisible ones
    return `${LABELS[key]}: the cover cannot show "${m[0]}" (${code}). Use plain Latin letters (á, ñ, ü and – are fine).`;
  }

  /** values -> {key: message} for every field that is wrong; {} when all are right. */
  function validate(values) {
    const v = values || {};
    const errors = {};
    for (const k of TEXT_KEYS) {
      const s = clean(v[k]);
      const bad = s ? badChar(k, s) : `${LABELS[k]} is required.`;
      if (bad) errors[k] = bad;
    }
    if (!TYPES.includes(v.examType)) errors.examType = "Choose the type of exam.";
    else if (v.examType === "Other") {
      const s = clean(v.otherText);
      const bad = s ? badChar("otherText", s) : "Write the type of exam next to Other.";
      if (bad) errors.otherText = bad;
    }
    if (!formatDate(v.date)) errors.date = "Date is required.";
    return errors;
  }

  async function loadExam(bytes) {
    let doc;
    try {
      doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
      doc.getPageCount();  // pdf-lib "loads" some broken files and fails only when the pages are read
    } catch (e) {
      if (/encrypt/i.test(e && e.message)) {
        throw new Error("This PDF is password-protected: save it again without a password.");
      }
      throw new Error(`This PDF cannot be opened (${(e && e.message) || e}).`);
    }
    if (doc.getPageCount() === 0) throw new Error("This PDF cannot be opened: it has no pages.");
    return doc;
  }

  /** The largest size, from spot.size down to EC.C.MIN_SIZE in 0.5 pt steps, at which text fits. */
  function write(page, font, key, text, spot) {
    for (let size = spot.size; size >= EC.C.MIN_SIZE - 1e-9; size -= 0.5) {
      if (font.widthOfTextAtSize(text, size) <= spot.maxWidth) {
        page.drawText(text, { x: spot.x, y: spot.y, size, font, color: PDFLib.rgb(0, 0, 0) });
        return;
      }
    }
    const e = new Error(`${LABELS[key]} is too long to fit on the cover: shorten it.`);
    e.field = key;
    throw e;
  }

  function cross(page, b) {
    const line = (x0, y0, x1, y1) => page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 },
                                                     thickness: 1, color: PDFLib.rgb(0, 0, 0) });
    line(b.x + 1, b.y + 1, b.x + b.side - 1, b.y + b.side - 1);
    line(b.x + 1, b.y + b.side - 1, b.x + b.side - 1, b.y + 1);
  }

  /** "Page n of N" at the bottom right of the page as it is seen, also on a rotated page (/Rotate): the
   *  point is turned into the page's own coordinates and the text turned by the same angle. */
  function footer(page, n, N, regular, bold) {
    const { size, rightGap, baseline } = EC.C.FOOTER;
    const parts = [["Page ", regular], [String(n), bold], [" of ", regular], [String(N), bold]];
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const { x: bx, y: by, width: W, height: H } = page.getCropBox();
    const seenWidth = rot === 90 || rot === 270 ? H : W;
    const toPage = (u, v) => (rot === 90 ? [bx + W - v, by + u] : rot === 180 ? [bx + W - u, by + H - v]
                              : rot === 270 ? [bx + v, by + H - u] : [bx + u, by + v]);
    let u = seenWidth - rightGap - parts.reduce((w, [t, f]) => w + f.widthOfTextAtSize(t, size), 0);
    for (const [text, font] of parts) {
      const [x, y] = toPage(u, baseline);
      page.drawText(text, { x, y, size, font, rotate: PDFLib.degrees(rot), color: PDFLib.rgb(0, 0, 0) });
      u += font.widthOfTextAtSize(text, size);
    }
  }

  /** The cover (filled in) + the exam's pages, numbered. -> {bytes, pages}. Throws an Error if the values
   *  are not valid, the exam cannot be opened, or a value does not fit (error.field names it). */
  async function buildExam({ coverBytes, layout, values, examBytes }) {
    const errors = validate(values);
    const first = Object.keys(errors)[0];
    if (first) { const e = new Error(errors[first]); e.field = first; throw e; }
    const exam = await loadExam(examBytes);
    const cover = await PDFLib.PDFDocument.load(coverBytes);

    const out = await PDFLib.PDFDocument.create();
    const [coverPage] = await out.copyPages(cover, [0]);
    out.addPage(coverPage);
    for (const p of await out.copyPages(exam, exam.getPageIndices())) out.addPage(p);
    const N = out.getPageCount();

    const regular = await out.embedFont(PDFLib.StandardFonts.Helvetica);
    const bold = await out.embedFont(PDFLib.StandardFonts.HelveticaBold);
    for (const k of TEXT_KEYS) write(coverPage, regular, k, clean(values[k]), layout.fields[k]);
    write(coverPage, regular, "date", formatDate(values.date), layout.fields.date);
    write(coverPage, regular, "numPages", String(N), layout.fields.numPages);
    cross(coverPage, layout.boxes[values.examType.toLowerCase()]);
    if (values.examType === "Other") write(coverPage, regular, "otherText", clean(values.otherText), layout.otherLine);
    out.getPages().forEach((page, i) => footer(page, i + 1, N, regular, bold));
    return { bytes: await out.save(), pages: N };
  }

  /** Several PDFs made by buildExam, one after the other (each keeps its own page numbers). */
  async function buildAll(parts) {
    const out = await PDFLib.PDFDocument.create();
    for (const bytes of parts) {
      const doc = await PDFLib.PDFDocument.load(bytes);
      for (const p of await out.copyPages(doc, doc.getPageIndices())) out.addPage(p);
    }
    return out.save();
  }

  return { formatDate, validate, buildExam, buildAll };
})();

// The form's checks, and the PDF: the cover filled in, followed by the exam's own pages (copied as they
// are, still text and vectors) with a header on each, and "Page X of N" on every page.
// pdf-lib (globalThis.PDFLib). No DOM.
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

  // The page's dropdowns (each also offers "Other…" for a value typed by hand). A program's value is what the
  // cover prints: its acronym, as the Program box is too narrow for the full name; years: its Program Years.
  const prog = (name, value, years) => ({ label: `${name} (${value})`, value, years });
  const doubleMasters = (first, short, seconds) => seconds.map((s) => prog(`${first} + ${s}`, `${short} + ${s}`, 2));
  const OPTIONS = {
    program: [
      { label: "Bachelor's degrees", items: [
        prog("Bachelor in Applied Mathematics", "BAM", 4),
        prog("Bachelor in Computer Science and Artificial Intelligence", "BCSAI", 4),
        prog("Bachelor in Data and Business Analytics", "BDBA", 4),
        prog("Bachelor in Environmental Sciences for Sustainability", "BESS", 4)] },
      { label: "Double degrees", items: [
        prog("Business Administration & Data and Business Analytics", "BBA + BDBA", 5),
        prog("Business Administration & Computer Science and AI", "BBA + BCSAI", 5),
        prog("Economics & Applied Mathematics", "BIE + BAM", 5)] },
      { label: "Master's", items: [
        prog("Master in Business Analytics & Data Science", "MBDS", 1),
        prog("Master in Business Analytics & Data Science, Part-Time", "MBDS PT", 2),
        prog("Master in Computer Science & Business Technology", "MCSBT", 1),
        prog("Master in Financial Technology", "MFT", 1),
        prog("Master in Applied Artificial Intelligence", "MAAI", 1)] },
      { label: "Double master's", items: [
        ...doubleMasters("International MBA", "IMBA", ["MBDS", "MCSBT", "MFT", "MAAI"]),
        ...doubleMasters("Master in Management", "MIM", ["MBDS", "MCSBT", "MFT", "MAAI"]),
        prog("Master in Finance + MBDS", "MIF + MBDS", 2),
        prog("Master in Applied Economics + MFT", "MAE + MFT", 2)] },
    ],
    semester: ["First", "Second"],
    campus: ["Madrid", "Segovia"],
  };

  /** The Program Years of a program value ("1".."n"); 1–5 for one not in the list. */
  function programYears(program) {
    const p = OPTIONS.program.flatMap((g) => g.items).find((x) => x.value === program);
    return Array.from({ length: p ? p.years : 5 }, (_, i) => String(i + 1));
  }

  /** The current academic year (it starts on 1 September) and the next: ["2026-27", "2027-28"]. */
  function academicYears(today = new Date()) {
    const y = today.getFullYear() - (today.getMonth() < 8 ? 1 : 0);
    const name = (a) => `${a}-${String((a + 1) % 100).padStart(2, "0")}`;
    return [name(y), name(y + 1)];
  }
  // What Helvetica can write in a PDF without embedding a font (WinAnsi): Latin-1 plus a few signs.
  const NOT_WINANSI = /[^\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/u;

  // The header on the exam pages, in pt below the top edge of the page as it is seen. clear: how far down
  // from the top an exam page must be empty for the header (EC.files warns about text above it).
  const HEADER = { baseline: 24, rule: 30, size: 9, thickness: 0.5, clear: 34 };
  const HEADER_GAP = 18;  // at least this much between its two sides
  const BLACK = PDFLib.rgb(0, 0, 0);
  const WHITE = PDFLib.rgb(1, 1, 1);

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
        page.drawText(text, { x: spot.x, y: spot.y, size, font, color: BLACK });
        return;
      }
    }
    const e = new Error(`${LABELS[key]} is too long to fit on the cover: shorten it.`);
    e.field = key;
    throw e;
  }

  function cross(page, b) {
    const line = (x0, y0, x1, y1) => page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 },
                                                     thickness: 1, color: BLACK });
    line(b.x + 1, b.y + 1, b.x + b.side - 1, b.y + b.side - 1);
    line(b.x + 1, b.y + b.side - 1, b.x + b.side - 1, b.y + 1);
  }

  /** The page as it is seen: its width and height, and at(u, v), which turns a point of the page as seen
   *  (origin at its bottom-left) into the page's own coordinates: on a rotated page (/Rotate) and on one
   *  whose crop box does not start at 0, 0 too. Text drawn there is turned by rot. */
  function seen(page) {
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const { x: bx, y: by, width: W, height: H } = page.getCropBox();
    const sideways = rot === 90 || rot === 270;
    const at = (u, v) => (rot === 90 ? [bx + W - v, by + u] : rot === 180 ? [bx + W - u, by + H - v]
                          : rot === 270 ? [bx + v, by + H - u] : [bx + u, by + v]);
    return { rot, width: sideways ? H : W, height: sideways ? W : H, at };
  }

  const widthOf = (parts, size) => parts.reduce((w, [t, f]) => w + f.widthOfTextAtSize(t, size), 0);

  /** parts: [[text, font]], one after the other from (u, v) of the page as seen. */
  function drawParts(page, s, parts, u, v, size) {
    for (const [text, font] of parts) {
      const [x, y] = s.at(u, v);
      page.drawText(text, { x, y, size, font, rotate: PDFLib.degrees(s.rot), color: BLACK });
      u += font.widthOfTextAtSize(text, size);
    }
  }

  /** "Page n of N" at the bottom right of the page as it is seen. */
  function footer(page, n, N, regular, bold) {
    const { size, rightGap, baseline } = EC.C.FOOTER;
    const parts = [["Page ", regular], [String(n), bold], [" of ", regular], [String(N), bold]];
    const s = seen(page);
    drawParts(page, s, parts, s.width - rightGap - widthOf(parts, size), baseline, size);
  }

  /** At the top of the page as it is seen: "Course — Type of exam" on the left, "Group … · version · date" on
   *  the right, and a rule under them, between the footer's margins. Both sides shrink together until they
   *  fit; an Error (field "course") if they do not fit even at EC.C.MIN_SIZE. */
  function header(page, values, version, regular, bold) {
    const s = seen(page), side = EC.C.FOOTER.rightGap;
    const type = values.examType === "Other" ? clean(values.otherText) : values.examType;
    const left = [[clean(values.course), bold], [` — ${type}`, regular]];
    const right = [[[`Group ${clean(values.group)}`, clean(version), formatDate(values.date)].filter(Boolean).join(" · "),
                    regular]];
    let size = HEADER.size;
    while (widthOf(left, size) + HEADER_GAP + widthOf(right, size) > s.width - 2 * side) {
      size -= 0.5;
      if (size < EC.C.MIN_SIZE - 1e-9) {
        const e = new Error("The page header (Course, Type of exam and Group) is too long: shorten one of them.");
        e.field = "course";
        throw e;
      }
    }
    const top = s.height;
    drawParts(page, s, left, side, top - HEADER.baseline, size);
    drawParts(page, s, right, s.width - side - widthOf(right, size), top - HEADER.baseline, size);
    const [x0, y0] = s.at(side, top - HEADER.rule), [x1, y1] = s.at(s.width - side, top - HEADER.rule);
    page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: HEADER.thickness, color: BLACK });
  }

  /** Write the values on the cover page; N: Num. Pages (0: left blank). lenient (the preview): a value that
   *  is not valid or does not fit is left blank. Otherwise (the PDFs) the values were already validated and
   *  one that does not fit throws (error.field). */
  function fillCover(page, layout, values, N, font, lenient) {
    const errors = lenient ? validate(values) : {};
    const put = (key, text, spot) => {
      if (errors[key] || !text) return;
      try { write(page, font, key, text, spot); } catch (e) { if (!lenient) throw e; }
    };
    for (const k of TEXT_KEYS) put(k, clean(values[k]), layout.fields[k]);
    put("date", formatDate(values.date), layout.fields.date);
    if (N) put("numPages", String(N), layout.fields.numPages);
    if (TYPES.includes(values.examType)) cross(page, layout.boxes[values.examType.toLowerCase()]);
    if (values.examType === "Other") put("otherText", clean(values.otherText), layout.otherLine);
  }

  /** The cover alone, filled with whatever values are valid so far, for the preview: -> PDF bytes (one
   *  page). pages: the exam's pages (Num. Pages = pages + 1, and "Page 1 of N"); 0 leaves them blank. */
  async function previewCover({ coverBytes, layout, values, pages = 0 }) {
    const cover = await PDFLib.PDFDocument.load(coverBytes);
    const out = await PDFLib.PDFDocument.create();
    const [page] = await out.copyPages(cover, [0]);
    out.addPage(page);
    const regular = await out.embedFont(PDFLib.StandardFonts.Helvetica);
    const bold = await out.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const N = pages > 0 ? pages + 1 : 0;
    fillCover(page, layout, values || {}, N, regular, true);
    if (N) footer(page, 1, N, regular, bold);
    return out.save();
  }

  /** The cover (filled in) + the exam's pages, each with the header, all numbered. -> {bytes, pages}.
   *  version: shown in the header ("v01"; "" for none). whiteout: [{page, box: {x, y, w, h}}] (exam page,
   *  from 1; box in that page's PDF coordinates), as EC.files.ownHeaderFooter gives them: painted white
   *  before the header and footer, to hide the exam's own. Nothing is scaled. Throws an Error if the values
   *  are not valid, the exam cannot be opened, or a value does not fit (error.field names it). */
  async function buildExam({ coverBytes, layout, values, examBytes, version = "", whiteout = [] }) {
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
    fillCover(coverPage, layout, values, N, regular, false);
    out.getPages().forEach((page, i) => {
      for (const { box } of whiteout.filter((w) => w.page === i)) {  // exam page i is page i + 1 here
        page.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, color: WHITE, borderWidth: 0 });
      }
      if (i > 0) header(page, values, version, regular, bold);
      footer(page, i + 1, N, regular, bold);
    });
    return { bytes: await out.save(), pages: N };
  }

  // "Answer sheet only": the cover's professor box (EC.C.PROF_BOX, with the logo) goes on top of page 1 of
  // the sheet, top pt below its top edge and centred; gap: what must stay free under it (EC.files.sheetRoom).
  const SHEET = { top: 20, gap: 6 };

  /** The answer sheet with the professor box filled in on top of page 1 (no cover page, no exam rules), the
   *  usual header on any other page, and "Page n of N" on all. Num. Pages: the sheet's pages. Same arguments
   *  and result as buildExam; it does not check that the box has room (EC.files.sheetRoom does). */
  async function buildSheet({ coverBytes, layout, values, examBytes, version = "", whiteout = [] }) {
    const errors = validate(values);
    const first = Object.keys(errors)[0];
    if (first) { const e = new Error(errors[first]); e.field = first; throw e; }
    const exam = await loadExam(examBytes);
    const N = exam.getPageCount();

    const cover = await PDFLib.PDFDocument.load(coverBytes);  // filled in here, then its box is copied
    const coverPage = cover.getPage(0);
    fillCover(coverPage, layout, values, N, await cover.embedFont(PDFLib.StandardFonts.Helvetica), false);
    await cover.flush();  // writes the font, so that embedPage copies it

    const out = await PDFLib.PDFDocument.create();
    for (const p of await out.copyPages(exam, exam.getPageIndices())) out.addPage(p);
    const B = EC.C.PROF_BOX;
    const box = await out.embedPage(coverPage, { left: B.left, bottom: B.bottom, right: B.right, top: B.top });
    const regular = await out.embedFont(PDFLib.StandardFonts.Helvetica);
    const bold = await out.embedFont(PDFLib.StandardFonts.HelveticaBold);
    out.getPages().forEach((page, i) => {
      for (const { box: w } of whiteout.filter((x) => x.page === i + 1)) {  // exam page i + 1 is page i here
        page.drawRectangle({ x: w.x, y: w.y, width: w.w, height: w.h, color: WHITE, borderWidth: 0 });
      }
      if (i === 0) {
        const s = seen(page);
        const [x, y] = s.at((s.width - box.width) / 2, s.height - SHEET.top - box.height);
        page.drawPage(box, { x, y, rotate: PDFLib.degrees(s.rot) });
      } else header(page, values, version, regular, bold);
      footer(page, i + 1, N, regular, bold);
    });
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

  return { HEADER, SHEET, OPTIONS, programYears, academicYears, formatDate, validate, previewCover, buildExam, buildSheet, buildAll };
})();

// The exam PDFs the user chose: which are used and in what order, the names of the PDFs the app writes,
// and the warnings shown next to each exam (they never stop the app). No DOM.
globalThis.EC = globalThis.EC || {};

EC.files = (() => {
  const SUFFIX = "-with-cover.pdf";
  const stem = (name) => name.replace(/\.pdf$/i, "");
  const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

  /** names -> {keep, skipped: [{name, reason}]}: keep in natural order (v2 before v10). */
  function prepare(names) {
    const keep = [], skipped = [], seen = new Set();
    for (const name of [...names].sort(natural)) {
      const lower = name.toLowerCase();
      if (!lower.endsWith(".pdf")) skipped.push({ name, reason: "not a PDF" });
      else if (lower.endsWith(SUFFIX)) skipped.push({ name, reason: "already has the cover (made by this app)" });
      else if (seen.has(lower)) skipped.push({ name, reason: "same name as another file: only the first one is used" });
      else { seen.add(lower); keep.push(name); }
    }
    return { keep, skipped };
  }

  /** "exam-v01.pdf" -> "exam-v01-with-cover.pdf" */
  const outputName = (name) => stem(name) + SUFFIX;

  /** "midterm-v01.pdf" -> "v01": the version at the end of the name, after - _ space or . (or the whole name),
   *  as written; "" if there is none ("final-2.pdf", "final-dev2.pdf"). Shown in the page header. */
  function version(name) {
    const m = /(?:^|[-_ .])(v\d+)$/i.exec(stem(name));
    return m ? m[1] : "";
  }

  /** The PDF with every version: the names' common start without the version part, e.g.
   *  "midterm-v01.pdf", "midterm-v02.pdf" -> "midterm-all-with-cover.pdf"; "exams-all-…" if nothing is left. */
  function allName(names) {
    const stems = names.map(stem);
    let p = stems.length ? stems[0] : "";
    for (const s of stems) while (!s.startsWith(p)) p = p.slice(0, -1);
    p = p.replace(/\d+$/, "")               // the version number, or the part of it they share
         .replace(/(^|[-_ .])v$/i, "$1")    // a "v" that starts it (not the v of a word such as "dev")
         .replace(/[-_ .]+$/, "");
    return `${p || "exams"}-all${SUFFIX}`;
  }

  // ---------- the exam's own header and footer ----------
  // Lines of text near the top or bottom edge that the app covers with white before writing its own header
  // and footer. Only lines that are clearly a header or footer: see ownHeaderFooter.
  const ZONE = 70.87;     // 25 mm from the top or bottom edge of the visible page
  const SAME_PLACE = 2;   // pt: "the same place" on two pages
  const REACH = 10;       // pt: how far a box goes toward the body (a rule under a header, over a footer)
  const CLEAR = 1.5;      // pt: what a box leaves around its line, and before the next line of text
  const key = (s) => String(s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, "");

  /** The lines of text of a page: items on the same baseline, left to right, with their top and bottom.
   *  parts: the line cut where there is a wide gap (over 2 em), e.g. a footer's text and its page number. */
  function textLines(p) {
    const out = [];
    for (const it of [...p.items].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const l = out.find((o) => Math.abs(o.y - it.y) < 0.3 * Math.max(o.size, it.size));
      if (l) { l.items.push(it); l.size = Math.max(l.size, it.size); } else out.push({ y: it.y, size: it.size, items: [it] });
    }
    for (const l of out) {
      l.items.sort((a, b) => a.x - b.x);
      l.text = l.items.reduce((t, it, i) => {
        const prev = l.items[i - 1];
        const gap = prev ? it.x - (prev.x + prev.w) : 0;
        return t + (prev && gap > 0.15 * l.size ? " " : "") + it.str;
      }, "").replace(/\s+/g, " ").trim();
      l.parts = [];  // pdf.js may fill a gap with one wide " " item: gaps are measured between the words
      l.items.filter((it) => it.str.trim()).forEach((it, i, words) => {
        const prev = words[i - 1], gap = prev ? it.x - (prev.x + prev.w) : 0;
        if (!prev || gap > 2 * l.size) l.parts.push(it.str);
        else l.parts[l.parts.length - 1] += (gap > 0.15 * l.size || /\s$/.test(prev.str) ? " " : "") + it.str;
      });
      l.parts = l.parts.map((t) => t.replace(/\s+/g, " ").trim());
      l.top = l.y + 0.8 * l.size;
      l.bottom = l.y - 0.25 * l.size;
    }
    return out.filter((l) => l.text);
  }

  /** "Page 2/6", "2/6", "2 of 6", "Page 2", "2" or "- 2 -" (alone, or ending the line) for page n. */
  function isPageNumber(text, n) {
    const m = /^(?:page\s*)?(\d+)(?:\s*(?:\/|of)\s*\d+)?$/i.exec(text) ||
              /(?:^|\s)page\s*(\d+)(?:\s*(?:\/|of)\s*\d+)?$/i.exec(text) ||
              /^[-–—]\s*(\d+)\s*[-–—]$/.exec(text);
    return !!m && +m[1] === n;
  }

  /** What must be the same on every page for a line to be a running header or footer: its text with the
   *  page's own number taken out ("Page 2/6", "2 of 6", or a part that is just the number), nothing else. */
  function runKey(l, n) {
    return key(l.parts.map((t) => (isPageNumber(t, n) ? "#" : t
      .replace(new RegExp(`page\\s*${n}(?!\\d)`, "gi"), "page#")
      .replace(new RegExp(`(^|\\D)${n}(\\s*(?:\\/|of)\\s*\\d+)`, "gi"), "$1#$2"))).join("|"));
  }

  /** doc: EC.pdftext.read of an exam; course: the Course of step 2.
   *  -> [{page, where: "header"|"footer", text, box: {x, y, w, h}}]: on unrotated pages, the lines within
   *  25 mm of the top or bottom edge that (1) repeat in the same place on two or more pages (the same text
   *  but for the page's own number), (2) are that page's number, or (3) start with the Course. Never a line
   *  with a blank to fill in ("Name: ____"). box (PDF coordinates of the page): the line's band across the
   *  whole page, reaching up to 10 pt toward the body without touching the next line. */
  function ownHeaderFooter(doc, course) {
    const c = key(course);
    const cand = [];
    doc.pages.forEach((p, i) => {
      if (p.rotate % 360 !== 0) return;
      const y0 = p.y0 || 0, top = y0 + p.h;
      const all = textLines(p);
      for (const l of all) {
        const where = top - l.top < ZONE ? "header" : l.bottom - y0 < ZONE ? "footer" : null;
        if (where && !/_{3,}/.test(l.text)) {
          cand.push({ i, p, all, l, where, dist: where === "header" ? top - l.y : l.y - y0, k: runKey(l, i + 1) });
        }
      }
    });
    const repeated = (a) => a.k.length >= 4 && cand.some((b) => b.i !== a.i && b.where === a.where && b.k === a.k &&
                                                                 Math.abs(b.dist - a.dist) <= SAME_PLACE);
    const found = [];
    for (const a of cand) {
      const { i, p, all, l, where } = a;
      if (!(repeated(a) || isPageNumber(l.text, i + 1) || (c.length >= 4 && key(l.text).startsWith(c)))) continue;
      const y0 = p.y0 || 0, top = y0 + p.h;
      let lo, hi;
      if (where === "header") {
        const next = Math.max(-Infinity, ...all.filter((o) => o.top < l.bottom).map((o) => o.top));
        hi = l.top + CLEAR;
        lo = Math.min(l.bottom - CLEAR, Math.max(l.bottom - REACH, next + CLEAR));
      } else {
        const prev = Math.min(Infinity, ...all.filter((o) => o.bottom > l.top).map((o) => o.bottom));
        lo = l.bottom - CLEAR;
        hi = Math.max(l.top + CLEAR, Math.min(l.top + REACH, prev - CLEAR));
      }
      lo = Math.max(lo, y0); hi = Math.min(hi, top);
      found.push({ page: i + 1, where, text: l.text, box: { x: p.x0 || 0, y: lo, w: p.w, h: hi - lo } });
    }
    return found;
  }

  /** "page 2", "pages 2–5", "pages 2, 4" */
  function pagesText(pages) {
    const ranges = [];
    for (const n of [...pages].sort((a, b) => a - b)) {
      const r = ranges[ranges.length - 1];
      if (r && n === r[1] + 1) r[1] = n; else ranges.push([n, n]);
    }
    return (pages.length === 1 ? "page " : "pages ") + ranges.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(", ");
  }

  /** What ownHeaderFooter found, for the Notes column; "" if nothing. */
  function removedNote(found) {
    const groups = [];
    for (const f of found) {
      const k = f.where + "|" + key(f.text).replace(/\d+/g, "#");
      let g = groups.find((o) => o.k === k);
      if (!g) groups.push((g = { k, where: f.where, text: f.text, pages: [] }));
      if (!g.pages.includes(f.page)) g.pages.push(f.page);
    }
    if (!groups.length) return "";
    const short = (t) => (t.length > 50 ? t.slice(0, 49) + "…" : t);
    const parts = groups.map((g) => `${g.where} on ${pagesText(g.pages)} (“${short(g.text)}”)`);
    const list = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
    return `Removes its own ${list}.`;
  }

  /** doc: EC.pdftext.read of an exam -> the warnings to show next to it ([] if none). removed: what
   *  ownHeaderFooter found and the app covers; text there no longer counts. sheet ("Answer sheet only"):
   *  no cover to match in size, and page 1 gets the IE box instead of the header (sheetRoom checks it). */
  function examWarnings(doc, removed = [], { sheet = false } = {}) {
    const out = [];
    const listed = (pages) => (pages.length === 1 ? "page " : "pages ") + pages.join(", ");
    const covered = (i, it) => removed.some((r) => r.page === i + 1 && it.y >= r.box.y && it.y <= r.box.y + r.box.h);
    const visible = (p, i) => p.items.filter((it) => !covered(i, it));
    const numbered = doc.pages.some((p, i) => /Page\s*\d+\s*(\/|of)\s*\d+/i.test(visible(p, i).map((it) => it.str).join(" ")));
    if (numbered) {
      out.push("It already has page numbers (e.g. \"Page 2/6\"): the result will have two numberings. " +
               "Remove them from the exam.");
    }
    const [W, H] = EC.C ? EC.C.A4 : [595.28, 841.89];
    const notA4 = [], rotated = [], underHeader = [];
    doc.pages.forEach((p, i) => {
      const [s, l] = [Math.min(p.w, p.h), Math.max(p.w, p.h)];
      if (!sheet && (Math.abs(s - W) > 2 || Math.abs(l - H) > 2)) notA4.push(i + 1);
      // Text whose top (about 3/4 of its size above the baseline) is in the strip where the header goes.
      // Only upright pages (rotated ones have their own warning); only text, not drawings or images.
      const top = (p.y0 || 0) + p.h;
      const high = (it) => it.str.trim() && it.y < top && top - (it.y + 0.75 * it.size) < EC.assemble.HEADER.clear;
      if (p.rotate % 360 !== 0) rotated.push(i + 1);
      else if (!(sheet && i === 0) && visible(p, i).some(high)) underHeader.push(i + 1);
    });
    if (notA4.length) out.push(`Not A4: ${listed(notA4)}. It will print at a different size from the cover.`);
    if (rotated.length) out.push(`Turned sideways (rotated): ${listed(rotated)}. Check how it looks before printing.`);
    if (underHeader.length) {
      out.push(`Text in the top 12 mm on ${listed(underHeader)}: the header the app adds there would cover it. ` +
               "Leave the top 1.4 cm of each page empty.");
    }
    return out;
  }

  /** "Answer sheet only": is there room for the professor box at the top of page 1? -> {ok, free, need, why}:
   *  free, the pt from the top edge to the first text (only text: drawings and images are not seen); need,
   *  what the box takes (EC.assemble.SHEET and EC.C.PROF_BOX); why, the reason when it does not fit. Text
   *  the app covers (removed, as for examWarnings) does not count. */
  function sheetRoom(doc, removed = []) {
    const B = EC.C.PROF_BOX, S = EC.assemble.SHEET;
    const need = S.top + (B.top - B.bottom) + S.gap;
    const p = doc.pages[0];
    const sideways = p.rotate % 180 !== 0;
    const width = sideways ? p.h : p.w;
    const covered = (it) => removed.some((r) => r.page === 1 && it.y >= r.box.y && it.y <= r.box.y + r.box.h);
    const top = (p.y0 || 0) + p.h;
    const tops = sideways ? [] : p.items.filter((it) => it.str.trim() && !covered(it)).map((it) => top - (it.y + 0.75 * it.size));
    const free = tops.length ? Math.max(0, Math.min(...tops)) : (sideways ? 0 : p.h);
    const cm = (pt) => (pt / 72 * 2.54).toFixed(1).replace(/\.0$/, "");
    let why = "";
    if (sideways) why = "page 1 is turned sideways (rotated): the IE box goes only on upright pages";
    else if (width < B.right - B.left) why = `page 1 is too narrow for the IE box (${cm(B.right - B.left)} cm wide)`;
    else if (free < need) why = `the IE box needs the top ${cm(need)} cm of page 1 empty; its text starts ${cm(free)} cm from the top`;
    return { ok: !why, free, need, why };
  }

  return { prepare, outputName, version, allName, ownHeaderFooter, removedNote, examWarnings, sheetRoom };
})();

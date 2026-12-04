// Where each value goes on the blank cover the user loaded, from the cover's own text (EC.pdftext) and
// the measurements in EC.C (constants.js). No DOM. PDF points, origin at the bottom-left.
globalThis.EC = globalThis.EC || {};

EC.locate = (() => {
  const FIELDS = [
    ["program", "Program:"], ["academicYear", "Academic Year:"], ["semester", "Semester:"],
    ["course", "Course:"], ["programYear", "Program Year:"], ["group", "Group:"], ["campus", "Campus:"],
    ["professor", "Professor:"], ["date", "Date:"], ["timeAllowed", "Total time allowed:"],
    ["numPages", "Num. Pages:"],
  ];
  const WORDS = [["quiz", "Quiz"], ["midterm", "Midterm"], ["final", "Final"], ["other", "Other:"]];
  const VALUE_GAP = 3;   // pt between a label and its value
  const NEXT_GAP = 6;    // pt kept before the next label of the row (it starts up to 5 pt after its cell border)
  const TABLE_GAP = 4;   // pt kept before the right border of the table

  /** Every character of the page with its box, in lines (same baseline ± 1 pt), each line split where
   *  the gap between two items is 1.5 × the text size or more. Word may cut a label into several items:
   *  joining them is what lets "Academic " + "Year:" be found. */
  function runs(items) {
    const lines = [];
    for (const it of items.slice().sort((a, b) => b.y - a.y || a.x - b.x)) {
      const line = lines.find((l) => Math.abs(l.y - it.y) < 1);
      if (line) line.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    const out = [];
    const newRun = () => { const r = { chars: [] }; r.text = () => r.chars.map((ch) => ch.c).join(""); out.push(r); return r; };
    for (const line of lines) {
      let run = null;
      for (const it of line.items.sort((a, b) => a.x - b.x)) {
        const end = run && run.chars[run.chars.length - 1].x1;
        if (!run || it.x - end >= 1.5 * it.size || it.x < end - 1) run = newRun();
        else if (it.x - end > 0.15 * it.size && !/\s$/.test(run.text()) && !/^\s/.test(it.str)) {
          run.chars.push({ c: " ", x0: end, x1: it.x, y: it.y, size: it.size });  // a gap that reads as a space
        }
        const n = it.str.length;
        for (let i = 0; i < n; i++) {
          run.chars.push({ c: it.str[i], x0: it.x + (it.w * i) / n, x1: it.x + (it.w * (i + 1)) / n, y: it.y, size: it.size });
        }
      }
    }
    return out;
  }

  const pattern = (label) =>
    new RegExp("(?<![A-Za-z])" + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s*"));

  /** The first (top-most) place where `label` is written: {x0, x1, y, size}, or null. `near` limits
   *  the search to one row: a baseline within half a text size of near.y, to the right of near.x. */
  function find(rs, label, near) {
    const re = pattern(label);
    for (const r of rs) {
      if (near && !(Math.abs(r.chars[0].y - near.y) < 0.5 * near.size)) continue;
      const m = re.exec(r.text());
      if (!m) continue;
      const a = r.chars[m.index], b = r.chars[m.index + m[0].length - 1];
      if (near && a.x0 < near.x) continue;
      return { x0: a.x0, x1: b.x1, y: a.y, size: a.size };
    }
    return null;
  }

  /** page: one page of EC.pdftext.read -> Layout (see the plan). Throws an Error naming what is missing. */
  function findLayout(page) {
    const rs = runs(page.items);
    const chars = rs.flatMap((r) => r.chars).filter((ch) => /\S/.test(ch.c));
    const missing = [];
    const fields = {};
    for (const [key, label] of FIELDS) {
      const l = find(rs, label);
      if (!l) { missing.push(label); continue; }
      const x = l.x1 + VALUE_GAP;
      const next = chars.filter((ch) => Math.abs(ch.y - l.y) < 0.5 * l.size && ch.x0 > l.x1 + 0.5)
                        .reduce((m, ch) => Math.min(m, ch.x0), Infinity);
      const limit = Math.min(next - NEXT_GAP, EC.C.TABLE_RIGHT - TABLE_GAP);
      fields[key] = { x, y: l.y, size: l.size, maxWidth: limit - x };
    }
    const row = EC.C.TYPE_ROW;
    const t = find(rs, row.label);
    if (!t) missing.push(row.label);
    const words = {};
    for (const [key, word] of WORDS) {
      words[key] = t && find(rs, word, { y: t.y, size: t.size, x: t.x1 });
      if (!words[key]) missing.push(word);
    }
    if (missing.length) throw new Error(`This is not the blank exam cover: it lacks ${missing.join(", ")}`);

    const boxes = {};
    for (const [key, word] of WORDS) {
      const d = row.boxes[key];
      boxes[key] = { x: t.x0 + d.dx, y: t.y + d.dy, side: row.side };
      const gap = words[key].x0 - (boxes[key].x + row.side);
      if (gap < -1 || gap > 10) {
        throw new Error(`The box for "${word}" is not where this app expects it: this cover is not the ` +
                        "2026-27 SciTech cover the app was made for.");
      }
    }
    const ol = row.otherLine;
    return { fields, boxes, otherLine: { x: t.x0 + ol.dx, y: t.y + ol.dy, size: words.other.size, maxWidth: ol.maxWidth } };
  }

  /** doc: EC.pdftext.read of the cover the user loaded -> Layout. Throws an Error that says what is wrong. */
  function checkCover(doc) {
    if (doc.numPages !== 1) throw new Error(`The cover must be 1 page; this PDF has ${doc.numPages} pages.`);
    const page = doc.pages[0];
    const [W, H] = EC.C.A4;
    if (Math.abs(page.w - W) > 2 || Math.abs(page.h - H) > 2 || page.rotate % 360 !== 0) {
      throw new Error(`The cover must be an upright A4 page (595 × 842 pt); this one is ` +
                      `${Math.round(page.w)} × ${Math.round(page.h)} pt${page.rotate % 360 ? ", rotated" : ""}.`);
    }
    const numbered = /Page\s*\d[^]{0,12}/.exec(page.items.map((it) => it.str).join(" "));
    if (numbered) {
      throw new Error(`The cover already has a page number ("${numbered[0].trim()}"): load the blank cover, ` +
                      "without one. The app writes the page numbers.");
    }
    return findLayout(page);
  }

  return { findLayout, checkCover };
})();

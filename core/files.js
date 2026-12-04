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

  /** doc: EC.pdftext.read of an exam -> the warnings to show next to it ([] if none). */
  function examWarnings(doc) {
    const out = [];
    const listed = (pages) => (pages.length === 1 ? "page " : "pages ") + pages.join(", ");
    const numbered = doc.pages.some((p) => /Page\s*\d+\s*(\/|of)\s*\d+/i.test(p.items.map((it) => it.str).join(" ")));
    if (numbered) {
      out.push("It already has page numbers (e.g. \"Page 2/6\"): the result will have two numberings. " +
               "Remove them from the exam.");
    }
    const [W, H] = EC.C ? EC.C.A4 : [595.28, 841.89];
    const notA4 = [], rotated = [], underHeader = [];
    doc.pages.forEach((p, i) => {
      const [s, l] = [Math.min(p.w, p.h), Math.max(p.w, p.h)];
      if (Math.abs(s - W) > 2 || Math.abs(l - H) > 2) notA4.push(i + 1);
      // Text whose top (about 3/4 of its size above the baseline) is in the strip where the header goes.
      // Only upright pages (rotated ones have their own warning); only text, not drawings or images.
      const top = (p.y0 || 0) + p.h;
      const high = (it) => it.str.trim() && it.y < top && top - (it.y + 0.75 * it.size) < EC.assemble.HEADER.clear;
      if (p.rotate % 360 !== 0) rotated.push(i + 1);
      else if (p.items.some(high)) underHeader.push(i + 1);
    });
    if (notA4.length) out.push(`Not A4: ${listed(notA4)}. It will print at a different size from the cover.`);
    if (rotated.length) out.push(`Turned sideways (rotated): ${listed(rotated)}. Check how it looks before printing.`);
    if (underHeader.length) {
      out.push(`Text in the top 12 mm on ${listed(underHeader)}: the header the app adds there would cover it. ` +
               "Leave the top 1.4 cm of each page empty.");
    }
    return out;
  }

  return { prepare, outputName, version, allName, examWarnings };
})();

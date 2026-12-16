/* Page logic: the blank cover, the exam details, the exam PDFs, and making the PDFs. All local. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const canPickDir = "showDirectoryPicker" in window;
  const KEYS = ["program", "academicYear", "semester", "course", "programYear", "group", "campus", "examType",
                "otherText", "professor", "timeAllowed", "date"];

  const state = {
    cover: null,   // {bytes, name, layout, isDefault}
    exams: [],     // [{name, bytes, pages, doc, error}] in natural order (doc: its text, EC.pdftext.read)
    skipped: [],   // [{name, reason}]
    loading: false,  // reading exam PDFs: Make waits for the whole list
    busy: false,     // making the PDFs: the cover and the list stay as they are until it ends
  };
  let examSeq = 0;   // the latest pick of exam PDFs wins; an earlier one still being read is dropped
  let notesKey = "", notesTimer = 0;  // the Course and the checkbox the Notes were written for

  /** Make is only possible with the whole list read and no run going on. */
  function syncButtons() {
    $("make").disabled = state.loading || state.busy;
    $("pick-exams").disabled = $("pick-cover").disabled = state.busy;
  }

  // ---------- helpers ----------
  function log(el, cls, text) {
    el.hidden = false;
    const d = document.createElement("div");
    d.className = cls; d.textContent = text;
    el.appendChild(d);
  }
  function clear(el) { el.innerHTML = ""; el.hidden = true; }
  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const isAbort = (e) => e && e.name === "AbortError";
  const message = (e) => (e && e.message) || String(e);
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  function dropZone(id, onFiles) {
    const zone = $(id);
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault(); zone.classList.remove("over");
      if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
    });
  }

  // ---------- step 1: the cover ----------
  // The site's own blank cover (EC.C.DEFAULT) is used unless this browser keeps a different one that the
  // user chose. A kept cover identical to the default is forgotten, so a newer default reaches everyone.
  let coverSeq = 0;  // the latest cover asked for wins (a pick made while another is still loading)
  const DEFAULT = (EC.C && EC.C.DEFAULT) || {};
  const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  /** The site's default cover: {bytes, name}, or null when the page cannot read it (opened from disk:
   *  browsers refuse to read files from a page on file://, so it is not even tried). */
  async function fetchDefault() {
    if (!DEFAULT.cover || location.protocol === "file:") return null;
    try {
      const r = await fetch(DEFAULT.cover, { cache: "no-cache" });
      if (!r.ok) return null;
      return { bytes: new Uint8Array(await r.arrayBuffer()), name: DEFAULT.cover.split("/").pop() };
    } catch (e) {
      return null;
    }
  }

  /** source: "default" (the site's), "kept" (this browser's) or "picked" (just chosen). */
  async function useCover(bytes, name, source) {
    const out = $("cover-log");
    const seq = ++coverSeq;
    try {
      const layout = EC.locate.checkCover(await EC.pdftext.read(bytes));
      if (seq !== coverSeq) return;
      clear(out);
      state.cover = { bytes, name, layout, isDefault: source === "default" };
      if (source === "picked") await EC.store.saveCover(bytes, name);
      if (source === "default") await EC.store.clearCover();
      log(out, "ok", source === "default" ? `✓ Default cover: ${name} (from this site).`
                     : `✓ Your cover: ${name || "blank cover"}${source === "kept" ? " (kept in this browser)" : ""}.`);
      if (source === "picked" && !EC.store.persistent) {
        log(out, "warn", "⚠ This browser does not keep files for this page: you will have to choose the cover " +
                         "again next time. The PDFs are made all the same.");
      }
      syncCover();
      schedulePreview();
    } catch (e) {
      if (seq !== coverSeq) return;
      clear(out);
      log(out, "err", `✗ ${name}: ${message(e)}`);
      if (state.cover) log(out, "", `The cover in use is still ${state.cover.name || "the previous one"}.`);
    }
  }

  async function pickCover(files) {
    if (state.busy) return;  // the PDFs being made keep the cover they started with
    const f = files[0];
    if (f) await useCover(new Uint8Array(await f.arrayBuffer()), f.name, "picked");
  }

  async function useDefault() {
    if (state.busy) return;
    const def = await fetchDefault();
    if (def) await useCover(def.bytes, def.name, "default");
    else log($("cover-log"), "err", "✗ The default cover cannot be read when the page is opened from disk: " +
                                    `choose ${DEFAULT.cover} from the app's folder with Change cover….`);
  }

  async function startCover() {
    const [kept, def] = await Promise.all([EC.store.loadCover(), fetchDefault()]);
    if (coverSeq !== 0) return;  // the user chose a cover meanwhile
    if (kept && !(def && sameBytes(kept.bytes, def.bytes))) return useCover(kept.bytes, kept.name, "kept");
    if (def) return useCover(def.bytes, def.name, "default");
    log($("cover-log"), "warn", "⚠ Opened from disk, this page cannot load its own cover: choose " +
                                `${DEFAULT.cover || "the blank cover PDF"} from the app's folder with Change cover….`);
  }

  /** The buttons that depend on the cover in use. */
  function syncCover() {
    $("preview-cover").disabled = !state.cover;
    $("default-cover").hidden = !state.cover || state.cover.isDefault || !DEFAULT.cover || location.protocol === "file:";
  }

  // The preview: the cover filled with the valid details so far, drawn by pdf.js into a new canvas each
  // time (the latest request wins), with Num. Pages from the first exam that opens.
  let previewSeq = 0, previewTimer = 0;
  function schedulePreview() {
    if ($("cover-preview").hidden) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 250);
  }

  async function renderPreview() {
    if ($("cover-preview").hidden || !state.cover) return;
    const seq = ++previewSeq;
    const box = $("preview-page"), note = $("preview-note");
    const first = state.exams.find((x) => !x.error);
    try {
      const bytes = await EC.assemble.previewCover({ coverBytes: state.cover.bytes, layout: state.cover.layout,
                                                    values: readValues(), pages: first ? first.pages : 0 });
      const task = pdfjsLib.getDocument({ data: bytes, isEvalSupported: false, verbosity: 0 });
      try {
        const page = await (await task.promise).getPage(1);
        const width = box.clientWidth || 600;
        const ratio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * ratio });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Preview of the cover with the exam details");
        await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
        if (seq !== previewSeq) return;
        box.replaceChildren(canvas);
      } finally {
        await task.destroy();
      }
      note.textContent = (first ? `Num. Pages and "Page 1 of N" for ${first.name}. `
                                : "Num. Pages is filled in once you choose the exam PDFs (step 3). ") +
                         "Fields that are empty or not valid yet are left blank.";
    } catch (e) {
      if (seq === previewSeq) note.textContent = `The preview cannot be shown: ${message(e)}`;
    }
  }

  function togglePreview() {
    const panel = $("cover-preview"), open = panel.hidden;
    panel.hidden = !open;
    $("preview-cover").textContent = open ? "Hide preview" : "Preview";
    $("preview-cover").setAttribute("aria-expanded", String(open));
    if (open) renderPreview();
  }

  // ---------- step 2: exam details ----------
  function readValues() {
    const form = $("values");
    const v = {};
    for (const k of KEYS) {
      if (k === "examType") v.examType = (form.querySelector('input[name="examType"]:checked') || {}).value || "";
      else v[k] = form.elements[k].value;
    }
    return v;
  }

  // The dropdowns (Program, Academic Year, Semester, Program Year, Campus): each one sets the text box after
  // it, which holds the value (readValues and the storage read only the box). "Other…" shows the box to type
  // a value that is not in the list; a kept value that is not in the list comes back as Other.
  const OTHER = "\u0000other";
  const O = EC.assemble.OPTIONS;
  const listed = (xs) => xs.map((x) => ({ label: x, value: x }));
  const CHOICES = {
    program: () => O.program,
    academicYear: () => listed(EC.assemble.academicYears()),
    semester: () => listed(O.semester),
    programYear: () => listed(EC.assemble.programYears($("v-program").value)),
    campus: () => listed(O.campus),
  };
  const DROPS = Object.keys(CHOICES);
  const flat = (k) => CHOICES[k]().flatMap((x) => x.items || [x]).map((x) => x.value);

  function option(label, value) {
    const o = document.createElement("option");
    o.textContent = label; o.value = value;
    return o;
  }

  /** Fill dropdown k with its choices and show the value its box holds (Other if it is not listed). */
  function buildDrop(k) {
    const sel = $(`s-${k}`), box = $(`v-${k}`);
    const wasOther = sel.value === OTHER;
    sel.replaceChildren(option("Choose…", ""));
    for (const c of CHOICES[k]()) {
      if (!c.items) { sel.append(option(c.label, c.value)); continue; }
      const g = document.createElement("optgroup");
      g.label = c.label;
      g.append(...c.items.map((x) => option(x.label, x.value)));
      sel.append(g);
    }
    sel.append(option("Other…", OTHER));
    const v = box.value;
    if (flat(k).includes(v) && !(wasOther && v)) sel.value = v;
    else sel.value = v || wasOther ? OTHER : "";
    box.hidden = sel.value !== OTHER;
  }

  function pickDrop(k) {
    const sel = $(`s-${k}`), box = $(`v-${k}`);
    box.hidden = sel.value !== OTHER;
    box.value = sel.value === OTHER ? "" : sel.value;
    if (sel.value === OTHER) box.focus();
    if (k === "program") {  // its Program Years; a year the new program does not have is cleared
      const year = $("v-programYear");
      const years = EC.assemble.programYears(box.value);
      if ($("s-programYear").value !== OTHER && !years.includes(year.value)) year.value = years.length === 1 ? years[0] : "";
      buildDrop("programYear");
    }
  }

  function fillValues(v) {
    if (!v) { DROPS.forEach(buildDrop); return; }
    const form = $("values");
    for (const k of KEYS) {
      if (k === "examType") {
        const r = form.querySelector(`input[name="examType"][value="${CSS.escape(String(v.examType || ""))}"]`);
        if (r) r.checked = true;
      } else if (typeof v[k] === "string") form.elements[k].value = v[k];
    }
    DROPS.forEach(buildDrop);  // Program first: Program Year's list depends on it
    syncOther();
  }

  function syncOther() {
    const other = $("values").querySelector('input[name="examType"][value="Other"]').checked;
    $("v-otherText").disabled = !other;
  }

  function showErrors(errors) {
    for (const k of KEYS) {
      const el = $(`e-${k}`), input = k === "examType" ? null : $(`v-${k}`);
      el.textContent = errors[k] || "";
      if (input) input.setAttribute("aria-invalid", errors[k] ? "true" : "false");
      if (DROPS.includes(k)) $(`s-${k}`).setAttribute("aria-invalid", errors[k] ? "true" : "false");
    }
    const first = KEYS.find((k) => errors[k]);
    if (first) {
      const box = first === "examType" ? null : $(`v-${first}`);
      const input = first === "examType" ? $("values").querySelector('input[name="examType"]')
                  : box.hidden ? $(`s-${first}`) : box;
      input.focus();
      input.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  // ---------- step 3: the exam PDFs ----------
  async function pickExams(files) {
    if (state.busy) return;  // the PDFs being made keep the list they started with
    const seq = ++examSeq;
    const byName = new Map(files.map((f) => [f.name, f]));
    const { keep, skipped } = EC.files.prepare(files.map((f) => f.name));
    const exams = [];
    const status = $("exams-status");
    state.loading = true; syncButtons();
    status.hidden = false;
    try {
      for (const name of keep) {
        status.textContent = `Reading the exam PDFs: ${exams.length + 1} of ${keep.length}…`;
        const bytes = new Uint8Array(await byName.get(name).arrayBuffer());
        const exam = { name, bytes, pages: 0, doc: null, error: "" };
        try {
          exam.doc = await EC.pdftext.read(bytes);
          exam.pages = exam.doc.numPages;
        } catch (e) {
          exam.error = `This PDF cannot be opened (${message(e)}).`;
        }
        if (seq !== examSeq) return;  // another pick came after this one
        exams.push(exam);
      }
      state.exams = exams;
      state.skipped = skipped;
    } finally {
      if (seq === examSeq) {
        state.loading = false; syncButtons();
        status.hidden = true;
        refreshExams();
        schedulePreview();
      }
    }
  }

  /** Exam x with this Course and the boxes of step 3 ("Remove each exam's own header and footer", "Answer
   *  sheet only"): what the app covers (EC.files.ownHeaderFooter), the note that says so, the warnings that
   *  are left, and for an answer sheet whether the IE box has room (EC.files.sheetRoom; null otherwise). */
  function examNotes(x, course, strip, sheet) {
    const removed = strip ? EC.files.ownHeaderFooter(x.doc, course) : [];
    return { removed, note: EC.files.removedNote(removed), warnings: EC.files.examWarnings(x.doc, removed, { sheet }),
             room: sheet ? EC.files.sheetRoom(x.doc, removed) : null };
  }
  const blocked = (n) => n.room && !n.room.ok;
  const noteText = (head, n) => [head, blocked(n) ? `✗ Not possible: ${n.room.why}.` : "", n.note,
                                 ...n.warnings.map((w) => `⚠ ${w}`)].filter(Boolean).join(" ");
  const boxes = () => $("strip-own").checked + "\n" + $("sheet-only").checked;

  /** Rewrites the Notes when the Course or the box changed (not while the PDFs are being made). */
  function scheduleNotes() {
    clearTimeout(notesTimer);
    notesTimer = setTimeout(() => {
      if (!state.busy && readValues().course + "\n" + boxes() !== notesKey) refreshExams();
    }, 250);
  }

  function refreshExams() {
    const course = readValues().course, strip = $("strip-own").checked, sheet = $("sheet-only").checked;
    notesKey = course + "\n" + boxes();
    $("th-total").textContent = sheet ? "With the IE box" : "With cover";
    const body = $("exams").querySelector("tbody");
    body.innerHTML = "";
    const row = (cls, cells) => {
      const tr = document.createElement("tr");
      tr.className = cls;
      cells.forEach(([text, c]) => { const td = document.createElement("td"); td.textContent = text; if (c) td.className = c; tr.appendChild(td); });
      body.appendChild(tr);
      return tr;
    };
    for (const x of state.exams) {
      const n = x.error ? null : examNotes(x, course, strip, sheet);
      const notes = x.error ? `✗ ${x.error}` : noteText("", n);
      const total = x.error || blocked(n) ? "–" : String(sheet ? x.pages : x.pages + 1);
      const tr = row(x.error || blocked(n) ? "st-err" : n.warnings.length ? "st-warn" : "st-ok",
                     [[x.name], [x.error ? "–" : String(x.pages), "n"], [total, "n"], [notes]]);
      tr.dataset.name = x.name;
    }
    for (const s of state.skipped) row("st-skip", [[s.name], ["", "n"], ["", "n"], [`Skipped: ${s.reason}.`]]);
    $("exams-wrap").hidden = !(state.exams.length || state.skipped.length);
  }

  function markExam(name, cls, note) {
    const tr = [...$("exams").querySelectorAll("tbody tr")].find((r) => r.dataset.name === name);
    if (!tr) return;
    tr.className = cls;
    tr.lastChild.textContent = note;
  }

  // ---------- step 4: make the PDFs ----------
  async function make() {
    if (state.busy || state.loading) return;
    const out = $("make-log"), bar = $("progress");
    clear(out);
    const values = readValues();
    const errors = EC.assemble.validate(values);
    showErrors(errors);
    const cover = state.cover;  // the one this run uses, whatever happens to the page meanwhile
    if (!cover) { log(out, "err", "✗ Choose the blank cover first (step 1)."); return; }
    if (Object.keys(errors).length) { log(out, "err", "✗ Fill in the exam details (step 2)."); return; }
    const exams = state.exams.filter((x) => !x.error);
    if (!exams.length) { log(out, "err", "✗ Choose at least one exam PDF that opens (step 3)."); return; }
    const strip = $("strip-own").checked, sheet = $("sheet-only").checked;
    EC.store.saveValues(values);

    let dir = null;
    if (canPickDir) {
      try {
        dir = await window.showDirectoryPicker({ id: "exam-cover", mode: "readwrite" });
      } catch (e) { if (!isAbort(e)) log(out, "err", `✗ ${message(e)}`); return; }
    }

    state.busy = true; syncButtons();
    const total = exams.length + (exams.length > 1 ? 1 : 0);
    let done = 0;
    bar.hidden = false; bar.max = total; bar.value = 0;
    const zip = dir ? null : new JSZip();
    const put = async (name, bytes) => {
      if (dir) {
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(bytes); await w.close();
      } else zip.file(name, bytes);
    };
    const made = [], failed = [];
    try {
      for (const x of exams) {
        try {
          const n = examNotes(x, values.course, strip, sheet);
          if (blocked(n)) throw new Error(`Not possible: ${n.room.why}.`);
          const { bytes, pages } = await EC.assemble[sheet ? "buildSheet" : "buildExam"]({
            coverBytes: cover.bytes, layout: cover.layout, values, examBytes: x.bytes, version: EC.files.version(x.name),
            whiteout: n.removed });
          const name = EC.files.outputName(x.name);
          await put(name, bytes);
          made.push({ name: x.name, bytes });
          markExam(x.name, n.warnings.length ? "st-warn" : "st-ok", noteText(`✓ ${name} (${plural(pages, "page")})`, n));
        } catch (e) {
          if (e && e.field) { showErrors({ [e.field]: e.message }); throw e; }  // the same for every file
          failed.push(x.name);
          markExam(x.name, "st-err", `✗ ${message(e)}`);
        }
        bar.value = ++done;
        await tick();
      }
      if (made.length > 1) {
        const allName = EC.files.allName(made.map((m) => m.name));
        await put(allName, await EC.assemble.buildAll(made.map((m) => m.bytes)));
        bar.value = ++done;
      }
      if (made.length && zip) {
        const zipName = EC.files.allName(made.map((m) => m.name)).replace(/-all-with-cover\.pdf$/, "-with-cover.zip");
        download(zipName, await zip.generateAsync({ type: "uint8array" }), "application/zip");
      }
      const files = made.length + (made.length > 1 ? 1 : 0);
      if (made.length) {
        log(out, "ok", `✓ ${plural(files, "PDF")} ${dir ? `written to the "${dir.name}" folder` : "downloaded as a ZIP"}` +
                       (made.length > 1 ? `, including ${EC.files.allName(made.map((m) => m.name))}.` : "."));
      }
      if (failed.length) log(out, "err", `✗ Not made: ${failed.join(", ")} (see step 3).`);
    } catch (e) {
      log(out, "err", `✗ ${message(e)}`);
    } finally {
      state.busy = false; syncButtons();
      scheduleNotes();  // the Course or the box may have changed during the run
    }
  }

  // ---------- wiring ----------
  $("pick-cover").addEventListener("click", () => $("file-cover").click());
  $("file-cover").addEventListener("change", async (e) => { await pickCover([...e.target.files]); e.target.value = ""; });
  dropZone("drop-cover", pickCover);
  $("preview-cover").addEventListener("click", togglePreview);
  $("default-cover").addEventListener("click", useDefault);
  if (DEFAULT.template) {
    $("template-link").href = DEFAULT.template;
    $("template-link").textContent = DEFAULT.template.split("/").pop();
    $("template-wrap").hidden = false;
  }
  window.addEventListener("resize", schedulePreview);

  for (const k of DROPS) $(`s-${k}`).addEventListener("change", () => pickDrop(k));  // before the form hears it
  $("values").addEventListener("change", (e) => { if (e.target.name === "examType") syncOther(); schedulePreview(); scheduleNotes(); });
  $("values").addEventListener("input", () => { schedulePreview(); scheduleNotes(); });
  $("values").addEventListener("submit", (e) => e.preventDefault());

  $("pick-exams").addEventListener("click", () => $("file-exams").click());
  $("file-exams").addEventListener("change", async (e) => { await pickExams([...e.target.files]); e.target.value = ""; });
  dropZone("drop-exams", pickExams);
  $("strip-own").addEventListener("change", scheduleNotes);
  $("sheet-only").addEventListener("change", scheduleNotes);

  $("make").addEventListener("click", make);
  $("out-where").textContent = canPickDir
    ? "You choose the folder they are written to."
    : "They are downloaded together as a ZIP.";

  fillValues(EC.store.loadValues());
  startCover();
})();

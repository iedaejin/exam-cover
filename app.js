/* Page logic: the blank cover, the exam details, the exam PDFs, and making the PDFs. All local. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const canPickDir = "showDirectoryPicker" in window;
  const KEYS = ["program", "academicYear", "semester", "course", "programYear", "group", "campus", "examType",
                "otherText", "professor", "timeAllowed", "date"];

  const state = {
    cover: null,   // {bytes, name, layout}
    exams: [],     // [{name, bytes, pages, warnings, error}] in natural order
    skipped: [],   // [{name, reason}]
    loading: false,  // reading exam PDFs: Make waits for the whole list
    busy: false,     // making the PDFs: the cover and the list stay as they are until it ends
  };
  let examSeq = 0;   // the latest pick of exam PDFs wins; an earlier one still being read is dropped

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

  // ---------- step 1: the blank cover ----------
  let coverSeq = 0;  // the latest cover asked for wins (a pick made while the kept cover is still loading)
  async function useCover(bytes, name, fromStore) {
    const out = $("cover-log");
    const seq = ++coverSeq;
    try {
      const layout = EC.locate.checkCover(await EC.pdftext.read(bytes));
      if (seq !== coverSeq) return;
      clear(out);
      state.cover = { bytes, name, layout };
      if (!fromStore) await EC.store.saveCover(bytes, name);
      log(out, "ok", `✓ Cover: ${name || "blank cover"}${fromStore ? " (kept in this browser)" : ""}.`);
      if (!EC.store.persistent) {
        log(out, "warn", "⚠ This browser does not keep files for this page: you will have to choose the cover " +
                         "again next time. The PDFs are made all the same.");
      }
      $("pick-cover").textContent = "Change cover…";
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
    if (f) await useCover(new Uint8Array(await f.arrayBuffer()), f.name, false);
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

  function fillValues(v) {
    if (!v) return;
    const form = $("values");
    for (const k of KEYS) {
      if (k === "examType") {
        const r = form.querySelector(`input[name="examType"][value="${CSS.escape(String(v.examType || ""))}"]`);
        if (r) r.checked = true;
      } else if (typeof v[k] === "string") form.elements[k].value = v[k];
    }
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
    }
    const first = KEYS.find((k) => errors[k]);
    if (first) {
      const input = first === "examType" ? $("values").querySelector('input[name="examType"]') : $(`v-${first}`);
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
        const exam = { name, bytes, pages: 0, warnings: [], error: "" };
        try {
          const doc = await EC.pdftext.read(bytes);
          exam.pages = doc.numPages;
          exam.warnings = EC.files.examWarnings(doc);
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
      }
    }
  }

  function refreshExams() {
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
      const notes = x.error ? `✗ ${x.error}` : x.warnings.map((w) => `⚠ ${w}`).join(" ");
      const tr = row(x.error ? "st-err" : x.warnings.length ? "st-warn" : "st-ok",
                     [[x.name], [x.error ? "–" : String(x.pages), "n"], [x.error ? "–" : String(x.pages + 1), "n"], [notes]]);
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
          const { bytes, pages } = await EC.assemble.buildExam({
            coverBytes: cover.bytes, layout: cover.layout, values, examBytes: x.bytes, version: EC.files.version(x.name) });
          const name = EC.files.outputName(x.name);
          await put(name, bytes);
          made.push({ name: x.name, bytes });
          markExam(x.name, x.warnings.length ? "st-warn" : "st-ok",
                   [`✓ ${name} (${pages} pages)`, ...x.warnings.map((w) => `⚠ ${w}`)].join(" "));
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
    }
  }

  // ---------- wiring ----------
  $("pick-cover").addEventListener("click", () => $("file-cover").click());
  $("file-cover").addEventListener("change", async (e) => { await pickCover([...e.target.files]); e.target.value = ""; });
  dropZone("drop-cover", pickCover);

  $("values").addEventListener("change", (e) => { if (e.target.name === "examType") syncOther(); });
  $("values").addEventListener("submit", (e) => e.preventDefault());

  $("pick-exams").addEventListener("click", () => $("file-exams").click());
  $("file-exams").addEventListener("change", async (e) => { await pickExams([...e.target.files]); e.target.value = ""; });
  dropZone("drop-exams", pickExams);

  $("make").addEventListener("click", make);
  $("out-where").textContent = canPickDir
    ? "You choose the folder they are written to."
    : "They are downloaded together as a ZIP.";

  fillValues(EC.store.loadValues());
  EC.store.loadCover().then((c) => { if (c && coverSeq === 0) useCover(c.bytes, c.name, true); });
})();

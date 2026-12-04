# Exam Cover

Fill in the official exam cover and put it in front of each version of your exam. The app writes the
exam details on the cover, adds the exam's own pages after it, sets **Num. Pages**, writes a header at
the top of every exam page and "Page X of N" at the bottom right of every page.

Everything runs in your browser. Your exams are never uploaded: the page has no server, and it keeps the
exam details (and a cover you choose yourself) only in this browser.

This is a helper made by a professor, not an official site of the school.

## Before you start

- **The blank cover** comes with this site (`cover/SciTech.Assessment.Cover_2026-27-blank.pdf`, one A4
  page with no page number) and is loaded by itself. The official Word template it is made from is linked
  in step 1 (`cover/SciTech.Assessment.Template_2026-27.docx`).
- You need **one PDF per version of the exam**, without a cover of its own and without page numbers (the app
  adds both), with the top 1.4 cm of each page empty (the app writes the header there). For example
  `midterm-v01.pdf`, `midterm-v02.pdf`, …

## Steps

1. **The cover.** The site's blank cover is already loaded. **Preview** shows it filled in with your
   details as you type them (Num. Pages and "Page 1 of N" once you choose the exam PDFs). To use another
   cover, for example a newer one from the school, click **Change cover…**: the app checks that it is a
   blank cover (one A4 page, all the labels such as Program:, Course:, Type of exam:, and no page number)
   and this browser keeps it. **Use the default cover** goes back to the site's one.
2. **Exam details.** Fill in all 11 fields: Program, Academic Year, Semester, Course, Program Year,
   Group, Campus, Type of exam (with its text if you choose Other), Professor, Total time allowed and
   Date. The date is written as `dd/mm/yyyy`. If a value is too long for its box, the text gets smaller;
   if it still does not fit, the app tells you which field to shorten.
3. **The exam PDFs.** Choose all the versions at once, or drop them on the box. The table shows each
   file, its pages, and the total with the cover (the **Num. Pages** written on its cover). It warns
   you if a PDF already has page numbers, has text in the top 12 mm of a page (where the header goes),
   has pages that are not A4, or has rotated pages. Files that already end in `-with-cover.pdf` are
   skipped.
4. **Make the PDFs.** You get:
   - one PDF per version: `<name>-with-cover.pdf` (for example `midterm-v01-with-cover.pdf`);
   - one PDF with every version in order: `<common name>-all-with-cover.pdf` (for example
     `midterm-all-with-cover.pdf`). Each version keeps its own numbering, starting at its cover.

   In Chrome or Edge you choose the folder they are written to. Other browsers download one ZIP.
   If one exam PDF cannot be opened, it is marked in the table and the others are still made.

## The header on the exam pages

Every page after the cover gets one line at the top, with a rule under it:

```
Probability and Statistics — Midterm                   Group A1 · v01 · 15/12/2026
```

Course and Type of exam on the left (with Other, its text); Group, the version and the Date on the
right. The version is the end of the file name: `midterm-v01.pdf` → `v01` (also `_v01` or ` v01`). A
name without one (`midterm.pdf`) gives no version. If the line is too long, its text gets smaller; if it
still does not fit, the app asks you to shorten Course, Type of exam or Group.

## When the school publishes a new cover

This site is updated with it. Meanwhile, click **Change cover…** in step 1 and choose the new blank cover.
If its layout has changed (for example the Type of exam boxes moved), the app refuses it and says why: the
app then needs an update.

## Open it

- Online: the GitHub Pages link of this repository.
- Offline: download this folder and double-click `index.html`. Opened that way, the browser does not let
  the page read its own cover: choose `cover/SciTech.Assessment.Cover_2026-27-blank.pdf` once with
  **Change cover…**.

The browser keeps the details (and a cover you chose) per site. To forget them, clear this site's data in
the browser settings.

## Files

| Path | What it is |
|---|---|
| `index.html`, `app.js`, `app.css` | The page |
| `core/pdftext.js` | Reads the text of a PDF with its positions |
| `core/locate.js` | Finds on the blank cover where each value goes, and checks the cover |
| `core/assemble.js` | Checks the details and makes the PDF (cover + exam, header, page numbers) |
| `core/files.js` | Order of the exam PDFs, output names, the version in the header and warnings |
| `core/store.js` | What the browser keeps: the cover and the details |
| `core/constants.js` | Measurements of the 2026-27 cover (Type of exam boxes, footer) and the default cover |
| `cover/` | The official SciTech 2026-27 blank cover (loaded by default) and its Word template |
| `lib/` | [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0), [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), [JSZip](https://github.com/Stuk/jszip) (MIT) |

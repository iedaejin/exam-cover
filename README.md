# Exam Cover

Fill in the blank exam cover once and put it in front of each version of your exam. The app writes the
exam details on the cover, adds the exam's own pages after it, sets **Num. Pages**, writes a header at
the top of every exam page and "Page X of N" at the bottom right of every page.

Everything runs in your browser. Your exams and the cover are never uploaded: the page has no server,
and it keeps the cover and the exam details only in this browser.

This is a helper made by a professor, not an official site of the school.

## Before you start

You need two things:

- **The blank cover PDF.** It is shared inside the school (for example on SharePoint or Dropbox). It is
  not on this site. For 2026-27 it is called `SciTech.Assessment.Cover_2026-27-blank.pdf`. It is one
  A4 page with no page number.
- **One PDF per version of the exam**, without a cover of its own and without page numbers (the app
  adds both), with the top 1.4 cm of each page empty (the app writes the header there). For example
  `midterm-v01.pdf`, `midterm-v02.pdf`, …

## Steps

1. **The blank cover.** Click **Choose the blank cover PDF…** and choose it. The app checks that it is
   the blank cover: one A4 page, all the labels (Program:, Course:, Type of exam:, …) and no page
   number. The browser keeps it, so next time this step is already done.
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

Click **Change cover…** in step 1 and choose the new blank cover. If its layout has changed (for
example the Type of exam boxes moved), the app refuses it and says why: the app then needs an update.

## Open it

- Online: the GitHub Pages link of this repository.
- Offline: download this folder and double-click `index.html`.

The browser keeps the cover and the details per site: the online page and a local copy each ask for
the cover once. To forget them, clear this site's data in the browser settings.

## Files

| Path | What it is |
|---|---|
| `index.html`, `app.js`, `app.css` | The page |
| `core/pdftext.js` | Reads the text of a PDF with its positions |
| `core/locate.js` | Finds on the blank cover where each value goes, and checks the cover |
| `core/assemble.js` | Checks the details and makes the PDF (cover + exam, header, page numbers) |
| `core/files.js` | Order of the exam PDFs, output names, the version in the header and warnings |
| `core/store.js` | What the browser keeps: the cover and the details |
| `core/constants.js` | Measurements of the 2026-27 cover (Type of exam boxes, footer) |
| `lib/` | [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0), [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), [JSZip](https://github.com/Stuk/jszip) (MIT) |

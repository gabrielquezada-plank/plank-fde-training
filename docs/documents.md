# How WorkBot reads each kind of file

Each format takes the cheapest path that loses nothing we could measure. This page says which path
that is, why, what we measured, and what isn't built. The decision is D35 in
[`brain/architecture/decisions.md`](../brain/architecture/decisions.md).

## The paths

A file's format comes from its bytes, never its name (`formatOf` in `src/lib/files.ts`). `route` in
`src/lib/extract.ts` then picks the path.

| Format                         | Goes to the model as                                           | Why                                                                                    |
| ------------------------------ | -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| PDF with a text layer          | its text                                                       | as many fields right as the file, for about a third less                               |
| Scanned PDF                    | the file                                                       | it has no text to send. The model reads the picture                                    |
| PDF with a page without text   | the file, whole                                                | that page is probably a scan, which the text would lose                                |
| PNG, JPEG, WebP                | the file                                                       | it is a picture                                                                        |
| Word (.docx)                   | its text, with the tracked changes marked                      | the model takes no Word file, and a converter would drop one side of each change (D32) |
| Excel (.xlsx), `/admin/sheets` | never whole: its columns, 3 rows, and the rows its SQL returns | 50,000 rows don't fit in a prompt, and a database adds them up exactly (D33, D34)      |

A PDF that can't be opened here, or has over 100 pages or 20,000 characters of text, also goes as the
file.

## What we measured

One run of `pnpm formats` on 2026-12-29, on `claude-haiku-5-5`: 91 calls, $0.035, 55 seconds. A
document takes 2 calls, one to sort it and one to read it. A question takes 2 or more.

| Read as                  | Documents | Fields right |  Mean | Tokens in, each | Cost, each | p95 a call |
| ------------------------ | --------: | -----------: | ----: | --------------: | ---------: | ---------: |
| Typed PDF, as its text   |        10 |     59 of 59 | 1.000 |           2,979 |   $0.00063 |      3.5 s |
| Typed PDF, as the file   |        10 |     59 of 59 | 1.000 |           6,479 |   $0.00099 |      3.4 s |
| Scanned PDF, as the file |        10 |     59 of 59 | 1.000 |           5,639 |   $0.00092 |      4.0 s |
| Word contract, as text   |        10 |     65 of 66 | 0.986 |           2,779 |   $0.00070 |      4.0 s |
| Question on a sheet      |         5 |       5 of 5 | 1.000 |               — |   $0.00044 |      1.7 s |

- **Text against file.** The file took 2.2 times the input tokens and cost 57% more. Over every field
  of the 10 records, not only the scored ones, the 2 readings differed once: a line of `invoice-2`
  read "delivered 14 October" from the text and "delivered on 14 October" from the file.
- **The one miss.** The timber contract's start date came back empty, and we expected 1 July 2027. The
  contract says "the first delivery period starts on 1 July 2027", so leaving it empty is arguable.
  The label was written before the run, so it stays, and it counts as a miss.
- **Every document was sorted as the right kind,** and no query was refused.

### How far to trust it

- **10 documents can show that a path is broken, not that one is slightly better.** One wrong field of
  59 is 1.7 points. So "as many right" means no loss showed on these 10, not that there is none.
- **The documents are easy.** We made them up: clean prints, 1 or 2 pages, and scans with only a slight
  turn. The contracts are 1 page and were written for the test. The export is generated. They prove
  that the paths work. Put the customer's real documents in the set before anyone calls the extraction
  production quality.
- **One run, one model.** Everything ran on Haiku, with no comparison with a larger model. The
  course's run answered its 5 spreadsheet questions right on both sizes, at $0.0004 against $0.0088 a
  question. Those are its numbers, not ours.

### How it is scored

- **Documents:** as in the [extraction eval](extraction-eval.md), field by field, against labels
  written by hand. A document that fails scores 0 and stays in the mean.
- **Spreadsheet:** plain code answers each question from the generated orders before they become a
  file, never through DuckDB. An answer is right when it gives the name, if one was asked for, and
  states the figure to the precision it is written in: "$2.2 million" states 2,199,846, and "2,785
  orders" doesn't state 2,784 (`states` in `src/lib/formats.ts`).

## Run it

- `pnpm formats --save <dir>` writes the 31 files, to upload by hand. It is free, and needs a new or
  empty folder.
- `pnpm formats` measures everything, for about $0.035. `--set invoices`, `contracts` or `sheet` runs
  one set. It files nothing, and its traces stay in memory.
- Both need Chrome or Chromium to print the PDFs. Neither runs in CI.

## Choosing a path for a new kind of document

1. **Can code read its text exactly?** Then send the text. It is cheaper, and code can keep what a
   picture hides, such as a tracked change.
2. **Is meaning in the layout or a picture,** such as a drawing, a stamp or handwriting? Send the file.
3. **Is it rows to count or add up?** Load it into a database, and let the model write the query.
4. **Then measure both ways** on at least 10 real ones, with labels written before the run. Take the
   cheaper path if it loses nothing, and name the documents it loses on if it does.

## Not built

- **Splitting a document by page or region.** One path is chosen for the whole file. A scanned page
  that carries a few typed words, such as a stamp, can go as text and be lost.
- **OCR as its own step.** The model reads scans itself.
- **Older formats and CSV:** `.doc`, `.xls` and `.csv` files are refused.
- **More than one worksheet.** Only the first visible one is read.
- **Knowing a file was seen before.** A document uploaded twice is read, and paid for, twice. Keying the
  record by the file's hash and the prompt's version would fix that, and after a prompt change only
  what changed would be read again.

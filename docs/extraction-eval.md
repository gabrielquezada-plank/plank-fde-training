# Extraction eval: 18 labeled documents

`pnpm extract:eval` classifies and extracts the 18 documents in `content/eval/documents` and
scores the result field by field against `content/eval/documents/expected.json`.

- **Documents:** 5 invoices, 5 emails, 5 job postings, and 3 letters and forms, all invented.
  Chrome renders each one at run time: an invoice as a 1-page PDF, everything else as a
  screenshot (a `.txt` email is shown in a `<pre>`). So the eval goes through the model's PDF
  and image input, and the repository holds no binary files.
- **Per document:** `classify` names the kind, then `extract` reads the record with the
  _expected_ kind's schema, so a wrong kind costs the kind and not every field. That's 2 calls.
- **Scoring** (`same` in `src/lib/extract-eval.ts`): a string is right when the expected text
  appears in the extracted one, ignoring case and spacing; a number when it's equal to the cent;
  a list when every expected item is in it; a record when every expected field is; null only
  for null. Only fields a document states plainly are scored, 4 or 5 per document.

The run below was made once, on 2026-12-15, on `claude-haiku-5-5` with the API key: 36 calls,
68,231 tokens in and 7,374 out, **$0.0105**.

Since 2026-12-29 the eval sends each document as `ingest` does. Invoices have a text layer, so
they go as **text**, except `invoice-9.html`, which is rendered as a scan (`scan` in
`expected.json`) and goes as the PDF file. Scores from before that date measured every invoice
as a file. [`documents.md`](documents.md) compares the 2 ways, and says which path each format takes.

## Results

| Document       | Kind    | Classified | Fields | Wrong |
| -------------- | ------- | ---------- | -----: | ----- |
| invoice-1.html | invoice | invoice    |    5/5 | —     |
| invoice-2.html | invoice | invoice    |    5/5 | —     |
| invoice-3.html | invoice | invoice    |    5/5 | —     |
| invoice-4.html | invoice | invoice    |    5/5 | —     |
| invoice-5.html | invoice | invoice    |    5/5 | —     |
| email-1.txt    | email   | email      |    5/5 | —     |
| email-2.txt    | email   | email      |    5/5 | —     |
| email-3.txt    | email   | email      |    5/5 | —     |
| email-4.txt    | email   | email      |    5/5 | —     |
| email-5.txt    | email   | email      |    5/5 | —     |
| job-1.html     | job     | job        |    5/5 | —     |
| job-2.html     | job     | job        |    5/5 | —     |
| job-3.html     | job     | job        |    4/4 | —     |
| job-4.html     | job     | job        |    5/5 | —     |
| job-5.html     | job     | job        |    5/5 | —     |
| letter-1.html  | letter  | letter     |    5/5 | —     |
| letter-2.html  | letter  | letter     |    4/4 | —     |
| letter-3.html  | letter  | letter     |    4/4 | —     |

**Kinds: 18/18 · Fields: 87/87 (100%)**

## Reading the number

The reference run scored 87 of 90 (97%), missing a shortened job title and a free-text list of
requests. This set scored every field, which says more about the set than about the engine:

- **The scored fields are the plain ones.** Names, numbers, dates, currencies, the email
  intents and the job's workplace and pay. Free-text fields such as an email's `actions`, a
  job's `requirements` or a letter's `summary` aren't scored, because more than one wording is
  right. That's where the reference run's misses were.
- **The documents are clean renders.** No scans, no skew, no handwriting, 1 page each.
- **The intents were written against the definitions.** The damaged-delivery email asks for
  replacements and still reads as a complaint, which is the case the definitions in
  `src/lib/document-model.ts` were sharpened for.

So 100% is a baseline to protect, not proof the engine is done. To make the eval harder, add
documents that failed in real use (with the corrected label), a scanned or photographed page,
a multi-page invoice, and an email whose intent is genuinely close between two values.

## When a field is wrong

Treat a miss as a question, not a verdict: the expected value may be the one to fix, or the
scoring rule may be too strict (an exact match would fail a sender's name inside a longer
"From" line, which is why `same` looks for the expected text inside the extracted one). Fix
the label or the scorer when it's wrong, and say which.

## Later: keep it in CI with a threshold

The course keeps the eval in CI with a threshold, so a prompt or model change that makes
extraction worse fails the build. Here CI has no API key and every run costs about a cent, so
the eval runs by hand; CI tests the scorer, the summary and `expected.json`'s shape offline.
With a key in CI, run `pnpm extract:eval` on changes to `src/lib/extract.ts`,
`src/lib/document-model.ts` or `src/lib/documents.ts`, and fail under a threshold such as 95%
of fields and 18/18 kinds.

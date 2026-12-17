# Knowledge base

Fieldstone Supply's knowledge base: what WorkBot's search and agents read. Each document is
one Markdown file at `content/knowledge/<section>/<slug>.md`, and its id is
`<section>/<slug>`, such as `policies/customer-refunds`. Slugs are unique across the whole
knowledge base, not only within a section.

## Sections

- `policies`: the rules employees follow. Served at `/policies/<slug>`, so a policy's slug is
  its URL; never rename one.
- `manuals`: step-by-step guides for doing a task, for employees.
- `it`: setting up and fixing equipment, accounts and software.
- `faq`: answers for customers, written to the customer ("you"). The public web chat reads
  only `faq` and `policies`, so never put anything internal in `faq`.
- `people`: working at Fieldstone Supply: hours, leave, onboarding and leaving.

## Front matter

Each file starts with front matter between `---` lines, as `key: value` lines, and no other
fields:

- `title`: the document's name, as a person would search for it
- `slug`: lowercase letters, digits and hyphens, the same as the file name
- `owner`: the owning team: Finance, IT, Operations, People or Support
- `summary`: one line, used as the page description and in listings
- `updated`: `YYYY-MM-DD`

`src/lib/knowledge.ts` validates them and names the file when one is wrong.

## Headings stand on their own

Search returns sections, not documents: each `##` section becomes one chunk, stored with its
document's title and heading. So write every section to make sense when it is the only thing
a reader sees:

- Name the task in the heading: "Approving a refund over $200", not "Details" or "Other".
- Open the section with a sentence that says what it covers, and name the thing it is about
  (the policy, the product, the team) instead of "it" or "this".
- Repeat a figure where it applies, rather than pointing to "the limit above".
- Use 3 to 6 `##` sections per document. `###` and `####` may split a long section.

## Writing

- Plain English, short paragraphs and lists. Say who to ask.
- Keep facts the same everywhere. The $200 refund limit, the 30-day return window, support
  hours (08:00 to 20:00 on weekdays) and every other figure must match the policy that owns
  it; change the policy first, then every document that repeats it.
- `react-markdown` renders the body: `##`–`####` headings, paragraphs, lists, bold, italics,
  inline code and links. No `#` heading (the page shows the title), images or HTML.
- No real people's names: use roles, such as "the support lead".
- Run `pnpm test` after adding or editing a document.

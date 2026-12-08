# Policies

- One policy per Markdown file. The file name is the slug: `travel.md` is served at `/policies/travel`.
- Each file starts with front matter between `---` lines, as `key: value` lines, and no other fields: `title`, `slug` (lowercase letters, digits and hyphens, the same as the file name), `owner` (the owning team: Finance, IT, Operations or Support), `summary` (one line, used as the page description) and `updated` (`YYYY-MM-DD`). `src/lib/policies.ts` validates them and names the file when one is wrong.
- Write the body in plain English for employees: open with what the policy covers, then `##` sections with short paragraphs and lists. Say who to ask.
- `react-markdown` renders the body and the typography plugin styles it. Use `##`–`####` headings, paragraphs, lists, bold, italics, inline code and links. No `#` heading (the page shows the title), images or HTML.
- Run `pnpm test` after adding or editing a policy.

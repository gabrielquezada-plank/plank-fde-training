# plank-fde-training

Your project for Plank's [AI FDE Course](https://joinplank.com/ai-fde-course).

One repository for the whole course. Day 1 scaffolds it, and every day after
adds to it: WorkBot, an enterprise workflow platform, grows here week by week.
There are no per-day folders. The project is the deliverable.

## How verification works

When you finish a day, open the day's page in the course and press
**Verify Day N**. Plank reads this public repository (it never writes to it)
and checks whether the commits since your last verified day are broadly that
day's work. What the day ships is the yardstick, and partial progress counts.
Days verify in order.

Keep commits small and messages honest. They are what the check reads.

## Structure

Yours to decide. From Week 6 the course moves WorkBot into a config-first
monorepo, so a layout with room for several apps and shared packages saves a
move later.

## Your profile

Every verified day appears on your public profile at
`joinplank.com/fde/<your-github-login>`, with what you shipped and the skills
it added. The repository description links to it; add the same link as the
repository's website so it shows under the name.

## Deploy

WorkBot runs on three services, and each environment gets its own set:

- **Vercel** hosts the app. Every pull request gets a preview deployment,
  which is the staging environment; the production branch, `main`, is
  production.
- **Postgres with pgvector**, on Neon, holds the data (`DATABASE_URL`). Its
  Vercel integration gives each preview a Neon branch of its own, so a
  preview never writes to production's database. The app creates its tables
  on startup.
- **Inngest Cloud** runs the workflows (the document approval, the morning
  reminders and the hourly watch). Its Vercel integration sets
  `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` for production and preview,
  and syncs the functions from `/api/inngest` on every deploy. Leave both
  keys out of `.env.local`: without a signing key, local runs use the dev
  server (`pnpm inngest`).

`.env.example` lists every key, and which are optional. Set them in each
Vercel environment, not only production: `ANTHROPIC_API_KEY` (and
`CHAT_MODEL`), the PostHog keys, `VOYAGE_API_KEY`, `BRAVE_SEARCH_KEY`,
`RATE_LIMIT_PER_HOUR` and `ALERT_DAILY_DOLLARS`, the day's spend past which
the watch alerts ops.

To release:

1. Run `/pre-deploy` in Claude Code. It runs the type check and the tests,
   looks for stray `console.log` calls, checks the environment variables,
   and reports a pass or fail verdict.
2. Merge to `main`, or run `vercel --prod` from a project with the keys set.
3. Check that the Inngest dashboard lists the functions synced from the new
   deployment.

What the deployment keeps about people: model traces hold counts and costs,
never prompts or replies; analytics events hold ids; and memories are kept
per visitor, who can erase them.

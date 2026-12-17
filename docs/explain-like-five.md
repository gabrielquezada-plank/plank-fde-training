# WorkBot, explained like you're five

One short entry per finished ticket: what it lets people do with WorkBot, in
everyday words.

## Running on its own

**Alerts, rate limit and deploy (a night watchman).** Once an hour, WorkBot
looks back over its own record of calls to the AI model. If more than 1 call in
10 failed in the last hour (counted only once there are at least 10 calls), or
the last 24 hours cost more than 5 dollars, it leaves a note for the operations
team in the outbox on `/admin/inbox`, the admin page for documents and
messages. No email goes out yet: the note waits in the outbox. The chat also
lets one visitor send at most 20 messages in 5 minutes, and the 21st gets "too
many requests" before WorkBot spends anything on it. The README now explains
how to put WorkBot online with Vercel (the hosting), Neon (the database) and
Inngest (the background jobs), but it hasn't been published to production yet.

## Writing it down

**Document WorkBot as built (a map of the house).** There is now one page,
the architecture document, that shows every part of WorkBot on one drawing:
where people come in (the web, the terminal, the API), what runs in the app,
what waits in the background, and what lives in the database. It says which
AI model does each job and what it costs, follows a chat message and a document
step by step, and lists what breaks when an outside service is down. It also
lists what is still missing, such as sign-in for the admin area, as ideas for
later tickets.

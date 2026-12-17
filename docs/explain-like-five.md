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

# Brief A: automated support for an online store

**The brief.** An online store gets 10,000 support tickets a day and wants 80% of replies
automated, with quality held. Quality means two numbers: a judge's mean score of at least 0.9
for each kind of ticket, and fewer than 1 wrong reply in 100 on audit.

The design reuses WorkBot's patterns and parts, which [the architecture
document](../architecture.md) describes as built. Each part below names the WorkBot component
it comes from, or says that it is new.

## 1. The architecture

### Three loops

Every ticket moves through up to 3 loops, and each loop is a workflow in Inngest:

- **Resolve:** a ticket is classified, its facts are gathered, and the resolver drafts a reply.
  When the draft clears its kind's confidence bar and needs no guarded action, the reply is
  sent automatically.
- **Escalate:** a ticket under the bar, or one that needs a guarded action, goes to a person
  with the draft and the findings attached. The person's decision comes back as an event, and
  the workflow sends the reply or runs the action. This is WorkBot's document approval: the
  inbox, `waitForEvent` and the outbox.
- **Learn:** a sample of the replies is judged. The scores feed the eval set and the
  dashboards, and a person changes prompts and thresholds from them, through prompt versions
  with a traffic split.

```mermaid
flowchart TD
  Email["Email"] --> Intake
  Widget["Chat widget"] --> Intake
  Form["Help form"] --> Intake
  Intake["Intake<br>classify, extract, enrich"] --> Resolver["Resolver agent<br>drafts a reply"]
  Resolver --> Bar{"Above the bar,<br>no guarded action?"}
  Bar -- "yes" --> Send["Send the reply<br>through the help desk"]
  Bar -- "no" --> Queue["Human queue<br>draft and findings"]
  Resolver -- "proposes a refund" --> Actor["Actor agent<br>behind policy rules"]
  Actor -- "over the limit" --> Queue
  Queue -- "decision event" --> Send
  Send --> Judge["Judge<br>on sampled replies"]
  Judge --> Evals["Eval set<br>and dashboards"]
  Evals -.-> Changes["Prompt and<br>threshold changes"]
  Changes -.-> Resolver
```

### The agents

| Agent        | Model                                         | Tools                                                                                                    | Limits                                                                      |
| ------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Triage**   | Haiku                                         | none: one structured call that gives the kind, the order number, the urgency and the customer's language | one call, 10 s                                                              |
| **Resolver** | Haiku for common kinds, Sonnet for complaints | knowledge tools (`find`, `ls`, `cat`, `grep`); new read-only `get_order` and `search_catalog` tools      | 6 steps, $0.05 a ticket, 60 s; a confidence bar for each kind, 0.9 to start |
| **Actor**    | Haiku                                         | new `propose_refund`, `resend_order` and `cancel_order`, each checked by the policy engine               | 3 steps; refunds over $200 need a person                                    |
| **Judge**    | Sonnet                                        | none: one structured score against written criteria                                                      | one call; 10% of replies                                                    |

**Where each comes from:**

- **Triage** is WorkBot's intake (`lib/intake.ts`) and its classify and extract
  (`lib/extract.ts`), with a ticket schema in place of a document schema.
- **The resolver** is the chat's tool loop with the knowledge tools (`lib/knowledge-tools.ts`).
  It stops on the step limit, the budget or the timeout, as WorkBot's agents do
  (`lib/agent.ts`).
- **The judge** is the golden-set judge (`lib/eval.ts`).
- **The actor** is new: a second agent with its own tools.

**Actions behind policy.** The resolver has no tool that changes an order, so nothing in its
prompt, or in a customer's message, can refund one. When a reply needs an action, the resolver
hands the actor the ticket and its findings. The actor proposes an action, and code checks it
against the store's rules before anything moves:

- the order exists and belongs to the customer
- the item is within the refund window
- the amount is at most what was paid
- the customer has not passed a refund count for the month

A refund over $200 waits for a person in the queue, as a doubtful document does in WorkBot.
The model proposes; code decides.

**What lives in code, not in the model.** Models are reliable at classification, extraction,
summarization, search, generation and conversation, but not at precise math, real-time data or
guaranteed correctness. So code holds:

- the refund rules
- the approval over the limit
- the confidence bar for each kind, below which a reply goes to a person instead of the
  customer
- the reply's arithmetic, such as totals and dates, which the tools compute and the model
  only quotes

### The data

- **The help desk keeps the conversation:** every message, both ways, as today. The human
  agents' history stays where they already work.
- **Postgres keeps the tickets' state:** kind, confidence, the draft, the findings and the
  decision, for 90 days. It also keeps the knowledge base with pgvector, the traces, the eval
  set and the audits. This is WorkBot's one-database choice, at a size it still fits.
- **The store's own systems keep orders and the catalog.** The tools read them at the moment
  they're needed and never copy them, so a reply never quotes a stale price or status.
- **Personal data:** names, emails and addresses stay in the help desk and the store. Postgres
  holds ticket and order ids. Drafts are kept 90 days for audits, then deleted. Traces hold no
  text, as in WorkBot.

### The technology

| Need                 | Choice                                                  | Reason                                                                                                                |
| -------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Channel              | The store's help desk, through its API                  | the human agents' history and habits are there, and a rollout can be paused there for each kind of ticket             |
| App and API          | Next.js on Vercel, as WorkBot                           | one codebase for the connector's webhook, the queue's pages and the dashboards                                        |
| Workflows and queue  | Inngest, with `concurrency` and `throttle`              | 10,000 tickets a day need a limit on parallel runs and on model calls a minute; waits for a person need durable steps |
| Models               | Anthropic: Haiku first, Sonnet where named              | Haiku answers in seconds and costs a twentieth of Sonnet per token                                                    |
| Data                 | Postgres with pgvector                                  | as WorkBot                                                                                                            |
| Evals and dashboards | WorkBot's golden set, judge, traces and prompt versions | already built and measured                                                                                            |

**New parts to build:** the help desk connector (a webhook in, replies out), the order and
catalog tools, the actor with its policy engine, and the queue's concurrency settings.

**Cost per ticket**, at the prices in `lib/providers.ts`:

| Ticket          | Calls    | Tokens per call, in and out | Cost                                              |
| --------------- | -------- | --------------------------- | ------------------------------------------------- |
| Common (80%)    | 3 Haiku  | 2,000 and 300               | 3 × (2,000 × $0.10 + 300 × $0.50) / 1M = $0.00105 |
| Complaint (20%) | 4 Sonnet | 3,000 and 500               | 4 × (3,000 × $2 + 500 × $10) / 1M = $0.044        |
| Average         |          |                             | 0.8 × $0.00105 + 0.2 × $0.044 = about $0.0096     |

That's about $96 a day for 10,000 tickets. The cache lowers it: the system prompt and tool
definitions are the same on every call, and a cached read costs a tenth of the input price. The
judge's 10% sample, retries and cache writes come on top.

### The decision framework

| Criterion             | What it says here                             | The shape it decided                                                                             |
| --------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Task**              | Tickets are short, with one question each     | one resolver with tools, not specialists                                                         |
| **Latency**           | An automatic reply should take about a minute | Haiku first; Sonnet only for complaints                                                          |
| **Cost**              | 10,000 tickets a day, about $96               | the small model by default, sampling for the judge, a cached prompt                              |
| **Human involvement** | 1 wrong reply in 100 is the ceiling           | a confidence bar per kind, a person for refunds over $200, and a pause per kind in the help desk |

The team is 2 engineers, so the design keeps few moving parts: one database, one workflow
engine, and agents WorkBot already runs.

### Build or buy

Martin Fowler's rule is to buy what is a utility and build what sets the business apart.

- **Keep the help desk:** a utility the human agents already use.
- **Buy the workflow engine and the models:** utilities. Inngest and Anthropic run them better
  than 2 engineers could.
- **Build the data and the evals:** strategic. The ticket kinds, the bars, the golden set and
  the audits are what make the replies right for this store, and no vendor has them.

### Tradeoffs

- **One resolver over specialists**, because a ticket asks one thing, at the price of a
  toolset that must stay small.
- **The small model first over a large one**, because most tickets are routine and a reply
  should come in about a minute, at the price of escalating more complaints.
- **Code over the model for policy**, because a refund must never depend on a prompt, at the
  price of writing and keeping the rules by hand.
- **Keeping the help desk over building a channel**, because the agents' history and habits
  are there, at the price of its API's limits and a connector to maintain.
- **Sampling replies for the judge over judging all of them**, because 10% gives a stable mean
  for each kind at a tenth of the cost, at the price of finding a bad reply later.
- **A queue over calling the model directly**, because a spike of tickets must not hit the
  model's rate limit, at the price of a few seconds' wait at peak.

## 2. The feature proposal

**From goal to feature.** The founder's goal is 80% of tickets automated with quality held.
The pain belongs to the support agents, who answer the same few kinds of question all day, and
to the customers, who wait for a reply. Each feature below removes part of that pain, and the
eval set decides when it's feasible. That set is golden cases like WorkBot's, built from the
support agents' own edits. Google's People + AI Guidebook asks whether AI adds value a simple
rule couldn't. Routing by keyword is that simple rule, and it fails on tickets that mix
issues, so triage is a model call.

**The 5 features**, ordered by impact against effort as in Nielsen Norman Group's
prioritization matrix. The first 3 are the minimum viable product (MVP).

| #   | Feature                                                                                                             | Impact                                                        | Effort                                              | Lands  |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------- | ------ |
| 1   | **Triage and routing:** every ticket gets its kind, order number and urgency, and goes to the right queue           | high: no ticket waits to be sorted                            | low: WorkBot's intake with a ticket schema          | week 1 |
| 2   | **Drafts in the help desk:** the resolver writes a reply that a support agent sends, edits or discards              | high: agents edit instead of write                            | medium: the help desk connector and the order tools | week 2 |
| 3   | **Automatic replies for one kind:** the first kind to clear its bar, such as order status, is sent without a person | high: the first automated share                               | low once 2 exists: the bar and the send             | week 3 |
|     | _MVP line_                                                                                                          |                                                               |                                                     |        |
| 4   | **Guarded actions:** refunds, resends and cancellations through the actor and its policy rules                      | medium: closes tickets that need a change, not only an answer | high: the policy engine and the approval queue      | week 5 |
| 5   | **The learn loop:** the judge on 10% of replies, the eval set grown from edits, and a dashboard per kind            | medium now, high later: it raises each kind's bar             | medium: WorkBot's judge, traces and prompt versions | week 6 |

**In week 3, the founder gets:** every ticket triaged and routed, a draft on every ticket of a
kind with an eval score, and automatic replies for the first kind whose score reached 0.9.
Nothing is sent automatically in weeks 1 and 2.

**What to promise**, because it can be measured:

- a judge's mean score per kind, shown on the dashboard every day
- the share of tickets sent automatically, per kind and in total
- the time from a ticket arriving to its first reply
- the audit's count of wrong replies, out of every 100 checked

**What to caveat:**

- **The rate ramps up one kind of ticket at a time.** The automation rate is an outcome, not a
  setting. A kind is automated only after its eval score clears its bar. Promising 80% on day
  one would mean sending replies the judge would fail.
- **The model is wrong sometimes.** The bar keeps doubtful replies with a person, and the
  audit measures what still gets through.
- **Refunds need rules.** The actor can only propose what the store's written policy allows.
  A policy that lives in people's heads can't be automated.
- **The knowledge base needs an owner.** Answers are only as current as the documents behind
  them, and someone at the store must keep them so.

**What the system refuses to do alone**, each by a rule in section 1:

- a refund over $200: it waits for a person (the actor's limit)
- any reply under its kind's bar: it goes to the human queue as a draft (the confidence bar)
- any kind with no eval score yet: drafts only, never sent (the bar starts closed)
- a question the knowledge base doesn't cover: the resolver says so and escalates, and never
  guesses (the resolver's tools)

**What the founder must provide:**

- access to the help desk's API and the order system's API
- the refund policy, written as rules: windows, limits and exceptions
- an owner for the knowledge base
- a few hundred past tickets with the support agents' replies, for the first eval set
- a person who approves refunds over $200, and reviews the drafts under the bar

**The numbers, with their assumptions:**

- **Volume:** 10,000 tickets a day is about 7 a minute over 24 hours (7 × 1,440 = 10,080).
  Peaks run 3 to 5 times that, 21 to 35 a minute, which the queue's concurrency limit absorbs.
- **A common ticket (80%)** takes 3 calls of 2,000 input and 300 output tokens on the small
  model.
- **A complaint or a multi-issue ticket (20%)**, as triage marks it, takes 4 calls of 3,000
  input and 500 output tokens on the large model.

The models are Haiku 5.5 ($0.10 and $0.50 per million input and output tokens) and Sonnet 5.5
($2 and $10), at the prices in `src/lib/providers.ts`:

|               | Arithmetic                             | Cost      |
| ------------- | -------------------------------------- | --------- |
| Common ticket | 3 × (2,000 × $0.10 + 300 × $0.50) / 1M | $0.00105  |
| Complaint     | 4 × (3,000 × $2 + 500 × $10) / 1M      | $0.044    |
| Per ticket    | 0.8 × $0.00105 + 0.2 × $0.044          | $0.00964  |
| Per day       | 10,000 × $0.00964                      | about $96 |

**The budget is $250 a day.** The margin above $96 is named, not padding:

| Item                   | Assumption                                                                                                                                                       | Per day    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| The judge's 10% sample | 1,000 Sonnet calls of 3,000 input and 300 output tokens: 1,000 × (3,000 × $2 + 300 × $10) / 1M                                                                   | $9         |
| Retries                | one call in 20 runs twice: 5% of $96                                                                                                                             | about $5   |
| Cache writes           | the shared prefix is written at 1.25 times the input price before it's read at a tenth; at worst every complaint writes 3,000 tokens: 2,000 × 3,000 × $0.50 / 1M | $3         |
| Expected total         |                                                                                                                                                                  | about $113 |

That leaves room for a day of twice the volume, or a month where complaints run at 40%,
before the budget is reached. The cache lowers the expected total further, since reads cost a
tenth of the input price.

## 3. The pitch

Six parts, 2 minutes 30 seconds in all.

1. **The problem (20 seconds).** "You get 10,000 tickets a day. Your agents spend most of
   their day answering the same few questions, and your customers wait hours for answers they
   could have had in a minute."
2. **The solution (20 seconds).** "Every ticket gets triaged in seconds, a draft is ready
   before an agent opens it, and the routine kinds are answered automatically once they've
   earned it."
3. **How it works (30 seconds).** Each capability, tied to an outcome:
   - triage cuts routing time from the queue's wait to seconds
   - drafts cut the agents' time per ticket, because they edit instead of write
   - the confidence bar sets the error rate: a reply below it never reaches a customer
   - refunds stay with rules and people, never with the model
4. **The proof (30 seconds).** "We measure every kind of ticket against your agents' own
   replies. A kind goes automatic only when its score clears 0.9. Then a sample of replies is
   judged every day, and an audit counts the wrong ones out of every 100."
5. **The plan and the cost (30 seconds).** "Triage in week 1, drafts in week 2, and the first
   automated kind in week 3. Refunds come in week 5, and the learning dashboards in week 6.
   The models cost about $96 a day at full volume, and we budget $250."
6. **The ask (20 seconds).** "We need access to your help desk and order system, your refund
   policy as written rules, an owner for the knowledge base, a few hundred past tickets, and
   someone to approve large refunds."

**Questions to expect:**

- **"What if it's wrong?"** A reply below its kind's bar goes to a person. The audit counts the
  wrong replies that still get through, and the target is fewer than 1 in 100. A refund never
  depends on the model.
- **"Why not 80% now?"** Because each kind must earn it on the eval set first. Sending replies
  the judge would fail would cost more trust than it saves.
- **"What does it cost at 20,000 tickets?"** About $193 a day in model cost, plus a judge
  sample that grows with it. That's within the $250 budget at today's mix.
- **"What happens when Anthropic is down?"** Tickets queue and the help desk works as today.
  Agents answer by hand, and the queue drains when the service is back.
- **"Who owns the data?"** You do. Conversations stay in your help desk, and orders stay in
  your systems. We keep ticket ids, drafts for 90 days, and the scores.
- **"Can we pause it?"** Yes, per kind of ticket, in the help desk, at any time.
- **"What do our agents do?"** They review drafts, handle complaints and refunds over the
  limit, and their edits teach the system.

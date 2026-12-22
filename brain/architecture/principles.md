# Principles

What every design and pull request on WorkBot is held to, from the Day 26 audit
([D18](decisions.md#d18)). A small team whose agents write most of the code is limited by how
much structure it can hold and change quickly, so each principle removes a place a change has
to touch. Each has a test a reviewer can run on a pull request. A change that fails a test
needs a decision, numbered in [`decisions.md`](decisions.md), that names the cost it accepts.

The audit that scored WorkBot against them, with every count, is in
[`docs/architecture.md`](../../docs/architecture.md), Scored against the principles.

## The 7 principles

1. **One deployable, unless a part is genuinely different.** No microservices: a module and a
   function call, not a service and a network hop.
   - **Test:** does this add a deployable, a service or a process that must be up? If so, is
     the part different in kind (no database, another audience, another runtime), as the
     public site is, and is that written down?
2. **Postgres, with JSONB where the model decides the shape.** No document database: one
   store, one backup, one place to join.
   - **Test:** does this add a store? Is each new column typed when we decide its shape, and
     JSONB only when a model does (a report's findings, a document's extracted record)?
3. **Tools before retrieval pipelines.** No RAG by default: the model searches and reads with
   `find`, `ls`, `cat` and `grep`, and an index is an option that makes `find` better.
   - **Test:** does this add a retrieval pipeline or an index that the feature can't work
     without? Would a tool over the files answer the same question?
4. **Flat modules.** No layered service architecture: a route calls `src/lib` directly.
   - **Test:** does any new file only forward a call to another, a repository, a service
     or a manager with no work of its own? Inline it.
5. **One agent with good tools; a second only when an eval shows it helps.** No multi-graph
   agents.
   - **Test:** does this add an agent, a subagent or a hand-off? Is there an eval, with the
     detectable change, that shows the second agent scores better, or as well for less?
6. **Configuration for what varies, never for logic.** What changes by customer, route or
   version lives in a typed file or table (`content/customer.json`, `routes` in
   `src/lib/routing.ts`, the prompt versions); the logic that reads it stays code.
   - **Test:** does this hard-code a customer's name, team, rule or wording, or a model id,
     in code? Does any configuration hold a condition, a loop or a step order?
7. **Boring technology.** Choose what the team already runs (Next.js, Postgres, Inngest, the
   AI SDK) over what is new, and add a dependency only for work we shouldn't write.
   - **Test:** does this add a dependency, a framework or a service? What does it do that the
     stack can't, and who keeps it up?

## The 4 questions

Ask them of any design, and answer each with a number from the code, not an opinion:

1. **How many places does adding a field touch?** Today, 10 files for a request field.
2. **What happens when a provider is down?** Today, every route is Haiku alone (D16): an
   Anthropic outage reaches the person as one sentence and a Retry button.
3. **Can one engineer run it locally?** Today, yes: `pnpm dev`, plus `pnpm inngest`, with
   `DATABASE_URL=memory://`.
4. **Can an agent regenerate it from configuration?** Today, the customer, the routes, the
   prompt versions, the knowledge base and the eval cases are configuration; the tools, the
   document schemas and the workflow are code.

## Where they don't hold yet

- The explainer runs 3 subagents with no eval of the delegation (principle 5). It stays on the
  Claude Agent SDK (D15) until the same comparison that measured the analyst measures it.
- The public site is a second deployable (principle 1), kept by D18 at 13 files of
  configuration.

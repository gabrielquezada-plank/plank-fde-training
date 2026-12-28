# Fieldstone Supply

The first customer WorkBot is built for, and the default tenant: a company that sells shelving and boards, including
custom-cut orders, delivers them, and supports its customers
([`content/knowledge/faq/custom-cut-orders.md`](../../content/knowledge/faq/custom-cut-orders.md)).
Nothing here is a contract: everything comes from the repository.

## Teams

- **Owners of documents:** Finance, IT, Operations, People and Support, each named as a
  document's `owner` ([`content/knowledge/AGENTS.md`](../../content/knowledge/AGENTS.md)).
- **Teams that receive requests:** `operations`, `support` and `finance`
  ([`content/customers/fieldstone-supply.json`](../../content/customers/fieldstone-supply.json)).

## Documents

52 Markdown documents in `content/knowledge/`, in 5 sections:

- `policies` (12): the rules employees follow, such as refunds, privacy and purchasing.
- `manuals` (12): step-by-step guides, such as handling a refund request or a carrier claim.
- `it` (10): equipment, accounts and software.
- `faq` (10): answers written to customers, such as returns and delivery times.
- `people` (8): working there: hours, leave, onboarding and leaving.

The public chat reads only `faq` and `policies`, so nothing internal goes in `faq`.

## What it asked for, and what it was promised

From the backlog ([`docs/backlog.md`](../../docs/backlog.md)), as built:

- Employees file requests to the right team, and follow them to done.
- Customers get answers from the FAQ and policies, with sources, at any hour.
- Documents (invoices, emails, letters, job postings) file themselves, and a person checks
  the doubtful fields before filing.
- A voice call becomes a request, and a recording attached to a request becomes a timeline.
- Every model call is traced, with alerts on failures and spend.

**Systems, assumed:** the note names none, so Day 27 assumes the customer's tickets are GitHub
issues, in a sandbox repository; its calendar and mail aren't connected
([`docs/integrations.md`](../../docs/integrations.md)).

**Not promised:** transcripts of recordings (an open ticket for later), single sign-on, or any
action on orders.

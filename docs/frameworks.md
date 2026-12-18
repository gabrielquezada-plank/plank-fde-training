# Agent frameworks: the numbers and the choice

Day 23 ran WorkBot's research desk on three agent frameworks. Each ran the same agent:

- the same 4 tools (`src/lib/frameworks/tools.ts`)
- the same instructions, 20-step limit and model, Claude Haiku 5.5 (`src/lib/frameworks/researcher.ts`)
- the same 5 topics (`content/eval/topics.json`)

Only the machinery around the agent changed.

- **LangGraph.js** (`src/lib/frameworks/langgraph.ts`): a graph of plan, research, tools and write, with a checkpoint after every node.
- **Claude Agent SDK** (`src/lib/frameworks/claude.ts`): Claude Code's loop as a library, with the tools served as an in-process MCP server and a hook counting calls.
- **OpenAI Agents SDK** (`src/lib/frameworks/openai.ts`): a Researcher that hands off to a Writer, with an input guardrail for the remit. It runs on Claude through its AI SDK adapter.

Run it with `pnpm frameworks`. The reports are saved under `.data/frameworks/`, which git ignores.

## The table

15 runs on 2026-12-18, one per framework and topic, each run once with no retries:

- LangGraph and OpenAI ran on the API key, for $0.0306 in all.
- Claude ran on the Claude Code login.

Dollars come from one function, `callCost`, at Haiku's prices: $0.10 per million input tokens, $0.01 cached, $0.125 for a cache write and $0.50 output. "Input" counts only the uncached input.

| Framework                     | Topic          |            Time | Tool calls |            Input |           Cached |    Cache writes |         Output |           Dollars | Findings |
| ----------------------------- | -------------- | --------------: | ---------: | ---------------: | ---------------: | --------------: | -------------: | ----------------: | -------: |
| langgraph                     | refunds        |          12.1 s |         12 |           15,711 |                0 |               0 |          2,624 |           $0.0029 |        5 |
| langgraph                     | returns        |          15.1 s |         14 |           16,107 |                0 |               0 |          3,686 |           $0.0035 |        7 |
| langgraph                     | delivery       |          15.5 s |         11 |           19,418 |                0 |               0 |          3,688 |           $0.0038 |        4 |
| langgraph                     | vendors        |          21.5 s |         15 |           31,051 |                0 |               0 |          4,458 |           $0.0053 |        6 |
| langgraph                     | damaged-orders |          19.1 s |         14 |           23,383 |                0 |               0 |          4,630 |           $0.0047 |        6 |
| claude                        | refunds        |          11.5 s |         10 |               10 |           36,715 |          12,217 |          1,945 |           $0.0029 |        4 |
| claude                        | returns        |          14.1 s |         11 |               10 |           37,422 |          11,275 |          2,885 |           $0.0032 |        5 |
| claude                        | delivery       |          10.0 s |          8 |               10 |           36,400 |          10,130 |          1,743 |           $0.0025 |        3 |
| claude                        | vendors        |          14.2 s |         11 |               10 |           37,820 |          11,443 |          2,730 |           $0.0032 |        5 |
| claude                        | damaged-orders |          13.4 s |         11 |               10 |           38,080 |          11,587 |          2,763 |           $0.0032 |        5 |
| openai                        | refunds        |          10.3 s |         12 |           13,816 |                0 |               0 |          1,671 |           $0.0022 |        5 |
| openai                        | returns        |          11.5 s |         11 |           11,316 |                0 |               0 |          1,751 |           $0.0020 |        6 |
| openai                        | delivery       |           9.7 s |          9 |           11,044 |                0 |               0 |          1,415 |           $0.0018 |        4 |
| openai                        | vendors        |          11.4 s |         12 |           12,850 |                0 |               0 |          1,788 |           $0.0022 |        6 |
| openai                        | damaged-orders |          11.3 s |         12 |           13,101 |                0 |               0 |          1,959 |           $0.0023 |        6 |
| **langgraph total (average)** | 5 runs         | 83.2 s (16.6 s) |    66 (13) | 105,670 (21,134) |            0 (0) |           0 (0) | 19,086 (3,817) | $0.0201 ($0.0040) |   28 (6) |
| **claude total (average)**    | 5 runs         | 63.1 s (12.6 s) |    51 (10) |          50 (10) | 186,437 (37,287) | 56,652 (11,330) | 12,066 (2,413) | $0.0150 ($0.0030) |   22 (4) |
| **openai total (average)**    | 5 runs         | 54.1 s (10.8 s) |    56 (11) |  62,127 (12,425) |            0 (0) |           0 (0) |  8,584 (1,717) | $0.0105 ($0.0021) |   27 (5) |

Every run wrote a report from 3 to 7 findings, and every report cites 2 to 4 knowledge base documents by title.

## What the numbers say

- **The frameworks are close.** Per run, the averages were 10.8 to 16.6 s, 10 to 13 tool calls and $0.0021 to $0.0040. Topics moved the numbers about as much as frameworks did: LangGraph's vendors run cost 1.8 times its refunds run. The model decides how much to read, so the framework is not what sets the bill.
- **Tokens tell them apart where dollars don't.**
  - The Claude Agent SDK moves about 48,600 input tokens a run, far more than LangGraph's 21,134 or OpenAI's 12,425. Almost all of it is Claude Code's own context, sent again every turn and read from the cache at a tenth of the price. So the run costs no more than the others.
  - The course's reference run measured about 270,000 tokens a run. Ours is smaller because `tools: []` leaves out Claude Code's own tool descriptions.
- **LangGraph spends the most output.** Its plan node is an extra call. The forced `write` call then writes the whole report as a tool argument, after research has often summarised it already.
- **OpenAI was the cheapest and fastest here.** The Writer reads the history it is handed and writes once, and Haiku wrote shorter reports through it.
- **The SDK's own total runs about a third higher than ours:** $0.0040 a run against $0.0030. Claude Code writes its cache with a 1-hour lifetime, at 2 times the input price, while `callCost` prices a write at the 5-minute rate of 1.25 times. At 2 times, the 11,330 cache-write tokens add about $0.00085, which closes the gap. The table keeps one price for all three, so the columns compare like with like.

## What each framework made easier and harder

| Framework         | Easier                                                                                                                                                                                                                      | Harder                                                                                                                                                                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LangGraph.js      | **Control and durability.** The flow is drawable and exact: plan once, force `write_report`. Checkpoints in our own Postgres let a run killed at 8 s resume with its 6 findings. A scripted model tests every path offline. | **The most code we own.** We write the state, the reducers and the tools node. We also hit 3 traps: a field can't share a node's name, Haiku refuses an assistant prefill, and a step limit reached mid-call must answer the dangling tool calls. It adds 4 packages and LangChain's message types. |
| Claude Agent SDK  | **The least code.** The SDK owns the loop and its context. Hooks and permissions are the ones we already use in the explainer (Day 12). It runs on the Claude Code login.                                                   | **It's Claude Code underneath:** a subprocess, about 48,600 tokens of context a run, and its own price (1-hour cache). Tests can only replay its message stream. `bypassPermissions` needs `allowDangerouslySkipPermissions`.                                                                       |
| OpenAI Agents SDK | **Handoffs and guardrails as primitives.** The remit guardrail runs before any model call, and its test needs no model at all. It was the cheapest and fastest here.                                                        | **Claude through a beta adapter.** Tracing has to be off, because its exporter needs an OpenAI key. Usage details come in two shapes. A small model writes the report itself unless told to transfer. And the package is an exception to WorkBot's Anthropic-only rule.                             |

## Which one WorkBot uses

**No framework becomes the product's default.** Each one keeps the place where it earns it:

- **The chat and the analyst keep the loops they have.** The chat runs on the AI SDK's `streamText` with a step limit (`src/app/api/chat/route.ts`). The analyst runs on our own tool loop, `runAgent` in `src/lib/agent.ts`, about 100 lines of loop. A single-agent loop that size needs no framework, and our own code shows every prompt and response.
- **The Claude Agent SDK stays on the explainer pipeline** (`src/lib/explainer.ts`), where parity with Claude Code's hooks, permissions and subagents is the point.
- **LangGraph.js is the framework for the first agent that must pause midway for a person and resume.** Inngest (Day 18) keeps waiting between steps of a workflow. LangGraph keeps the agent's own conversation, findings and next node.
- **The OpenAI Agents SDK is a pattern to copy, not a dependency.** It stays in this comparison only. Its guardrail-before-any-call and its handoff are worth copying into our own loop when they're needed.

**The 2 reasons that decided it:**

1. **The numbers don't separate the frameworks, so what each adds and costs to own decides.** All 15 runs wrote sourced reports for $0.0021 to $0.0040 and 10.8 to 16.6 s each, and topics moved the numbers as much as frameworks did. None saves enough to replace the loops that already work.
2. **Fit with the stack WorkBot already runs.**
   - LangGraph's checkpoints live in the Postgres we already have, and its graph tests offline with a scripted model. That is exactly what a pause-and-resume agent needs.
   - The Claude Agent SDK is already in use.
   - The OpenAI Agents SDK reaches Claude only through a beta adapter, and its tracing needs an OpenAI key that WorkBot doesn't hold.

This is decision D15 in [`brain/architecture/decisions.md`](../brain/architecture/decisions.md). It is summarised in [`docs/architecture.md`](architecture.md) under "The technology".

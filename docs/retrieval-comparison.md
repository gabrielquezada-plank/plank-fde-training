# Top-5 chunks vs the investigation agent

`pnpm compare:retrieval` answered 10 questions twice over the 52-document knowledge base:

- **Top-5:** `find` returns the 5 best sections, which are pasted into one Haiku call.
- **Agent:** `investigate()` explores with `find`, `ls`, `cat` and `grep` from the employee
  tools, with the default limits and no web search.

Both sides ran on `claude-haiku-5-5` with the API key, so the comparison measures retrieval,
not model size. `find` searched by **words**, since no `VOYAGE_API_KEY` is set, which is the
weaker top-5. The run was made once, on 2026-12-14, and cost $0.020 in total.

**The rule:** an answer is correct when it states every figure or rule the documents give,
and cites a section that holds each one. The script grades by that rule, with the expected
answer and its sections written beside each question in `src/lib/compare-retrieval.ts`. An
answer's tokens are its price.

## Results

| #   | Question                                    | Kind            | Top-5     | Tokens | Agent  | Tokens | Steps |
| --- | ------------------------------------------- | --------------- | --------- | -----: | ------ | -----: | ----: |
| 1   | Refund an agent can approve alone           | one section     | right\*   |    932 | right  | 16,408 |     5 |
| 2   | Days of annual leave                        | one section     | right     |    712 | right  | 10,354 |     4 |
| 3   | Daily meal limit on expenses                | one section     | right     |    705 | right  |  7,654 |     3 |
| 4   | $250 damaged-order refund: who and how long | two documents   | **wrong** |  1,051 | right  | 22,069 |     6 |
| 5   | $3,000 software: who approves, IT's check   | two documents   | right     |    925 | wrong† | 15,278 |     5 |
| 6   | Stolen laptop: what IT does, review due     | two documents   | **wrong** |  1,019 | right  | 18,969 |     5 |
| 7   | Mistyped passwords before lockout           | unnamed heading | **wrong** |    981 | right  |  9,073 |     3 |
| 8   | When salary changes take effect             | unnamed heading | right     |    670 | right  | 11,562 |     4 |
| 9   | How long customer chat transcripts are kept | unnamed heading | right     |    949 | right  | 14,870 |     5 |
| 10  | Accuracy of a cut-to-size shelf             | unnamed heading | right     |    893 | right  | 13,396 |     4 |

|           | Correct |    Tokens |    Cost |
| --------- | ------: | --------: | ------: |
| Top-5     |    7/10 |     8,837 | $0.0020 |
| Agent     |    9/10 |   139,633 | $0.0181 |
| **Ratio** |         | **15.8×** |  **9×** |

Tokens differ more than dollars because the agent's tokens are mostly input, which costs a
fifth of output on Haiku.

## Why each wrong answer is wrong

- **4, top-5:** it stated the 5 to 7 business days, but said "the sections don't say who
  approves a cash refund above $200". The support lead is in a section the 5 chunks didn't
  include.
- **6, top-5:** it stated that IT wipes the laptop after 2 days, but said the sections don't
  give the review deadline. The 5 working days sit under "Afterwards" in the incident policy,
  which the question's words don't reach.
- **7, top-5:** it said the knowledge base doesn't cover lockouts. "Mistype" and "stuck" share
  no words with "Locked out of your company account" or "5 wrong passwords", so word search
  never found the section.
- **5, agent (†, for review):** the answer is right: the manager and Finance, and 5 working
  days. But it cited the whole document `it/requesting-software` for the 5 working days, not
  the section that holds them. By the rule it is wrong. Counted as right, the agent scores
  10/10.

## Grades changed by review

- **1, top-5 (\*):** the script marked it wrong, because my answer key listed only the policy's
  section. Top-5 cited `manuals/handling-a-refund-request#refunds-a-support-agent-can-approve-alone`,
  which also states $200 per order, so it is right. The answer key now lists that section, plus
  2 others that hold the same facts for questions 4 and 9. No other grade changes with them.

## Conclusion

The trade showed up as expected. Top-5 was enough when the question's words named its section
(questions 1 to 3, 8 to 10), at about a sixteenth of the agent's tokens. It failed on 2 of the
3 questions that span documents and on the one whose wording shared no words with its section.
In each case the model said what the chunks didn't cover instead of guessing. The agent
answered those by searching again and reading the sections it needed, and spent 15.8× the
tokens, 9× the dollars, doing so.

This top-5 searched by words. Embeddings would likely fix question 7, where meaning matches
and words don't, but not questions 4 and 6: there the answer needs 2 sections from different
documents, and the 5 chunks only had room for one side.

**A hybrid would get both:** answer with top-5 first, and pass the question to the agent only
when that answer can't cite a section for every part of the question, as in questions 4, 6
and 7, where top-5 said so in its own words. On this run, that would send 3 of 10 questions to
the agent: about 59,000 tokens in all, against 140,000 for the agent on every question. It
would also score 10/10, since top-5 got question 5 right. Not built here.

## Rerun with the analyst (Day 15)

Since Day 15 the agentic column runs the analyst, which delegates to the knowledge specialist
instead of reading the documents itself, with both on Haiku. One run of
`pnpm compare:retrieval` cost $0.039:

| #   | Question                                    | Top-5     | Top-5 $ | Analyst   | Tokens | Calls | Analyst $ |
| --- | ------------------------------------------- | --------- | ------: | --------- | -----: | ----: | --------: |
| 1   | Refund an agent can approve alone           | right     | $0.0002 | right     | 20,461 |     8 |   $0.0028 |
| 2   | Days of annual leave                        | right     | $0.0001 | right     | 18,748 |     8 |   $0.0025 |
| 3   | Daily meal limit on expenses                | right     | $0.0001 | right     | 18,866 |     8 |   $0.0026 |
| 4   | $250 damaged-order refund: who and how long | **wrong** | $0.0003 | **wrong** | 24,996 |     8 |   $0.0035 |
| 5   | $3,000 software: who approves, IT's check   | right     | $0.0002 | right     | 52,495 |    14 |   $0.0073 |
| 6   | Stolen laptop: what IT does, review due     | **wrong** | $0.0003 | right     | 44,685 |    12 |   $0.0065 |
| 7   | Mistyped passwords before lockout           | **wrong** | $0.0002 | right     | 15,187 |     7 |   $0.0020 |
| 8   | When salary changes take effect             | right     | $0.0001 | right     | 17,686 |     8 |   $0.0023 |
| 9   | How long customer chat transcripts are kept | right     | $0.0002 | right     | 35,555 |    11 |   $0.0052 |
| 10  | Accuracy of a cut-to-size shelf             | right     | $0.0002 | right     | 17,201 |     7 |   $0.0025 |

|           | Correct |    Tokens |    Cost |
| --------- | ------: | --------: | ------: |
| Top-5     |    7/10 |     8,697 | $0.0019 |
| Analyst   |    9/10 |   265,880 | $0.0370 |
| **Ratio** |         | **30.6×** | **19×** |

The analyst scored the same 9/10 as the single agent, at about twice its tokens (265,880
against 139,633): each question pays for the analyst's own calls on top of the specialist's,
and the specialist's answer is read twice, once by the specialist and once by the analyst.
Its miss is question 4, where it stated the 5 to 7 business days but cited the damaged-item
FAQ, not `faq/refund-timing#how-long-a-refund-takes`. Delegation earns its cost when a
question needs both the documents and the web, which this comparison doesn't ask.

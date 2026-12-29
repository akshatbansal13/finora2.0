# Finora audit

29 December 2026. Covers document search (RAG), the report workflow and the backend. Three reviewers looked for problems, and a fourth tried to disprove each one. Most problems were reproduced offline. No AI requests were used, because the daily limit was spent.

## 1. Summary

The structure is sound and needs no redesign. Search finds the answer for 39 of 40 test questions on the real uploaded files. The real weakness was between finding a fact and printing it: the number check misread some years and amounts, and some figures reached the AI already wrong.

No confirmed problem was critical. 17 were fixed, 7 were put off, and 1 suggestion was rejected.

| Biggest risk | State |
|---|---|
| A correct answer is found but dropped by the fact check | Fixed, not yet tried on a real AI model |
| Rebalance advice based on old prices | Fixed |
| A loss-making company shown with a high return on equity | Fixed |
| Jev (the decision model) is off, so nothing checks whether a source supports a claim's meaning | Accepted while the free model is used |
| No login | Accepted for local use. Must be added before going online |

## 2. Findings

### Document search (RAG)

**Keep:** search by meaning and keywords together, reranking, exact company matching, refusing unclear tables, and leaving nothing behind after a failed upload.

| Severity | Problem | State |
|---|---|---|
| High | A second table without years was read under the first table's years | Fixed |
| Medium | Text from two reports of one company could not be told apart | Fixed: the AI now sees the file name |
| Medium | A company with a similar short name could match the wrong file | Fixed |
| Medium | Long lists could be cut in the middle of a number | Fixed for new uploads |
| Medium | SEC import lost words at the end of long lines | Fixed |
| Medium | A change was calculated from the wrong row when two rows share a label | Fixed |
| Medium | SEC import can put figures under the wrong year when a cell is blank | Later. No page uses the import yet |
| Medium | A quarter can be labelled as a year when its heading is on the left | Later. Risky to change just before an evaluation |
| Low | A question naming two companies may search only one | Later. No page uses this yet |

### Report workflow (agents)

**Keep:** it always ends, repairs only once, does its arithmetic in code, and builds the report only from checked claims.

| Severity | Problem | State |
|---|---|---|
| High | Negative equity produced a false positive return on equity | Fixed |
| High | "FY2026" was invisible to the number check, so right years failed and wrong ones passed | Fixed |
| Medium | A percentage could support an invented amount, such as 25% for $25 billion | Fixed |
| Medium | A finished report was lost if saving failed | Fixed: it is still shown |
| Medium | London companies' value was labelled in pence | Fixed |
| Medium | A report does not say when Jev did not check it | Later |
| Low | "What would change this view" was not number-checked | Fixed |
| Low | "Insufficient data" can sit above text that argues for a rating | Later. Rare |

### Backend

**Keep:** trades lock the portfolio and use fresh prices, a missing exchange rate stops a trade, and inputs have limits.

| Severity | Problem | State |
|---|---|---|
| High | Rebalance used each holding's value from its last trade | Fixed |
| Medium | Selling everything could be refused because of rounding | Fixed |
| Medium | A database outage was shown as "cannot reach the server" | Fixed |
| Medium | Only one package had a fixed version | Fixed: every listed package does now |
| Medium | Stock splits are not handled | Later. Listed as a known limit |
| Low | Live prices can stay off after Yahoo refuses a connection | Later. Prices still refresh about every minute |
| Low | Trade messages rounded the number of shares | Fixed |

### Simplified

- Removed unused data classes from `schemas.py`.
- Later: remove the question's "focus" setting. It only changes one sentence in the prompts, and the effect has to be measured first.
- Rejected: removing a small helper in Rebalance. It would save three lines and change nothing.

## 3. Safety checks that were kept

| Check | Effect of these changes |
|---|---|
| Every number must be in a cited source | Stricter: years are read, and percentages no longer support amounts |
| Every claim needs a real source | Same. Untidy source names are now understood |
| Only one repair, then the claim is dropped | Same |
| A document is used only for its own company | Stricter |
| Fresh price and locked balance for each trade | Same |
| Upload size and PDF checks | Same |

One case to watch: a real figure attached to the wrong subject can pass the number check. Only Jev can catch that.

## 4. What to do next

| Step | Done when |
|---|---|
| 1. `venv\Scripts\python.exe evals/run.py 6`, once a day | 6 more reports are scored |
| 2. Read the failures and fix what they show | The automotive question is answered |
| 3. Write the Before and After comparison | It is in the README |

To undo: none of this is committed, and the database structure is unchanged.

### The evaluation set

| Cases | Checks |
|---|---|
| 40 questions a file answers | The right figure is in the summary, with the file as its source |
| 15 questions nothing answers | The report says it cannot answer |
| 25 companies without a file | A report is still written, and says that no file was read |
| 20 repeats of four companies | Whether the rating stays the same |

All 40 expected figures were found in the original PDFs. A run continues where it left off. With a paid model it stops at $0.80 and does not mix in the free one. It saves nothing to the app. `--search` tests only the search, at no cost.

## 5. Not checked

- The new prompts and fixes on a real AI model.
- Live SEC downloads, and simultaneous use by many people.
- Whether Yahoo gives the value of London companies in pounds. No test case depends on it.

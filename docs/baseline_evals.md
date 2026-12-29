# Finora baseline: 28 December 2026

Commit `01da55c` plus five uncommitted files. The raw numbers and scripts were removed later. They are still in git: `git show f48db4a:baseline_evals.json` and `git show f48db4a:evals/baseline/ragset.json`.

## How it was measured

- Real application code, live Gemini and Yahoo Finance. The configured Postgres, Redis and Qdrant could not be reached, so SQLite, an in-memory Redis and an in-memory Qdrant stood in. Database and vector latencies are therefore better than a cloud setup would give.
- `next build` fails, so web metrics come from a scratch copy built with type errors ignored. Lighthouse desktop preset; median of 3 runs for `/`, `/portfolio`, `/trading`, one run for the others.
- An unrelated GPU test job was running, so Total Blocking Time (TBT) is noisy, especially on single-run pages.
- RAG test set: 16 labelled questions over two synthetic 10-K filings. It is small and easy.
- Agent runs are few (6 per condition), so p95 is effectively the slowest run.

## Web

| Route | TTFB ms | FCP ms | LCP ms | TTI ms | TBT ms | CLS | JS KB | Perf | Accessibility |
|---|---|---|---|---|---|---|---|---|---|
| / | 5 | 271 | 1240 | 1787 | 405 | 0 | 267 | 80 | 96 |
| /portfolio | 7 | 264 | 1256 | 1278 | 43 | 0 | 447 | 97 | 88 |
| /trading | 5 | 261 | 1309 | 1383 | 498 | 0 | 447 | 73 | 86 |
| /dashboard | 6 | 258 | 1390 | 1394 | 544 | 0.059 | 572 | 70 | 94 |
| /optimization | 5 | 267 | 1274 | 1280 | 451 | 0 | 447 | 77 | 90 |
| /reports | 18 | 267 | 1304 | 2654 | 1758 | 0 | 447 | 64 | 94 |
| /news | 5 | 263 | 3728 | 3732 | 221 | 0 | 447 | 70 | 96 |
| /documents | 8 | 269 | 1293 | 2123 | 1217 | 0 | 447 | 65 | 90 |
| /settings | 5 | 268 | 1263 | 2372 | 1484 | 0 | 447 | 66 | 90 |

UI actions: optimize 190 ms, buy 71 ms, report 43 s until an error. Type errors: 5. ESLint: 44 errors, 30 warnings.

## RAG

| Metric | Value |
|---|---|
| Context precision (rank-aware) | 0.815 |
| Correct page ranked first | 0.688 |
| Precision@5 | 0.20 |
| Context recall@5 | 1.00 |
| Context relevance (right company) | 0.975 |
| Retrieval latency p50 / p95 | 35 / 54 ms |
| Ingestion, 8 pages | 1.7 to 2.3 s |
| Faithfulness, answer relevancy | Not measurable: no answers are generated |
| Chunks still returned after deleting their document | 5 of 5 |
| Off-topic question | Returns 5 chunks (top score 0.09), no cutoff |

## Agents

| Metric | As it is | Parser fixed in the harness only |
|---|---|---|
| Task success | 0% live; 0 of 6 with news seeded | 6 of 6 |
| Run time p50 / p95 | 14.6 / 25.8 s | 14.6 / 41.6 s |
| LLM calls per run | 6 (18 per UI click, from retries) | 6 |
| Tokens per run, in / out | not separately averaged | 26,183 / 2,437 |
| Numbers traceable to source data | n/a | 0.961 |
| Claims supported (LLM judge) | n/a | 0.963 (104 of 108) |
| Answer relevancy (LLM judge) | n/a | 1.0 |
| Same recommendation on repeat (AAPL x3) | n/a | 3 of 3 |
| Tool-call accuracy | n/a: agents have no tools | n/a |

The financial agent uses about 15,000 input tokens, more than half of each run.

## Backend

| Endpoint | Cold ms | Warm p50 | Warm p95 | Errors |
|---|---|---|---|---|
| Portfolio list | 7 | 6 | 9 | 0 |
| Performance, 3 holdings | 31 | 13 | 15 | 0 |
| Optimize, max Sharpe | 1085 | 58 | 62 | 0 |
| Optimize, efficient risk | 49 | 36 | 37 | 3 of 3 |
| Price | 386 | 12 | 32 | 0 |
| Financials | 957 | 13 | 23 | 0 |
| Ticker news | 1569 | 321 | 424 | 21 of 21, sent as HTTP 200 |
| Full market data | 302 | 345 | 432 | 9 of 9, sent as HTTP 200 |
| News hub | 1740 | 12 | 28 | 0, but no news items |

Backend import took 45 to 78 s. There is no streaming and no request timeout to measure.

## Defects

**Blocking**
1. Gemini returns content as a list; `backend/agents/llm_setup.py:31` turns it into a string, so all agent JSON fails to parse.
2. One failed source aborts everything in `get_complete_analysis_data` (`backend/services/market_data.py:298`). Yahoo news was down throughout.
3. The configured Redis host no longer exists; Postgres and Qdrant were unreachable from this machine.
4. `next build` fails on type errors in `app/page.tsx` and `app/reports/page.tsx`.
5. `.gitignore` excludes `lib/`, so `frontend/lib` is not in Git and a fresh clone cannot run. `react-markdown` is not declared in `package.json`.
6. The news summary uses Groq `llama-3.3-70b-versatile`, which Groq has shut down.

**Wrong or invented data**
7. The trading chart is random numbers (`app/trading/page.tsx:90`). Landing prices are hard-coded (AAPL $192.53; actual $345.67).
8. The equity curve is flat between start and today. "vs prev. day" shows total return. Reopened reports show a made-up confidence of 85.
9. Retrieval has no company filter: an AAPL run was given another company's filing.
10. Ticker news reads an old Yahoo format, so titles come back empty. The earnings calendar code expects a DataFrame but gets a dict, so events are always empty.
11. The portfolio agent gets a price instead of a portfolio and invents position sizes such as $50,000. The validation step checks nothing.

**Unsafe or misleading behaviour**
12. The API client retries every request up to twice more, including buys, sells and reports. A lost response could buy twice.
13. Deleting a document leaves its text searchable.
14. Upload uses the client's filename as a path without cleaning it (found by reading, not exploited). There is no login, and CORS is open.
15. A failed sell shows no message. A failed upload shows "Processing" forever. Settings says "Saved" but saves nothing, and "Connected" is fixed text.
16. Document Q&A has an API but no screen. `/dashboard` has no link to it.
17. The README lists Macro and Strategy agents that do not exist. There are no tests, CI or migrations.

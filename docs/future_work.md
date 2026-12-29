# Future work

Checked against the code on 29 December 2026. Items are roughly in order of importance.

## 1. Finish the evaluation

Reports use a free model, limited to 50 requests a day. That is about six reports.

- [ ] Run `python evals/run.py 6` each day, and fix what the failures show.
- [ ] Optional, needs credit: compare with DeepSeek and Jev. Without Jev, reports check numbers and sources, but not whether a source really supports the claim.

## 2. Show features the backend already has

These work in the backend, but no page uses them.

- [ ] **Ask questions about uploaded documents**, with page references.
- [ ] **Live progress** while a report is being written. The page now waits for the finished report.
- [ ] **Your holdings in reports.** The Research page does not send the portfolio, so a report cannot relate its rating to what you own.
- [ ] **Watchlist** with price alert levels.
- [ ] **Markets page** with the biggest risers and fallers.
- [ ] **Backtest** of a strategy, and **risk figures** for a portfolio. Both first need the Rebalance fix for newly listed stocks: one new stock cuts the history of all the others.
- [ ] **Import annual reports of US companies from the SEC.** This also needs `SEC_USER_AGENT` in `.env`, and has not been tested on the live SEC site. Fix first: a blank cell can put a figure under the wrong year.

## 3. Before putting it online

- [ ] **Add a login.** Without one, anyone with the link could see and change every portfolio.
- [ ] Host the backend on a server that is always on, with about 2 GB of memory. Live prices and the local search models do not suit Vercel. The frontend can go there.
- [ ] Move uploaded PDFs to cloud storage. They are now saved on the computer's disk.
- [ ] Set the website addresses that may call the backend (`CORS_ORIGINS`).
- [ ] Do a full security review.

## 4. Testing and clean-up

- [ ] Try buying a stock and deleting a portfolio in the browser after the latest speed changes. Only automated tests have covered these.
- [ ] Run the GitHub checks for the first time. They start with a pull request, or a push to `main`.
- [ ] Work through the "Later" items in `audit.md`.
- [ ] Remove the old `QDRANT_` lines from `.env`. Remove `REDIS_URL` too, or replace it, because its address no longer exists.
- [ ] Write the final Before and After comparison.

## 5. Known limits

- Stock splits are not handled. After a split, a stock you hold would show a false loss.
- Scanned PDFs cannot be read, because there is no text recognition (OCR).
- Past prices of foreign stocks use today's exchange rate.
- Reports in progress are kept in memory, so restarting the backend loses them. Finished reports are safe.
- Prices come from Yahoo without an official agreement, so access could change or stop.

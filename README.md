# Finora

Finora is an AI investment research platform with paper trading, for US and Indian stocks. It writes research reports in which every number is checked against its source. For learning only, not financial advice.

## What it does

- **Research reports.** AI analysts study a company's results, uploaded filings, news and price trend. Others argue for and against the stock. Claims that fail the fact check are repaired once or left out. Each remaining claim links to its source.
- **Document search.** Upload an annual or quarterly report as a PDF. Reports then use its text and tables, and cite the page.
- **Paper trading.** Practise with virtual money at live prices. Indian stocks are converted at the current exchange rate.
- **Rebalancing.** Five ways to split a portfolio, such as the best return for the risk, or the lowest risk.

## How a report is made

```mermaid
flowchart LR
    Q[Company and question] --> R[Router]
    R --> G[Gather evidence]
    G --> F[Fundamentals] & D[Filings] & N[News] & T[Technical]
    F & D & N & T --> B[Bull] & E[Bear]
    B & E --> V{Fact check}
    V -- failed once --> X[Repair] --> V
    V -- passed --> H[Decide] --> W[Write report]
```

Growth rates, ratios and price indicators are calculated in code, so the AI never does arithmetic. Document search combines meaning and keywords, then reranks the results. Both search models run on your own computer.

## Built with

| Part | Technology |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Backend | FastAPI, SQLAlchemy, LangGraph |
| Database | PostgreSQL with pgvector, or a local SQLite file |
| AI | OpenRouter, with a free model by default |
| Prices and company data | Yahoo Finance, with live prices over WebSocket |

## Setup

You need Python 3.12 or later, Node.js 20.9 or later, and a free [OpenRouter](https://openrouter.ai) key.

```bash
git clone https://github.com/akshatbansal13/Finora.git
cd Finora
python -m venv venv
venv\Scripts\activate          # Mac or Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Fill in `.env`:

| Setting | Needed? | Purpose |
|---|---|---|
| `OPENROUTER_API_KEY` | For reports | Writes the reports |
| `DATABASE_URL` | No | A PostgreSQL address. Empty means a local SQLite file |
| `REDIS_URL` | No | A shared cache. Empty means memory |
| `SEC_USER_AGENT` | No | Your name and email, only for importing filings from the SEC |
| `LLM_MODEL` | No | Another OpenRouter model, such as `deepseek/deepseek-v4.1-flash` |

Start the backend, then the frontend in a second terminal:

```bash
python -m uvicorn backend.main:app --reload --reload-dir backend
```

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. The API guide is at http://localhost:8000/docs.

**Free model limits.** OpenRouter allows 50 free requests a day, enough for about six reports. The meaning check, which asks whether a source really supports a claim, uses a paid model and is skipped without credit. Free models may also log what is sent to them, including text from your documents.

## Folders

```
backend/
  agents/      AI calls, evidence and the fact check
  prompts/     instructions for each AI step
  rag/         reading, storing and searching documents
  routes/      web addresses of the API
  services/    prices, trading, rebalancing, reports
  workflows/   the report workflow
  migrations/  database changes
frontend/
  app/         pages
  components/  parts of the pages
  lib/         API calls and live prices
evals/         100 report test cases and their runner
tests/         automated tests
docs/          audit, future work and change notes
```

## Tests

```bash
python -m pytest tests -q
python evals/run.py --search   # is the answer found in the documents? No AI requests
python evals/run.py 6          # run the next 6 of 100 report cases, and score all so far
```

The report cases expect four particular filings to be uploaded: NVIDIA, Tesla, Tata Power and Reliance.

## Limits

There is no login, so do not put Finora online yet. Scanned PDFs cannot be read. More is listed in [docs/future_work.md](docs/future_work.md).

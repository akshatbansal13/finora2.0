"""Runs research in the background. A browser can disconnect and pick the same run up again."""
import threading
import time
import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

from backend.agents import evidence as ev
from backend.agents.llm import ask
from backend.database import SessionLocal
from backend.errors import AppError, NotFound, Unavailable
from backend.models import GeneratedReport, Holding, Portfolio
from backend.prompts import research as prompts
from backend.rag.retrieval import computed_changes, documents_for, search_documents
from backend.services.market_data import clean_ticker, market_data
from backend.workflows.langgraph_workflow import run_steps
from pydantic import BaseModel

MAX_RUNNING = 3  # each run costs money, so a burst of clicks waits its turn
KEEP_SECONDS = 1800
FILING_QUERY = "revenue growth, segment results, risk factors, debt and liquidity"


class Run:
    def __init__(self, key: tuple):
        self.id, self.key = uuid.uuid4().hex, key
        self.events: list[dict] = []
        self.finished_at: float | None = None
        self.changed = threading.Condition()

    def emit(self, event: dict) -> None:
        with self.changed:
            self.events.append(event)
            if event["type"] in ("done", "error"):
                self.finished_at = time.monotonic()
            self.changed.notify_all()

    def follow(self) -> Iterator[dict]:
        """Every event so far, then new ones until the run ends."""
        sent = 0
        while True:
            with self.changed:
                if sent == len(self.events) and not self.finished_at:
                    self.changed.wait(timeout=15)
                batch, over = self.events[sent:], self.finished_at
            yield from batch or [{"type": "waiting"}]
            sent += len(batch)
            if over and sent == len(self.events):
                return


# shortcut: runs live in this process, move them to Redis before running more than one worker
_runs: dict[str, Run] = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=MAX_RUNNING, thread_name_prefix="research")


def start(ticker: str, question: str = "", portfolio_id: int | None = None, save: bool = True) -> Run:
    """Begin a run, or return the one already in progress for the same request."""
    key = (clean_ticker(ticker), " ".join(question.split())[:500], portfolio_id, save)
    with _lock:
        for old in [r for r in _runs.values() if r.finished_at and time.monotonic() - r.finished_at > KEEP_SECONDS]:
            del _runs[old.id]
        active = [r for r in _runs.values() if not r.finished_at]
        if same := next((r for r in active if r.key == key), None):
            return same
        if len(active) >= MAX_RUNNING * 3:
            raise Unavailable("Several reports are already being written. Try again in a minute.")
        run = Run(key)
        _runs[run.id] = run
    _pool.submit(_execute, run)
    return run


def get(run_id: str) -> Run:
    if run_id not in _runs:
        raise NotFound("That report run has expired. Look for it under recent reports.")
    return _runs[run_id]


def _execute(run: Run) -> None:
    ticker, question, portfolio_id, save = run.key
    try:
        run.emit({"type": "step", "step": "data"})
        data = market_data.get_complete_analysis_data(ticker)
        company = (data["profile"] or {}).get("company_name") or ticker
        price = data["price"] or {}
        run.emit({"type": "facts", "company": company, "price": price.get("native_price"), "currency": price.get("native_currency"), "missing": data["missing"]})
        with SessionLocal() as db:
            passages = []
            try:
                # No score limit: these filings are all about this company, and a broad question scores low against every passage.
                passages = search_documents(db, question or FILING_QUERY, documents_for(db, ticker, company), min_score=float("-inf"))
            except Exception as e:
                print(f"Document search failed: {e!r}")
                data["missing"].append("uploaded documents")
            position = _position(db, portfolio_id, ticker, price) if portfolio_id else ""

        report = None
        for step, output in run_steps(ticker, question, data, passages, position):
            run.emit({"type": "step", "step": step})
            report = output.get("report", report)
        result = {
            "id": None, "company": company, "ticker": ticker,
            "recommendation": report["final_recommendation"], "confidence": report["overall_confidence"],
            "report": report["markdown_report"], "warnings": report["warnings"], "citations": report["citations"], "checks": report["checks"],
        }
        if save:
            try:
                with SessionLocal() as db:
                    record = GeneratedReport(
                        company=ticker, recommendation=result["recommendation"], confidence=result["confidence"], report_content=result["report"],
                        details={"company_name": company, **{k: report[k] for k in ("warnings", "citations", "checks", "usage")}},
                    )
                    db.add(record)
                    db.commit()
                    result["id"] = record.id
            except Exception as e:  # the report is finished and paid for, so still show it
                print(f"Saving the report on {ticker} failed: {e!r}")
                result["report"] += "\n\n**This report could not be saved. Copy it now if you want to keep it.**"
        run.emit({"type": "done", "report": result})
    except AppError as e:
        run.emit({"type": "error", "message": str(e), "status": e.status})
    except Exception as e:
        print(f"Research on {ticker} failed: {e!r}")
        run.emit({"type": "error", "message": "The report could not be finished because of an internal error.", "status": 500})


def _position(db, portfolio_id: int, ticker: str, price: dict) -> str:
    portfolio = db.get(Portfolio, portfolio_id)
    if not portfolio:
        raise NotFound("Portfolio not found.")
    holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio_id).all()
    total = portfolio.current_balance + sum(h.market_value for h in holdings)
    held = next((h for h in holdings if h.ticker == ticker), None)
    if not held:
        return f"They hold no {ticker}. {portfolio.current_balance / total:.1%} of the portfolio is cash."
    value = held.quantity * price.get("current_price", held.current_price)
    return f"{held.quantity:g} shares of {ticker}, {value / total:.1%} of the portfolio, {value / held.invested_amount - 1:+.1%} since purchase. {portfolio.current_balance / total:.1%} of the portfolio is cash."


class Answer(BaseModel):
    found: bool
    answer: str
    passages: list[int]


def answer_question(db, question: str, document_ids: list[int]) -> dict:
    """Answer from uploaded documents, with page references."""
    passages = search_documents(db, question, document_ids)
    if not passages:
        return {"found": False, "answer": "Nothing in the uploaded documents covers that.", "citations": [], "unverified": []}
    computed = computed_changes(db, question, passages)
    listing = "\n\n".join(f"Passage {i} (from {p['filename']}):\n{p['text']}" for i, p in enumerate(passages, 1))
    extra = "\n\nComputed:\n" + "\n".join(computed) if computed else ""
    reply = ask(prompts.ANSWER, f"{listing}{extra}\n\nQuestion: {question}", Answer)
    used = [i for i in dict.fromkeys(reply.passages) if 1 <= i <= len(passages)]
    return {
        "found": reply.found and bool(used),
        "answer": reply.answer,
        "citations": [{"number": i, **{k: passages[i - 1][k] for k in ("document_id", "filename", "company", "page", "text")}} for i in used],
        # Shown as a warning rather than hidden, so the reader knows what to check.
        "unverified": [f"{n:g}" for n in ev.unsupported_numbers(reply.answer, "\n".join([*(p["text"] for p in passages), extra, question]))],
    }

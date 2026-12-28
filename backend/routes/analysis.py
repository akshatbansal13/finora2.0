import json

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.errors import AppError, NotFound
from backend.models import GeneratedReport
from backend.routes import ok
from backend.services import research

router = APIRouter(prefix="/analysis", tags=["Analysis"])


class AnalysisRequest(BaseModel):
    ticker: str = Field(min_length=1, max_length=20)
    query: str = Field("", max_length=500)
    portfolio_id: int | None = None


def _wait(run: research.Run) -> dict:
    last = list(run.follow())[-1]
    if last["type"] == "error":
        error = AppError(last["message"])
        error.status = last["status"]
        raise error
    return last["report"]


@router.post("/company")
def analyze_company(request: AnalysisRequest) -> dict:
    """Research a company and wait for the result, without saving it."""
    return ok(_wait(research.start(request.ticker, request.query, request.portfolio_id, save=False)))


@router.post("/report")
def generate_report(request: AnalysisRequest) -> dict:
    """Research a company, save the report and wait for the result."""
    return ok(_wait(research.start(request.ticker, request.query, request.portfolio_id)))


@router.post("/runs", status_code=202)
def start_run(request: AnalysisRequest) -> dict:
    """Start a report in the background. Follow it at /analysis/runs/{run_id}."""
    return ok({"run_id": research.start(request.ticker, request.query, request.portfolio_id).id})


@router.get("/runs/{run_id}")
def follow_run(run_id: str) -> StreamingResponse:
    """Progress as one JSON object per line. Reconnecting replays the run from its start."""
    run = research.get(run_id)
    return StreamingResponse((json.dumps(event) + "\n" for event in run.follow()), media_type="application/x-ndjson")


def _summary(r: GeneratedReport) -> dict:
    return {
        "id": r.id, "company": r.company, "company_name": (r.details or {}).get("company_name"),
        "recommendation": r.recommendation, "confidence": r.confidence, "date": r.generated_at.isoformat() + "Z",
    }


@router.get("/reports/recent")
def get_recent_reports(ticker: str | None = None, limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)) -> dict:
    query = db.query(GeneratedReport).order_by(GeneratedReport.generated_at.desc())
    if ticker:
        query = query.filter(GeneratedReport.company == ticker.upper())
    return ok([_summary(r) for r in query.limit(limit)])


@router.get("/reports/{report_id}")
def get_report(report_id: int, db: Session = Depends(get_db)) -> dict:
    r = db.get(GeneratedReport, report_id)
    if not r:
        raise NotFound("Report not found.")
    details = r.details or {}
    return ok({
        **_summary(r), "ticker": r.company, "report": r.report_content,
        "warnings": details.get("warnings", []), "citations": details.get("citations", []), "checks": details.get("checks"),
    })

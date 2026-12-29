"""Run the real app on throwaway local storage, whatever .env points at: python evals/after/serve.py [port]"""
import os, sys, tempfile, time
from pathlib import Path

began = time.perf_counter()
root = Path(__file__).parents[2]
sys.path.insert(0, str(root))
run = Path(os.environ.get("FINORA_RUN") or tempfile.mkdtemp())
run.mkdir(parents=True, exist_ok=True)
os.environ["DATABASE_URL"] = f"sqlite:///{(run / 'app.db').as_posix()}"
from backend.config import settings
settings.REDIS_URL = None
import backend.rag.ingestion as ingestion
ingestion.REPORTS = run / "reports"
print("TEST SERVER: empty throwaway storage, not your real data. For real use: python -m uvicorn backend.main:app", flush=True)
import uvicorn
from backend.main import app
print(f"IMPORT_SECONDS {time.perf_counter() - began:.1f}", flush=True)
uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8000, log_level="warning")

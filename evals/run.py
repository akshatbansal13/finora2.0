"""Run the 100 report cases on the real models and score them. Nothing is saved to the app.

python evals/run.py --search          check that search finds the answers (free, no AI model)
python evals/run.py 10                run the next 10 cases, then score everything so far
python evals/run.py 0                 only score
Option: --cap 0.5 (stop after this many dollars in total, default 0.80)

With a free LLM_MODEL, run about 6 a day: a report needs 7 to 9 of the 50 free requests. Jev costs credit, so claims are then
checked for numbers and sources only.

Finished cases are kept in results.jsonl, so a stopped run continues where it left off. Delete that file to start again,
and whenever the model or the prompts change.
"""
import argparse, json, random, statistics, sys, time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
sys.stdout.reconfigure(encoding="utf-8")
from backend.agents.evidence import _numbers
from backend.agents.llm import decide
from backend.config import settings
from backend.database import SessionLocal
from backend.rag.retrieval import documents_for, search_documents
from backend.services.market_data import market_data
from backend.services.research import FILING_QUERY
from backend.workflows.langgraph_workflow import run_steps
from cases import CASES

RESULTS = Path(__file__).with_name("results.jsonl")
ADMITS = "do not answer your question"


def has(text: str, answer: str) -> bool:
    """Is this figure in the text, allowing for rounding such as $2.3 billion for $2,349 million?"""
    want = _numbers(answer)[0][0]
    return any(abs(value - want) <= min(tolerance, 0.03 * want) + 1e-9 * want for value, tolerance, _ in _numbers(text))


def bare(answer: str) -> str:
    """The figure as a table prints it, without its unit."""
    return answer.strip("$%").split()[0]


def find(case: dict, data: dict) -> list[dict]:
    company = (data.get("profile") or {}).get("company_name") or case["ticker"]
    with SessionLocal() as db:  # the same search as a real report
        return search_documents(db, case["question"] or FILING_QUERY, documents_for(db, case["ticker"], company), min_score=float("-inf"))


def run(case: dict) -> dict:
    began = time.perf_counter()
    data = market_data.get_complete_analysis_data(case["ticker"])
    summary, report = "", {}
    for _, out in run_steps(case["ticker"], case["question"], data, find(case, data), ""):
        summary = out.get("decision", {}).get("summary", summary)
        report = out.get("report", report)
    return case | {
        "seconds": round(time.perf_counter() - began, 1), "rating": report["final_recommendation"], "confidence": report["overall_confidence"],
        "summary": summary, "report": report["markdown_report"], "warnings": report["warnings"], "checks": report["checks"],
        "citations": [{"id": c["id"], "text": c["text"]} for c in report["citations"]],
        "cost": sum(u.get("cost") or 0 for u in report["usage"]), "models": sorted({u["model"] for u in report["usage"]}),
    }


def passed(r: dict) -> bool:
    if r["kind"] == "answered":
        cited = any(c["id"].startswith("filings.") and bare(r["answer"]) in c["text"] for c in r["citations"])
        return has(r["summary"], r["answer"]) and cited and ADMITS not in r["summary"]
    if r["kind"] == "unanswered":
        return ADMITS in r["summary"]
    if r["kind"] == "no-filing":
        return r["rating"] != "Insufficient data" and any("No uploaded document" in w for w in r["warnings"])
    return r["rating"] != "Insufficient data"


def score(rows: list[dict]) -> None:
    if not rows:
        return print("No finished cases yet.")
    for kind in dict.fromkeys(c["kind"] for c in CASES):
        if part := [r for r in rows if r["kind"] == kind]:
            print(f"{kind:<11} {sum(map(passed, part))} of {len(part)} passed")
    for ticker in dict.fromkeys(r["ticker"] for r in rows if r["kind"] == "repeated"):
        print(f"  {ticker} ratings: {dict(Counter(r['rating'] for r in rows if r['kind'] == 'repeated' and r['ticker'] == ticker))}")
    kept, dropped = (sum(r["checks"][k] for r in rows) for k in ("kept", "dropped"))
    print(f"claims      {kept} kept, {dropped} dropped by the fact check")
    print(f"cost        ${sum(r['cost'] for r in rows):.4f} in total, ${statistics.mean(r['cost'] for r in rows):.4f} a report (without the small decision model calls)")
    print(f"time        {statistics.median(r['seconds'] for r in rows):.0f} s for a typical report")
    print(f"models      {dict(Counter(m for r in rows for m in r['models']))}")
    for r in rows:
        if not passed(r):
            print(f"\nFAILED {r['id']}: {r['question'] or '(no question)'}" + (f" Expected {r['answer']}." if "answer" in r else "") + f"\n  {r['summary'][:300]}")


def search() -> None:
    first = found = 0
    cases = [c for c in CASES if c["kind"] == "answered"]
    profiles = {t: {"profile": market_data.get_company_profile(t)} for t in {c["ticker"] for c in cases}}
    with ThreadPoolExecutor(3) as pool:
        results = list(pool.map(lambda c: find(c, profiles[c["ticker"]]), cases))
    for case, passages in zip(cases, results):
        hits = [bare(case["answer"]) in p["text"] for p in passages]
        first, found = first + any(hits[:1]), found + any(hits)
        if not any(hits):
            print(f"MISSED {case['id']}: {case['question']} Expected {case['answer']}.")
    print(f"The answer is in the passages for {found} of {len(cases)} questions, and in the first passage for {first}.")


def main() -> None:
    options = argparse.ArgumentParser()
    options.add_argument("count", type=int, nargs="?", default=0)
    options.add_argument("--search", action="store_true")
    options.add_argument("--cap", type=float, default=0.80)
    options = options.parse_args()
    if options.search:
        return search()

    free = settings.LLM_MODEL.endswith(":free")
    if options.count and not free and not decide({"text": "Revenue rose."}, {"ok": {"type": "noul", "instructions": "Is this about revenue?"}}):
        return print("The decision model (Jev) did not answer, so claims would go unchecked. Add credit and raise the key's limit.")

    rows = [json.loads(line) for line in RESULTS.read_text(encoding="utf-8").splitlines()] if RESULTS.exists() else []
    done = {r["id"] for r in rows}
    left = [c for c in random.Random(0).sample(CASES, len(CASES)) if c["id"] not in done][:options.count]  # a fixed mixed order, so the first 10 cover every kind
    failures, together = 0, 1 if free else 3  # the free model refuses many requests at once
    with ThreadPoolExecutor(together) as pool:
        for start in range(0, len(left), together):
            if sum(r["cost"] for r in rows) >= options.cap:
                print(f"Stopped: the ${options.cap:.2f} cap is reached.")
                break
            batch = left[start:start + together]
            stop = False
            for case, job in [(c, pool.submit(run, c)) for c in batch]:
                try:
                    row = job.result()
                except Exception as e:  # not recorded, so the next run tries it again
                    print(f"{case['id']}: not finished. {e}")
                    failures += 1
                    continue
                if not free and any(m.endswith(":free") for m in row["models"]):
                    print(f"{case['id']}: not kept, the free model wrote part of it. Mixed models would spoil the score.")
                    stop = True
                    continue
                rows.append(row)
                with RESULTS.open("a", encoding="utf-8") as file:
                    file.write(json.dumps(row, ensure_ascii=False) + "\n")
                print(f"{case['id']}: {'passed' if passed(row) else 'FAILED'}, {row['seconds']} s, ${row['cost']:.4f}", flush=True)
            if stop or failures >= 3:
                print("Stopped early, so no more requests are wasted.")
                break
    print()
    score(rows)


if __name__ == "__main__":
    main()

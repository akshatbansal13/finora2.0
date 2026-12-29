"""The research workflow.

router -> gather -> four analysts in parallel -> bull and bear in parallel -> verify (repair once) -> decide -> write
"""
import operator
import re
from collections.abc import Iterator
from datetime import date
from typing import Annotated, Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field, field_validator

from backend.agents import evidence as ev
from backend.agents.llm import ask, decide
from backend.errors import AppError, Unavailable
from backend.prompts import research as prompts

Analyst = Literal["fundamentals", "filings", "news", "technical"]
ANALYSTS: tuple[Analyst, ...] = ("fundamentals", "filings", "news", "technical")
TITLES = {"fundamentals": "Fundamentals and valuation", "filings": "From the company's documents", "news": "News and events", "technical": "Price trend and risk"}
FOCUS_WORDS = {
    "fundamentals": {"revenue", "profit", "margin", "valuation", "debt", "earnings", "growth", "cash", "dividend", "pe"},
    "filings": {"filing", "10-k", "annual", "document", "report", "segment", "risk factors"},
    "news": {"news", "event", "announcement", "headline", "lawsuit"},
    "technical": {"price", "trend", "chart", "technical", "momentum", "volatility", "risk", "drawdown"},
}


class Claim(BaseModel):
    text: str
    sources: list[str]
    signal: Literal["positive", "negative", "neutral"]

    @field_validator("sources")
    @classmethod
    def plain_ids(cls, sources):
        # Models also write "[filings.1]", "filings.1, filings.2" or "filings.1 page 125".
        return list(dict.fromkeys(i for s in sources for i in re.findall(rf"(?:{'|'.join(ANALYSTS)})\.\w+", s) or [s]))


class Claims(BaseModel):
    claims: list[Claim]


class Decision(BaseModel):
    recommendation: Literal["Strong Buy", "Buy", "Hold", "Sell", "Strong Sell"]
    confidence: int = Field(description="0 to 100")
    summary: str
    watch: list[str]
    answers_question: bool = Field(True, description="False if the user's question is not answered by the findings")
    position: str = Field(description="Empty unless the user's position is given")


class State(TypedDict, total=False):
    ticker: str
    question: str
    data: dict                # from MarketDataService.get_complete_analysis_data
    passages: list[dict]      # from search_documents
    position: str             # the user's real holding, or empty
    focus: str
    evidence: dict[str, str]
    origins: dict[str, dict]
    claims: Annotated[list[dict], operator.add]
    warnings: Annotated[list[str], operator.add]
    usage: Annotated[list[dict], operator.add]
    checked: list[dict]
    failed: list[dict]
    repaired: bool
    decision: dict
    report: dict


def _listing(evidence: dict[str, str]) -> str:
    return "\n".join(f"[{key}] {text}" for key, text in evidence.items())


def _about(state: State) -> str:
    text = f"Company: {state['ticker']}. Today is {date.today():%d %B %Y}."
    if state["question"]:
        text += f"\n\nThe user asked: {state['question']}\nGive priority to evidence about {state['focus']}."
    return text


def router(state: State) -> dict:
    """Decide what the question is mostly about, and refuse one that has nothing to do with the company."""
    question = state["question"]
    if not question:
        return {"focus": "everything"}
    answers = decide({"company": state["ticker"], "question": question}, {
        "relevant": {"type": "noul", "instructions": "Could this question be answered by researching the company as an investment?"},
        "focus": {"type": "choice", "instructions": "Which kind of evidence matters most for this question?", "criteria": {
            "fundamentals": "Financial results, valuation, debt or dividends", "filings": "What the company's own reports say",
            "news": "Recent news or upcoming events", "technical": "Stock price, trend, volatility or risk", "everything": "A general view of the company",
        }},
    })
    if answers.get("relevant", {}).get("noul", 1) < 0.15:
        raise AppError(f"That question does not look related to {state['ticker']}. Ask about the company or its stock.")
    if focus := answers.get("focus", {}).get("choice"):
        return {"focus": focus}
    scores = {name: sum(word in question.lower() for word in words) for name, words in FOCUS_WORDS.items()}
    best = max(scores, key=scores.get)
    return {"focus": best if scores[best] else "everything"}


def gather(state: State) -> dict:
    """Turn raw data into citable evidence and note what is missing."""
    data = state["data"]
    documents, origins = ev.filings(state["passages"])
    warnings = []
    if missing := [m.replace("_", " ") for m in data["missing"]]:
        warnings.append(f"These sources did not respond, so the report does not cover them: {', '.join(missing)}.")
    if not documents:
        warnings.append("No uploaded document was read for this company. If you uploaded one, check the company shown with it on the Upload doc page.")
    return {"evidence": ev.fundamentals(data) | documents | ev.news(data) | ev.technical(data), "origins": origins, "warnings": warnings}


def analyst(name: Analyst):
    def run(state: State) -> dict:
        own = {k: v for k, v in state["evidence"].items() if k.startswith(f"{name}.")}
        if not own:
            return {}
        usage: list = []
        try:
            reply = ask(prompts.ANALYST.format(role=prompts.ANALYSTS[name]), f"{_about(state)}\n\nEvidence:\n{_listing(own)}", Claims, usage)
        except Unavailable as e:
            return {"warnings": [f"{TITLES[name]} could not be analysed. {e}"], "usage": usage}
        return {"claims": [c.model_dump() | {"by": name} for c in reply.claims[:5]], "usage": usage}
    return run


def advocate(side: Literal["bull", "bear"], prompt: str):
    def run(state: State) -> dict:
        findings = [c for c in state.get("claims", []) if c["by"] in ANALYSTS]
        if not findings:
            raise Unavailable(next((w.split("analysed. ")[1] for w in state["warnings"] if "analysed. " in w), "There was not enough data to analyse."))
        listing = "\n".join(f"- ({c['signal']}) {c['text']} [{', '.join(c['sources'])}]" for c in findings)
        # All of it, so a question about one strength still leaves the other side something to argue.
        # Filing passages are long, and the analyst has already pulled out what matters.
        evidence = {k: v if len(v) < 700 else v[:700] + "..." for k, v in state["evidence"].items()}
        usage: list = []
        try:
            reply = ask(prompt, f"{_about(state)}\n\nAnalysts' findings:\n{listing}\n\nEvidence:\n{_listing(evidence)}", Claims, usage)
        except Unavailable as e:
            return {"warnings": [f"The {side} case could not be written. {e}"], "usage": usage}
        return {"claims": [c.model_dump() | {"by": side} for c in reply.claims[:4]], "usage": usage}
    return run


def verify(state: State) -> dict:
    """Check claims against the evidence they cite. After one repair, anything still failing is dropped."""
    again = state.get("repaired", False)
    claims = state["failed"] if again else state["claims"]
    problems = ev.check_claims(claims, state["evidence"])
    passed = [c for c, problem in zip(claims, problems) if not problem]
    failed = [c | {"problem": problem} for c, problem in zip(claims, problems) if problem]
    for c in failed:  # ascii, since a Windows console cannot print every currency sign
        print(ascii(f"Fact check failed{' again' if again else ''}: {c['by']} {c['sources']} {c['problem']}: {c['text']}"))
    return {"checked": ev.drop_echoes(state.get("checked", []) + passed), "failed": failed}


def repair(state: State) -> dict:
    failed = state["failed"]
    keys = {s for c in failed for s in c["sources"]} | {k for k in state["evidence"] if k.split(".")[0] in {c["by"] for c in failed}}
    listing = "\n".join(f"{i}. {c['text']} (problem: {c['problem']}; cited: {', '.join(c['sources'])})" for i, c in enumerate(failed, 1))
    evidence = {k: text for k, text in state["evidence"].items() if k in keys or any(k in c["problem"] for c in failed)}

    class Fix(Claim):
        number: int = Field(description="The number of the claim being rewritten")

    class Fixes(BaseModel):
        claims: list[Fix]

    usage: list = []
    try:
        fixes = ask(prompts.REPAIR, f"{_about(state)}\n\nClaims:\n{listing}\n\nEvidence:\n{_listing(evidence)}", Fixes, usage).claims
    except Unavailable:
        fixes = []
    fixed = [f.model_dump(exclude={"number"}) | {"by": failed[f.number - 1]["by"]} for f in fixes if 1 <= f.number <= len(failed)]
    return {"failed": fixed, "repaired": True, "usage": usage}


def decision(state: State) -> dict:
    checked = state["checked"]
    if not checked:
        raise Unavailable("None of the findings passed the fact check, so no report was written. Try again.")
    lines = [f"- ({c['by']}, {c['signal']}) {c['text']}" for c in checked]
    material = "\n".join([*lines, *(f"- Missing: {w}" for w in state["warnings"])])
    if state["position"]:
        material += f"\n\nThe user's current position: {state['position']}"
    usage: list = []
    result = ask(prompts.DECISION, f"{_about(state)}\n\nChecked findings:\n{material}", Decision, usage).model_dump()

    # The summary is new writing, so it gets the same number check as everything else.
    known = material + "\n" + "\n".join(state["evidence"].values())
    # A year the user asked about may be repeated. Other figures in a question may be wrong, so they are not trusted.
    years = {float(y) for y in re.findall(r"\b(?:19|20)\d\d\b", state["question"])}
    sentences = lambda text: " ".join(s for s in ev.split_sentences(text) if not set(ev.unsupported_numbers(s, known)) - years)
    result["summary"] = sentences(result["summary"]) or "See the findings below."
    if state["question"] and not result["answers_question"]:  # models tend to leave this out of the summary
        result["summary"] = f"The sources read for this report do not answer your question. {result['summary']}"
    if not any(s.startswith(("fundamentals.", "technical.")) for c in checked for s in c["sources"]):
        result["recommendation"] = "Insufficient data"  # decided here, since models also chose it when only a question went unanswered
    result["position"] = sentences(result["position"]) if state["position"] else ""
    result["watch"] = [w for w in map(sentences, result["watch"]) if w][:4]
    # Confidence cannot be high when whole kinds of evidence were unavailable.
    absent = len(ANALYSTS) - len({c["by"] for c in checked} & set(ANALYSTS))
    result["confidence"] = max(0, min(result["confidence"], 100 - 15 * absent))
    return {"decision": result, "usage": usage}


def write(state: State) -> dict:
    """Assemble the report in code from checked claims, so nothing unverified can enter at the last step."""
    result, checked = state["decision"], state["checked"]
    order: list[str] = []

    def bullets(by: str) -> str:
        lines = []
        for claim in (c for c in checked if c["by"] == by):
            sources = [s for s in claim["sources"] if s in state["evidence"]]
            order.extend(s for s in sources if s not in order)
            lines.append(f"- {claim['text']} " + "".join(f"[{order.index(s) + 1}]" for s in sources))
        if not lines and by in ("bull", "bear") and not any(w.startswith(f"The {by} case") for w in state["warnings"]):
            return f"The evidence gave no clear argument {'for' if by == 'bull' else 'against'} the stock."
        return "\n".join(lines)

    name = (state["data"].get("profile") or {}).get("company_name") or state["ticker"]
    parts = [f"# {name} ({state['ticker']})", f"**{result['recommendation']}** with {result['confidence']}% confidence", result["summary"]]
    if result["position"]:
        parts.append(f"**Your position:** {result['position']}")
    sections = [("The case for", "bull"), ("The case against", "bear"), *((TITLES[a], a) for a in ANALYSTS)]
    parts += [f"## {title}\n\n{text}" for title, by in sections if (text := bullets(by))]
    if result["watch"]:
        parts.append("## What would change this view\n\n" + "\n".join(f"- {w}" for w in result["watch"]))
    if state["warnings"]:
        parts.append("## What this report is missing\n\n" + "\n".join(f"- {w}" for w in state["warnings"]))
    parts.append("*Written by AI from the sources listed. For research and learning, not financial advice.*")

    return {"report": {
        "final_recommendation": result["recommendation"],
        "overall_confidence": result["confidence"],
        "markdown_report": "\n\n".join(parts),
        "warnings": state["warnings"],
        "citations": [{"number": i, "id": s, "text": state["evidence"][s][:1500], **state["origins"].get(s, {})} for i, s in enumerate(order, 1)],
        "checks": {"kept": len(checked), "dropped": len(state["claims"]) - len(checked)},
        "usage": state["usage"],
    }}


def _build():
    graph = StateGraph(State)
    for name, node in {
        "router": router, "gather": gather, **{a: analyst(a) for a in ANALYSTS},
        "bull": advocate("bull", prompts.BULL), "bear": advocate("bear", prompts.BEAR),
        "verify": verify, "repair": repair, "decide": decision, "write": write,
    }.items():
        graph.add_node(name, node)
    graph.add_edge(START, "router")
    graph.add_edge("router", "gather")
    for name in ANALYSTS:
        graph.add_edge("gather", name)
    for side in ("bull", "bear"):
        graph.add_edge(list(ANALYSTS), side)
    graph.add_edge(["bull", "bear"], "verify")
    graph.add_conditional_edges("verify", lambda s: "repair" if s["failed"] and not s.get("repaired") else "decide", ["repair", "decide"])
    graph.add_edge("repair", "verify")
    graph.add_edge("decide", "write")
    graph.add_edge("write", END)
    return graph.compile()


workflow = _build()


def run_steps(ticker: str, question: str, data: dict, passages: list[dict], position: str = "") -> Iterator[tuple[str, dict]]:
    """Yield (step, its output) as each step finishes. The last one is ("write", {"report": ...})."""
    start: State = {"ticker": ticker, "question": question, "data": data, "passages": passages, "position": position, "claims": [], "warnings": [], "usage": []}
    for update in workflow.stream(start, stream_mode="updates"):
        for step, output in update.items():
            yield step, output or {}

"""All model calls go through OpenRouter: `ask` for text, `decide` for quick typed judgements."""
import json
import re
import time
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from backend.config import settings
from backend.errors import Unavailable

API = "https://openrouter.ai/api/v1"
T = TypeVar("T", bound=BaseModel)

_http = httpx.Client(base_url=API, timeout=httpx.Timeout(60, connect=10))
_blocked_until: dict[str, float] = {}  # models refused for lack of credit, so later calls skip straight to the fallback


def _post(path: str, body: dict) -> dict:
    response = _http.post(path, json=body, headers={"Authorization": f"Bearer {settings.OPENROUTER_API_KEY}"})
    response.raise_for_status()
    data = response.json()
    if "error" in data:  # a provider can fail after the 200 has been sent
        raise httpx.HTTPStatusError(str(data["error"])[:200], request=response.request, response=httpx.Response(502))
    return data


def _parse(text: str, schema: type[T]) -> T:
    """Read the JSON object from a reply, even when it is wrapped in a code fence or a sentence."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    start, end = text.find("{"), text.rfind("}")
    return schema.model_validate_json(text[start:end + 1])


def ask(system: str, user: str, schema: type[T], usage: list | None = None) -> T:
    """Get a reply matching `schema`. Tries the main model, then the fallback if it is a different one."""
    if not settings.OPENROUTER_API_KEY:
        raise Unavailable("AI features need an OpenRouter key. Add OPENROUTER_API_KEY to .env and restart.")
    reason = "no model answered"
    for model in dict.fromkeys((settings.LLM_MODEL, settings.LLM_FALLBACK_MODEL)):
        if _blocked_until.get(model, 0) > time.monotonic():
            reason = "the OpenRouter account has no credit left"
            continue
        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        for attempt in range(3):
            try:
                data = _post("/chat/completions", {
                    "model": model, "messages": messages, "temperature": 0.2, "max_tokens": 4000,
                    "reasoning": {"enabled": False},
                    "response_format": {"type": "json_schema", "json_schema": {
                        "name": schema.__name__, "strict": True, "schema": _strict(schema.model_json_schema())}},
                })
                reply = data["choices"][0]["message"].get("content") or ""
                if usage is not None:
                    usage.append({"model": data.get("model", model), **(data.get("usage") or {})})
                return _parse(reply, schema)
            except ValidationError as e:
                reason = "the model's reply did not have the expected form"
                messages = messages[:2] + [
                    {"role": "assistant", "content": reply[:4000] or "(empty)"},
                    {"role": "user", "content": f"That did not match the required JSON: {str(e)[:400]}\nReply with only the corrected JSON object."},
                ]
            except httpx.HTTPStatusError as e:
                status = e.response.status_code
                print(f"{model}: HTTP {status}")
                if status == 401:
                    raise Unavailable("OpenRouter rejected the API key. Check OPENROUTER_API_KEY in .env.") from e
                if status in (402, 403):
                    reason = "the OpenRouter account has no credit left"
                    _blocked_until[model] = time.monotonic() + 300
                    break
                if status != 429 and status < 500:
                    reason = f"the model refused the request (HTTP {status})"
                    break
                if "free-models-per-day" in f"{e.response.text} {e}":  # retrying cannot help until the reset
                    raise Unavailable("Today's free AI requests are used up. They reset at midnight UTC, or add OpenRouter credit.") from e
                reason = "the models are busy"
                if attempt < 2:
                    time.sleep(2 * 3 ** attempt)
            except (httpx.TransportError, KeyError, IndexError, json.JSONDecodeError) as e:
                print(f"{model}: {e!r}")
                reason = "the model could not be reached"
    raise Unavailable(f"The AI model is not available: {reason}. Try again in a minute.")


def _strict(schema: dict) -> dict:
    """Strict mode needs every object closed and every property required."""
    if isinstance(schema, dict):
        schema = {k: _strict(v) for k, v in schema.items() if k not in ("default", "title") or isinstance(v, dict)}
        if schema.get("type") == "object" and "properties" in schema:
            schema |= {"additionalProperties": False, "required": list(schema["properties"])}
    elif isinstance(schema, list):
        schema = [_strict(v) for v in schema]
    return schema


def decide(state: object, questions: dict) -> dict:
    """Ask the decision model typed questions. Returns only those it answered, so callers always need a fallback."""
    model = settings.DECISION_MODEL
    if not settings.OPENROUTER_API_KEY or _blocked_until.get(model, 0) > time.monotonic():
        return {}
    try:
        answers = _post("/decisions", {"model": model, "state": state, "questions": questions}).get("answers") or {}
        return {name: a for name, a in answers.items() if name in questions and a.get("type") == questions[name]["type"]}
    except (httpx.HTTPError, json.JSONDecodeError, AttributeError) as e:
        status = getattr(getattr(e, "response", None), "status_code", None)
        print(f"{model}: {status or repr(e)}")
        if status in (401, 402, 403, 404):
            _blocked_until[model] = time.monotonic() + 300
        return {}

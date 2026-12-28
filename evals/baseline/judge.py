"""Quality of reports from the diagnostic run (parser patched in harness only)."""
import json,os,re,sys
sys.path.insert(0,r"C:\Desktop\finora"); sys.dont_write_bytecode=True
from concurrent.futures import ThreadPoolExecutor
from backend.config import settings
import requests
S=os.path.dirname(os.path.abspath(__file__)); L=lambda p:[json.loads(l) for l in open(os.path.join(S,p),encoding="utf8")]
runs=[r for r in L("agent.jsonl") if r["status"]==200]; calls=L(r"run\llm.jsonl")
num=lambda s:[float(x.replace(",","")) for x in re.findall(r"\d+(?:,\d{3})*(?:\.\d+)?",s)]
def ev(r):
    c=[x for x in calls if r["start"]-1<=x["start"]<=r["start"]+r["secs"]]; rep=r["body"]["data"]["report"]
    src=" ".join(x["prompt"] for x in c if x["agent"] not in("report","portfolio")); pool=num(src)
    N=[n for n in num(rep) if n>=10 and n not in (2024,2025,2026,2027,100)]
    ok=lambda n:any(abs(n-p/k)<=max(.006*n,.006) for p in pool for k in (1,1e3,1e6,1e9,1e12,.01))
    bad=[n for n in N if not ok(n)]
    P=f"""Judge an investment report strictly. SOURCE DATA:\n{src}\n\nREPORT:\n{rep}\n\nUSER QUESTION: {r['query']}\nReturn JSON: {{"claims_checked":int,"claims_supported":int,"answer_relevancy":0-1,"unsupported_examples":[max 3 short strings],"mentions_other_company_data":bool}}. Check up to 20 factual claims."""
    try:
        q=requests.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent",headers={"x-goog-api-key":settings.GEMINI_API_KEY},json={"contents":[{"parts":[{"text":P}]}],"generationConfig":{"temperature":0,"responseMimeType":"application/json","thinkingConfig":{"thinkingLevel":"low"}}},timeout=60); q.raise_for_status(); j=json.loads("".join(p.get("text","") for p in q.json()["candidates"][0]["content"]["parts"]))
    except Exception as e: j={"judge_error":str(e)[:250]}
    return dict(ticker=r["ticker"],secs=r["secs"],rec=r["body"]["data"]["recommendation"],conf=r["body"]["data"]["confidence"],numbers=len(N),numeric_grounded=round(1-len(bad)/max(1,len(N)),3),ungrounded=bad[:6],northvale="northvale" in rep.lower(),llm_calls=len(c),tok_in=sum(x["usage"]["input_tokens"] for x in c if x.get("usage")),tok_out=sum(x["usage"]["output_tokens"] for x in c if x.get("usage")),judge=j)
with ThreadPoolExecutor(6) as ex: out=list(ex.map(ev,runs))
json.dump(out,open(os.path.join(S,"quality.json"),"w"),indent=1)
for o in out: print(json.dumps(o))

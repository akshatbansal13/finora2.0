"""Isolated harness: real app code, but SQLite + in-memory Redis/Qdrant. No project files touched."""
import os,sys,time,json,threading
T0=time.perf_counter()
S=os.path.dirname(os.path.abspath(__file__)); RUN=os.path.join(S,"run"); os.chdir(RUN)
sys.dont_write_bytecode=True
sys.path[:0]=[r"C:\Desktop\finora"]; sys.path.append(os.path.join(S,"pkgs"))
os.environ.update(DATABASE_URL="sqlite:///"+os.path.join(RUN,"base.db").replace("\\","/"),
  REDIS_URL="redis://127.0.0.1:6390/0",QDRANT_URL="http://127.0.0.1:6399",QDRANT_API_KEY="")
from fakeredis import TcpFakeServer
srv=TcpFakeServer(("127.0.0.1",6390),server_type="redis"); threading.Thread(target=srv.serve_forever,daemon=True).start()
import qdrant_client
mem=qdrant_client.QdrantClient(":memory:")
import backend.rag.embeddings as emb
emb.get_qdrant_client=lambda: mem
import backend.main as m
import backend.rag.retrieval as ret; ret.get_qdrant_client=lambda: mem
class NoQ:
    def __init__(s,*a,**k): pass
    def close(s): pass
m.QdrantClient=NoQ
from langchain_core.callbacks import BaseCallbackHandler
class H(BaseCallbackHandler):
    def __init__(s): s.t={}
    def on_llm_start(s,ser,prompts,*,run_id,**k): s.t[run_id]=(time.time(),prompts[0])
    def on_chat_model_start(s,ser,msgs,*,run_id,**k): s.t[run_id]=(time.time(),str(msgs[0][0].content))
    def w(s,run_id,**kw):
        t,p=s.t.pop(run_id); body=p.split("Guidelines:")[-1]
        agent=next((n for n,k in dict(report="final investment report",portfolio="portfolio allocation",financial="company fundamentals",news="news sentiment and events",technical="technical indicators and price action",risk="investment risk for").items() if k in body),"other")
        with open(os.path.join(RUN,"llm.jsonl"),"a",encoding="utf8") as f: f.write(json.dumps(dict(start=t,secs=time.time()-t,agent=agent,prompt=p,**kw))+"\n")
    def on_llm_end(s,r,*,run_id,**k):
        g=r.generations[0][0]; s.w(run_id,ok=True,usage=getattr(g.message,"usage_metadata",None),out=str(g.message.content))
    def on_llm_error(s,e,*,run_id,**k): s.w(run_id,ok=False,err=repr(e)[:500])
import backend.agents.llm_setup as LS
from backend.agents.llm_setup import get_llm
if os.environ.get("PATCH_PARSER"):
    _o=LS.parse_json_response
    def _p(r):
        c=getattr(r,"content",r)
        return _o("".join(x.get("text","") if isinstance(x,dict) else str(x) for x in c) if isinstance(c,list) else c)
    for _n in ("financial","news","technical","risk","portfolio","report"): sys.modules[f"backend.agents.{_n}_agent"].parse_json_response=_p
    print("PARSER PATCHED IN HARNESS")
get_llm().callbacks=[H()]
print(f"IMPORT_SECONDS {time.perf_counter()-T0:.1f}",flush=True)
import uvicorn; uvicorn.run(m.app,host="127.0.0.1",port=8000,log_level="info")

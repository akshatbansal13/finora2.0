import requests,time,json,os,sys
S=os.path.dirname(os.path.abspath(__file__)); t0=sys.argv[1]; q=sys.argv[2] if len(sys.argv)>2 else ""
t=time.time(); r=requests.post("http://127.0.0.1:8000/analysis/report",json=dict(ticker=t0,query=q),timeout=280)
rec=dict(ticker=t0,query=q,start=t,secs=round(time.time()-t,1),status=r.status_code,body=r.json())
open(os.path.join(S,"agent.jsonl"),"a",encoding="utf8").write(json.dumps(rec)+"\n")
b=rec["body"]; print(t0,rec["status"],rec["secs"],"s",b.get("detail") or {k:v for k,v in b["data"].items() if k!="report"},"report chars",len((b.get("data") or {}).get("report","")))

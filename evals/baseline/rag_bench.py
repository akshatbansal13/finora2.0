import requests,time,json,os
S=os.path.dirname(os.path.abspath(__file__)); B="http://127.0.0.1:8000"; out={}
for f,c in (("northvale_10k.pdf","Northvale Energy"),("medisyn_10k.pdf","Medisyn Robotics")):
    t=time.perf_counter(); r=requests.post(B+"/documents/upload",files={"file":open(os.path.join(S,f),"rb")},data={"company":c,"report_type":"10-K"},timeout=90); out["ingest "+c]=[round((time.perf_counter()-t)*1000),r.status_code,r.json().get("data") or r.json()]
qs=json.load(open(os.path.join(S,"ragset.json"))); rows=[]; lat=[]
def ask(q):
    t=time.perf_counter(); r=requests.post(B+"/documents/query",json={"question":q},timeout=60); return (time.perf_counter()-t)*1000,r.json()["data"]
ask("warm up")
for x in qs:
    for _ in range(3): ms,d=ask(x["q"]); lat.append(ms)
    rel=[h["metadata"]["company"]==x["company"] and h["metadata"]["page_number"]==x["page"] for h in d]
    ap=sum(sum(rel[:i+1])/(i+1) for i in range(len(rel)) if rel[i])/max(1,sum(rel))
    norm=[" ".join(h["text"].split()) for h in d]
    rows.append(dict(q=x["q"],precision_ap=ap,precision5=sum(rel)/5,recall=all(any(a in n and h["metadata"]["company"]==x["company"] for n,h in zip(norm,d)) for a in x["answer"]),same_company=sum(h["metadata"]["company"]==x["company"] for h in d)/len(d),top1=rel[0],score=d[0]["score"]))
n=len(rows); m=lambda k:round(sum(r[k] for r in rows)/n,3); lat.sort()
off=ask("What is the best recipe for banana bread?")[1]
out.update(n=n,context_precision_ap=m("precision_ap"),precision_at_5=m("precision5"),context_recall_at_5=m("recall"),context_relevance_same_company=m("same_company"),top1_accuracy=m("top1"),latency_p50=round(lat[len(lat)//2],1),latency_p95=round(lat[int(.95*(len(lat)-1))],1),offtopic=dict(returned=len(off),top_score=off[0]["score"]),misses=[r["q"] for r in rows if not r["recall"]])
docs=requests.get(B+"/documents/").json()["data"]; i=[d for d in docs if d["company"]=="Medisyn Robotics"][-1]["id"]
requests.delete(f"{B}/documents/{i}"); out["chunks_still_returned_after_delete"]=sum(h["metadata"].get("document_id")==i for h in ask("Medisyn Robotics gross margin")[1])
json.dump(dict(summary=out,rows=rows),open(os.path.join(S,"rag.json"),"w"),indent=1); print(json.dumps(out,indent=1))

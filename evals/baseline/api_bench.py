import requests,time,json,os,statistics as st,sys
from concurrent.futures import ThreadPoolExecutor
S=os.path.dirname(os.path.abspath(__file__)); B="http://127.0.0.1:8000"; s=requests.Session(); out={}
def call(m,p,**k):
    t=time.perf_counter()
    try:
        r=s.request(m,B+p,timeout=60,**k); j=r.json() if "json" in r.headers.get("content-type","") else {}
        return (time.perf_counter()-t)*1000,r.status_code,j
    except Exception as e: return (time.perf_counter()-t)*1000,0,{"message":type(e).__name__}
def pct(a,q): a=sorted(a); return round(a[min(len(a)-1,int(round(q*(len(a)-1))))],1)
def bench(name,m,p,n=20,**k):
    c=call(m,p,**k); w=[call(m,p,**k) for _ in range(n)]; al=[c]+w
    out[name]=dict(cold_ms=round(c[0],1),warm_p50=pct([x[0] for x in w],.5),warm_p95=pct([x[0] for x in w],.95),n=n+1,http_errors=sum(x[1]>=400 or x[1]==0 for x in al),soft_errors=sum(x[1]==200 and x[2].get("success") is False for x in al),msg=str(c[2].get("message") or c[2].get("detail"))[:140])
    print(name,out[name],flush=True); return c[2]
_,_,p=call("POST","/portfolio/",json=dict(name="Baseline",initial_balance=100000)); pid=p["data"]["id"]
for t,q in (("AAPL",20),("MSFT",15),("JNJ",25)):
    x=call("POST","/trading/buy",json=dict(portfolio_id=pid,ticker=t,quantity=q)); out["buy "+t]=dict(ms=round(x[0]),status=x[1]); print(t,x[0],x[1],x[2].get("detail"),flush=True)
bench("GET /","GET","/")
bench("portfolio list","GET","/portfolio/"); bench("performance (3 holdings)","GET",f"/portfolio/{pid}/performance"); bench("holdings","GET",f"/portfolio/{pid}/holdings"); bench("trade history","GET",f"/trading/history/{pid}")
bench("optimize max_sharpe","GET",f"/portfolio/{pid}/optimize?strategy=max_sharpe",n=8)
for z in ("min_volatility","efficient_return","efficient_risk","equal_weight","bogus"): bench("optimize "+z,"GET",f"/portfolio/{pid}/optimize?strategy={z}",n=2)
for e in ("price","profile","history","financials","statistics","news"): d=bench("market NVDA "+e,"GET",f"/market/NVDA/{e}"); 
out["news_sample"]=(d.get("data") or [])[:2]
bench("market NVDA full","GET","/market/NVDA",n=8); bench("news hub","GET","/market/news-hub",n=8)
hub=call("GET","/market/news-hub")[2].get("data") or {}; out["hub"]=dict(summary=str(hub.get("summary"))[:300],sentiment=hub.get("sentiment"),news=len(hub.get("news",[])),gainers=hub.get("gainers"))
bench("invalid ticker price","GET","/market/ZZZZNOPE/price",n=1); bench("documents list","GET","/documents/"); bench("recent reports","GET","/analysis/reports/recent")
edge={}
for n,a in dict(sell_too_many=("POST","/trading/sell",dict(json=dict(portfolio_id=pid,ticker="AAPL",quantity=9999))),negative_qty=("POST","/trading/buy",dict(json=dict(portfolio_id=pid,ticker="AAPL",quantity=-1))),bad_ticker_buy=("POST","/trading/buy",dict(json=dict(portfolio_id=pid,ticker="ZZZZNOPE",quantity=1))),missing_portfolio=("GET","/portfolio/99999",{}),history_missing_portfolio=("GET","/trading/history/99999",{})).items():
    x=call(a[0],a[1],**a[2]); edge[n]=[x[1],str(x[2].get("detail") or x[2].get("message"))[:160]]
# double-spend race: 8 concurrent buys, each affordable alone but not together
_,_,p2=call("POST","/portfolio/",json=dict(name="Race",initial_balance=1000)); r=p2["data"]["id"]
with ThreadPoolExecutor(8) as ex: rs=list(ex.map(lambda _:requests.post(B+"/trading/buy",json=dict(portfolio_id=r,ticker="AAPL",quantity=2),timeout=60).status_code,range(8)))
h=call("GET",f"/trading/history/{r}")[2]["data"]; f=call("GET",f"/portfolio/{r}")[2]["data"]
edge["race"]=dict(statuses=rs,transactions=len(h),spent=round(sum(x["total_amount"] for x in h),2),cash_left=round(f["current_balance"],2),initial=1000)
out["edge"]=edge; print(json.dumps(edge,indent=1)); json.dump(out,open(os.path.join(S,"api.json"),"w"),indent=1)

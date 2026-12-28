"""Two synthetic filings with known facts -> labelled RAG test set."""
import fitz,json,os,sys
S=os.path.dirname(os.path.abspath(__file__))
def secs(co,f):
  return [("Business Overview",f"{co} designs and sells {f['prod']}. The company was founded in {f['founded']} and is headquartered in {f['hq']}. It operates {f['plants']} manufacturing plants and employed {f['emp']} people at fiscal year end. Its products are sold through direct sales, distributors and an online channel."),
  ("Revenue",f"Total net revenue for fiscal 2025 was ${f['rev']} million, compared with ${f['rev0']} million in fiscal 2024. The {f['seg1']} segment contributed ${f['s1']} million and the {f['seg2']} segment contributed ${f['s2']} million. Growth was driven mainly by {f['driver']}."),
  ("Gross Margin and Operating Income",f"Gross margin was {f['gm']}% of revenue in fiscal 2025. Operating income was ${f['oi']} million. Management attributed the margin change to {f['mreason']}."),
  ("Liquidity and Capital Resources",f"Cash and cash equivalents were ${f['cash']} million at year end. Long-term debt totalled ${f['debt']} million, and the revolving credit facility matures in {f['mat']}. Free cash flow was ${f['fcf']} million."),
  ("Risk Factors",f"The largest customer accounted for {f['cust']}% of revenue, and losing it would harm results. The company depends on a single supplier in {f['sup']} for {f['part']}. A pending lawsuit concerning {f['law']} could result in material damages."),
  ("Research and Development",f"Research and development expense was ${f['rd']} million in fiscal 2025. The main programme, code-named {f['code']}, is expected to launch in {f['launch']}."),
  ("Dividends and Share Repurchases",f"The board declared annual dividends of ${f['div']} per share. The company repurchased ${f['bb']} million of common stock during the year."),
  ("Outlook",f"For fiscal 2026 management expects revenue growth of {f['guid']} and capital expenditures of about ${f['capex']} million.")]
A=dict(prod="industrial battery systems and power inverters",founded=1998,hq="Tulsa, Oklahoma",plants=6,emp="8,420",rev="2,314.6",rev0="2,051.3",seg1="Energy Storage",s1="1,502.4",seg2="Power Conversion",s2="812.2",driver="utility-scale storage orders",gm="31.7",oi="287.9",mreason="lower lithium carbonate prices",cash="418.3",debt="655.0",mat="2029",fcf="196.4",cust="17",sup="Chile",part="battery-grade lithium",law="a thermal event at a Nevada site",rd="142.8",code="Project Heron",launch="the second half of 2026",div="1.24",bb="90.0",guid="9% to 12%",capex="210")
B=dict(prod="surgical robots and disposable instruments",founded=2007,hq="Rochester, Minnesota",plants=3,emp="3,150",rev="984.2",rev0="1,012.7",seg1="Systems",s1="391.5",seg2="Instruments and Services",s2="592.7",driver="instrument volumes, which partly offset weaker system placements",gm="64.2",oi="121.6",mreason="a richer mix of disposable instruments",cash="733.9",debt="250.0",mat="2027",fcf="158.1",cust="8",sup="Germany",part="precision optics",law="alleged patent infringement in Delaware",rd="176.3",code="Project Lark",launch="early 2027",div="0.40",bb="45.5",guid="2% to 4%",capex="65")
FILL="This section should be read together with the consolidated financial statements and accompanying notes. Forward-looking statements involve risks and uncertainties, and actual results may differ materially from those anticipated. The company assumes no obligation to update these statements except as required by law. "
for co,f,fn in (("Northvale Energy",A,"northvale_10k.pdf"),("Medisyn Robotics",B,"medisyn_10k.pdf")):
  d=fitz.open()
  for t,b in secs(co,f):
    p=d.new_page(); p.insert_textbox(fitz.Rect(60,60,540,780),f"{co} - Form 10-K (synthetic test filing)\n\n{t}\n\n{b}\n\n"+FILL*3+"\n\n"+FILL*3,fontsize=11)
  d.save(os.path.join(S,fn))
N,M="Northvale Energy","Medisyn Robotics"
q=[(f"What was {N}'s total net revenue in fiscal 2025?",N,2,["2,314.6"]),(f"What was {M}'s total net revenue in fiscal 2025?",M,2,["984.2"]),
(f"What gross margin did {N} report?",N,3,["31.7"]),(f"Why did {M}'s margin change?",M,3,["disposable instruments"]),
(f"How much long-term debt does {M} have?",M,4,["250.0"]),(f"When does {N}'s revolving credit facility mature?",N,4,["2029"]),
(f"How dependent is {N} on its largest customer?",N,5,["17%"]),(f"Which country is {M}'s single supplier in?",M,5,["Germany"]),
(f"What is Project Heron and when will it launch?",N,6,["second half of 2026"]),(f"What did {M} spend on research and development?",M,6,["176.3"]),
(f"What dividend per share did {N} pay?",N,7,["1.24"]),(f"How much stock did {M} buy back?",M,7,["45.5"]),
(f"What revenue growth does {N} expect next year?",N,8,["9% to 12%"]),(f"Where is {M} headquartered?",M,1,["Rochester"]),
(f"How many people does {N} employ?",N,1,["8,420"]),(f"What litigation does {N} face?",N,5,["thermal event"])]
json.dump([dict(q=a,company=b,page=c,answer=d) for a,b,c,d in q],open(os.path.join(S,"ragset.json"),"w"),indent=1); print(len(q),"questions")

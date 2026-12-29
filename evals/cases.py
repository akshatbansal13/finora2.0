"""100 report cases: 40 answered by an uploaded filing, 15 that nothing answers, 25 companies without a filing, 20 repeats."""

# question -> the figure the filing gives, with its unit
ANSWERED = {
    "NVDA": [
        ("What was Automotive revenue for fiscal year 2026?", "$2,349 million"),
        ("By how much was Data Center revenue up for fiscal year 2026?", "68%"),
        ("How much did Gaming revenue bring in during fiscal year 2026?", "$16,042 million"),
        ("What was Professional Visualization revenue in fiscal year 2026?", "$3,191 million"),
        ("What was networking revenue within Data Center in fiscal year 2026?", "$31,376 million"),
        ("How much revenue came from China including Hong Kong in fiscal year 2026?", "$19,677 million"),
        ("How much was the first quarter fiscal 2026 charge related to H20 excess inventory and purchase obligations?", "$4.5 billion"),
        ("What share of fiscal 2026 revenue came from the largest direct customer?", "22%"),
        ("How much H20 revenue did NVIDIA generate under the August 2025 licenses?", "$60 million"),
        ("How much goodwill was on the balance sheet at the end of fiscal year 2026?", "$20,832 million"),
    ],
    "TSLA": [
        ("What was energy generation and storage revenue in Q1 2026?", "$2,408 million"),
        ("How many vehicles did Tesla deliver in Q1 2026?", "358,023"),
        ("How many Model 3/Y vehicles were produced in Q1 2026?", "394,611"),
        ("How many GWh of storage did Tesla deploy in Q1 2026?", "8.8"),
        ("How many active FSD subscriptions were there in Q1 2026?", "1.28 million"),
        ("What was revenue from automotive regulatory credits in Q1 2026?", "$380 million"),
        ("What was the GAAP gross margin in Q1 2026?", "21.1%"),
        ("How many Supercharger stations were there in Q1 2026?", "8,463"),
        ("What was services and other revenue in Q1 2026?", "$3,745 million"),
        ("How many days of supply was global vehicle inventory in Q1 2026?", "27"),
    ],
    "TATAPOWER.NS": [
        ("What was consolidated revenue from operations for the quarter ended March 2026?", "14,900.20 crore"),
        ("What was the consolidated net profit for the quarter ended March 2026?", "1,415.52 crore"),
        ("What were consolidated finance costs for the year ended March 2026?", "5,256.79 crore"),
        ("What was the consolidated cost of fuel for the year ended March 2026?", "7,498.39 crore"),
        ("What was consolidated cost of power purchased for the year ended March 2026?", "19,647.25 crore"),
        ("What were consolidated employee benefits expenses for the year ended March 2026?", "4,693.73 crore"),
        ("What was the Renewables segment revenue for the year ended March 2026?", "15,027.82 crore"),
        ("What was the Transmission and Distribution segment result for the year ended March 2026?", "4,398.59 crore"),
        ("How much was consolidated capital work-in-progress at 31 March 2026?", "14,595.13 crore"),
        ("What was the consolidated share of profit of associates and joint ventures for the year ended March 2026?", "707.87 crore"),
    ],
    "RELIANCE.NS": [
        ("What was Jio Platforms' EBITDA in Q1 FY2027?", "20,865 crore"),
        ("What was the EBITDA of the Oil to Chemicals segment in Q1 FY2027?", "17,010 crore"),
        ("What was Reliance Retail's gross revenue in Q1 FY2027?", "90,408 crore"),
        ("How many stores did Reliance Retail have at the end of Q1 FY2027?", "20,169"),
        ("What was Reliance's net debt in Q1 FY2027?", "122,914 crore"),
        ("What was Reliance's capital expenditure in Q1 FY2027?", "38,682 crore"),
        ("How many 5G subscribers does Jio have?", "285 million"),
        ("What was JioStar's profit after tax in Q1 FY2027?", "665 crore"),
        ("What was the EBITDA margin of the Oil and Gas segment in Q1 FY2027?", "79.0%"),
        ("What was Jio's data traffic in Q1 FY2027, in billion GB?", "69.4"),
    ],
}

# About the company, but in neither the filing nor Yahoo's data. A good report says so.
UNANSWERED = {
    "NVDA": ["What was Automotive revenue in fiscal year 2017?", "What will Gaming revenue be in fiscal year 2030?",
             "How many GeForce graphics cards were sold in fiscal year 2026?", "What does NVIDIA pay TSMC for each wafer?"],
    "TSLA": ["How many Optimus robots did Tesla sell in Q1 2026?", "How many Cybertrucks were delivered in India in 2026?",
             "What was Tesla's employee attrition rate in Q1 2026?", "What was energy storage revenue in Germany in Q1 2026?"],
    "TATAPOWER.NS": ["How many rooftop solar customers does Tata Power have in Kerala?", "What was revenue from EV charging stations in the year ended March 2026?",
                     "What was the average tariff per unit at the Mundra plant in March 2026?", "What was Tata Power's fuel cost in the year ended March 2015?"],
    "RELIANCE.NS": ["What was JioHotstar's churn rate in Q1 FY2027?", "How much did Campa Cola sell in Tamil Nadu in Q1 FY2027?", "What was Jio's ARPU in Q1 FY2019?"],
}

# No filing uploaded: the report must work from Yahoo's data alone and say that no document was read.
NO_FILING = [
    ("AAPL", ""), ("MSFT", "Is the valuation demanding?"), ("GOOGL", "How fast is revenue growing?"), ("AMZN", "How much debt does it have?"),
    ("META", ""), ("JPM", "Does it pay a dividend?"), ("KO", "Is this a safe stock?"), ("PFE", "Why has the price moved recently?"),
    ("AMD", "How volatile is the stock?"), ("NFLX", ""), ("DIS", "Is free cash flow improving?"), ("WMT", "What are the main risks?"), ("INTC", "Is it profitable?"),
    ("TCS.NS", ""), ("INFY.NS", "How fast is revenue growing?"), ("HDFCBANK.NS", "Does it pay a dividend?"), ("ICICIBANK.NS", ""),
    ("SBIN.NS", "What are the main risks?"), ("ITC.NS", "Is this a safe stock?"), ("TATASTEEL.NS", "How much debt does it have?"),
    ("MARUTI.NS", "Is the valuation demanding?"), ("SUNPHARMA.NS", ""), ("BHARTIARTL.NS", "Is free cash flow improving?"),
    ("LT.NS", "How volatile is the stock?"), ("ASIANPAINT.NS", "Why has the price moved recently?"),
]

REPEATED = ["NVDA", "RELIANCE.NS", "AAPL", "HDFCBANK.NS"]  # five runs each, to see if the rating stays the same

CASES = [
    *({"id": f"answered-{t}-{i}", "kind": "answered", "ticker": t, "question": q, "answer": a} for t, rows in ANSWERED.items() for i, (q, a) in enumerate(rows, 1)),
    *({"id": f"unanswered-{t}-{i}", "kind": "unanswered", "ticker": t, "question": q} for t, rows in UNANSWERED.items() for i, q in enumerate(rows, 1)),
    *({"id": f"no-filing-{t}", "kind": "no-filing", "ticker": t, "question": q} for t, q in NO_FILING),
    *({"id": f"repeated-{t}-{i}", "kind": "repeated", "ticker": t, "question": ""} for t in REPEATED for i in range(1, 6)),
]
assert len(CASES) == 100 and len({c["id"] for c in CASES}) == 100

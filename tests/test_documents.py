import fitz
import pytest

from backend.database import SessionLocal
from backend.rag.ingestion import split_text
from backend.rag.retrieval import computed_changes, documents_for, search_documents
from backend.rag.tables import find_tables, period_order, to_number
from backend.services.sec import html_to_pdf

ROWS = [("Net sales:", None), ("Products", ["$ 307,003", "$ 294,866"]), ("Services", ["109,158", "96,169"]), ("Total net sales", ["416,161", "391,035"]), ("Other income/(expense), net", ["(321 )", "269"]), ("Goodwill impairment", ["-", "12"])]


def filing(company="Apple"):
    """A statement in the style of a real filing: no borders, long dates as headers, currency signs set apart."""
    pdf = fitz.open()
    page = pdf.new_page()
    page.insert_text((50, 60), "Item 8. Financial Statements")
    page.insert_text((50, 90), "CONSOLIDATED STATEMENTS OF OPERATIONS")
    page.insert_text((50, 105), "(In millions, except number of shares)")
    page.insert_text((300, 125), "September 27, 2025"); page.insert_text((430, 125), "September 28, 2024")
    for i, (label, values) in enumerate(ROWS):
        page.insert_text((50, 145 + 15 * i), label)
        for x, value in zip((330, 460), values or []):
            page.insert_text((x, 145 + 15 * i), value)
    page.insert_text((50, 260), f"{company} depends on outsourced manufacturing partners located mainly in Asia, which is a supply risk.")
    return pdf.tobytes()


def upload(client, content, company="Apple Inc.", name="report.pdf", **extra):
    return client.post("/documents/upload", files={"file": (name, content)}, data={"company": company, "report_type": "10-K", **extra})


def test_reads_a_borderless_table():
    table, = find_tables(fitz.open(stream=filing())[0])
    assert table.columns == ["2025", "2024"]
    assert "OPERATIONS" in table.title and "millions" in table.units
    assert dict(table.rows)["Net sales: Products"] == ["$307,003", "$294,866"]
    assert dict(table.rows)["Total net sales"] == ["416,161", "391,035"]
    assert len(table.rows) == 5


def page_of(*lines):
    """A page from (y, [(x, text), ...]) lines, in the small print results are published in."""
    page = fitz.open().new_page()
    for y, words in lines:
        for x, text in words:
            page.insert_text((x, y), text, fontsize=7)
    return page


def test_quarter_and_year_columns_are_kept_apart():
    xs = (300, 350, 400, 450, 500)
    table, = find_tables(page_of(
        (90, [(50, "STATEMENT OF CONSOLIDATED RESULTS")]),
        (100, [(347, "Quarter ended"), (472, "Year ended")]),
        (110, [(50, "Particulars"), *zip(xs, ("31-Mar-26", "31-Dec-25", "31-Mar-25", "31-Mar-26", "31-Mar-25"))]),
        (120, zip(xs, ["(Audited)"] * 5)),
        (130, [(50, "2. Expenses")]),
        (140, [(50, "Finance Costs (Refer Note 2)"), *zip(xs, ("1,295.26", "1,363.66", "1,213.21", "5,256.79", "4,702.44"))]),
        (150, [(50, "Impairment of Goodwill"), *zip(xs[2:], ("(106.00)", "-", "(106.00)"))]),
        (160, [(50, "Deferred Tax"), *zip(xs, ("(192.60)", "153.231", "(0.25)", "53.73", "482.64"))]),
    ))
    assert table.columns == ["Quarter to Mar 2026", "Quarter to Dec 2025", "Quarter to Mar 2025", "Year to Mar 2026", "Year to Mar 2025"]
    assert table.title == "STATEMENT OF CONSOLIDATED RESULTS"
    assert table.rows == [  # a gap stays a gap, and the misread row is left out
        ("Expenses: Finance Costs (Refer Note 2)", ["1,295.26", "1,363.66", "1,213.21", "5,256.79", "4,702.44"]),
        ("Expenses: Impairment of Goodwill", ["", "", "(106.00)", "-", "(106.00)"]),
    ]


def test_stacked_and_joined_quarter_headings():
    xs = (250, 310, 370, 430, 490)
    stacked, = find_tables(page_of(
        (100, [(50, "Sr. Particulars"), *zip(xs, ("1Q", "4Q", "1Q", "% chg.", "FY26"))]),
        (112, [(50, "No."), *zip(xs, ("FY27", "FY26", "FY26", "Y-o-Y"))]),
        (124, [(50, "1"), (60, "Gross Revenue"), *zip(xs, ("90,408", "98,232", "84,171", "7.4", "370,026"))]),
    ))
    assert stacked.columns == ["Q1 FY2027", "Q4 FY2026", "Q1 FY2026", "YoY change", "2026"]
    assert stacked.rows == [("Gross Revenue", ["90,408", "98,232", "84,171", "7.4", "370,026"])]
    joined, = find_tables(page_of(
        (100, [(50, "($ in millions)"), *zip(xs, ("Q1-2025", "Q4-2025", "Q1-2026", "YoY"))]),
        (112, [(50, "Free cash flow"), *zip(xs, ("664", "1,420", "1,444", "117%"))]),
    ))
    assert joined.columns == ["Q1 2025", "Q4 2025", "Q1 2026", "YoY change"] and "millions" in joined.units


def test_columns_that_cannot_be_told_apart_are_not_read():
    assert find_tables(page_of((100, [(300, "2025"), (380, "2025")]), (112, [(50, "Revenue"), (300, "10"), (380, "20")]))) == []


def test_only_like_periods_are_compared():
    assert period_order("Q1 2025") < period_order("Q4 2025") < period_order("Q1 2026")
    kinds = [period_order(p)[0] for p in ("Q1 2026", "Q1 FY2026", "2026", "Quarter to Mar 2026", "Year to Mar 2026")]
    assert len(set(kinds)) == 5 and period_order("YoY change") is None


@pytest.mark.parametrize("text,value", [("$1,204.5", 1204.5), ("(321)", -321), ("-5", -5), ("12.5%", 12.5), ("—", None)])
def test_to_number(text, value):
    assert to_number(text) == value


def test_split_text_keeps_everything():
    text = " ".join(f"Sentence number {i} says something useful." for i in range(100)) + "\n\n" + "x" * 2500
    chunks = split_text(text)
    assert all(len(c) < 1200 for c in chunks)
    assert all(any(f"number {i} " in c for c in chunks) for i in range(100))
    assert sum(c.count("x") for c in chunks) >= 2500


def test_search_stays_with_the_company_and_delete_removes_everything(client):
    first = upload(client, filing()).json()["data"]
    upload(client, filing("Northvale"), company="Northvale Energy")
    found = client.post("/documents/query", json={"question": "What were Apple total net sales in 2025?"}).json()["data"]
    assert found and all(f["metadata"]["document_id"] == first["id"] for f in found)
    assert "416,161" in found[0]["text"] and found[0]["metadata"]["page_number"] == 1

    facts = client.get(f"/documents/{first['id']}/facts").json()["data"]
    assert {"label": "Total net sales", "period": "2025", "value": 416161.0}.items() <= next(f for f in facts if f["label"] == "Total net sales").items()
    assert client.get(f"/documents/{first['id']}/file").content.startswith(b"%PDF")

    assert client.delete(f"/documents/{first['id']}").status_code == 200
    left = client.post("/documents/query", json={"question": "What were total net sales in 2025?"}).json()["data"]
    assert left and all(f["metadata"]["document_id"] != first["id"] for f in left)
    for d in client.get("/documents/").json()["data"]:
        client.delete(f"/documents/{d['id']}")


def test_bad_uploads_leave_nothing_behind(client, tmp_path):
    blank = fitz.open(); blank.new_page()
    for content, message in ((b"not a pdf", "Only PDF"), (b"%PDF-1.4 broken", "damaged"), (blank.tobytes(), "no readable text")):
        response = upload(client, content)
        assert response.status_code == 400 and message in response.json()["detail"], response.text
    assert client.get("/documents/").json()["data"] == []
    assert not list((tmp_path / "reports").glob("*"))


def test_upload_name_cannot_escape_the_folder(client, tmp_path):
    result = upload(client, filing(), name="..\\..\\evil.pdf").json()["data"]
    assert result["filename"] == "evil.pdf"
    assert len(list((tmp_path / "reports").glob("*.pdf"))) == 1
    client.delete(f"/documents/{result['id']}")


def test_sec_html_becomes_a_readable_table():
    cells = lambda *c: "<tr>" + "".join(f"<td>{x}</td>" for x in c) + "</tr>"
    html = "<div>Consolidated Balance Sheets</div><div>(In millions)</div><table>" + cells("", "2025", "", "2024") + cells("Total assets", "$", "359,241", "$", "364,980") + cells("Net loss", "(12", ")", "(9", ")") + "</table>"
    table, = find_tables(fitz.open(stream=html_to_pdf(html))[0])
    assert table.rows == [("Total assets", ["$359,241", "$364,980"]), ("Net loss", ["(12)", "(9)"])]


def test_a_filing_is_found_by_its_ticker_or_exact_name(client):
    ids = [upload(client, filing(), company=company, **extra).json()["data"]["id"] for company, extra in (
        ("nvdia", {"ticker": "NVDA"}), ("Infosys Limited", {"ticker": "INFY.NS"}), ("nvdia", {}))]
    with SessionLocal() as db:
        found = lambda ticker, name: [i for i in documents_for(db, ticker, name) if i in ids]
        assert found("NVDA", "NVIDIA Corporation") == ids[:1]  # a misspelt name without a ticker is not guessed at
        assert found("INFY", "Infosys Limited") == ids[1:2]  # another listing of the same company
        assert found("AAPL", "Apple Inc.") == []
    for i in ids:
        client.delete(f"/documents/{i}")


def test_a_second_table_is_not_read_under_the_first_ones_years():
    header = [(90, [(50, "NET SALES")]), (100, [(300, "2025"), (380, "2024")])]
    table, = find_tables(page_of(*header, (112, [(50, "Total net sales"), (300, "416,161"), (380, "391,035")]),
        (130, [(50, "Segment results for 2025")]), (142, [(300, "Americas"), (380, "Europe")]), (154, [(50, "Segment net sales"), (300, "178,353"), (380, "111,032")])))
    assert table.rows == [("Total net sales", ["416,161", "391,035"])]
    table, = find_tables(page_of(*header, (110, [(300, "(Audited}"), (380, "(Audited}")]), (122, [(50, "Total net sales"), (300, "416,161"), (380, "391,035")])))
    assert len(table.rows) == 1  # a misread note under the header does not end the table


def test_long_runs_are_never_cut_inside_a_number():
    items = [f"Item{i} {400000 + i:,}" for i in range(200)]
    chunks = split_text(" ".join(items))
    assert all(any(item.split()[1] in chunk.split() for chunk in chunks) for item in items)


def test_sec_text_keeps_every_word():
    words = [f"word{i}" for i in range(500)]
    pdf = fitz.open(stream=html_to_pdf(f"<p>{' '.join(words)}</p>"))
    assert set(words) <= set(" ".join(page.get_text() for page in pdf).split())


def test_companies_with_similar_short_names_are_kept_apart(client):
    document = upload(client, filing(), company="Compass Group PLC", ticker="CPG.L").json()["data"]["id"]
    with SessionLocal() as db:
        assert document not in documents_for(db, "COMP", "Compass, Inc.")
        assert document in documents_for(db, "CMPGY", "Compass Group PLC")
    client.delete(f"/documents/{document}")


def test_a_label_used_twice_in_a_table_gives_no_computed_change(client):
    pdf = fitz.open(stream=filing()); page = pdf[0]
    for y, label, a, b in ((235, "Energy", "2,408", "2,730"), (247, "Energy", "1,456", "1,945")):
        for x, text in ((50, label), (330, a), (460, b)):
            page.insert_text((x, y), text)
    document = upload(client, pdf.tobytes()).json()["data"]["id"]
    with SessionLocal() as db:
        passages = search_documents(db, "How did energy and services change?", [document])
        lines = computed_changes(db, "How did energy and services change?", passages)
    assert any("Services" in line for line in lines) and not any("Energy" in line for line in lines)
    client.delete(f"/documents/{document}")

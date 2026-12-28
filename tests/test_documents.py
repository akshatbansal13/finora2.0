import fitz
import pytest

from backend.rag.ingestion import split_text
from backend.rag.tables import find_tables, to_number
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

import io, zipfile
import pytest
from app import employee_import as ei


def make_xlsx(rows, extra=None):
    ss = []
    def idx(v):
        ss.append(v); return len(ss) - 1
    body = ""
    for r, row in enumerate(rows, 1):
        cells = "".join(f'<c r="{chr(65+c)}{r}" t="s"><v>{idx(v)}</v></c>' for c, v in enumerate(row))
        body += f"<row r=\"{r}\">{cells}</row>"
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/worksheets/sheet1.xml", f'<worksheet xmlns="{ns}"><sheetData>{body}</sheetData></worksheet>')
        z.writestr("xl/sharedStrings.xml", f'<sst xmlns="{ns}">' + "".join(f"<si><t>{s}</t></si>" for s in ss) + "</sst>")
        if extra: z.writestr(*extra)
    return buf.getvalue()


def test_xlsx_roundtrip_to_parse():
    raw = make_xlsx([["email", "name", "role"], ["a@example.com", "Ali", "employee"], ["=cmd@example.com", "Sara", "manager"]])
    res = ei.parse(ei.xlsx_to_csv(raw))
    assert [r["email"] for r in res["rows"] if r["error"] is None] == ["a@example.com", "cmd@example.com"]


def test_invalid_and_bomb():
    with pytest.raises(ei.ImportError_):
        ei.xlsx_to_csv(b"not a zip")
    with pytest.raises(ei.ImportError_):
        ei.xlsx_to_csv(make_xlsx([["email"]], ("xl/big.bin", b"0" * 6_000_000)))

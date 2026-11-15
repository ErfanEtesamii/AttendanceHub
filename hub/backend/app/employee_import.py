"""Pure CSV parsing/validation for bulk employee invitations (R6). stdlib only; no DB, no I/O.

Accepted columns (case-insensitive, English or Persian): email/ایمیل, name/نام, role/نقش.
Delimiter is auto-detected (, ; tab). Rows never raise: each row gets an `error` code or None.
"""

import csv
import io
import re

MAX_ROWS = 500
MAX_BYTES = 256_000
ROLES = ("admin", "manager", "hr", "employee")
HEADERS = {
    "email": "email", "ایمیل": "email", "پست الکترونیک": "email",
    "name": "name", "نام": "name", "نام و نام خانوادگی": "name",
    "role": "role", "نقش": "role",
}
ROLE_ALIASES = {"مدیر": "admin", "ادمین": "admin", "سرپرست": "manager", "منابع انسانی": "hr", "کارمند": "employee", "": "employee"}
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$")
_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


class ImportError_(ValueError):
    """File-level problem (not per-row)."""


def _clean(v: str | None) -> str:
    v = (v or "").strip().translate(_DIGITS)
    # spreadsheet formula injection: neutralise leading = + - @ (a name never needs them)
    return v.lstrip("=+-@").strip() if v[:1] in "=+-@" else v


XLSX_MAX_BYTES = 1_000_000
XLSX_MAX_UNCOMPRESSED = 5_000_000
_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def _col_index(ref: str) -> int:
    n = 0
    for ch in ref:
        if not ch.isalpha():
            break
        n = n * 26 + (ord(ch.upper()) - 64)
    return n - 1


def xlsx_to_csv(raw: bytes) -> str:
    """Minimal, defensive .xlsx reader (first sheet, values only; formulas are never evaluated). stdlib only."""
    import zipfile
    from xml.etree import ElementTree as ET
    if len(raw) > XLSX_MAX_BYTES:
        raise ImportError_("file_too_large")
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        raise ImportError_("invalid_xlsx")
    infos = {i.filename: i for i in zf.infolist()}
    if sum(i.file_size for i in infos.values()) > XLSX_MAX_UNCOMPRESSED or len(infos) > 200:
        raise ImportError_("file_too_large")  # zip-bomb guard
    def read(name: str) -> bytes | None:
        info = infos.get(name)
        return zf.read(info) if info else None
    sheet_name = next((n for n in sorted(infos) if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")), None)
    sheet = read("xl/worksheets/sheet1.xml") or (read(sheet_name) if sheet_name else None)
    if sheet is None:
        raise ImportError_("invalid_xlsx")
    shared: list[str] = []
    sst = read("xl/sharedStrings.xml")
    try:
        if sst:
            for si in ET.fromstring(sst).findall("m:si", _NS):
                shared.append("".join(t.text or "" for t in si.iter("{%s}t" % _NS["m"])))
        rows: list[list[str]] = []
        for row in ET.fromstring(sheet).iter("{%s}row" % _NS["m"]):
            if len(rows) > MAX_ROWS + 1:
                break
            cells: dict[int, str] = {}
            for c in row.findall("m:c", _NS):
                t = c.get("t")
                v = c.find("m:v", _NS)
                if t == "s" and v is not None and (v.text or "").isdigit() and int(v.text) < len(shared):
                    val = shared[int(v.text)]
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter("{%s}t" % _NS["m"]))
                else:
                    val = (v.text or "") if v is not None else ""
                cells[_col_index(c.get("r", "A1"))] = val
            if cells:
                rows.append([cells.get(i, "") for i in range(max(cells) + 1)])
    except ET.ParseError:
        raise ImportError_("invalid_xlsx")
    out = io.StringIO()
    csv.writer(out).writerows(rows)
    return out.getvalue()


def parse(text: str, *, allowed_roles: tuple[str, ...] = ROLES, existing_emails: set[str] | None = None) -> dict:
    if len(text.encode("utf-8")) > MAX_BYTES:
        raise ImportError_("file_too_large")
    text = text.lstrip("﻿")
    if not text.strip():
        raise ImportError_("empty_file")
    sample = text[:2048]
    try:
        delim = csv.Sniffer().sniff(sample, delimiters=",;\t").delimiter
    except csv.Error:
        delim = ","
    reader = csv.reader(io.StringIO(text), delimiter=delim)
    rows = [r for r in reader if any(c.strip() for c in r)]
    if not rows:
        raise ImportError_("empty_file")
    head = [HEADERS.get(c.strip().lower()) for c in rows[0]]
    if "email" not in head:
        raise ImportError_("missing_email_column")
    body = rows[1:]
    if len(body) > MAX_ROWS:
        raise ImportError_("too_many_rows")
    existing = {e.lower() for e in (existing_emails or set())}
    seen: set[str] = set()
    out = []
    for i, raw in enumerate(body, start=2):
        cells = {head[j]: raw[j] for j in range(min(len(head), len(raw))) if head[j]}
        email = _clean(cells.get("email")).lower()
        name = _clean(cells.get("name"))[:120]
        role_raw = _clean(cells.get("role")).lower()
        role = ROLE_ALIASES.get(role_raw, role_raw)
        error = None
        if not EMAIL_RE.match(email) or len(email) > 320:
            error = "invalid_email"
        elif role not in ROLES:
            error = "invalid_role"
        elif role not in allowed_roles:
            error = "role_not_allowed"
        elif email in seen:
            error = "duplicate_in_file"
        elif email in existing:
            error = "already_member_or_invited"
        seen.add(email)
        out.append({"line": i, "email": email, "name": name, "role": role, "error": error})
    valid = sum(1 for r in out if r["error"] is None)
    return {"rows": out, "summary": {"total": len(out), "valid": valid, "invalid": len(out) - valid}}

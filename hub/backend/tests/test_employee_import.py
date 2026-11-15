import pytest

from app.employee_import import ImportError_, MAX_ROWS, parse


def test_basic_and_persian_headers_and_digits():
    r = parse("﻿ایمیل;نام;نقش\nali@acme.ir;علی;کارمند\nsara@acme.ir;سارا;سرپرست\n")
    assert [x["role"] for x in r["rows"]] == ["employee", "manager"]
    assert r["summary"] == {"total": 2, "valid": 2, "invalid": 0}


def test_row_errors():
    csv_text = "email,name,role\nbad,A,employee\na@x.io,B,owner\nc@x.io,C,admin\nc@x.io,D,employee\ne@x.io,E,employee\n"
    r = parse(csv_text, allowed_roles=("manager", "hr", "employee"), existing_emails={"E@x.io"})
    assert [x["error"] for x in r["rows"]] == ["invalid_email", "invalid_role", "role_not_allowed", "duplicate_in_file", "already_member_or_invited"]


def test_missing_role_defaults_employee_and_formula_guard():
    r = parse("email,name\nz@x.io,=cmd|' /C calc'!A0\n")
    assert r["rows"][0]["role"] == "employee" and not r["rows"][0]["name"].startswith("=")


def test_file_level_errors():
    for bad, code in [("", "empty_file"), ("name\nx\n", "missing_email_column"), ("email\n" + "a@b.co\n" * (MAX_ROWS + 1), "too_many_rows")]:
        with pytest.raises(ImportError_, match=code):
            parse(bad)
    with pytest.raises(ImportError_, match="file_too_large"):
        parse("email\n" + "x" * 300_000)

"""Run from cron (e.g. every 15 min):  python scripts/reconcile_engine.py
Exit code 1 if any company failed. Output contains slugs and step names only (no secrets, no personal data)."""

import sys

from app.config import get_settings
from app.database import SessionLocal
from app.engine_reconcile import reconcile_all

if __name__ == "__main__":
    with SessionLocal() as session:
        results = reconcile_all(session, get_settings())
    for r in results:
        print(f"{'OK  ' if r.ok else 'FAIL'} {r.slug} {' '.join(r.steps)} {r.error or ''}".rstrip())
    sys.exit(0 if all(r.ok for r in results) else 1)

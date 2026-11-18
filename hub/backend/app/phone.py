"""Iranian mobile number normalization. Canonical form: +989XXXXXXXXX. Local display form: 09XXXXXXXXX."""

import re

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
# 090x-093x and 099x are the assigned mobile ranges; anything else is rejected rather than guessed.
_MOBILE = re.compile(r"^9[0-39]\d{8}$")


def normalize_ir_mobile(raw: str | None) -> str | None:
    """Returns +989XXXXXXXXX or None when the input is not a valid Iranian mobile number."""
    if not raw or len(raw) > 32:
        return None
    s = raw.translate(_DIGITS).strip()
    if re.search(r"[^\d+\s\-()]", s):
        return None
    s = re.sub(r"[\s\-()]", "", s)
    if s.startswith("+"):
        s = s[1:]
        if not s.startswith("98"):
            return None
        s = s[2:]
    elif s.startswith("0098"):
        s = s[4:]
    elif s.startswith("98") and len(s) == 12:
        s = s[2:]
    elif s.startswith("0"):
        s = s[1:]
    return f"+98{s}" if _MOBILE.fullmatch(s) else None


def to_local(e164: str) -> str:
    return "0" + e164[3:]


def mask(e164: str) -> str:
    """0912***4567 — safe to show in the UI."""
    local = to_local(e164)
    return f"{local[:4]}***{local[-4:]}"

from hashlib import sha256
import hmac
import json
from urllib.parse import urlencode

from app.telegram_auth import verify_init_data


def signed_init_data(token: str, auth_date: int, user_id: int = 42) -> str:
    values = {"auth_date": str(auth_date), "user": json.dumps({"id": user_id}, separators=(",", ":"))}
    data_check = "\n".join(f"{key}={value}" for key, value in sorted(values.items()))
    secret = hmac.new(b"WebAppData", token.encode(), sha256).digest()
    values["hash"] = hmac.new(secret, data_check.encode(), sha256).hexdigest()
    return urlencode(values)


def test_init_data_signature_and_age() -> None:
    token = "123456789:" + "A" * 24
    signed = signed_init_data(token, 1000)
    assert verify_init_data(signed, token, now=1100) == 42
    assert verify_init_data(signed, token, now=5000) is None
    assert verify_init_data(signed, token, now=900) is None
    assert verify_init_data(signed, token + "wrong", now=1100) is None
    assert verify_init_data(signed + "&user=%7B%22id%22%3A7%7D", token, now=1100) is None

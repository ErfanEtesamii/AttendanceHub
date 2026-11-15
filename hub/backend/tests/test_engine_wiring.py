import httpx
import pytest

from app.config import Settings
from app.engine_factory import get_engine_client, member_payload, try_call
from app.engine_http import EngineError, HttpEngineClient

S = "s" * 40


def settings(**kw):
    base = dict(engine_base_url="https://engine.test", engine_internal_secret=S, engine_sso_secret=S, tenant_base_domain="x.test")
    base.update(kw)
    return Settings.model_construct(**base)


def test_factory_none_when_unconfigured():
    assert get_engine_client(Settings.model_construct(engine_base_url=None, engine_internal_secret=None)) is None


def test_provision_is_signed_and_failure_is_swallowed():
    seen = {}

    def handler(req: httpx.Request):
        seen["h"] = dict(req.headers)
        return httpx.Response(500, text="boom")

    client = HttpEngineClient(settings(), client=httpx.Client(base_url="https://engine.test", transport=httpx.MockTransport(handler)))
    assert try_call(client.provision_company, "t-1", "acme", {"hub_user_id": "u" * 8, "full_name": "A", "role": "owner"}) is False
    assert any(k.lower().startswith("x-") for k in seen["h"])  # signature headers sent


def test_sso_url_uses_fragment_and_member_payload():
    c = HttpEngineClient(settings())
    url = c.sso_url("acme", "t-1", "user-12345678")
    assert url.startswith("https://acme.x.test/admin/sso.html#token=") and "?" not in url

    class U: id = "abcdef12-0000"; name = "Ali"
    assert member_payload(U, "admin") == {"hub_user_id": "abcdef12-0000", "full_name": "Ali", "role": "admin"}


def test_sso_requires_config():
    with pytest.raises(ValueError):
        HttpEngineClient(settings(engine_sso_secret=None)).sso_url("a", "t", "u")


def test_push_member_and_status_are_noops_without_engine():
    from app import engine_factory as f
    s = Settings.model_construct(engine_base_url=None, engine_internal_secret=None)

    class U: id = "abcdef12-0000"; name = "Ali"
    assert f.push_member(s, "c1", U, "employee", False) is False
    assert f.push_status(s, "c1", "suspended") is False


def test_push_member_sends_active_flag(monkeypatch):
    from app import engine_factory as f
    calls = []

    class Fake:
        def sync_members(self, tid, members): calls.append((tid, members))

    monkeypatch.setattr(f, "get_engine_client", lambda s: Fake())

    class U: id = "abcdef12-0000"; name = "Ali"
    assert f.push_member(settings(), "c1", U, "hr", False) is True
    assert calls == [("c1", [{"hub_user_id": "abcdef12-0000", "full_name": "Ali", "role": "hr", "active": False}])]


def test_set_bot_payloads():
    import json

    seen = []

    def handler(req: httpx.Request):
        seen.append((req.method, req.url.path, json.loads(req.content)))
        return httpx.Response(200, json={"mode": "x"})

    c = HttpEngineClient(settings(), client=httpx.Client(base_url="https://engine.test", transport=httpx.MockTransport(handler)))
    c.set_bot("t-1", "dedicated", "123456789:" + "A" * 35, "s" * 43)
    c.set_bot("t-1", "shared")
    assert seen[0][:2] == ("PUT", "/internal/v1/tenants/t-1/bot") and seen[0][2]["webhook_secret"] == "s" * 43
    assert seen[1][2] == {"mode": "shared"}


def test_call_result_returns_body_and_swallows_failure():
    from app import engine_factory as f

    assert f.call_result(lambda: {"webhook": {"status": "registered"}}) == (True, {"webhook": {"status": "registered"}})

    def boom():
        raise EngineError(502, "x")

    assert f.call_result(boom) == (False, {})


def test_bot_mode_reads_engine_health():
    def handler(req: httpx.Request):
        return httpx.Response(200, json={"status": "active", "bot": "shared"})

    c = HttpEngineClient(settings(), client=httpx.Client(base_url="https://engine.test", transport=httpx.MockTransport(handler)))
    assert c.bot_mode("t-1") == "shared"
    c2 = HttpEngineClient(settings(), client=httpx.Client(base_url="https://engine.test", transport=httpx.MockTransport(lambda r: httpx.Response(500))))
    assert c2.bot_mode("t-1") is None

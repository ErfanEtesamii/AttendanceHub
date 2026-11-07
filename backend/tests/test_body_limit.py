from fastapi.testclient import TestClient


def test_streamed_api_body_has_same_limit_as_content_length() -> None:
    from app.main import app

    def chunks():
        yield b"x" * 700_000
        yield b"y" * 400_000

    with TestClient(app, base_url="http://127.0.0.1") as client:
        response = client.post("/api/v1/telegram/webhook/shared", content=chunks(), headers={"content-type": "application/json"})
        assert response.status_code == 413
        small = client.post("/api/v1/telegram/webhook/shared", json={})
        assert small.status_code == 403

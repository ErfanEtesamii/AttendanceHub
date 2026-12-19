"""Combined attendance-policy modes (ip_or_location, ip_and_location, any) end to end."""

from datetime import datetime, timezone

from app.routers import companies as companies_router

from tests.conftest import SAME_ORIGIN

HQ = {"name": "HQ", "latitude": 35.7, "longitude": 51.4, "radius_meters": 100}
OFFICE_CIDR = {"cidr": "192.168.50.0/24", "label": "office"}


def fresh_fix() -> dict:
    return {"latitude": HQ["latitude"], "longitude": HQ["longitude"], "accuracy_meters": 5, "timestamp": datetime.now(timezone.utc).isoformat()}


def test_ip_or_location_allows_either_and_fails_only_when_both_fail(env, monkeypatch) -> None:
    env.login("owner")
    base = f"/api/v1/companies/{env.slug}/attendance-policy"
    r = env.client.put(base, json={"mode": "ip_or_location", "ip_ranges": [OFFICE_CIDR], "geofences": [HQ]}, headers=SAME_ORIGIN)
    assert r.status_code == 200, r.text
    current = env.client.get(base).json()
    assert current["mode"] == "ip_or_location"
    assert [item["cidr"] for item in current["ip_ranges"]] == [OFFICE_CIDR["cidr"]]
    assert [item["name"] for item in current["geofences"]] == [HQ["name"]]

    monkeypatch.setattr(companies_router, "resolve_client_ip", lambda *a, **k: "192.168.50.7")
    inside_ip_no_location = env.client.post(f"{base}/test", json={}, headers=SAME_ORIGIN).json()
    assert inside_ip_no_location == {"mode": "ip_or_location", "allowed": True, "reason": "within_allowed_network", "distance_meters": None, "ip_allowed": True, "location_allowed": None}

    monkeypatch.setattr(companies_router, "resolve_client_ip", lambda *a, **k: "203.0.113.9")
    outside_ip_good_location = env.client.post(f"{base}/test", json=fresh_fix(), headers=SAME_ORIGIN).json()
    assert outside_ip_good_location["allowed"] is True
    assert outside_ip_good_location["reason"] == "within_geofence"
    assert outside_ip_good_location["ip_allowed"] is False
    assert outside_ip_good_location["location_allowed"] is True

    outside_ip_no_location = env.client.post(f"{base}/test", json={}, headers=SAME_ORIGIN).json()
    assert outside_ip_no_location["allowed"] is False
    assert outside_ip_no_location["reason"] == "or_mode_failed"


def test_ip_and_location_requires_both(env, monkeypatch) -> None:
    env.login("owner")
    base = f"/api/v1/companies/{env.slug}/attendance-policy"
    missing_geofences = env.client.put(base, json={"mode": "ip_and_location", "ip_ranges": [OFFICE_CIDR]}, headers=SAME_ORIGIN)
    assert missing_geofences.status_code == 422

    r = env.client.put(base, json={"mode": "ip_and_location", "ip_ranges": [OFFICE_CIDR], "geofences": [HQ]}, headers=SAME_ORIGIN)
    assert r.status_code == 200, r.text

    monkeypatch.setattr(companies_router, "resolve_client_ip", lambda *a, **k: "192.168.50.7")
    ip_only = env.client.post(f"{base}/test", json={}, headers=SAME_ORIGIN).json()
    assert ip_only["allowed"] is False
    assert ip_only["reason"] == "missing_location_fix"
    assert ip_only["ip_allowed"] is True

    both = env.client.post(f"{base}/test", json=fresh_fix(), headers=SAME_ORIGIN).json()
    assert both == {"mode": "ip_and_location", "allowed": True, "reason": "within_allowed_network", "distance_meters": 0.0, "ip_allowed": True, "location_allowed": True}

    monkeypatch.setattr(companies_router, "resolve_client_ip", lambda *a, **k: "203.0.113.9")
    location_only = env.client.post(f"{base}/test", json=fresh_fix(), headers=SAME_ORIGIN).json()
    assert location_only["allowed"] is False
    assert location_only["reason"] == "outside_allowed_network"
    assert location_only["location_allowed"] is True


def test_any_mode_requires_confirmation_and_clears_ranges(env) -> None:
    env.login("owner")
    base = f"/api/v1/companies/{env.slug}/attendance-policy"
    unconfirmed = env.client.put(base, json={"mode": "any"}, headers=SAME_ORIGIN)
    assert unconfirmed.status_code == 422

    r = env.client.put(base, json={"mode": "any", "confirm_wide_range": True}, headers=SAME_ORIGIN)
    assert r.status_code == 200, r.text
    current = env.client.get(base).json()
    assert current["mode"] == "any"
    assert current["ip_ranges"] == []
    assert current["geofences"] == []

    result = env.client.post(f"{base}/test", json={}, headers=SAME_ORIGIN).json()
    assert result == {"mode": "any", "allowed": True, "reason": "unrestricted_mode", "distance_meters": None, "ip_allowed": None, "location_allowed": None}

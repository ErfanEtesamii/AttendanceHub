"""Plans and limits (R8). Pure; no DB. The engine receives the same limits at provisioning (plan_limits) as a second line of defence."""

PLANS: dict[str, dict[str, int]] = {
    "free": {"max_members": 10, "max_geofences": 1, "max_ip_ranges": 1},
    "team": {"max_members": 50, "max_geofences": 5, "max_ip_ranges": 5},
    "business": {"max_members": 500, "max_geofences": 50, "max_ip_ranges": 20},
}
DEFAULT_PLAN = "free"


def limits_for(plan: str | None) -> dict[str, int]:
    """Unknown plan ⇒ the most restrictive (fail-closed)."""
    return dict(PLANS.get(plan or DEFAULT_PLAN, PLANS[DEFAULT_PLAN]))


LIMIT_KEYS = ("max_members", "max_ip_ranges", "max_geofences")


def effective_limits(plan: str | None, overrides: dict | None = None) -> dict[str, int]:
    """Plan limits, then the platform owner's per-company overrides on top (unknown keys / non-positive values are ignored)."""
    lim = limits_for(plan)
    for key in LIMIT_KEYS:
        value = (overrides or {}).get(key)
        if isinstance(value, int) and not isinstance(value, bool) and value >= 1:
            lim[key] = value
    return lim


def company_limits(company) -> dict[str, int]:
    return effective_limits(company.plan, getattr(company, "limit_overrides", None))


def remaining_member_slots(plan: str | None, active_members: int, pending_invitations: int, overrides: dict | None = None) -> int:
    return max(0, effective_limits(plan, overrides)["max_members"] - active_members - pending_invitations)


def policy_within_limits(plan: str | None, ip_ranges: int, geofences: int, overrides: dict | None = None) -> str | None:
    """Returns the violated limit key, or None."""
    lim = effective_limits(plan, overrides)
    if ip_ranges > lim["max_ip_ranges"]:
        return "max_ip_ranges"
    if geofences > lim["max_geofences"]:
        return "max_geofences"
    return None

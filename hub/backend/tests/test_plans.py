from app.plans import PLANS, limits_for, policy_within_limits, remaining_member_slots


def test_unknown_plan_is_most_restrictive():
    assert limits_for("nonsense") == PLANS["free"] and limits_for(None) == PLANS["free"]


def test_member_slots_count_pending_and_never_negative():
    assert remaining_member_slots("free", 8, 1) == 1
    assert remaining_member_slots("free", 10, 5) == 0


def test_policy_limits():
    assert policy_within_limits("free", 1, 1) is None
    assert policy_within_limits("free", 2, 0) == "max_ip_ranges"
    assert policy_within_limits("team", 1, 6) == "max_geofences"
    assert limits_for("business")["max_members"] > limits_for("team")["max_members"] > limits_for("free")["max_members"]

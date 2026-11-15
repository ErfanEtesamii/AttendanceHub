from datetime import datetime, timedelta, timezone

from app.location_signals import LocationFix, LocationSignal, detect_location_signals


def test_location_signals_are_pure_and_advisory() -> None:
    start = datetime(2026, 11, 7, tzinfo=timezone.utc)
    fixes = [
        LocationFix("a", 35.6892, 51.3890, 10, start),
        LocationFix("b", 35.6892, 51.3890, 12, start + timedelta(seconds=30)),
        LocationFix("a", 36.6892, 51.3890, 10, start + timedelta(minutes=1)),
        LocationFix("a", 36.6892, 51.3900, 10, start + timedelta(minutes=2)),
    ]
    original = list(fixes)
    assert detect_location_signals(fixes) == [
        LocationSignal("constant_accuracy", ("a",)),
        LocationSignal("implausible_travel", ("a",)),
        LocationSignal("shared_coordinates", ("a", "b")),
    ]
    assert fixes == original
    assert detect_location_signals([LocationFix("a", float("nan"), 0, 1, start)]) == []

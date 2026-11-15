"""Pure, advisory location signals for a future attendance engine.

These signals are not evidence of fraud and never reject attendance by themselves.
"""

from dataclasses import dataclass
from datetime import datetime
from math import isfinite

from app.attendance import haversine_meters


@dataclass(frozen=True)
class LocationFix:
    user_id: str
    latitude: float
    longitude: float
    accuracy_meters: float
    timestamp: datetime


@dataclass(frozen=True)
class LocationSignal:
    kind: str
    user_ids: tuple[str, ...]


def detect_location_signals(fixes: list[LocationFix]) -> list[LocationSignal]:
    """Return deterministic possible anomalies, without database or system clock."""
    valid = sorted((fix for fix in fixes if fix.timestamp.tzinfo is not None and all(isfinite(value) for value in (fix.latitude, fix.longitude, fix.accuracy_meters)) and -90 <= fix.latitude <= 90 and -180 <= fix.longitude <= 180 and fix.accuracy_meters >= 0), key=lambda fix: (fix.timestamp, fix.user_id))
    signals: set[LocationSignal] = set()
    by_user: dict[str, list[LocationFix]] = {}
    by_position: dict[tuple[float, float], list[LocationFix]] = {}
    for fix in valid:
        by_user.setdefault(fix.user_id, []).append(fix)
        by_position.setdefault((fix.latitude, fix.longitude), []).append(fix)
    for user_id, user_fixes in by_user.items():
        for before, after in zip(user_fixes, user_fixes[1:]):
            seconds = (after.timestamp - before.timestamp).total_seconds()
            if 0 < seconds <= 7200:
                distance = haversine_meters(before.latitude, before.longitude, after.latitude, after.longitude)
                if distance >= 5000 and distance / seconds > 300_000 / 3600:
                    signals.add(LocationSignal("implausible_travel", (user_id,)))
        if len(user_fixes) >= 3 and len({fix.accuracy_meters for fix in user_fixes}) == 1:
            signals.add(LocationSignal("constant_accuracy", (user_id,)))
    for same_position in by_position.values():
        for index, first in enumerate(same_position):
            for second in same_position[index + 1:]:
                if first.user_id != second.user_id and abs((first.timestamp - second.timestamp).total_seconds()) <= 60:
                    signals.add(LocationSignal("shared_coordinates", tuple(sorted((first.user_id, second.user_id)))))
    return sorted(signals, key=lambda signal: (signal.kind, signal.user_ids))

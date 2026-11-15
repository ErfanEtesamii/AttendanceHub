from datetime import time

import pytest
from pydantic import ValidationError

from app.schemas import HolidayInput, WorkCalendarInput


def test_calendar_rejects_overlapping_days_and_reverse_hours() -> None:
    valid = dict(weekend_days=[4], half_day_weekdays=[3], work_start=time(9), work_end=time(17), late_grace_minutes=15)
    assert WorkCalendarInput(**valid).weekend_days == [4]
    with pytest.raises(ValidationError):
        WorkCalendarInput(**{**valid, "half_day_weekdays": [4]})
    with pytest.raises(ValidationError):
        WorkCalendarInput(**{**valid, "work_end": time(8)})
    with pytest.raises(ValidationError):
        HolidayInput(date="2026-11-06", title="   ")

"""Python port of /app/frontend/src/lib/dateParse.js — detects whether a leave
request is currently active (i.e. "învoit" right now)."""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime
from typing import Optional, Tuple

RO_MONTHS = {
    "ianuarie": 0, "ian": 0,
    "februarie": 1, "feb": 1,
    "martie": 2, "mar": 2,
    "aprilie": 3, "apr": 3,
    "mai": 4,
    "iunie": 5, "iun": 5,
    "iulie": 6, "iul": 6,
    "august": 7, "aug": 7,
    "septembrie": 8, "sept": 8, "sep": 8,
    "octombrie": 9, "oct": 9,
    "noiembrie": 10, "noi": 10, "nov": 10,
    "decembrie": 11, "dec": 11,
}

_MONTH_NAMES_RE = "|".join(sorted(RO_MONTHS.keys(), key=len, reverse=True))
_NUMERIC_RE = re.compile(r"\b(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\b")
_TEXT_RE = re.compile(rf"\b(\d{{1,2}})\s+({_MONTH_NAMES_RE})(?:\s+(\d{{2,4}}))?\b")
_TIME_RE = re.compile(r"\b(\d{1,2}):(\d{2})\b")


def _strip_diacritics(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", s)
        if unicodedata.category(c) != "Mn"
    ).lower()


def _extract_dates(text: str) -> list[datetime]:
    text = _strip_diacritics(text)
    dates: list[datetime] = []
    seen: set[str] = set()
    current_year = datetime.now().year

    def push(d: datetime, key: str):
        if key in seen:
            return
        seen.add(key)
        dates.append(d)

    for m in _NUMERIC_RE.finditer(text):
        day = int(m.group(1))
        month = int(m.group(2)) - 1
        year_raw = m.group(3)
        if year_raw is None:
            year = current_year
        else:
            year = int(year_raw)
            if year < 100:
                year += 2000
        if month < 0 or month > 11 or day < 1 or day > 31:
            continue
        try:
            d = datetime(year, month + 1, day)
        except ValueError:
            continue
        push(d, f"n-{year}-{month}-{day}")

    for m in _TEXT_RE.finditer(text):
        day = int(m.group(1))
        month = RO_MONTHS.get(m.group(2))
        year_raw = m.group(3)
        if year_raw is None:
            year = current_year
        else:
            year = int(year_raw)
            if year < 100:
                year += 2000
        if month is None or day < 1 or day > 31:
            continue
        try:
            d = datetime(year, month + 1, day)
        except ValueError:
            continue
        push(d, f"t-{year}-{month}-{day}")

    dates.sort()
    return dates


def get_leave_range(leave: dict) -> Optional[Tuple[datetime, datetime]]:
    if not leave:
        return None
    combined = f"{leave.get('data_invoirii') or ''} {leave.get('perioada') or ''}"
    dates = _extract_dates(combined)
    if not dates:
        return None

    start = dates[0]
    end = datetime(dates[-1].year, dates[-1].month, dates[-1].day)

    times = []
    for m in _TIME_RE.finditer(_strip_diacritics(combined)):
        h = int(m.group(1))
        mi = int(m.group(2))
        if 0 <= h <= 23 and 0 <= mi <= 59:
            times.append((h, mi))

    if len(times) >= 1:
        start = start.replace(hour=times[0][0], minute=times[0][1], second=0, microsecond=0)

    if len(times) >= 2:
        h, mi = times[-1]
        end = end.replace(hour=h, minute=mi, second=0, microsecond=0)
    elif len(times) == 1 and len(dates) == 1:
        end = start
    else:
        end = end.replace(hour=23, minute=59, second=59, microsecond=999999)

    return start, end


def get_leave_status(leave: dict) -> Optional[str]:
    rng = get_leave_range(leave)
    if not rng:
        return None
    start, end = rng
    now = datetime.now()
    if now < start:
        return "upcoming"
    if now > end:
        return "expired"
    return "active"

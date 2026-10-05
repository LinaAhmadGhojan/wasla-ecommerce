"""Size ordering — port of App\\Support\\SizeSorter (XS…5XL, baby ranges like 3-6M, numeric sizes)."""
from __future__ import annotations

import re

LETTERS = {
    "XXXXS": 1, "3XS": 1, "XXS": 2, "2XS": 2, "XS": 3,
    "S": 4, "M": 5, "L": 6, "XL": 7, "XXL": 8, "2XL": 8,
    "XXXL": 9, "3XL": 9, "4XL": 10, "5XL": 11,
    "ONESIZE": 50, "OS": 50, "FREE": 50,
}


def size_rank(label: str) -> tuple[int, int, int, str]:
    raw = (label or "").strip()
    key = re.sub(r"\s+", "", raw).upper()
    if key in LETTERS:
        return (0, LETTERS[key], 0, raw)
    m = re.search(r"(\d+)\s*[-–/]\s*(\d+)\s*(Y|YEARS?|سنة|سنوات|M|MO|MONTHS?|شهر|شهور)?", raw, re.I)
    if m:
        unit = (m.group(3) or "M").upper()
        year = unit.startswith("Y") or "سنة" in unit
        mult = 12 if year else 1
        return (1, int(m.group(1)) * mult, int(m.group(2)) * mult, raw)
    m = re.match(r"^(\d+(?:\.\d+)?)", raw)
    if m:
        return (2, round(float(m.group(1)) * 10), 0, raw)
    return (9, 0, 0, raw)


def sort_sizes(labels: list[str]) -> list[str]:
    return sorted(labels, key=size_rank)

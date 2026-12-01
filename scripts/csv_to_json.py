#!/usr/bin/env python3
"""Convert data/joy-songs.csv to data/songs.json.

The CSV is the editing entry point. Keep the three columns (id,title,artist)
unchanged, then run this script from anywhere:

    python3 scripts/csv_to_json.py

Requires only the Python 3 standard library.
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "joy-songs.csv"
JSON_PATH = ROOT / "data" / "songs.json"
EXPECTED_HEADER = ["id", "title", "artist"]


def main() -> int:
    # utf-8-sig tolerates a byte-order mark in spreadsheets' CSV exports.
    with CSV_PATH.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != EXPECTED_HEADER:
            print(
                f"CSV header mismatch: expected {EXPECTED_HEADER}, got {reader.fieldnames}",
                file=sys.stderr,
            )
            return 1

        songs = []
        for line_no, row in enumerate(reader, start=2):
            raw_id = (row.get("id") or "").strip()
            title = (row.get("title") or "").strip()
            artist = (row.get("artist") or "").strip()

            if not raw_id.isdigit() or not title or not artist:
                print(f"Invalid row at line {line_no}: {row}", file=sys.stderr)
                return 1

            expected_id = len(songs) + 1
            if int(raw_id) != expected_id:
                print(
                    f"ID must be sequential: expected {expected_id}, got {raw_id} "
                    f"at line {line_no}",
                    file=sys.stderr,
                )
                return 1

            songs.append({"id": expected_id, "title": title, "artist": artist})

    if not songs:
        print("No songs found in CSV", file=sys.stderr)
        return 1

    JSON_PATH.write_text(
        json.dumps(songs, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(songs)} songs to {JSON_PATH.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

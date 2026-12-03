#!/usr/bin/env python3
"""Synchronise the authoritative JSON song list with the CSV import/export file.

`data/songs.json` is the authoritative data source used by the website and the
editor Worker. The CSV file is an import/export format only.

Usage:
    python3 scripts/sync_song_data.py --check
    python3 scripts/sync_song_data.py --export-csv
    python3 scripts/sync_song_data.py --import-csv --confirm

Running without arguments is equivalent to --check and never writes files.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "joy-songs.csv"
JSON_PATH = ROOT / "data" / "songs.json"
BACKUP_DIR = ROOT / "data" / "backups"
EXPECTED_HEADER = ["id", "title", "artist"]
MAX_SONGS = 1000
MAX_FIELD_LENGTH = 200


class DataError(Exception):
    pass


def validate_songs(songs: object) -> list[dict]:
    if not isinstance(songs, list):
        raise DataError("歌曲数据必须是数组")
    if len(songs) > MAX_SONGS:
        raise DataError(f"歌曲数量不能超过 {MAX_SONGS} 首")

    seen_ids: set[int] = set()
    result: list[dict] = []
    for index, item in enumerate(songs):
        where = f"第 {index + 1} 条"
        if not isinstance(item, dict):
            raise DataError(f"{where}必须是对象")
        extra = set(item) - set(EXPECTED_HEADER)
        missing = set(EXPECTED_HEADER) - set(item)
        if extra:
            raise DataError(f"{where}包含未知字段：{', '.join(sorted(extra))}")
        if missing:
            raise DataError(f"{where}缺少字段：{', '.join(sorted(missing))}")

        raw_id = item["id"]
        title = item["title"]
        artist = item["artist"]

        if isinstance(raw_id, bool) or not isinstance(raw_id, int) or raw_id <= 0:
            raise DataError(f"{where}的 id 必须是正整数")
        if raw_id in seen_ids:
            raise DataError(f"{where}的 id 重复：{raw_id}")
        seen_ids.add(raw_id)

        if not isinstance(title, str) or not isinstance(artist, str):
            raise DataError(f"{where}的 title/artist 必须是字符串")
        title = title.strip()
        artist = artist.strip()
        if not title:
            raise DataError(f"{where}的 title 不能为空")
        if not artist:
            raise DataError(f"{where}的 artist 不能为空")
        if len(title) > MAX_FIELD_LENGTH or len(artist) > MAX_FIELD_LENGTH:
            raise DataError(f"{where}的字段不能超过 {MAX_FIELD_LENGTH} 个字符")

        result.append({"id": raw_id, "title": title, "artist": artist})

    return result


def read_json() -> list[dict]:
    if not JSON_PATH.exists():
        raise DataError(f"找不到权威数据文件：{JSON_PATH.relative_to(ROOT)}")
    try:
        data = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise DataError(f"JSON 解析失败：{error}") from error
    return validate_songs(data)


def read_csv() -> list[dict]:
    if not CSV_PATH.exists():
        raise DataError(f"找不到 CSV 文件：{CSV_PATH.relative_to(ROOT)}")
    text = CSV_PATH.read_text(encoding="utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    if reader.fieldnames != EXPECTED_HEADER:
        raise DataError(
            f"CSV 表头必须为 {','.join(EXPECTED_HEADER)}，"
            f"当前为 {','.join(reader.fieldnames or [])}"
        )

    songs: list[dict] = []
    for line_no, row in enumerate(reader, start=2):
        raw_id = (row.get("id") or "").strip()
        title = (row.get("title") or "").strip()
        artist = (row.get("artist") or "").strip()

        if not raw_id.isdigit():
            raise DataError(f"第 {line_no} 行的 id 不是正整数")
        songs.append({"id": int(raw_id), "title": title, "artist": artist})

    return validate_songs(songs)


def write_json_atomic(songs: list[dict]) -> None:
    JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = JSON_PATH.with_name(JSON_PATH.name + ".tmp")
    temporary.write_text(
        json.dumps(songs, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    os.replace(temporary, JSON_PATH)


def write_csv_atomic(songs: list[dict]) -> None:
    CSV_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = CSV_PATH.with_name(CSV_PATH.name + ".tmp")
    with temporary.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(EXPECTED_HEADER)
        for song in songs:
            writer.writerow([song["id"], song["title"], song["artist"]])
    os.replace(temporary, CSV_PATH)


def backup_json() -> Path | None:
    if not JSON_PATH.exists():
        return None
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = BACKUP_DIR / f"songs-{stamp}.json"
    counter = 1
    while backup.exists():
        backup = BACKUP_DIR / f"songs-{stamp}-{counter}.json"
        counter += 1
    backup.write_text(JSON_PATH.read_text(encoding="utf-8"), encoding="utf-8")
    return backup


def describe_difference(json_songs: list[dict], csv_songs: list[dict]) -> None:
    print(f"JSON: {len(json_songs)} 首；CSV: {len(csv_songs)} 首")
    limit = min(len(json_songs), len(csv_songs))
    shown = 0
    for index in range(limit):
        if json_songs[index] != csv_songs[index]:
            print(
                f"第 {index + 1} 条不一致：JSON={json_songs[index]} "
                f"CSV={csv_songs[index]}"
            )
            shown += 1
            if shown >= 10:
                print("……仅显示前 10 条差异")
                return
    if len(json_songs) != len(csv_songs):
        print("文件长度不同，请检查末尾是否有遗漏或多余行。")


def command_check() -> int:
    json_songs = read_json()
    csv_songs = read_csv()
    if json_songs == csv_songs:
        print(f"一致：JSON 与 CSV 均为 {len(json_songs)} 首，顺序和字段相同。")
        return 0
    describe_difference(json_songs, csv_songs)
    return 1


def command_export_csv() -> int:
    songs = read_json()
    write_csv_atomic(songs)
    print(f"已从权威 JSON 导出 {len(songs)} 首到 data/joy-songs.csv")
    return 0


def command_import_csv(confirm: bool) -> int:
    if not confirm:
        raise DataError("导入会替换权威 JSON；请追加 --confirm 明确确认。")
    songs = read_csv()
    backup = backup_json()
    write_json_atomic(songs)
    if backup:
        print(f"导入前备份：{backup.relative_to(ROOT)}")
    print(f"已导入 {len(songs)} 首到权威文件 data/songs.json")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--check", action="store_true", help="检查 CSV 与 JSON 是否一致（默认）")
    group.add_argument("--export-csv", action="store_true", help="从权威 JSON 导出 CSV")
    group.add_argument("--import-csv", action="store_true", help="从 CSV 导入权威 JSON")
    parser.add_argument(
        "--confirm",
        action="store_true",
        help="与 --import-csv 一起使用，确认替换权威 JSON",
    )
    args = parser.parse_args()

    try:
        if args.import_csv:
            return command_import_csv(args.confirm)
        if args.export_csv:
            return command_export_csv()
        return command_check()
    except DataError as error:
        print(f"错误：{error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

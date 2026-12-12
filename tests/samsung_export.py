"""A synthetic Samsung Health export, in the layout public parsers of real ones describe.

Written by hand, not recorded: it proves the loader does what we mean, not that
Samsung's files look like this.
"""

from __future__ import annotations

import csv
import io
import json
import random
import uuid
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

OFFSET = timedelta(hours=5, minutes=30)
STAMP = "20261212101112"


def ms(moment: datetime) -> int:
    return int(moment.replace(tzinfo=timezone.utc).timestamp() * 1000)


class Writer:
    """Collects tables and sidecars; times go in as local and are written as UTC."""

    def __init__(self, offset: timedelta = OFFSET, csv_times_local: bool = False):
        self.offset, self.csv_times_local = offset, csv_times_local
        self.tables: dict[str, list[dict[str, Any]]] = {}
        self.files: dict[str, str] = {}
        self.rng = random.Random(7)

    def utc(self, local: datetime) -> datetime:
        return local - self.offset

    def _text(self, local: datetime) -> str:
        shown = local if self.csv_times_local else self.utc(local)
        return shown.strftime("%Y-%m-%d %H:%M:%S.") + "000"

    def row(self, table: str, start: datetime, end: datetime, prefix: str = "", **values: Any) -> str:
        minutes = int(self.offset.total_seconds() // 60)
        key = str(uuid.UUID(int=self.rng.getrandbits(128)))
        shared = {"start_time": self._text(start), "end_time": self._text(end),
                  "time_offset": f"UTC{'+' if minutes >= 0 else '-'}{abs(minutes) // 60:02d}{abs(minutes) % 60:02d}",
                  "datauuid": key}
        self.tables.setdefault(table, []).append({f"{prefix}{k}": v for k, v in shared.items()} | values)
        return key

    def binned(self, table: str, start: datetime, end: datetime, bins: list[dict[str, Any]],
               prefix: str = "", column: str = "binning_data", **values: Any) -> str:
        name = f"{uuid.UUID(int=self.rng.getrandbits(128))}.{column}.json"
        self.files[f"jsons/{table}/{name[0]}/{name}"] = json.dumps(bins)
        return self.row(table, start, end, prefix, **{f"{prefix}{column}": name}, **values)

    def night(self, bed: datetime, wake: datetime, stages: list[tuple[int, int]], score: int | None = 80, **values: Any) -> str:
        key = self.row("com.samsung.shealth.sleep", bed, wake, "com.samsung.health.sleep.",
                       sleep_score="" if score is None else score, **values)
        at = bed
        for code, minutes in stages:
            self.row("com.samsung.health.sleep_stage", at, at + timedelta(minutes=minutes), stage=code, sleep_id=key)
            at += timedelta(minutes=minutes)
        return key

    def save(self, path: Path) -> Path:
        folder = f"Samsung Health/samsunghealth_someone_{STAMP}"
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
            for table, rows in self.tables.items():
                columns = list(dict.fromkeys(k for row in rows for k in row))
                out = io.StringIO()
                out.write(f"{table},6310023,{len(rows)}\n")
                writer = csv.writer(out, lineterminator="\n")
                writer.writerow(columns)
                writer.writerows([row.get(c, "") for c in columns] + [""] for row in rows)  # a stray comma ends each row
                archive.writestr(f"{folder}/{table}.{STAMP}.csv", "﻿" + out.getvalue())
            for name, text in self.files.items():
                archive.writestr(f"{folder}/{name}", text)
        return path


def build(path: Path, end: date, days: int = 60) -> Path:
    """A plausible stretch of days, to look at the dashboard with."""
    w = Writer()
    rng = w.rng
    hr_prefix, ex_prefix = "com.samsung.health.heart_rate.", "com.samsung.health.exercise."
    for back in range(days):
        day = end - timedelta(days=back)
        wake = datetime(day.year, day.month, day.day, 6, rng.randrange(60))
        if rng.random() > 0.06:
            stages = [(code, rng.randrange(*span)) for _ in range(4) for code, span in
                      ((40002, (40, 65)), (40003, (10, 28)), (40004, (12, 26)), (40001, (2, 9)))]
            total = sum(m for _, m in stages)
            bed = wake - timedelta(minutes=total)
            w.night(bed, wake, stages, score=rng.randrange(58, 92))
            low = rng.gauss(56, 1.6)
            w.binned("com.samsung.shealth.tracker.heart_rate", bed, wake, [
                {"start_time": ms(w.utc(bed)) + i * 60_000, "end_time": ms(w.utc(bed)) + (i + 1) * 60_000,
                 "heart_rate": round(low + 9 * abs(i / total - 0.6) + rng.gauss(0, 1), 1)} for i in range(total)],
                hr_prefix, **{f"{hr_prefix}heart_rate": round(low + 4), f"{hr_prefix}min": round(low), f"{hr_prefix}max": 78})
            w.binned("com.samsung.health.hrv", bed, wake, [
                {"start_time": ms(w.utc(bed)) + i * 1_800_000, "end_time": ms(w.utc(bed)) + (i + 1) * 1_800_000,
                 "rmssd": round(rng.gauss(44, 5), 1), "sdnn": 50.0} for i in range(total // 30)])
            w.row("com.samsung.health.respiratory_rate", bed, wake, average=round(rng.gauss(14.2, 0.6), 1))
        noon = datetime(day.year, day.month, day.day, 13)
        w.row("com.samsung.shealth.stress", noon, noon, score=rng.randrange(15, 60))
        w.tables.setdefault("com.samsung.shealth.tracker.pedometer_day_summary", []).append(
            {"day_time": ms(datetime(day.year, day.month, day.day)), "step_count": rng.randrange(3000, 13000)})
        if rng.random() < 0.5:
            code, minutes, bpm = rng.choice([(1002, 42, 156), (1001, 35, 104), (15002, 55, 112), (6003, 60, 146)])
            begin = datetime(day.year, day.month, day.day, 18, rng.randrange(50))
            w.binned("com.samsung.shealth.exercise", begin, begin + timedelta(minutes=minutes), [
                {"start_time": ms(w.utc(begin)) + i * 10_000, "heart_rate": bpm + rng.gauss(0, 8)} for i in range(minutes * 6)],
                ex_prefix, "live_data", **{
                    f"{ex_prefix}exercise_type": code, f"{ex_prefix}duration": minutes * 60_000,
                    f"{ex_prefix}mean_heart_rate": bpm, f"{ex_prefix}max_heart_rate": bpm + 18,
                    f"{ex_prefix}calorie": minutes * 7,
                    f"{ex_prefix}distance": minutes * (150 if code == 1002 else 80) if code in (1001, 1002) else ""})
    return w.save(path)

"""Samsung Health's "Download personal data" export -> DuckDB, in the Garmin tables.

    python -m loader.load_samsung export.zip --zone4 153

The export is the one route that carries overnight HRV. Samsung does not list HRV
among what it syncs to Health Connect, and its Data SDK has no HRV type
(README, "A Samsung watch").

Samsung data gets a database of its own. Two watches measure the same body
differently, so one baseline over both would read a change of watch as a change
in the person; loading into a database that holds another vendor's rows is refused.

What Samsung does not supply stays NULL rather than being filled by a guess:
Body Battery (its Energy score is a different thing), training effect, recovery
time, and the HRV baseline band. The readiness rubric already treats a missing
check as missing.

Format facts, and how far each can be trusted:
- Stage and exercise codes are from Samsung's own SDK reference.
- The file layout (a metadata line above the header, prefixed columns, minute
  values in JSON files under jsons/) is from public parsers of real exports, as
  Samsung documents none of it. No real export has been through this loader yet.
- CSV times are UTC with the local offset in `time_offset`. Public accounts of
  this disagree, so `check_times_are_utc` tests it on each export, against the
  epoch times in the JSON files, and stops the load if it does not hold.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import sys
import zipfile
from bisect import bisect_left
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

import duckdb

from db import REPO_ROOT, apply_schema, connect
from loader.load_garmin import _upsert

SOURCE = "samsung"
DEFAULT_DB = REPO_ROOT / "wearable-samsung.duckdb"

SLEEP = "com.samsung.shealth.sleep"
SLEEP_COMBINED = "com.samsung.shealth.sleep_combined"
STAGES = "com.samsung.health.sleep_stage"
HRV = "com.samsung.health.hrv"
HEART_RATE = "com.samsung.shealth.tracker.heart_rate"
STRESS = "com.samsung.shealth.stress"
SPO2 = "com.samsung.shealth.tracker.oxygen_saturation"
BREATHING = "com.samsung.health.respiratory_rate"
STEPS = "com.samsung.shealth.tracker.pedometer_day_summary"
CALORIES = "com.samsung.shealth.calories_burned.details"
EXERCISE = "com.samsung.shealth.exercise"

# HealthConstants.SleepStage in Samsung's SDK reference.
STAGE_COLUMN = {40001: "awake_min", 40002: "light_min", 40003: "deep_min", 40004: "rem_min"}

# Samsung's predefined exercise types, under the names the rest of the repo uses.
EXERCISE_TYPES = {
    1001: "walking", 1002: "running", 2003: "cricket", 4003: "basketball", 4004: "soccer",
    5001: "volleyball", 6001: "squash", 6002: "tennis", 6003: "badminton", 6004: "table_tennis",
    7002: "boxing", 7003: "martial_arts", 8002: "dancing", 9001: "pilates", 9002: "yoga",
    10001: "stretching", 10002: "jump_rope", 10007: "circuit_training", 11007: "cycling",
    12001: "aerobics", 13001: "hiking", 13002: "rock_climbing", 13004: "mountain_biking",
    14001: "swimming", 15001: "step_machine", 15002: "strength_training", 15003: "indoor_cycling",
    15004: "indoor_rowing", 15005: "treadmill", 15006: "elliptical",
    # Single lifts and bodyweight moves are all strength work here.
    **{code: "strength_training" for code in (10004, 10005, 10006, *range(10011, 10028))},
}

# One night is often saved in pieces. Pieces this close together are one sleep.
NIGHT_JOIN_GAP = timedelta(hours=2)
RESTING_WINDOW_MS = 30 * 60_000
RESTING_MIN_SAMPLES = 15
HRV_MIN_BINS = 3
HR_SAMPLE_CAP_S = 60.0          # a longer gap between samples is a dropout, not a held effort
EARLIEST = datetime(2012, 1, 1)  # before the first Samsung Health; placeholder rows are dated 1970

csv.field_size_limit(sys.maxsize)


class ExportError(ValueError):
    """The export can't be loaded. The message says why and what to do."""


# ------------------------------------------------------------------ reading

def _number(value: Any) -> float | None:
    try:
        return float(value) if value not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _whole(value: float | None) -> int | None:
    return None if value is None else int(round(value))


def _mean(values: Iterable[float]) -> float | None:
    kept = list(values)
    return sum(kept) / len(kept) if kept else None


def _utc(value: str | None) -> datetime | None:
    """A CSV time as naive UTC. Columns hold either a date-time or epoch milliseconds."""
    if not value:
        return None
    text = value.strip()
    if text.isdigit():
        moment = datetime.fromtimestamp(int(text) / 1000, timezone.utc).replace(tzinfo=None)
    else:
        try:
            moment = datetime.fromisoformat(text)
        except ValueError:
            return None
    return moment if moment >= EARLIEST else None


def _offset(value: str | None) -> timedelta | None:
    """`UTC+0530` -> 5 h 30 min."""
    match = re.fullmatch(r"(?:UTC|GMT)([+-])(\d{2}):?(\d{2})", (value or "").strip())
    if not match:
        return timedelta(0) if (value or "").strip() in ("UTC", "GMT") else None
    size = timedelta(hours=int(match[2]), minutes=int(match[3]))
    return size if match[1] == "+" else -size


def _ms(moment: datetime) -> int:
    return int(moment.replace(tzinfo=timezone.utc).timestamp() * 1000)


class Export:
    """The export, as a zip or an unzipped folder. A zip is read in place, never extracted."""

    def __init__(self, path: Path):
        if path.is_dir():
            self._files = {p.name: p for p in path.rglob("*") if p.is_file()}
            self._read = lambda p: p.read_bytes()
        elif zipfile.is_zipfile(path):
            archive = zipfile.ZipFile(path)
            self._files = {n.rsplit("/", 1)[-1]: n for n in archive.namelist() if not n.endswith("/")}
            self._read = archive.read
        else:
            raise ExportError(f"{path} is neither a folder nor a zip file.")

    def table(self, name: str) -> tuple[str | None, list[dict[str, str]]]:
        """The file name and rows of one table, columns stripped of their table prefix."""
        found = sorted(f for f in self._files if re.fullmatch(re.escape(name) + r"(\.\d+)?\.csv", f))
        if not found:
            return None, []
        text = self._read(self._files[found[-1]]).decode("utf-8-sig", errors="replace")
        reader = csv.reader(io.StringIO(text))
        next(reader, None)  # the table's name, version and count
        header = [column.rsplit(".", 1)[-1] for column in next(reader, [])]
        rows = []
        for values in reader:
            row: dict[str, str] = {}
            for column, value in zip(header, values):
                # A bare and a prefixed column can share a name; keep whichever is filled.
                if column and (value or column not in row):
                    row[column] = value
            if row:
                rows.append(row)
        return found[-1], rows

    def sidecar(self, name: str | None) -> list[dict[str, Any]]:
        """The minute-level values a `binning_data` or `live_data` column points to."""
        where = self._files.get((name or "").rsplit("/", 1)[-1])
        if not where:
            return []
        try:
            data = json.loads(self._read(where))
        except ValueError:
            return []
        return [item for item in data if isinstance(item, dict)] if isinstance(data, list) else []


@dataclass
class Report:
    written: dict[str, int] = field(default_factory=dict)
    missing_tables: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


# -------------------------------------------------------------------- times

def _timed(rows: list[dict[str, str]]) -> list[dict[str, Any]]:
    """Rows with usable times: `start`/`end` in UTC, `offset` to local."""
    timed = []
    for row in rows:
        start, offset = _utc(row.get("start_time")), _offset(row.get("time_offset"))
        if start is None or offset is None:
            continue
        timed.append({**row, "start": start, "end": _utc(row.get("end_time")) or start, "offset": offset})
    return sorted(timed, key=lambda r: r["start"])


def check_times_are_utc(export: Export, rows: list[dict[str, Any]]) -> None:
    """Compare CSV times with the epoch times inside the JSON files they point to."""
    votes: Counter[str] = Counter()
    for row in rows:
        if row["offset"] == timedelta(0):
            continue
        starts = [b["start_time"] for b in export.sidecar(row.get("binning_data"))
                  if isinstance(b.get("start_time"), (int, float))]
        if not starts:
            continue
        drift = abs(min(starts) - _ms(row["start"]))
        drift_if_local = abs(min(starts) - _ms(row["start"] - row["offset"]))
        votes["utc" if drift <= drift_if_local else "local"] += 1
        if sum(votes.values()) >= 50:
            break
    if votes["local"] > votes["utc"]:
        raise ExportError(
            "This export's times look local, not UTC: the JSON files disagree with the CSVs by the "
            "time-zone offset. Loading it would move every night and session, so nothing was loaded.")


# -------------------------------------------------------------------- sleep

def _nights(export: Export, sleep: list[dict[str, Any]], report: Report) -> dict[date, dict[str, Any]]:
    """One night per wake day: the day's longest sleep, its pieces joined."""
    stages: dict[str, Counter[str]] = defaultdict(Counter)
    unknown: Counter[str] = Counter()
    for row in _timed(export.table(STAGES)[1]):
        column = STAGE_COLUMN.get(_whole(_number(row.get("stage"))) or 0)
        if column is None:
            unknown[row.get("stage", "")] += 1
            continue
        stages[row.get("sleep_id", "")][column] += (row["end"] - row["start"]).total_seconds() / 60
    if unknown:
        report.notes.append(f"{sum(unknown.values())} sleep stages had a code Samsung doesn't document "
                            f"({', '.join(sorted(unknown))}) and were left out")

    sessions = []
    for row in sleep:
        if row["end"] <= row["start"]:
            continue
        row["stages"] = stages.get(row.get("datauuid", ""))
        # The phone can log the same night as the watch. Keep the one with stages.
        previous = sessions[-1] if sessions else None
        if previous and row["start"] < previous["end"]:
            def weight(r: dict[str, Any]) -> tuple[bool, timedelta]:
                return bool(r["stages"]), r["end"] - r["start"]
            if weight(row) > weight(previous):
                sessions[-1] = row
            continue
        sessions.append(row)

    blocks: list[list[dict[str, Any]]] = []
    for row in sessions:
        if blocks and row["start"] - blocks[-1][-1]["end"] <= NIGHT_JOIN_GAP:
            blocks[-1].append(row)
        else:
            blocks.append([row])

    nights: dict[date, list[dict[str, Any]]] = {}
    naps = 0
    span = lambda block: sum((r["end"] - r["start"] for r in block), timedelta())  # noqa: E731
    for block in blocks:
        wake_day = (block[-1]["end"] + block[-1]["offset"]).date()
        if wake_day in nights:
            naps += 1
            if span(block) <= span(nights[wake_day]):
                continue
        nights[wake_day] = block
    if naps:
        report.notes.append(f"{naps} shorter sleeps on the same day as a longer one were left out as naps")

    combined = {r.get("datauuid"): r for r in export.table(SLEEP_COMBINED)[1]}
    return {day: _night_row(day, block, combined) for day, block in nights.items()}


def _night_row(day: date, block: list[dict[str, Any]], combined: dict[str | None, dict[str, str]]) -> dict[str, Any]:
    minutes: Counter[str] = Counter()
    for row in block:
        minutes.update(row["stages"] or {})
    staged = any(row["stages"] for row in block)
    longest = max(block, key=lambda r: r["end"] - r["start"])
    # A night in pieces has its own score, for the whole of it.
    whole = combined.get(longest.get("combined_id") or None, {}) if len(block) > 1 else {}
    score = _number(whole.get("sleep_score")) or _number(longest.get("sleep_score"))
    asleep = minutes["deep_min"] + minutes["light_min"] + minutes["rem_min"]
    return {
        "date": day,
        "sleep_start": block[0]["start"] + block[0]["offset"],
        "sleep_end": block[-1]["end"] + block[-1]["offset"],
        # Without stages only the time in bed is known.
        "total_min": _whole(asleep if staged else sum(
            (r["end"] - r["start"]).total_seconds() for r in block) / 60),
        **{column: _whole(minutes[column]) if staged else None for column in STAGE_COLUMN.values()},
        "sleep_score": _whole(score),
        # No stages and no score is a night typed in by hand, or by another app.
        "validation": "DEVICE" if staged or score is not None else "MANUAL",
        "window": (block[0]["start"], block[-1]["end"]),
    }


def _during(rows: list[dict[str, Any]], window: tuple[datetime, datetime]) -> list[dict[str, Any]]:
    # `rows` are sorted by start. None runs longer than a day, so look back two.
    first = bisect_left(rows, window[0] - timedelta(days=2), key=lambda r: r["start"])
    last = bisect_left(rows, window[1], key=lambda r: r["start"])
    return [r for r in rows[first:last] if r["end"] >= window[0]]


def _bins(export: Export, rows: list[dict[str, Any]], window: tuple[datetime, datetime]) -> list[dict[str, Any]]:
    """Minute-level values inside the window, from the rows that overlap it."""
    low, high = _ms(window[0]), _ms(window[1])
    return [b for row in _during(rows, window) for b in export.sidecar(row.get("binning_data"))
            if isinstance(b.get("start_time"), (int, float)) and low <= b["start_time"] < high]


def resting_hr(samples: list[tuple[int, float]]) -> int | None:
    """The lowest half-hour average overnight, close to how Garmin reads resting HR."""
    samples = sorted(samples)
    best, first, total = None, 0, 0.0
    for last, (moment, bpm) in enumerate(samples):
        total += bpm
        while moment - samples[first][0] >= RESTING_WINDOW_MS:
            total -= samples[first][1]
            first += 1
        count = last - first + 1
        if count >= RESTING_MIN_SAMPLES:
            best = min(best if best is not None else total / count, total / count)
    return _whole(best)


# ----------------------------------------------------------------- sessions

def _hard_minutes(samples: list[dict[str, Any]], zone4: int) -> float | None:
    beats = sorted((s["start_time"], float(s["heart_rate"])) for s in samples
                   if s.get("heart_rate") and isinstance(s.get("start_time"), (int, float)))
    if len(beats) < 2:
        return None
    seconds = sum(min((later - moment) / 1000, HR_SAMPLE_CAP_S)
                  for (moment, bpm), (later, _) in zip(beats, beats[1:]) if bpm >= zone4)
    return round(seconds / 60, 1)


def _activity_id(uuid: str) -> int:
    """A stable number for Samsung's text id, small enough for a browser to hold exactly."""
    return int(hashlib.sha256(uuid.encode()).hexdigest()[:13], 16)


def _activities(export: Export, rows: list[dict[str, Any]], zone4: int, report: Report) -> list[dict[str, Any]]:
    sessions, unknown, blind = [], Counter(), 0
    for row in rows:
        milliseconds = _number(row.get("duration"))
        minutes = milliseconds / 60_000 if milliseconds else (row["end"] - row["start"]).total_seconds() / 60
        if minutes < 1 or not row.get("datauuid"):
            continue
        code = _whole(_number(row.get("exercise_type"))) or 0
        if code not in EXERCISE_TYPES:
            unknown[code] += 1
        hard = _hard_minutes(export.sidecar(row.get("live_data")), zone4)
        blind += hard is None
        metres, speed = _number(row.get("distance")), _number(row.get("mean_speed"))
        sessions.append({
            "activity_id": _activity_id(row["datauuid"]),
            "start_time": row["start"] + row["offset"],
            "type": EXERCISE_TYPES.get(code, "other"),
            "duration_min": round(minutes, 2),
            "distance_km": round(metres / 1000, 3) if metres else None,
            "avg_hr": _whole(_number(row.get("mean_heart_rate"))),
            "max_hr": _whole(_number(row.get("max_heart_rate"))),
            "calories": _whole(_number(row.get("calorie"))),
            "avg_speed_kmh": round(speed * 3.6, 2) if speed else None,
            "elevation_gain_m": _number(row.get("altitude_gain")),
            "hard_minutes": hard,
            "vo2max": _number(row.get("vo2_max")) or _number(row.get("vo2max")),
        })
    if unknown:
        report.notes.append(f"{sum(unknown.values())} sessions had no named type (codes "
                            f"{', '.join(map(str, sorted(unknown)))}) and are listed as 'other'")
    if blind:
        report.notes.append(f"{blind} sessions had no heart-rate trace, so they can't count as hard "
                            "unless they were long strength sessions")
    return sessions


# --------------------------------------------------------------------- load

def _local_day(row: dict[str, Any]) -> date:
    return (row["start"] + row["offset"]).date()


def _day_number(value: str | None) -> date | None:
    """`day_time` marks a midnight, in UTC or local: the nearest UTC midnight names the day."""
    moment = _utc(value)
    return (moment + timedelta(hours=12)).date() if moment else None


def _refuse_mixing(conn: duckdb.DuckDBPyConnection) -> None:
    for table in ("daily", "sleep", "hrv", "activities"):
        other = conn.execute(f"SELECT DISTINCT source FROM {table} WHERE source <> ?", [SOURCE]).fetchone()
        if other:
            raise ExportError(f"This database already holds {other[0]} data. Give the Samsung export its "
                              "own file with --db: one baseline over two watches misreads both.")


def load(path: Path, conn: duckdb.DuckDBPyConnection, zone4: int) -> Report:
    export, report = Export(path), Report()
    apply_schema(conn)
    _refuse_mixing(conn)

    files: dict[str, tuple[str, int]] = {}

    def read(name: str) -> list[dict[str, str]]:
        file, rows = export.table(name)
        if file is None:
            report.missing_tables.append(name)
        else:
            files[name] = (file, len(rows))
        return rows

    sleep, hrv_rows, hr_rows = _timed(read(SLEEP)), _timed(read(HRV)), _timed(read(HEART_RATE))
    stress, spo2, breathing = _timed(read(STRESS)), _timed(read(SPO2)), _timed(read(BREATHING))
    exercise, steps, calories = _timed(read(EXERCISE)), read(STEPS), read(CALORIES)
    if not files:
        raise ExportError(f"No Samsung Health tables in {path}. Expected files such as {SLEEP}.<number>.csv; "
                          "pass the folder or zip that Download personal data made.")
    check_times_are_utc(export, hrv_rows + hr_rows)

    days: dict[date, dict[str, Any]] = defaultdict(dict)

    nights = _nights(export, sleep, report)
    hrv: list[dict[str, Any]] = []
    for day, night in sorted(nights.items()):
        window = night.pop("window")
        night["avg_spo2"] = _rounded(_mean(v for r in _during(spo2, window) if (v := _number(r.get("spo2")))))
        night["avg_respiration"] = _rounded(
            _mean(v for r in _during(breathing, window) if (v := _number(r.get("average")))))
        rmssd = [float(b["rmssd"]) for b in _bins(export, hrv_rows, window) if b.get("rmssd")]
        if len(rmssd) >= HRV_MIN_BINS:
            hrv.append({"date": day, "last_night_avg": _whole(_mean(rmssd))})
        days[day]["resting_hr"] = resting_hr(
            [(b["start_time"], float(b["heart_rate"])) for b in _bins(export, hr_rows, window) if b.get("heart_rate")])
    for row in hrv:
        week = [r["last_night_avg"] for r in hrv if 0 <= (row["date"] - r["date"]).days < 7]
        row["weekly_avg"] = _whole(_mean(week)) if len(week) >= 4 else None

    beats: dict[date, list[float]] = defaultdict(list)
    for row in hr_rows:
        beats[_local_day(row)] += [v for k in ("min", "max", "heart_rate") if (v := _number(row.get(k)))]
    for day, values in beats.items():
        if values:
            days[day].update(min_hr=_whole(min(values)), max_hr=_whole(max(values)))
    tension: dict[date, list[float]] = defaultdict(list)
    for row in stress:
        if (score := _number(row.get("score"))) is not None:
            tension[_local_day(row)].append(score)
    for day, scores in tension.items():
        days[day]["avg_stress"] = _whole(_mean(scores))
    # The phone and the watch each write a row per day; the larger is the merged count.
    for rows, source_key, column in ((steps, "step_count", "steps"), (calories, "active_calorie", "active_calories")):
        for row in rows:
            day, value = _day_number(row.get("day_time")), _whole(_number(row.get(source_key)))
            if day and value is not None:
                days[day][column] = max(value, days[day].get(column) or 0)

    sessions = _activities(export, exercise, zone4, report)
    fitness = {_day: value for s in sessions if (value := s.pop("vo2max")) for _day in [s["start_time"].date()]}

    loaded_at = datetime.now()
    conn.execute("BEGIN")
    try:
        for table, rows in (
            ("daily", [{"date": day, **row} for day, row in days.items() if any(v is not None for v in row.values())]),
            ("sleep", list(nights.values())),
            ("hrv", hrv),
            ("activities", list({s["activity_id"]: s for s in sessions}.values())),
            ("user_metrics", [{"date": d, "metric": "vo2max", "value": v} for d, v in fitness.items()]),
        ):
            report.written[table] = _upsert(conn, table, rows, loaded_at, SOURCE)
        for name, (file, seen) in files.items():
            conn.execute("INSERT INTO load_log VALUES (?, ?, ?, ?, ?, ?)", [loaded_at, name, file, seen, None, ""])
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return report


def _rounded(value: float | None) -> float | None:
    return None if value is None else round(value, 1)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Load a Samsung Health personal-data export into its own DuckDB file.")
    parser.add_argument("export", type=Path, help="the export folder, or a zip of it")
    parser.add_argument("--zone4", type=int, required=True, metavar="BPM",
                        help="where your heart-rate zone 4 starts; 20 minutes above it makes a session hard")
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    args = parser.parse_args()
    if not 90 <= args.zone4 <= 210:
        parser.error("--zone4 is a heart rate in beats a minute, e.g. 153")
    try:
        with connect(args.db) as conn:
            report = load(args.export, conn, args.zone4)
    except ExportError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    print(f"loaded {args.export} into {args.db}")
    for table, count in report.written.items():
        print(f"  {table:<13} {count:>6} rows")
    for name in report.missing_tables:
        print(f"  not in this export: {name}")
    for text in report.notes:
        print(f"  note: {text}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

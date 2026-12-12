"""The Samsung Health importer, on a hand-written export whose answers are known."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

from db import connect
from loader import load_samsung
from loader.load_samsung import ExportError, load
from tests.samsung_export import Writer, build, ms

HR, EX = "com.samsung.health.heart_rate.", "com.samsung.health.exercise."
LIGHT, DEEP, REM, AWAKE = 40002, 40003, 40004, 40001
NIGHT = [(LIGHT, 200), (DEEP, 70), (REM, 90), (AWAKE, 20)]


@pytest.fixture()
def run(tmp_path: Path):
    """Save a Writer's export, load it, and query the result."""
    def go(writer: Writer, zone4: int = 150):
        conn = connect(tmp_path / "samsung.duckdb")
        go.report = load(writer.save(tmp_path / "export.zip"), conn, zone4)

        def rows(sql: str) -> list[tuple]:
            return conn.execute(sql).fetchall()
        return rows
    return go


def test_a_night_is_dated_by_the_local_day_of_waking(run):
    w = Writer()
    w.night(datetime(2026, 11, 4, 23, 10), datetime(2026, 11, 5, 5, 30), NIGHT, score=81)
    rows = run(w)("SELECT date, sleep_start, sleep_end, total_min, deep_min, light_min, rem_min, awake_min, "
                  "sleep_score, validation, source FROM sleep")
    # In UTC this night ran 17:40 to 00:00, and a UTC reading would misdate both ends.
    assert rows == [(date(2026, 11, 5), datetime(2026, 11, 4, 23, 10), datetime(2026, 11, 5, 5, 30),
                     360, 70, 200, 90, 20, 81, "DEVICE", "samsung")]


def test_a_night_saved_in_pieces_is_one_night_with_the_combined_score(run):
    w = Writer()
    whole = w.row("com.samsung.shealth.sleep_combined", datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 6), sleep_score=77)
    w.night(datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 2), [(LIGHT, 180)], score=40, combined_id=whole)
    w.night(datetime(2026, 11, 5, 2, 30), datetime(2026, 11, 5, 6), [(DEEP, 210)], score=52, combined_id=whole)
    assert run(w)("SELECT total_min, light_min, deep_min, sleep_score FROM sleep") == [(390, 180, 210, 77)]


def test_a_nap_is_not_the_night(run):
    w = Writer()
    w.night(datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 5, 20), NIGHT)
    w.night(datetime(2026, 11, 5, 14), datetime(2026, 11, 5, 14, 40), [(LIGHT, 40)], score=None)
    assert run(w)("SELECT total_min FROM sleep") == [(360,)]
    assert any("naps" in n for n in run.report.notes)


def test_the_phones_copy_of_a_night_gives_way_to_the_watchs(run):
    w = Writer()
    w.night(datetime(2026, 11, 4, 22, 50), datetime(2026, 11, 5, 6), [], score=None)
    w.night(datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 5, 20), NIGHT)
    assert run(w)("SELECT total_min, validation FROM sleep") == [(360, "DEVICE")]


def test_a_hand_typed_night_is_not_trusted(run):
    w = Writer()
    w.night(datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 6), [], score=None)
    assert run(w)("SELECT validation, deep_min FROM sleep") == [("MANUAL", None)]


def test_hrv_is_the_nights_rmssd_and_leaves_the_band_open(run):
    w = Writer()
    bed, wake = datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 5, 20)
    w.night(bed, wake, NIGHT)
    # One evening bin before bed must not count.
    bins = [{"start_time": ms(w.utc(bed)) + m * 60_000, "rmssd": v, "sdnn": 99} for m, v in ((-60, 10), (30, 40), (90, 44), (150, 48))]
    w.binned("com.samsung.health.hrv", bed - timedelta(hours=1), wake, bins)
    assert run(w)("SELECT date, last_night_avg, baseline_low, baseline_high, status FROM hrv") == [
        (date(2026, 11, 5), 44, None, None, None)]


def test_resting_hr_is_the_lowest_half_hour_not_the_lowest_beat(run):
    w = Writer()
    bed, wake = datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 5, 20)
    w.night(bed, wake, NIGHT)
    beats = [60.0] * 120 + [52.0] * 30 + [60.0] * 100
    beats[10] = 38.0  # a lone dropout
    w.binned("com.samsung.shealth.tracker.heart_rate", bed, wake,
             [{"start_time": ms(w.utc(bed)) + i * 60_000, "heart_rate": v} for i, v in enumerate(beats)],
             HR, **{f"{HR}heart_rate": 59, f"{HR}min": 38, f"{HR}max": 71})
    rows = run(w)("SELECT date, resting_hr, min_hr, max_hr, body_battery_high FROM daily ORDER BY date")
    assert rows[-1][:2] == (date(2026, 11, 5), 52)
    assert rows[0] == (date(2026, 11, 4), None, 38, 71, None)


def test_a_session_keeps_its_type_units_and_time_above_zone_4(run):
    w = Writer()
    start = datetime(2026, 11, 5, 0, 30)  # the day before, in UTC
    beats = [{"start_time": ms(w.utc(start)) + i * 10_000, "heart_rate": 160 if i < 150 else 120} for i in range(240)]
    beats.insert(5, {"start_time": beats[0]["start_time"] + 1, "speed": 2.5})  # another channel, same file
    w.binned("com.samsung.shealth.exercise", start, start + timedelta(minutes=40), beats, EX, "live_data", **{
        f"{EX}exercise_type": 1002, f"{EX}duration": 2_400_000, f"{EX}distance": 6000, f"{EX}mean_speed": 2.5,
        f"{EX}mean_heart_rate": 145.4, f"{EX}max_heart_rate": 171, f"{EX}calorie": 410.2})
    rows = run(w)("SELECT start_time, type, duration_min, distance_km, avg_speed_kmh, avg_hr, hard_minutes, aerobic_te, "
                  "recovery_time_hours, activity_id FROM activities")
    assert rows[0][:-1] == (start, "running", 40.0, 6.0, 9.0, 145, 25.0, None, None)
    assert 0 < rows[0][-1] < 2**53  # the browser reads ids as doubles


def test_unnamed_types_and_missing_traces_are_reported_not_hidden(run):
    w = Writer()
    start = datetime(2026, 11, 5, 18)
    w.row("com.samsung.shealth.exercise", start, start + timedelta(minutes=30), EX,
          **{f"{EX}exercise_type": 99999, f"{EX}duration": 1_800_000})
    assert run(w)("SELECT type, hard_minutes FROM activities") == [("other", None)]
    assert any("99999" in n for n in run.report.notes) and any("heart-rate trace" in n for n in run.report.notes)
    assert load_samsung.HRV in run.report.missing_tables


@pytest.mark.parametrize("marker", ["utc", "local"])
def test_steps_land_on_their_day_and_the_larger_source_wins(run, marker):
    w = Writer()
    midnight = datetime(2026, 11, 5)
    stamp = ms(midnight if marker == "utc" else w.utc(midnight))
    w.tables["com.samsung.shealth.tracker.pedometer_day_summary"] = [
        {"day_time": stamp, "step_count": 8100}, {"day_time": stamp, "step_count": 6400}]
    assert run(w)("SELECT date, steps FROM daily") == [(date(2026, 11, 5), 8100)]


def test_local_times_in_the_csv_stop_the_load(run):
    w = Writer(csv_times_local=True)
    bed = datetime(2026, 11, 4, 23)
    w.night(bed, bed + timedelta(minutes=380), NIGHT)
    w.binned("com.samsung.health.hrv", bed, bed + timedelta(minutes=380),
             [{"start_time": ms(w.utc(bed)) + i * 60_000, "rmssd": 40} for i in range(5)])
    with pytest.raises(ExportError, match="local, not UTC"):
        run(w)


def test_two_watches_never_share_a_database(tmp_path, db_file):
    import shutil
    garmin = Path(shutil.copy(db_file, tmp_path / "garmin.duckdb"))
    w = Writer()
    w.night(datetime(2026, 11, 4, 23), datetime(2026, 11, 5, 5, 20), NIGHT)
    with connect(garmin) as conn:
        with pytest.raises(ExportError, match="already holds garmin data"):
            load(w.save(tmp_path / "export.zip"), conn, 150)
        assert conn.execute("SELECT count(*) FROM sleep WHERE date = '2026-11-05'").fetchone() == (0,)


def test_the_dashboard_reads_a_samsung_database(tmp_path, monkeypatch):
    """Loading twice changes nothing, and readiness rests on the three checks Samsung can feed."""
    from fastapi.testclient import TestClient
    from tools.server import app

    end, path = date(2026, 11, 5), tmp_path / "samsung.duckdb"
    export = build(tmp_path / "export.zip", end)
    with connect(path) as conn:
        first = load(export, conn, 150).written
        assert load(export, conn, 150).written == first
        assert conn.execute("SELECT count(*) FROM sleep").fetchone() == (first["sleep"],)
        assert all(count > 20 for table, count in first.items() if table != "user_metrics")
    monkeypatch.setenv("WEARABLE_DB", str(path))
    with TestClient(app) as client:
        assert client.get("/health").json()["sources"] == ["samsung"]
        history = client.get("/dashboard/readiness_history", params={"end_date": "2026-11-05"}).json()["rows"]
    called = [r for r in history if r["colour"] != "insufficient_data"]
    assert len(called) > 20 and all("hrv" in r["missing"] for r in called)

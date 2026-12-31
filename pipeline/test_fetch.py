import datetime as dt
import pandas as pd
import fetch as f


def test_num_keeps_missing_as_none():
    assert f.num(float("nan")) is None and f.num("x") is None and f.num("3") == 3.0


def test_rows_merge_by_period_and_void_fcf_without_capex():
    d1, d2 = pd.Timestamp("2025-12-31"), pd.Timestamp("2026-03-31")
    inc = pd.DataFrame({d2: [10.0, 2.0], d1: [9.0, 1.0]}, index=["Total Revenue", "Operating Income"])
    cf = pd.DataFrame({d2: [5.0, None, 5.0], d1: [4.0, -1.0, 3.0]}, index=["Operating Cash Flow", "Capital Expenditure", "Free Cash Flow"])
    r = f.rows({"i": inc, "b": None, "c": cf})
    assert [x["d"] for x in r] == ["2025-12-31", "2026-03-31"]
    assert r[0]["fcf"] == 3.0 and r[1]["fcf"] is None and r[1]["debt"] is None


def test_distill_sec_latest_filing_wins_and_first_date_kept():
    def fact(v, filed, start="2025-01-01", end="2025-12-31"):
        return dict(start=start, end=end, val=v, filed=filed, form="10-K")
    facts = {"entityName": "X", "facts": {"us-gaap": {
        "Revenues": {"units": {"USD": [fact(100, "2026-02-01"), fact(101, "2026-08-01"), fact(25, "2025-05-01", "2025-01-01", "2025-03-31")]}},
        "EarningsPerShareDiluted": {"units": {"USD/shares": [fact(4.0, "2026-02-01"), fact(2.0, "2026-08-01")]}}}}}
    d = f.distill_sec(facts, "2020-01-01")
    assert d["annual"]["2025-12-31"]["rev"]["Revenues|USD"][:2] == [101, "2026-08-01"]
    assert d["eps"] == [dict(s="2025-01-01", e="2025-12-31", v=2.0, first="2026-02-01", last="2026-08-01")]


def test_quarter_values_direct_and_from_cumulative():
    def fact(v, s, e, filed="2026-08-01"):
        return dict(start=s, end=e, val=v, filed=filed)
    q = f.quarter_values([fact(10, "2026-01-01", "2026-03-31"), fact(25, "2026-01-01", "2026-06-30"),
                          fact(24, "2026-01-01", "2026-06-30", "2026-07-20"), fact(100, "2025-01-01", "2025-12-31")], "2025-01-01")
    assert q["2026-03-31"][0] == 10 and q["2026-06-30"][0] == 15  # 25 - 10, 늦게 신고한 값 우선
    assert "2025-12-31" not in q  # 뺄 9개월 누적이 없으면 만들지 않는다


def test_drop_partial_bar(monkeypatch):
    class Now(dt.datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 30, 11, 0, tzinfo=tz)
    monkeypatch.setattr(f.dt, "datetime", Now)
    df = pd.DataFrame({"Close": [1, 2]}, index=pd.to_datetime(["2026-12-29", "2026-12-30"]))
    assert len(f.drop_partial(df)) == 1


def test_download_refetches_symbols_that_came_back_empty(monkeypatch):
    idx = pd.to_datetime(["2026-12-29", "2026-12-30"])

    def frame(v):
        return pd.concat({k: pd.DataFrame({"Close": x}, index=idx) for k, x in v.items()}, axis=1)
    replies = [frame({"A": [1.0, 2.0], "^TNX": [None, None]}), frame({"^TNX": [4.0, 5.0]})]
    asked = []
    monkeypatch.setattr(f.time, "sleep", lambda s: None)
    monkeypatch.setattr(f.yf, "download", lambda s, **k: asked.append(list(s)) or replies.pop(0))
    df = f.download(["A", "^TNX"], False)
    assert asked == [["A", "^TNX"], ["^TNX"]]
    assert df["^TNX"]["Close"].tolist() == [4.0, 5.0] and df["A"]["Close"].tolist() == [1.0, 2.0]


def test_symbol():
    assert f.ysym("BRK.B") == "BRK-B"

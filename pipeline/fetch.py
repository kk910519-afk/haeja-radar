"""해자레이더 수집기: 공개 원자료를 store/ 에 정규화해 저장한다. 계산은 하지 않는다.

원칙
- 받지 못한 값은 None 으로 둔다. 추정해 채우지 않는다.
- 새로 받지 못한 종목은 이전 파일을 그대로 남긴다(각 파일의 fetched 날짜가 실제 기준일).
"""
from __future__ import annotations
import argparse, datetime as dt, io, json, math, sys, threading, time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import requests
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
UA = {"User-Agent": "HaejaRadar/1.0 (personal research app)"}
WIKI_SP = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"
WIKI_NDX = "https://en.wikipedia.org/wiki/List_of_NASDAQ-100_companies"
ET = ZoneInfo("America/New_York")


def log(*a):
    print(dt.datetime.now().strftime("%H:%M:%S"), *a, flush=True)


def num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) or math.isinf(f) else f


def write_json(path: Path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def read_json(path: Path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


# ---------- 유니버스 ----------
def table(url: str, col: str, minimum: int) -> pd.DataFrame:
    r = requests.get(url, headers=UA, timeout=30)
    r.raise_for_status()
    for t in pd.read_html(io.StringIO(r.text)):
        if col in [str(c) for c in t.columns] and len(t) >= minimum:
            return t
    raise RuntimeError(f"표를 찾지 못함: {url}")


def fetch_universe() -> list[dict]:
    extra = read_json(ROOT / "config/extra_universe.json")
    out: dict[str, dict] = {}
    for _, r in table(WIKI_SP, "GICS Sector", 450).iterrows():
        t = str(r["Symbol"]).strip()
        out[t] = dict(t=t, name=str(r["Security"]).strip(), sector=r["GICS Sector"], sub=r["GICS Sub-Industry"],
                      idx=["SP500"], cik=int(r["CIK"]), em=False)
    for t, name, sector, sub, cik, em in extra["adr"]:
        if t in out:
            out[t]["idx"].append("ADR")
        else:
            out[t] = dict(t=t, name=name, sector=sector, sub=sub, idx=["ADR"], cik=cik, em=em)
    for _, r in table(WIKI_NDX, "Ticker", 90).iterrows():
        t = str(r["Ticker"]).strip()
        if t in out:
            out[t]["idx"].append("NDX")
        else:
            sector, sub, cik = extra["ndx"].get(t, ["미분류", "미분류", None])
            out[t] = dict(t=t, name=str(r["Company"]).strip(), sector=sector, sub=sub, idx=["NDX"], cik=cik, em=False)
    return sorted(out.values(), key=lambda x: x["t"])


def ysym(t: str) -> str:
    return t.replace(".", "-")


# ---------- 가격 ----------
def drop_partial(df: pd.DataFrame) -> pd.DataFrame:
    """장중에 실행하면 마지막 행은 확정 종가가 아니므로 버린다."""
    now = dt.datetime.now(ET)
    if len(df) and df.index[-1].date() == now.date() and now.time() < dt.time(16, 20):
        return df.iloc[:-1]
    return df


def empty_symbols(df: pd.DataFrame, symbols: list[str]) -> list[str]:
    have = set(df.columns.get_level_values(0))
    return [s for s in symbols if s not in have or df[s]["Close"].dropna().empty]


def download(symbols: list[str], actions: bool, threads: int | bool = 8) -> pd.DataFrame:
    """야후는 일부 종목만 조용히 비워 돌려주기도 한다. 빈 종목은 하나씩 다시 받는다."""
    df = _download(symbols, actions, threads)
    for attempt in range(3):
        miss = empty_symbols(df, symbols)
        if not miss or len(miss) > 20:
            break
        log("빈 종목 다시 받기", miss)
        time.sleep(3 * (attempt + 1))
        try:
            more = yf.download(miss, period="5y", interval="1d", auto_adjust=False, actions=actions,
                               group_by="ticker", threads=False, progress=False)
        except Exception as e:  # noqa: BLE001
            log("다시 받기 실패", type(e).__name__)
            continue
        got = [s for s in miss if s not in empty_symbols(more, miss)] if more is not None and len(more) else []
        if got:
            keep = df.loc[:, ~df.columns.get_level_values(0).isin(got)]
            df = pd.concat([keep, more.loc[:, more.columns.get_level_values(0).isin(got)]], axis=1).sort_index()
    return df


def _download(symbols: list[str], actions: bool, threads: int | bool) -> pd.DataFrame:
    last = None
    for attempt in range(4):
        try:
            df = yf.download(symbols, period="5y", interval="1d", auto_adjust=False, actions=actions,
                             group_by="ticker", threads=threads, progress=False)
            if df is not None and len(df):
                return df
        except Exception as e:  # noqa: BLE001
            last = e
        time.sleep(15 * (attempt + 1))
    raise RuntimeError(f"가격 내려받기 실패: {last}")


def fetch_prices(universe: list[dict], currencies: set[str], old: dict | None) -> dict:
    # 첫 요청은 스레드 하나로: yfinance 캐시 DB를 여러 스레드가 동시에 만들면 잠긴다
    need = ["^GSPC", "^TNX", "KRW=X"]
    mk = download(need, False, threads=False)
    if empty_symbols(mk, need):
        raise SystemExit(f"지수·금리·환율을 받지 못해 저장하지 않음: {empty_symbols(mk, need)}")
    spx = drop_partial(mk["^GSPC"]["Close"].dropna().to_frame())["Close"]
    dates = [d.strftime("%Y-%m-%d") for d in spx.index]
    idx = pd.Index(dates)

    def series(s: pd.Series, ffill=False):
        s = s.dropna()
        s.index = [d.strftime("%Y-%m-%d") for d in s.index]
        s = s[~s.index.duplicated(keep="last")]
        if ffill:  # 환율·금리는 휴장일이 달라 직전 고시값을 쓴다
            s = s.reindex(sorted(set(s.index) | set(idx))).ffill()
        return [num(v) for v in s.reindex(idx)]

    def rnd(a, n):
        return [None if v is None else round(v, n) for v in a]

    closes, splits = {}, {}
    syms = [ysym(u["t"]) for u in universe]
    back = {ysym(u["t"]): u["t"] for u in universe}
    for i in range(0, len(syms), 70):
        part = syms[i:i + 70]
        df = download(part, True)
        for s in part:
            try:
                d = df[s]
                c = series(d["Close"])
            except KeyError:
                continue
            if sum(v is not None for v in c) < 20:
                continue
            closes[back[s]] = rnd(c, 4)
            sp = d["Stock Splits"].dropna()
            splits[back[s]] = [[k.strftime("%Y-%m-%d"), float(v)] for k, v in sp.items() if v and v > 0]
        log(f"가격 {min(i + 70, len(syms))}/{len(syms)} (성공 {len(closes)})")
        time.sleep(1.5)

    missing = [u["t"] for u in universe if u["t"] not in closes]
    if missing and old:
        m = {d: k for k, d in enumerate(old["dates"])}
        for t in missing:
            o = old["closes"].get(t)
            if o:
                closes[t] = [o[m[d]] if d in m else None for d in dates]
                splits[t] = old["splits"].get(t, [])
    fx = {"KRW": rnd(series(mk["KRW=X"]["Close"], True), 4)}
    cur = sorted(c for c in currencies if c and c not in ("USD", "KRW"))
    if cur:
        f = download([f"{c}=X" for c in cur], False)
        for c in cur:
            try:
                fx[c] = rnd(series(f[f"{c}=X"]["Close"], True), 6)
            except KeyError:
                log("환율 없음", c)
    return dict(dates=dates, spx=rnd(series(mk["^GSPC"]["Close"]), 2), tnx=rnd(series(mk["^TNX"]["Close"], True), 3),
                fx=fx, closes=closes, splits=splits, missing=missing)


# ---------- 재무 ----------
ROWS = {
    "rev": ("i", ["Total Revenue", "Operating Revenue"]), "gp": ("i", ["Gross Profit"]),
    "ebit": ("i", ["Operating Income", "Total Operating Income As Reported"]),
    "ni": ("i", ["Net Income Common Stockholders", "Net Income"]), "eps": ("i", ["Diluted EPS"]),
    "dsh": ("i", ["Diluted Average Shares"]), "tax": ("i", ["Tax Provision"]), "pti": ("i", ["Pretax Income"]),
    "int": ("i", ["Interest Expense", "Interest Expense Non Operating"]), "ebitda": ("i", ["EBITDA", "Normalized EBITDA"]),
    "ocf": ("c", ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"]),
    "capex": ("c", ["Capital Expenditure"]), "fcf": ("c", ["Free Cash Flow"]),
    "sbc": ("c", ["Stock Based Compensation"]),
    "debt": ("b", ["Total Debt"]),
    "cash": ("b", ["Cash Cash Equivalents And Short Term Investments", "Cash And Cash Equivalents"]),
    "lti": ("b", ["Investmentin Financial Assets"]),
    "eq": ("b", ["Common Stock Equity", "Stockholders Equity"]), "eqt": ("b", ["Total Equity Gross Minority Interest"]),
    "pref": ("b", ["Preferred Stock Equity", "Preferred Stock"]), "minr": ("b", ["Minority Interest"]),
    "assets": ("b", ["Total Assets"]),
}


def rows(frames: dict[str, pd.DataFrame]) -> list[dict]:
    """세 재무제표를 결산일 기준으로 합친다. 오름차순."""
    cols = sorted({c for f in frames.values() if f is not None for c in f.columns})
    out = []
    for c in cols:
        r = {"d": pd.Timestamp(c).strftime("%Y-%m-%d")}
        for k, (kind, names) in ROWS.items():
            f = frames.get(kind)
            v = None
            if f is not None and c in f.columns:
                for n in names:
                    if n in f.index:
                        v = num(f.at[n, c])
                        if v is not None:
                            break
            r[k] = v
        if r["capex"] is None:  # 야후는 설비투자가 비면 FCF에 영업현금흐름을 그대로 넣는다
            r["fcf"] = None
        if r["rev"] is not None or r["ni"] is not None or r["eq"] is not None:
            out.append(r)
    return out


INFO = ["currency", "financialCurrency", "impliedSharesOutstanding", "sharesOutstanding", "marketCap", "trailingEps",
        "forwardEps", "beta", "quoteType", "country", "dividendYield", "earningsTimestampStart", "regularMarketTime"]


def fetch_yahoo(t: str) -> dict:
    k = yf.Ticker(ysym(t))
    info = k.info or {}
    if not info.get("marketCap") and not info.get("quoteType"):
        raise RuntimeError("info 비어 있음")
    annual = rows({"i": k.income_stmt, "b": k.balance_sheet, "c": k.cashflow})
    quarter = rows({"i": k.quarterly_income_stmt, "b": k.quarterly_balance_sheet, "c": k.quarterly_cashflow})
    if not annual:
        raise RuntimeError("연간 재무 비어 있음")
    est = {}
    for name, attr in (("rev", "revenue_estimate"), ("eps", "earnings_estimate")):
        try:
            df = getattr(k, attr)
            for p in ("0y", "+1y"):
                if df is not None and p in df.index:
                    est[f"{name}{p}"] = dict(avg=num(df.at[p, "avg"]), g=num(df.at[p, "growth"]),
                                             n=num(df.at[p, "numberOfAnalysts"]))
        except Exception:  # noqa: BLE001  (추정치가 없는 종목은 흔하다)
            pass
    return dict(info={a: info.get(a) for a in INFO}, annual=annual, quarter=quarter, est=est)


# ---------- SEC ----------
SEC_TAGS = {
    "rev": ["Revenues", "RevenuesNetOfInterestExpense", "RevenueFromContractWithCustomerExcludingAssessedTax",
            "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet",
            "RegulatedAndUnregulatedOperatingRevenue", "Revenue", "RevenueFromContractsWithCustomers"],
    "ni": ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLossAttributableToOwnersOfParent",
           "ProfitLoss"],
    "ocf": ["NetCashProvidedByUsedInOperatingActivities",
            "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations", "CashFlowsFromUsedInOperatingActivities"],
}
# 야후가 비워 둔 분기 칸을 채울 때만 쓰는 항목. 어떤 항목을 믿을지는 src/engine/fill.ts 가 겹치는 분기로 검증해 고른다
QUARTER_TAGS = {
    "rev": SEC_TAGS["rev"], "ni": SEC_TAGS["ni"], "ocf": SEC_TAGS["ocf"],
    "ebit": ["OperatingIncomeLoss"], "gp": ["GrossProfit"],
    "pti": ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
            "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"],
    "tax": ["IncomeTaxExpenseBenefit"],
    "int": ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt"],
    "capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets",
              "PaymentsToAcquireOtherPropertyPlantAndEquipment"],
    "sbc": ["ShareBasedCompensation"],
}
EPS_TAGS = ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "DilutedEarningsLossPerShare"]
_sec_lock = threading.Lock()
_sec_last = [0.0]


def sec_get(url: str):
    with _sec_lock:  # SEC 공정 이용 한도(초당 10건)보다 느리게
        wait = 0.15 - (time.time() - _sec_last[0])
        if wait > 0:
            time.sleep(wait)
        _sec_last[0] = time.time()
    r = requests.get(url, headers=UA, timeout=60)
    r.raise_for_status()
    return r.json()


def days(a: str, b: str) -> int:
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def quarter_values(arr: list[dict], cutoff: str) -> dict[str, list]:
    """신고 사실 목록 → {분기말: [3개월 값, 신고일]}. 누적으로만 신고한 항목(현금흐름 등)은 같은 시작일의 누적끼리 뺀다."""
    span: dict[tuple, tuple] = {}
    for f in arr:
        if "start" in f and f["end"] >= cutoff and ((f["start"], f["end"]) not in span or f["filed"] >= span[f["start"], f["end"]][1]):
            span[f["start"], f["end"]] = (f["val"], f["filed"])
    out = {e: [v, filed] for (s, e), (v, filed) in span.items() if 75 <= days(s, e) <= 105}
    for (s, e), (v, filed) in span.items():
        if e in out or not 160 <= days(s, e) <= 380:
            continue
        for (s0, e0), (v0, _) in span.items():
            if s0 == s and 75 <= days(e0, e) <= 105:
                out[e] = [v - v0, filed]
    return out


def distill_sec(facts: dict, cutoff: str) -> dict:
    """companyfacts 를 연간 합계와 EPS 사실 목록으로 줄인다."""
    pools = [facts.get("facts", {}).get(ns, {}) for ns in ("us-gaap", "ifrs-full")]
    annual: dict[str, dict] = {}
    for key, tags in SEC_TAGS.items():
        for tag in tags:
            for pool in pools:
                for unit, arr in pool.get(tag, {}).get("units", {}).items():
                    if len(unit) != 3:
                        continue
                    for f in arr:
                        if "start" not in f or f["end"] < cutoff or not 340 <= days(f["start"], f["end"]) <= 380:
                            continue
                        slot = annual.setdefault(f["end"], {}).setdefault(key, {})
                        name = f"{tag}|{unit}"  # 같은 항목을 두 통화로 신고하는 회사가 있다
                        prev = slot.get(name)
                        if prev is None or f["filed"] >= prev[1]:
                            slot[name] = [f["val"], f["filed"], unit, f.get("form")]
    eps: dict[tuple, dict] = {}
    for tag in EPS_TAGS:
        for pool in pools:
            for unit, arr in pool.get(tag, {}).get("units", {}).items():
                if unit != "USD/shares":
                    continue
                for f in arr:
                    if "start" not in f or f["end"] < cutoff:
                        continue
                    n = days(f["start"], f["end"])
                    if not (75 <= n <= 105 or 340 <= n <= 380):
                        continue
                    k = (f["start"], f["end"])
                    e = eps.get(k)
                    if e is None:
                        eps[k] = dict(s=f["start"], e=f["end"], v=f["val"], first=f["filed"], last=f["filed"])
                    else:
                        e["first"] = min(e["first"], f["filed"])
                        if f["filed"] >= e["last"]:
                            e["last"], e["v"] = f["filed"], f["val"]
        if eps:
            break
    quarters: dict[str, dict] = {}
    recent = (dt.date.today() - dt.timedelta(days=365 * 2 + 200)).isoformat()
    for key, tags in QUARTER_TAGS.items():
        for tag in tags:
            for pool in pools:
                for unit, arr in pool.get(tag, {}).get("units", {}).items():
                    if len(unit) == 3:
                        for end, v in quarter_values(arr, recent).items():
                            quarters.setdefault(end, {}).setdefault(key, {})[f"{tag}|{unit}"] = v
    shares = []
    for unit, arr in facts.get("facts", {}).get("dei", {}).get("EntityCommonStockSharesOutstanding", {}).get("units", {}).items():
        shares = [[f["end"], f["val"], f["filed"]] for f in arr][-3:]
    return dict(name=facts.get("entityName"), annual=annual, eps=sorted(eps.values(), key=lambda x: (x["e"], x["s"])),
                quarters=quarters, shares=shares)


def fetch_sec(u: dict) -> dict | None:
    if not u.get("cik"):
        return None
    cik = int(u["cik"])
    if "SP500" not in u["idx"]:  # 손으로 적은 CIK는 SEC가 답한 티커와 맞을 때만 신뢰
        sub = sec_get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json")
        if u["t"] not in (sub.get("tickers") or []):
            return dict(cik=cik, error="CIK와 티커 불일치")
    facts = sec_get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json")
    cutoff = (dt.date.today() - dt.timedelta(days=365 * 7)).isoformat()
    return dict(cik=cik, fetched=dt.date.today().isoformat(), **distill_sec(facts, cutoff))


# ---------- 실행 ----------
class Limiter:
    """야후가 요청을 제한하면 모두 함께 쉬고, 계속 막히면 멈춘다."""
    def __init__(self):
        self.lock, self.until, self.hits, self.stop = threading.Lock(), 0.0, 0, False

    def wait(self):
        while time.time() < self.until:
            time.sleep(1)

    def hit(self):
        with self.lock:
            if time.time() < self.until:
                return
            self.hits += 1
            self.until = time.time() + min(45 * self.hits, 180)
            log(f"요청 제한 {self.hits}회째, 대기")
            if self.hits >= 8:
                self.stop = True


def fetch_one(u: dict, store: Path, lim: Limiter) -> str:
    path = store / "raw" / f"{u['t']}.json"
    old = read_json(path, {})
    y = None
    for _ in range(3):
        if lim.stop:
            return "stop"
        lim.wait()
        try:
            y = fetch_yahoo(u["t"])
            break
        except Exception as e:  # noqa: BLE001
            msg = f"{type(e).__name__} {e}"
            if "RateLimit" in msg or "Too Many" in msg or "429" in msg:
                lim.hit()
            else:
                time.sleep(2)
    if y is None:
        return "fail"
    sec = old.get("sec")
    try:
        s = fetch_sec(u)
        sec = s or sec
    except Exception as e:  # noqa: BLE001
        if not sec:
            sec = dict(cik=u.get("cik"), error=f"{type(e).__name__}")
    write_json(path, dict(t=u["t"], fetched=dt.date.today().isoformat(), **y, sec=sec))
    return "ok"


def sec_only(u: dict, store: Path) -> str:
    """재무는 그대로 두고 SEC 자료만 다시 받는다."""
    path = store / "raw" / f"{u['t']}.json"
    raw = read_json(path)
    if not raw or not u.get("cik"):
        return "skip"
    try:
        raw["sec"] = fetch_sec(u)
        write_json(path, raw)
        return "ok"
    except Exception as e:  # noqa: BLE001
        log("SEC 실패", u["t"], type(e).__name__, getattr(getattr(e, "response", None), "status_code", ""))
        return "fail"


def pick(universe, store: Path, budget: int, full: bool, again: bool = False):
    """오래된 순서로 budget 만큼. 새 실적이 나왔을 종목을 먼저 고른다."""
    today = dt.date.today()
    scored = []
    for u in universe:
        r = read_json(store / "raw" / f"{u['t']}.json")
        if not r:
            scored.append((0, "", u))
            continue
        if full:
            scored.append((2, r["fetched"], u))
            continue
        ts = r["info"].get("earningsTimestampStart")
        due = ts and dt.date.fromtimestamp(ts) < today and r["fetched"] <= (dt.date.fromtimestamp(ts) + dt.timedelta(days=3)).isoformat()
        if again or r["fetched"] < today.isoformat():
            scored.append((1 if due else 2, r["fetched"], u))
    scored.sort(key=lambda x: (x[0], x[1], x[2]["t"]))
    return [s[2] for s in scored][: None if full else budget]


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--store", default="store")
    p.add_argument("--budget", type=int, default=130, help="하루에 재무를 새로 받을 종목 수")
    p.add_argument("--full", action="store_true")
    p.add_argument("--resume", action="store_true", help="오늘 받은 종목은 건너뛴다")
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--skip-prices", action="store_true")
    p.add_argument("--again", action="store_true", help="오늘 이미 받은 재무도 다시 받는다")
    p.add_argument("--sec-only", action="store_true", help="SEC 자료만 다시 받고 끝낸다")
    a = p.parse_args(argv)
    store = Path(a.store)
    upath, ppath = store / "universe.json", store / "prices.json"

    try:
        universe = fetch_universe()
        write_json(upath, dict(fetched=dt.date.today().isoformat(), items=universe))
    except Exception as e:  # noqa: BLE001
        old = read_json(upath)
        if not old:
            raise
        log("유니버스 갱신 실패, 이전 목록 사용:", e)
        universe = old["items"]
    log("유니버스", len(universe))

    if a.sec_only:
        with ThreadPoolExecutor(a.workers) as ex:
            r = list(ex.map(lambda u: sec_only(u, store), universe))
        log("SEC만 갱신", {k: r.count(k) for k in set(r)})
        return
    todo = pick(universe, store, a.budget, a.full, a.again)
    if a.resume:
        today = dt.date.today().isoformat()
        todo = [u for u in todo if (read_json(store / "raw" / f"{u['t']}.json") or {}).get("fetched") != today]
    lim, res = Limiter(), {}
    with ThreadPoolExecutor(a.workers) as ex:
        futs = {ex.submit(fetch_one, u, store, lim): u["t"] for u in todo}
        for i, f in enumerate(as_completed(futs), 1):
            res[futs[f]] = f.result()
            if i % 40 == 0 or i == len(futs):
                log(f"재무 {i}/{len(futs)}", {k: list(res.values()).count(k) for k in set(res.values())})
    bad = sorted(t for t, r in res.items() if r != "ok")
    if bad:
        log("재무 실패:", ", ".join(bad))

    if not a.skip_prices:
        cur = set()
        for f in (store / "raw").glob("*.json"):
            cur.add(read_json(f)["info"].get("financialCurrency"))
        prices = fetch_prices(universe, cur, read_json(ppath))
        if len(prices["closes"]) - len(prices["missing"]) < 400:
            raise SystemExit("새 가격을 받은 종목이 400개 미만이라 저장하지 않음")
        write_json(ppath, prices)
        log("가격 기준일", prices["dates"][-1], "종목", len(prices["closes"]), "누락", prices["missing"])
    write_json(store / "run.json", dict(at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                                        refreshed=sum(r == "ok" for r in res.values()), failed=bad))


if __name__ == "__main__":
    sys.exit(main())

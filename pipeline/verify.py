"""무작위 10종목을 별도 출처와 대조한다. 종가·시총·최근 12개월 매출은 CNBC 공개 시세, 연간 매출은 SEC 신고.
사용: python pipeline/verify.py [난수 씨앗]"""
import json, random, sys
from pathlib import Path
import requests

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
seed = int(sys.argv[1]) if len(sys.argv) > 1 else 20261231
rows = json.loads((ROOT / "public/data/index.json").read_text(encoding="utf-8"))["rows"]
pick = random.Random(seed).sample(sorted(r["t"] for r in rows), 10)
r = requests.get("https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol", timeout=30, headers={"User-Agent": "HaejaRadar/1.0 (personal research app)"},
                 params=dict(symbols="|".join(pick), requestMethod="itv", noform=1, partnerId=2, fund=1, exthrs=1, output="json"))
r.raise_for_status()
q = {x["symbol"]: x for x in r.json()["FormattedQuoteResult"]["FormattedQuote"]}


def n(s):
    if not s: return None
    s = str(s).replace(",", "").strip(); m = {"T": 1e12, "B": 1e9, "M": 1e6}.get(s[-1], 1)
    try: return float(s.rstrip("TBM")) * m
    except ValueError: return None


def d(a, b): return None if a is None or not b else a / b - 1
def p(v): return "  확인 불가" if v is None else f"{v*100:+9.2f}%"
def b(v): return "확인 불가" if v is None else f"{v/1e9:,.2f}"


print(f"난수 씨앗 {seed}, 대상 {len(rows)}종목. 단위: 시총·매출은 십억 달러(연간 매출은 신고 통화 십억)")
print(f"{'종목':8}{'앱 종가':>10}{'CNBC':>10}{'오차':>10} |{'앱 시총':>10}{'CNBC':>10}{'오차':>10} |{'앱 TTM매출':>11}{'CNBC':>10}{'오차':>10} |{'연매출 앱':>11}{'SEC':>10}{'오차':>10}  결산")
worst = 0.0
for t in pick:
    s = json.loads((ROOT / f"public/data/s/{t}.json").read_text(encoding="utf-8")); c = q.get(t, {})
    px, cap, rev = n(c.get("last")), n(c.get("mktcapView")), n(c.get("revenuettm"))
    sec = next((x for x in s["sec"]["rows"] if x["label"] == "매출"), None)
    e = d(s["price"], px); worst = max(worst, abs(e)) if e is not None else 9
    print(f"{t:8}{s['price']:>10.2f}{px or 0:>10.2f}{p(e)} |{b(s['mcap']):>10}{b(cap):>10}{p(d(s['mcap'], cap))} |{b(s['ttm']['rev']):>11}{b(rev):>10}{p(d(s['ttm']['rev'], rev))} |{b(sec and sec['yahoo']):>11}{b(sec and sec['sec']):>10}{p(sec and sec['diff'])}  {s['ttm']['basis']} {s['ttm']['d']} / {s['sec'].get('end','-')} {s['cur']}  주식수 {s['shares']/1e6:,.0f}M vs {c.get('sharesout')} [{c.get('last_timedate')}]")
print(f"종가 최대 오차 {worst*100:.3f}% -> {'통과' if worst <= 0.01 else '실패'} (기준 1%)")

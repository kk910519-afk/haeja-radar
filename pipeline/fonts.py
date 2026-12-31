"""화면에 실제로 쓰는 글자만 남긴 글꼴을 만든다(OFL). 문구를 크게 바꿨을 때만 다시 실행: python pipeline/fonts.py"""
import json, sys
from pathlib import Path
import requests
from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
SRC = {"batang-700": "gowunbatang/GowunBatang-Bold.ttf", "sans-400": "ibmplexsanskr/IBMPlexSansKR-Regular.ttf", "sans-600": "ibmplexsanskr/IBMPlexSansKR-SemiBold.ttf"}
text = set(map(chr, range(0x20, 0x7F))) | set("₩−×÷·…‘’“”~éüñöãôáíó’–—±%→←")
for p in [*ROOT.glob("src/**/*.ts*"), ROOT / "config/names_ko.txt", ROOT / "index.html"]:
    text |= set(p.read_text(encoding="utf-8"))
uni = ROOT / "store/universe.json"
if uni.exists():
    text |= set(json.dumps(json.loads(uni.read_text(encoding="utf-8")), ensure_ascii=False))
cache = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / ".fonts"
cache.mkdir(parents=True, exist_ok=True)
for out, src in SRC.items():
    f = cache / Path(src).name
    if not f.exists():
        r = requests.get(f"https://github.com/google/fonts/raw/main/ofl/{src}", timeout=120)
        r.raise_for_status()
        f.write_bytes(r.content)
    o = subset.Options(flavor="woff2", layout_features=["kern", "liga", "tnum", "lnum", "calt"], hinting=False, desubroutinize=True)
    font = subset.load_font(str(f), o)
    s = subset.Subsetter(o)
    s.populate(text="".join(t for t in text if t.isprintable()))
    s.subset(font)
    for n in font["name"].names:  # "Plex"는 예약된 이름이라 고친 글꼴에는 쓸 수 없다(OFL 3조). 저작권 표시(0번)는 남긴다
        if n.nameID != 0 and "Plex" in n.toUnicode():
            n.string = n.toUnicode().replace("IBM Plex Sans KR", "Haeja Sans").replace("IBMPlexSansKR", "HaejaSans").replace("IBM Plex", "Haeja").replace("Plex", "Haeja")
    dst = ROOT / f"public/fonts/{out}.woff2"
    subset.save_font(font, str(dst), o)
    print(out, f"{dst.stat().st_size / 1024:.0f}KB", len(font.getGlyphOrder()), "글리프")

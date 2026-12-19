"""Знімає «екрани терміналу»: запускає РЕАЛЬНІ команди проєкту й малює їхній вивід як вікно PowerShell.
   python tools/make_term_screens.py   -> docs/screens/term-*.png
(Потрібні: Node.js, залежності npm, Slither у PATH.)"""
import os
import re
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8")
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "screens")
os.makedirs(OUT, exist_ok=True)
os.chdir(ROOT)
ENV = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1", NO_COLOR="1", FORCE_COLOR="0")
FONT = ImageFont.truetype(r"C:\Windows\Fonts\consola.ttf", 20)
BOLD = ImageFont.truetype(r"C:\Windows\Fonts\consolab.ttf", 20)
UI = ImageFont.truetype(r"C:\Windows\Fonts\segoeui.ttf", 17)
W_CHARS = 120
LH = 27
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def run(cmd):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace", env=ENV, cwd=ROOT)
    text = ANSI.sub("", (r.stdout or "") + (r.stderr or ""))
    lines = [l for l in text.splitlines() if "injected env" not in l]
    return lines


def wrap(lines):
    out = []
    for ln in lines:
        ln = ln.rstrip("\r\n").replace("\t", "    ")
        if not ln:
            out.append("")
        while ln:
            out.append(ln[:W_CHARS])
            ln = ln[W_CHARS:]
            if ln:
                ln = "  " + ln
    return out


def color(line):
    l = line.lower()
    if "√" in line or "passing" in l or "0 result(s)" in l or "компільовано" in l or "compiled" in l:
        return (120, 220, 120)
    if "failing" in l or "error" in l or "✖" in line:
        return (240, 100, 100)
    if line.startswith("Detector:") or "high" in l and "detector" in l:
        return (255, 190, 90)
    if line.startswith("-") or line.startswith("=") or line.startswith("File ") or line.startswith("All files"):
        return (110, 190, 255)
    return (215, 215, 215)


def render(name, command, lines, title="Windows PowerShell"):
    body = wrap([f"PS C:\\pz2> {command}", ""] + lines)
    h = 40 + LH * len(body) + 24
    w = 24 + int(FONT.getlength("M") * W_CHARS) + 24
    img = Image.new("RGB", (w, h), (30, 30, 34))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, w, 36], fill=(52, 52, 58))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse([14 + i * 22, 11, 26 + i * 22, 23], fill=c)
    d.text((100, 7), title, font=UI, fill=(200, 200, 200))
    y = 48
    for i, ln in enumerate(body):
        d.text((14, y), ln, font=BOLD if i == 0 else FONT, fill=(255, 224, 130) if i == 0 else color(ln))
        y += LH
    img.save(os.path.join(OUT, name + ".png"))
    print("збережено", name, len(body), "рядків")


def read(path):
    raw = open(os.path.join(ROOT, path), "rb").read()
    # Tee-Object у Windows PowerShell 5.1 пише UTF-16 (з BOM), звіт газу - UTF-8
    enc = "utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig"
    return raw.decode(enc, errors="replace").splitlines()


def clean_slither(lines):
    # прибираємо службові рядки PowerShell (NativeCommandError) і повідомлення hardhat clean/compile
    drop = ("'npx hardhat", "slither :", "At line", "+", "INFO:Detectors:")
    body = [l for l in lines if l.strip() and not l.strip().startswith(drop)]
    return body


if __name__ == "__main__":
    # 1. тести (усі 39) - у двох зображеннях
    t = [l for l in run("npx hardhat test") if l.strip()]
    ok = [i for i, l in enumerate(t) if "passing" in l]
    mid = len(t) // 2
    # ділимо по межі групи (рядок без відступу «√»)
    cut = next(i for i in range(mid, len(t)) if not t[i].startswith("    "))
    render("term-tests-1", "npx hardhat test", t[:cut])
    render("term-tests-2", "npx hardhat test  (продовження)", t[cut:])

    # 2. тест атаки окремо
    render("term-attack", "npx hardhat test test/attack.test.js", [l for l in run("npx hardhat test test/attack.test.js") if l.strip()])

    # 3. покриття
    cov = [l for l in run("npx hardhat coverage") if l.strip()]
    start = next(i for i, l in enumerate(cov) if l.startswith("----") and "|" in l)
    render("term-coverage", "npx hardhat coverage", cov[start - 1 : start + 15])

    # 4. Slither: до і після
    render("term-slither-before", "slither .   (до виправлень / пояснень)", clean_slither(read("docs/slither-before.txt")))
    sl = run('slither . --filter-paths "node_modules|contracts/test|contracts/vulnerable"')
    render("term-slither-after", "slither .   (після)", [l for l in sl if l.strip()])

    # 5. газ
    render("term-gas-before", "REPORT_GAS=true npx hardhat test   (версія v1, до оптимізацій)", [l for l in read("docs/gas-before.txt")][:42])
    render("term-bench", "npx hardhat run bench/gas.js   (до -> після)",
           ["ДО оптимізацій (v1):"] + read("docs/gas-bench-before.txt") + ["", "ПІСЛЯ оптимізацій (v2):"] + read("docs/gas-bench-after.txt"))

    # 6. локальне розгортання
    render("term-deploy-local", "npx hardhat run scripts/deploy.js --network localhost", read("docs/deploy-localhost-output.txt")[:14])

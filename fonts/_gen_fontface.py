from fontTools.ttLib import TTFont
import os

base = os.path.dirname(os.path.abspath(__file__))


def ur_for(prefix, i):
    p = os.path.join(base, prefix + "-%d.woff2" % i)
    f = TTFont(p)
    cps = sorted(f.getBestCmap().keys())
    f.close()
    ranges = []
    s = cps[0]
    prev = cps[0]
    for c in cps[1:]:
        if c == prev + 1:
            prev = c
        else:
            ranges.append((s, prev))
            s = c
            prev = c
    ranges.append((s, prev))
    out = []
    for a, b in ranges:
        out.append(("U+%04X" % a) if a == b else ("U+%04X-%04X" % (a, b)))
    return ", ".join(out)


jobs = [
    ('"Pretendard Variable"', "45 930", "pretendard-variable"),
    ('"Noto Serif KR"', "400", "noto-serif-kr-400"),
    ('"Noto Serif KR"', "600", "noto-serif-kr-600"),
    ('"Noto Serif KR"', "900", "noto-serif-kr-900"),
]

lines = []
for fam, w, prefix in jobs:
    for i in range(8):
        lines.append("@font-face {")
        lines.append("  font-family: %s;" % fam)
        lines.append("  font-style: normal;")
        lines.append("  font-weight: %s;" % w)
        lines.append("  font-display: swap;")
        lines.append('  src: url("fonts/%s-%d.woff2") format("woff2");' % (prefix, i))
        lines.append("  unicode-range: %s;" % ur_for(prefix, i))
        lines.append("}")
        lines.append("")

out_path = os.path.join(base, "_fontface.css")
with open(out_path, "w", encoding="utf-8", newline="\n") as fh:
    fh.write("\n".join(lines))
print("wrote", out_path, "faces=", len(lines) // 9)

#!/usr/bin/env python3
# 설계 인덱스(docs/design/README.md §3 표)를 WBS.md 관련 ID 열에서 생성한다.
# 기준은 WBS.md(진행 기록)이고 인덱스는 그 뷰다. verify-trace.sh §11·§15가 뷰와 기준을 대조한다.
import re, pathlib
wbs, lst = pathlib.Path("docs/WBS.md"), pathlib.Path("docs/usecase/README.md")

def ids_of(cell):
    out = []
    for part in cell.replace(",", " ").split():
        m = re.match(r"^((FR|NFR)-[A-Z]+)-([0-9]{2})~([0-9]{2})$", part)
        if m:
            pre, i, hi = m.group(1), int(m.group(3)), int(m.group(4))
            while i <= hi: out.append("%s-%02d" % (pre, i)); i += 1
        elif re.match(r"^(FR|NFR)-[A-Z]+-[0-9]{2}$", part) or re.match(r"^C-[0-9]{2}$", part):
            out.append(part)
    return out

def key(x):
    pre, num = x.split(".")
    return (int(pre.split("-")[1]), int(num))

def show(s):
    ids = sorted(s, key=key)
    if not ids: return "—"
    parts, i = [], 0
    while i < len(ids):
        j = i
        while j + 1 < len(ids) and ids[j+1].split(".")[0] == ids[i].split(".")[0] and int(ids[j+1].split(".")[1]) == int(ids[j].split(".")[1]) + 1:
            j += 1
        if j - i >= 2:
            parts.append("%s.%s~%s" % (ids[i].split(".")[0], ids[i].split(".")[1], ids[j].split(".")[1]))
            i = j + 1
        else:
            parts.append(ids[i]); i += 1
    return ", ".join(parts)

rows = [line for line in lst.read_text(encoding="utf-8").split("\n") if re.match(r"^\| (FR|NFR|C)-[A-Z]*-?[0-9]{2} \|", line)]
claims = {}
for line in wbs.read_text(encoding="utf-8").split("\n"):
    if not line.startswith("| WBS-"): continue
    cells = line.split("|")
    wid, rel = cells[1].strip(), cells[4]
    for rid in ids_of(rel):
        claims.setdefault(rid, {}).setdefault(wid.split(".")[0].split("-")[1], set()).add(wid)

for line in rows:
    rid = line.split("|")[1].strip()
    cell = line.split("|")[2]
    u = re.search(r"UC-[A-Z]+-[0-9]{2}", cell)
    if u: uc = u.group(0)
    elif re.match(r"^(모든|전체)", cell.strip()): uc = cell.strip().split("(")[0].strip()
    else: uc = "유스케이스 밖"
    c = claims.get(rid, {})
    other = set()
    for st in ("1", "3", "4", "5"): other |= c.get(st, set())
    print("| %s | %s | %s | %s |" % (rid, uc, show(c.get("2", set())), show(other)))

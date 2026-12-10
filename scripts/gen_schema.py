import re, json, sys, glob
src = "".join(open(f).read() for f in sorted(glob.glob(sys.argv[1] + "/*.sql")))
tables = {}
for m in re.finditer(r"create table public\.(\w+) \((.*?)\n\);", src, re.S):
    name, body = m.group(1), re.sub(r"--[^\n]*", "", m.group(2))
    t = {"cols": [], "num": [], "bool": [], "json": [], "arr": [], "defaults": {}}
    # split columns on commas at depth 0
    parts, depth, cur = [], 0, ""
    for ch in body:
        if ch == "(": depth += 1
        if ch == ")": depth -= 1
        if ch == "," and depth == 0: parts.append(cur); cur = ""
        else: cur += ch
    parts.append(cur)
    for p in parts:
        p = re.sub(r"--.*", "", p).strip()
        if not p or p.split()[0] in ("unique", "primary", "check", "constraint", "foreign"): continue
        mm = re.match(r"(\w+)\s+([\w\[\]]+(?:\([\d, ]+\))?(?:\[\])?)(.*)", p, re.S)
        if not mm: continue
        col, typ, rest = mm.groups()
        t["cols"].append(col)
        typl = typ.lower()
        if typl.endswith("[]"): t["arr"].append(col)
        elif typl.startswith(("numeric", "int", "bigint", "bigserial", "smallint", "real", "double")): t["num"].append(col)
        elif typl.startswith("boolean"): t["bool"].append(col)
        elif typl.startswith("jsonb"): t["json"].append(col)
        d = re.search(r"\bdefault\s+('(?:[^']|'')*'(?:::\w+)?|[\w.()]+(?:\([^)]*\))?)", rest)
        if d and col not in ("id",):
            v = d.group(1)
            if v.startswith("'"):
                s = re.sub(r"::\w+$", "", v)[1:-1].replace("''", "'")
                if typl.startswith("jsonb"): val = json.loads(s)
                elif typl.endswith("[]"): val = []
                else: val = s
            elif v in ("true", "false"): val = v == "true"
            elif re.match(r"^-?\d+(\.\d+)?$", v): val = float(v) if "." in v else int(v)
            elif v.startswith("now"): val = "$now"
            elif v.startswith("current_date"): val = "$today"
            elif v.startswith("gen_random_uuid"): val = "$uuid"
            elif v.startswith("auth.uid"): val = "$uid"
            else: val = None
            if val is not None: t["defaults"][col] = val
    tables[name] = t
print("// Gegenereerd uit het oorspronkelijke SQL-schema: kolomtypes en standaardwaarden per collectie.")
print("export const SCHEMA: Record<string, { cols: string[]; num: string[]; bool: string[]; json: string[]; arr: string[]; defaults: Record<string, unknown> }> = " + json.dumps(tables, ensure_ascii=False) + ";")

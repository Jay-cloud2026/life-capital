"""Build the active five-digit district list from code.go.kr's full-code ZIP."""

import json
from pathlib import Path
import sys
from zipfile import ZipFile

with ZipFile(sys.argv[1]) as archive:
    table = archive.read(archive.namelist()[0]).decode("cp949")

districts = {}
for line in table.splitlines()[1:]:
    code, name, status = line.split("\t")[:3]
    if status == "존재" and code.endswith("00000") and not code.endswith("00000000"):
        districts[code[:5]] = name

# Cities with non-autonomous districts are requested by district in RTMS.
parents = {name.rsplit(" ", 1)[0] for name in districts.values() if " " in name}
result = [[code, name] for code, name in sorted(districts.items()) if name not in parents]
destination = Path(__file__).resolve().parents[1] / "src/data/propertyRegions.json"
destination.write_text("[\n" + ",\n".join(json.dumps(row, ensure_ascii=False) for row in result) + "\n]\n")

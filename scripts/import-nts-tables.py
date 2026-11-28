"""Generate application data from hash-verified, public HomeTax XLSX downloads.

Usage: python3 scripts/import-nts-tables.py <2024.xlsx> <2026.xlsx>
No third-party package, credentials, private payslips or arbitrary formula evaluation.
"""
import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
EXPECTED = {
    "2024": "ccb2607de97e64c4828396dec53fb90acf8dd9ed9cf6770d598aa9b83219ca53",
    "2026": "7b5acca8405fc40ddcc8524db65f067eb5eff267b5a8c2d1b2fde2c129490346",
}

def read_table(path, year):
    content = Path(path).read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    if digest != EXPECTED[year]:
        raise ValueError("Official file hash differs; review the source before updating this generator.")
    with zipfile.ZipFile(path) as archive:
        strings = ["".join(n.itertext()) for n in ET.fromstring(archive.read("xl/sharedStrings.xml")).findall("s:si", NS)]
        root = ET.fromstring(archive.read("xl/worksheets/sheet2.xml"))
        rows = []
        point = None
        for node in root.findall(".//s:sheetData/s:row", NS):
            cells = {}
            for cell in node.findall("s:c", NS):
                value = cell.find("s:v", NS)
                if value is not None:
                    cells["".join(c for c in cell.attrib["r"] if c.isalpha())] = strings[int(value.text)] if cell.attrib.get("t") == "s" else value.text
            if cells.get("A") == "10,000천원":
                point = [int(cells[col]) for col in "CDEFGHIJKLM"]
            elif cells.get("A", "").isdigit() and cells.get("B", "").isdigit():
                taxes = [0 if cells[col] == "-" else int(cells[col]) for col in "CDEFGHIJKLM"]
                rows.append([int(cells["A"]) * 1000, int(cells["B"]) * 1000, *taxes])
        if len(rows) != 646 or len(point or []) != 11:
            raise ValueError("Unexpected official table structure.")
        if rows[0][0] != 770000 or rows[-1][1] != 10000000:
            raise ValueError("Unexpected salary range.")
        if any(rows[i][0] != rows[i-1][1] for i in range(1, len(rows))):
            raise ValueError("Official salary bands are not consecutive.")
        source_notes = "\n".join(strings)
        credits = [20830, 45830, 33330] if year == "2026" else [12500, 29160, 25000]
        for value in credits:
            if f"{value:,}" not in source_notes:
                raise ValueError("Child-credit source notes do not match.")
        return {"sha256": digest, "sourceFilename": f"근로소득 간이세액표_{year}.03.01.xlsx", "bands": rows, "tenMillionTaxes": point, "childCredits": credits}

if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: import-nts-tables.py <2024.xlsx> <2026.xlsx>")
    result = {"sourceUrl": "https://hometax.go.kr/websquare/websquare.html?w2xPath=/ui/pp/index_pp.xml&tmIdx=41&tm2lIdx=4106000000&tm3lIdx=4106030000", "verifiedOn": "2026-11-28", "tables": {year: read_table(path, year) for year, path in zip(("2024", "2026"), sys.argv[1:])}}
    target = Path(__file__).resolve().parents[1] / "src/data/ntsWithholding.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Generated {target}: 646 official bands + 10-million reference point per version; hashes verified.")

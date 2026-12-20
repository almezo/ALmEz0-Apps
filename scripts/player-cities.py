"""Build the compact city index from GeoNames cities15000.zip and LY.zip (CC BY 4.0).
Pass the directory with the two downloads from https://download.geonames.org/export/dump/ .
"""
import sys, gzip, re
from pathlib import Path
from zipfile import ZipFile

names = {"Tripoli":"طرابلس","Az Zawiyah":"الزاوية","Zawiya":"الزاوية","Al Khums":"الخمس",
         "Benghazi":"بنغازي","Misratah":"مصراتة","Sabha":"سبها","Tobruk":"طبرق","Zliten":"زليتن"}
cities = {}
for category in ("cities15000", "LY"):
    with ZipFile(Path(sys.argv[1]) / (category + ".zip")) as archive:
        for raw in archive.read(category + ".txt").decode().splitlines():
            r = raw.split("\t")
            if r[6] != "P" or r[7] not in {"PPL","PPLA","PPLA2","PPLA3","PPLA4","PPLC","PPLL"} or not r[17]:
                continue
            ar = next((v for v in r[3].split(",") if re.fullmatch(r"[\u0621-\u064a ]{2,38}", v)), "")
            if r[8]=="LY":
                ar=names.get(r[2],ar)
            if r[8]=="GB" and r[2]=="London":
                ar="لندن"
            cities[r[0]] = (int(r[14]), "\t".join([r[2], ar, r[8], r[17], *(f"{float(x):.2f}" for x in r[4:6])]))
out=Path(__file__).resolve().parents[1]/"player-data"
out.mkdir(exist_ok=True)
data="\n".join(s for _,s in sorted(cities.values(),reverse=True))
(out/"cities.bin").write_bytes(gzip.compress(data.encode(),mtime=0))
print(len(cities),"cities")

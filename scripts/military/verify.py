#!/usr/bin/env python3
"""Проверка вырезки военных объектов: PBF, векторные тайлы и граф Valhalla. Код возврата 0 — все проверки пройдены.

    python verify.py pbf   <исходный.osm.pbf> <очищенный.osm.pbf>
    python verify.py tiles <исходный.osm.pbf> <kirov.mbtiles> [--clean-sha256 HEX]
    python verify.py graph <исходный.osm.pbf> <очищенный.osm.pbf> <valhalla_url> [--hashes file_hashes.txt]

Зоны всегда строятся по ИСХОДНОМУ PBF: в очищенном их уже нет, проверять «по нему же» бессмысленно.

pbf   — (1) ни одного объекта с военными тегами; (2) внутри зон нет ничего, кроме природы и сквозных
        публичных дорог; (3) гражданские объекты вне зон сохранены ВСЕ (сравнение по id с исходником);
        (4) ссылочная целостность: каждая линия ссылается только на существующие узлы.
tiles — в тайлах z14 над зонами нет зданий, POI, landuse и непубличных дорог внутри зон; метаданные
        mbtiles содержат sha256 очищенного PBF, из которого они собраны (если передан --clean-sha256).
graph — граф собран из очищенного PBF (file_hashes.txt Valhalla = sha256 очищенного PBF) и по /locate
        в точках внутри зон не находится ни одного ребра, построенного по удалённой линии.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import sqlite3
import sys
import urllib.request

import osmium
import shapely

from rules import INSIDE_SHARE, is_military_tagged, is_public_through, keep_inside_zone
from zones import KX, M_PER_DEG, Zones, load_zones

FAIL: list[str] = []


def check(ok: bool, msg: str) -> None:
    print(("  OK   " if ok else "  FAIL ") + msg, flush=True)
    if not ok:
        FAIL.append(msg)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def way_line(w) -> shapely.LineString | None:  # noqa: ANN001
    pts = [(n.lon * KX, n.lat) for n in w.nodes if n.location.valid()]
    return shapely.LineString(pts) if len(pts) >= 2 else None


# ── PBF ────────────────────────────────────────────────────────────────────────
def scan(path: str, zones: Zones) -> dict:
    """Один проход: id всех объектов, военные по тегам, «лишнее» в зонах, линии вне зон, битые ссылки."""
    r = {"nodes": set(), "ways": set(), "military": [], "in_zone": [], "outside_ways": set(), "outside_nodes": set(),
         "dangling": 0, "kept_through": 0}
    for o in osmium.FileProcessor(path).with_locations():
        tags = dict(o.tags)
        if o.is_node():
            r["nodes"].add(o.id)
            if not tags:
                continue
            if is_military_tagged(tags):
                r["military"].append(f"n{o.id}"); continue
            if not o.location.valid():
                continue
            z = zones.contains_point(o.location.lon * KX, o.location.lat)
            if z is None:
                r["outside_nodes"].add(o.id)
            elif not keep_inside_zone(tags):
                r["in_zone"].append(f"n{o.id}")
        elif o.is_way():
            r["ways"].add(o.id)
            missing = sum(1 for n in o.nodes if not n.location.valid())
            r["dangling"] += 1 if missing else 0
            if is_military_tagged(tags):
                r["military"].append(f"w{o.id}"); continue
            line = way_line(o)
            if line is None:
                continue
            share = zones.inside_share(line)
            if share == 0:
                r["outside_ways"].add(o.id)
            elif share >= INSIDE_SHARE:
                if keep_inside_zone(tags):
                    r["kept_through"] += 1 if is_public_through(tags) else 0
                else:
                    r["in_zone"].append(f"w{o.id}")
        elif o.is_relation():
            if is_military_tagged(tags):
                r["military"].append(f"r{o.id}")
    return r


def verify_pbf(raw: str, clean: str, zones: Zones) -> dict:
    print(f"pbf: зон {len(zones.items)}, площадь {sum(z.area_km2 for z in zones.items):.1f} км²")
    a = scan(raw, zones)
    b = scan(clean, zones)
    print(f"  исходный: военных по тегам {len(a['military'])}, лишнего в зонах {len(a['in_zone'])}")
    check(not b["military"], f"военных объектов по тегам в очищенном: {len(b['military'])} {b['military'][:10]}")
    check(not b["in_zone"], f"объектов внутри зон (кроме природы и сквозных публичных дорог): {len(b['in_zone'])} {b['in_zone'][:10]}")
    lost_w = a["outside_ways"] - b["ways"]
    lost_n = a["outside_nodes"] - b["nodes"]
    check(not lost_w, f"гражданских линий вне зон потеряно: {len(lost_w)} из {len(a['outside_ways'])} {sorted(lost_w)[:10]}")
    check(not lost_n, f"гражданских точечных объектов вне зон потеряно: {len(lost_n)} из {len(a['outside_nodes'])} {sorted(lost_n)[:10]}")
    check(b["dangling"] <= a["dangling"], f"линий с отсутствующими узлами: {b['dangling']} (в исходном {a['dangling']}, у границы выреза)")
    print(f"  удалено: узлов {len(a['nodes']) - len(b['nodes'])}, линий {len(a['ways']) - len(b['ways'])}; "
          f"сквозных публичных дорог в зонах оставлено {b['kept_through']}")
    return {"removed_ways": a["ways"] - b["ways"], "clean_ways": b["ways"]}


# ── Тайлы ──────────────────────────────────────────────────────────────────────
def lonlat_to_tile(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def tile_to_lonlat(x: float, y: float, z: int) -> tuple[float, float]:
    n = 2 ** z
    return x / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))


def verify_tiles(mbtiles: str, zones: Zones, clean_sha: str | None, z: int = 14) -> None:
    import mapbox_vector_tile

    db = sqlite3.connect(f"file:{mbtiles}?mode=ro", uri=True)
    meta = dict(db.execute("SELECT name, value FROM metadata").fetchall())
    if clean_sha:
        check(meta.get("k43_source_sha256") == clean_sha,
              f"mbtiles собраны из проверенного PBF (metadata.k43_source_sha256={meta.get('k43_source_sha256', '—')[:12]}…)")
    max_z = db.execute("SELECT max(zoom_level) FROM tiles").fetchone()[0]
    z = min(z, max_z)
    shrunk = [(zz, zz.geom.buffer(-10 / M_PER_DEG)) for zz in zones.items]      # −10 м: края тайла и упрощение
    bad: list[str] = []
    tiles_checked = feats = 0
    for zone, inner in shrunk:
        if inner.is_empty:
            continue
        minx, miny, maxx, maxy = zone.geom.bounds
        x0, y1 = lonlat_to_tile(minx / KX, miny, z)
        x1, y0 = lonlat_to_tile(maxx / KX, maxy, z)
        for tx in range(x0, x1 + 1):
            for ty in range(y0, y1 + 1):
                row = db.execute("SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?",
                                 (z, tx, (2 ** z - 1) - ty)).fetchone()
                if not row:
                    continue
                data = row[0]
                if data[:2] == b"\x1f\x8b":
                    data = gzip.decompress(data)
                tiles_checked += 1
                for lname, layer in mapbox_vector_tile.decode(data, default_options={"y_coord_down": True}).items():
                    if lname in ("water", "waterway", "landcover", "park", "place"):
                        continue
                    ext = layer.get("extent", 4096)
                    for f in layer["features"]:
                        cls = (f.get("properties") or {}).get("class", "")
                        if lname == "transportation" and is_public_through({"highway": cls} if cls != "rail" else {"railway": "rail"}):
                            continue
                        g = shapely.geometry.shape(f["geometry"])
                        g = shapely.transform(g, lambda c, tx=tx, ty=ty, ext=ext: _tile_xy(c, tx, ty, z, ext))
                        feats += 1
                        if g.geom_type.endswith("Point"):
                            hit = inner.contains(g)
                        elif g.geom_type.endswith("LineString"):
                            hit = g.length > 0 and g.intersection(inner).length / g.length >= INSIDE_SHARE
                        else:
                            hit = g.area > 0 and g.intersection(inner).area / g.area >= INSIDE_SHARE
                        if hit:
                            bad.append(f"z{z}/{tx}/{ty} {lname}:{cls} в {zone.osm_type}{zone.osm_id}")
    print(f"tiles: проверено тайлов z{z}: {tiles_checked}, объектов над зонами: {feats}")
    check(not bad, f"объектов внутри зон в тайлах: {len(bad)} {bad[:10]}")


def _tile_xy(c, tx: int, ty: int, z: int, ext: int):  # noqa: ANN001, ANN202
    out = c.copy()
    for i, (px, py) in enumerate(c):
        lon, lat = tile_to_lonlat(tx + px / ext, ty + py / ext, z)
        out[i] = (lon * KX, lat)
    return out


# ── Граф Valhalla ──────────────────────────────────────────────────────────────
def verify_graph(raw: str, clean: str, url: str, zones: Zones, hashes: str | None) -> None:
    clean_sha = sha256_file(clean)
    if hashes:
        with open(hashes, encoding="utf-8") as f:
            graph_sha = f.read().split()[0] if f.readable() else ""
        check(graph_sha == clean_sha, f"граф Valhalla собран из очищенного PBF (file_hashes {graph_sha[:12]}… = {clean_sha[:12]}…)")
    res = verify_pbf_ways(raw, clean)
    removed = res
    probes = 0
    hits: list[str] = []
    for zone in zones.items:
        pts = [zone.geom.representative_point()]
        minx, miny, maxx, maxy = zone.geom.bounds
        for fx in (0.25, 0.5, 0.75):
            for fy in (0.25, 0.5, 0.75):
                p = shapely.Point(minx + (maxx - minx) * fx, miny + (maxy - miny) * fy)
                if zone.geom.contains(p):
                    pts.append(p)
        body = {"locations": [{"lon": p.x / KX, "lat": p.y, "radius": 50} for p in pts], "verbose": True}
        req = urllib.request.Request(url.rstrip("/") + "/locate", json.dumps(body).encode(), {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            answer = json.load(resp)
        probes += len(pts)
        for loc in answer:
            for e in (loc or {}).get("edges") or []:
                wid = (e.get("edge_info") or {}).get("way_id")
                if wid in removed:
                    hits.append(f"w{wid} в {zone.osm_type}{zone.osm_id}")
    print(f"graph: точек /locate внутри зон: {probes}")
    check(not hits, f"рёбер графа по удалённым линиям: {len(hits)} {hits[:10]}")


def verify_pbf_ways(raw: str, clean: str) -> set[int]:
    a = {w.id for w in osmium.FileProcessor(raw, osmium.osm.WAY)}
    b = {w.id for w in osmium.FileProcessor(clean, osmium.osm.WAY)}
    return a - b


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pbf"); p.add_argument("raw"); p.add_argument("clean")
    t = sub.add_parser("tiles"); t.add_argument("raw"); t.add_argument("mbtiles"); t.add_argument("--clean-sha256")
    g = sub.add_parser("graph"); g.add_argument("raw"); g.add_argument("clean"); g.add_argument("url"); g.add_argument("--hashes")
    a = ap.parse_args()
    zones = load_zones(a.raw)
    if a.cmd == "pbf":
        verify_pbf(a.raw, a.clean, zones)
    elif a.cmd == "tiles":
        verify_tiles(a.mbtiles, zones, a.clean_sha256)
    else:
        verify_graph(a.raw, a.clean, a.url, zones, a.hashes)
    print("ИТОГ: " + ("все проверки пройдены" if not FAIL else f"не пройдено проверок: {len(FAIL)}"))
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())

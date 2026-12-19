#!/usr/bin/env python3
"""Вырезка военных объектов из OSM-выреза региона — общий вход для тайлов (tilemaker) и графа (Valhalla).

    python cut.py <вход.osm.pbf> <выход.osm.pbf> [--report report.json]

Правила — rules.py, методика и проверка — docs/military-cut.md и verify.py. Проходы:
  1. зоны: площадные военные объекты → полигоны + пространственный индекс;
  2. решения: военные по тегам — удалить; лежащее в зоне (≥ 50 % длины) — удалить, кроме природы и
     сквозных дорог общего пользования; мультиполигон удаляется, если удалено большинство его линий;
  3. ссылочная целостность: узлы удалённых линий, которыми не пользуется ни одна оставшаяся линия, удаляются;
     военный/зонный узел-точка, через который проходит оставшаяся дорога, остаётся БЕЗ тегов;
     гражданский узел с тегами вне зоны (ворота, шлагбаум на границе) остаётся, даже если его линия удалена;
  4. запись результата и JSON-отчёта (что и почему удалено, по зонам).
"""
from __future__ import annotations

import argparse
import collections
import json
import sys
import time

import osmium
import shapely

from rules import INSIDE_SHARE, is_military_tagged, keep_inside_zone
from zones import KX, Zones, load_zones


def line_of(way: osmium.osm.Way) -> shapely.LineString | None:
    pts = [(n.lon * KX, n.lat) for n in way.nodes if n.location.valid()]
    if len(pts) < 2:
        return None
    return shapely.LineString(pts)


def decide(raw: str, zones: Zones) -> dict:
    drop_nodes: set[int] = set()        # узлы-объекты (с тегами) к удалению
    drop_ways: set[int] = set()
    drop_rels: set[int] = set()
    cand_nodes: set[int] = set()        # узлы удалённых линий — возможно, осиротеют
    tagged_kept: set[int] = set()       # гражданские узлы-объекты: не удаляются, даже если их линия удалена
    reasons: collections.Counter[str] = collections.Counter()
    per_zone: dict[str, collections.Counter[str]] = collections.defaultdict(collections.Counter)
    kept_through: collections.Counter[str] = collections.Counter()

    def zone_key(z) -> str:  # noqa: ANN001
        return f"{z.osm_type}{z.osm_id}"

    for o in osmium.FileProcessor(raw).with_locations():
        if o.is_node():
            if not o.tags:
                continue
            tags = dict(o.tags)
            if is_military_tagged(tags):
                drop_nodes.add(o.id); reasons["node:military_tag"] += 1
                continue
            if not o.location.valid():
                continue
            z = zones.contains_point(o.location.lon * KX, o.location.lat)
            if z is not None and not keep_inside_zone(tags):
                drop_nodes.add(o.id); reasons["node:inside_zone"] += 1
                per_zone[zone_key(z)]["poi"] += 1
            else:
                tagged_kept.add(o.id)
        elif o.is_way():
            tags = dict(o.tags)
            if is_military_tagged(tags):
                drop_ways.add(o.id); reasons["way:military_tag"] += 1
                cand_nodes.update(n.ref for n in o.nodes)
                continue
            line = line_of(o)
            if line is None:
                continue
            share = zones.inside_share(line)
            if share >= INSIDE_SHARE and not keep_inside_zone(tags):
                drop_ways.add(o.id)
                cat = "highway" if "highway" in tags else "railway" if "railway" in tags else "building" if "building" in tags else ("untagged" if not tags else "other")
                reasons[f"way:inside_zone:{cat}"] += 1
                for z in zones.candidates(line):
                    if z.geom.intersects(line):
                        per_zone[zone_key(z)][cat] += 1
                        break
                cand_nodes.update(n.ref for n in o.nodes)
            elif share > 0 and tags.get("highway"):
                kept_through[f"{tags.get('highway')}" + (" (сквозная, публичная)" if share >= INSIDE_SHARE else " (краем задевает зону)")] += 1
        elif o.is_relation():
            tags = dict(o.tags)
            if is_military_tagged(tags):
                drop_rels.add(o.id); reasons["relation:military_tag"] += 1
                continue
            if tags.get("type") in ("multipolygon", "building") and not keep_inside_zone(tags):
                ways = [m.ref for m in o.members if m.type == "w"]
                if ways and sum(1 for w in ways if w in drop_ways) * 2 > len(ways):
                    drop_rels.add(o.id); reasons["relation:inside_zone"] += 1

    return {"drop_nodes": drop_nodes, "drop_ways": drop_ways, "drop_rels": drop_rels, "cand_nodes": cand_nodes - tagged_kept,
            "reasons": reasons, "per_zone": per_zone, "kept_through": kept_through}


def used_by_kept_ways(raw: str, watch: set[int], drop_ways: set[int]) -> set[int]:
    used: set[int] = set()
    for w in osmium.FileProcessor(raw, osmium.osm.WAY):
        if w.id in drop_ways:
            continue
        for n in w.nodes:
            if n.ref in watch:
                used.add(n.ref)
    return used


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("--report")
    a = ap.parse_args()
    t0 = time.time()

    zones = load_zones(a.src)
    print(f"[1/4] зон: {len(zones.items)}, площадь {sum(z.area_km2 for z in zones.items):.1f} км²", flush=True)

    d = decide(a.src, zones)
    print(f"[2/4] к удалению: узлов-объектов {len(d['drop_nodes'])}, линий {len(d['drop_ways'])}, отношений {len(d['drop_rels'])}", flush=True)

    watch = d["cand_nodes"] | d["drop_nodes"]
    used = used_by_kept_ways(a.src, watch, d["drop_ways"])
    orphan = d["cand_nodes"] - used - d["drop_nodes"]
    stripped = d["drop_nodes"] & used          # военный узел на оставшейся дороге — пишем без тегов
    print(f"[3/4] сиротских узлов {len(orphan)}, узлов-объектов на оставшихся линиях (без тегов) {len(stripped)}", flush=True)

    n_written = collections.Counter()
    with osmium.SimpleWriter(a.dst, overwrite=True) as w:
        for o in osmium.FileProcessor(a.src):
            if o.is_node():
                if o.id in orphan:
                    continue
                if o.id in d["drop_nodes"]:
                    if o.id in stripped:
                        w.add_node(o.replace(tags={})); n_written["node_stripped"] += 1
                    continue
                w.add_node(o); n_written["node"] += 1
            elif o.is_way():
                if o.id not in d["drop_ways"]:
                    w.add_way(o); n_written["way"] += 1
            elif o.is_relation():
                if o.id not in d["drop_rels"]:
                    # ссылки на удалённые линии из оставшихся отношений (маршруты автобусов и т. п.) убираем
                    members = [m for m in o.members if not (m.type == "w" and m.ref in d["drop_ways"])
                               and not (m.type == "n" and (m.ref in orphan or (m.ref in d["drop_nodes"] and m.ref not in stripped)))
                               and not (m.type == "r" and m.ref in d["drop_rels"])]
                    if len(members) != len(o.members):
                        w.add_relation(o.replace(members=[(m.type, m.ref, m.role) for m in members]))
                    else:
                        w.add_relation(o)
                    n_written["relation"] += 1

    report = {
        "zones": [{"id": f"{z.osm_type}{z.osm_id}", "kind": z.kind, "name": z.name, "area_km2": round(z.area_km2, 3),
                   "dropped": dict(d["per_zone"].get(f"{z.osm_type}{z.osm_id}", {}))} for z in zones.items],
        "reasons": dict(d["reasons"]), "kept_public_through_or_edge": dict(d["kept_through"]),
        "orphan_nodes": len(orphan), "stripped_nodes": len(stripped), "written": dict(n_written),
        "seconds": round(time.time() - t0, 1),
    }
    if a.report:
        with open(a.report, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)
    print(f"[4/4] записано: {dict(n_written)} за {report['seconds']} с", flush=True)
    print(json.dumps({"reasons": report["reasons"], "kept_public_through_or_edge": report["kept_public_through_or_edge"]}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

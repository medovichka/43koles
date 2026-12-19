"""Военные зоны из исходного PBF: полигоны (shapely) в локальной равнопромежуточной проекции + пространственный индекс.

Проекция: x = lon·cos(φ0), y = lat (градусы). На широте Кировской области (55.8–61.3°) искажение доли длины
внутри полигона пренебрежимо — а именно доля (а не абсолютные метры) используется в правилах.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import osmium
import shapely
from shapely import wkb
from shapely.geometry.base import BaseGeometry
from shapely.strtree import STRtree

from rules import is_zone

LAT0 = 58.6
KX = math.cos(math.radians(LAT0))
M_PER_DEG = 111_320.0


def project(geom: BaseGeometry) -> BaseGeometry:
    return shapely.transform(geom, lambda c: c * [KX, 1.0])


def unproject_xy(x: float, y: float) -> tuple[float, float]:
    return x / KX, y


@dataclass
class Zone:
    osm_type: str          # "w" | "r"
    osm_id: int
    kind: str              # landuse=military / military=range …
    name: str
    geom: BaseGeometry     # спроецированный (Multi)Polygon

    @property
    def area_km2(self) -> float:
        return self.geom.area * M_PER_DEG * M_PER_DEG / 1e6


class Zones:
    def __init__(self, zones: list[Zone]) -> None:
        self.items = zones
        self.tree = STRtree([z.geom for z in zones]) if zones else None
        for z in zones:
            shapely.prepare(z.geom)

    def candidates(self, geom: BaseGeometry) -> list[Zone]:
        if self.tree is None:
            return []
        return [self.items[i] for i in self.tree.query(geom)]

    def contains_point(self, x: float, y: float) -> Zone | None:
        p = shapely.Point(x, y)
        for z in self.candidates(p):
            if z.geom.contains(p):
                return z
        return None

    def inside_share(self, line: BaseGeometry) -> float:
        """Доля длины линии (или площади полигона) внутри зон."""
        cands = self.candidates(line)
        if not cands:
            return 0.0
        if line.geom_type in ("Polygon", "MultiPolygon"):
            total = line.area
            if total <= 0:
                return 1.0 if any(z.geom.contains(line.representative_point()) for z in cands) else 0.0
            inter = sum(line.intersection(z.geom).area for z in cands)
            return min(1.0, inter / total)
        total = line.length
        if total <= 0:
            return 1.0 if any(z.geom.contains(line.representative_point()) for z in cands) else 0.0
        return min(1.0, sum(line.intersection(z.geom).length for z in cands) / total)

    def touches(self, geom: BaseGeometry) -> bool:
        return any(z.geom.intersects(geom) for z in self.candidates(geom))


def load_zones(pbf: str) -> Zones:
    """Собрать площади (замкнутые линии и мультиполигоны) с тегами зоны и вернуть индекс."""
    fab = osmium.geom.WKBFactory()
    out: list[Zone] = []
    # Без фильтра в with_areas(): он отсекает и непомеченные линии-контуры мультиполигонов — тогда военные
    # мультиполигоны (теги на отношении, контуры без тегов) не собираются в площади и зона «теряется».
    for obj in osmium.FileProcessor(pbf).with_areas().with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
        tags = dict(obj.tags)
        if not is_zone(tags):
            continue
        try:
            g = wkb.loads(fab.create_multipolygon(obj), hex=True)
        except Exception:      # битый мультиполигон в OSM — пропускаем, verify сообщит о его объектах по тегам
            continue
        if g.is_empty:
            continue
        if not g.is_valid:
            g = shapely.make_valid(g)
        kind = next((f"{k}={tags[k]}" for k in ("military", "landuse", "aerodrome:type", "aeroway") if k in tags), "?")
        out.append(Zone("w" if obj.from_way() else "r", obj.orig_id(), kind, tags.get("name", ""), project(g)))
    return Zones(out)

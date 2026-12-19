"""Правила вырезки военных объектов — единый источник для cut.py и verify.py.

Три класса решений (подробно — docs/military-cut.md):

1. ВОЕННЫЙ ОБЪЕКТ ПО ТЕГАМ — удаляется всегда, где бы ни находился.
2. ВОЕННАЯ ЗОНА — площадной военный объект (база, полигон, аэродром, склад…). Внутри зоны удаляется
   всё, кроме природы и проходящих насквозь дорог общего пользования.
3. ВСЁ ОСТАЛЬНОЕ вне зон — не трогается (это проверяет verify.py: «гражданские объекты не страдают»).
"""
from __future__ import annotations

from collections.abc import Mapping

# Префиксы жизненного цикла OSM: «abandoned:landuse=military» — тоже военный объект, просто бывший
LIFECYCLE = ("", "abandoned:", "disused:", "was:", "construction:", "proposed:", "demolished:", "razed:", "historic:")

# military=* — значения, которые НЕ считаются военным объектом
MILITARY_NO = {"no", "none", ""}

# Площадные военные объекты, внутри которых работает пространственная вырезка.
# Не входят: danger_area (наложение «опасная зона», под ним бывают деревни и дороги общего пользования),
# office / registration_and_enlistment_office (военкомат в обычном доме), checkpoint, observation_post,
# trench, bunker-точки — такие объекты удаляются сами по себе, но не «съедают» соседние гражданские.
ZONE_MILITARY_VALUES = {
    "base", "barracks", "training_area", "range", "airfield", "naval_base", "ammunition",
    "nuclear_explosion_site", "obstacle_course", "launchpad", "depot", "yes",
}

# Дороги общего пользования, которые проходят СКВОЗЬ зону и остаются (гражданские, публичные).
PUBLIC_HIGHWAYS = {
    "motorway", "trunk", "primary", "secondary", "tertiary",
    "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
}
PUBLIC_RAILWAYS = {"rail", "light_rail"}
RESTRICTED_ACCESS = {"private", "no", "military", "permit", "agricultural", "forestry", "delivery"}

# Природа внутри зоны остаётся: лес, вода, реки не раскрывают инфраструктуру, а дыра в озере на карте — дефект.
NATURE_KEYS = {"natural", "water", "waterway", "wetland"}
NATURE_LANDUSE = {"forest", "meadow", "grass", "reservoir", "basin"}

# Доля длины линии внутри зоны, начиная с которой непубличная линия удаляется
INSIDE_SHARE = 0.5


def _get(tags: Mapping[str, str], key: str) -> str:
    return tags.get(key, "") or ""


def is_military_tagged(tags: Mapping[str, str]) -> bool:
    """Объект сам по себе военный (по тегам, включая префиксы жизненного цикла)."""
    for p in LIFECYCLE:
        if _get(tags, p + "military") not in MILITARY_NO:
            return True
        if _get(tags, p + "landuse") == "military":
            return True
        if _get(tags, p + "building") in ("military", "bunker"):
            return True
        if _get(tags, p + "man_made") in ("bunker", "military"):
            return True
        if _get(tags, p + "aeroway") == "military":
            return True
    if _get(tags, "usage") == "military":           # военные ж/д ветки
        return True
    if _get(tags, "aerodrome:type") == "military":
        return True
    return any(k.startswith("military:") for k in tags)


def is_zone(tags: Mapping[str, str]) -> bool:
    """Площадной военный объект, задающий зону пространственной вырезки (только действующие)."""
    if _get(tags, "landuse") == "military":
        return True
    if _get(tags, "military") in ZONE_MILITARY_VALUES:
        return True
    return _get(tags, "aerodrome:type") == "military" or _get(tags, "aeroway") == "military"


def is_nature(tags: Mapping[str, str]) -> bool:
    if any(k in tags for k in NATURE_KEYS):
        # natural=* без инфраструктурных тегов; «natural=water + leisure=…» — уже инфраструктура
        return not any(k in tags for k in ("highway", "railway", "building", "amenity", "man_made", "leisure", "aeroway", "power"))
    return _get(tags, "landuse") in NATURE_LANDUSE and not any(k in tags for k in ("highway", "building", "amenity"))


def is_public_through(tags: Mapping[str, str]) -> bool:
    """Гражданская дорога общего пользования: остаётся, даже если проходит через зону."""
    if _get(tags, "access") in RESTRICTED_ACCESS or _get(tags, "motor_vehicle") in RESTRICTED_ACCESS:
        return False
    if _get(tags, "highway") in PUBLIC_HIGHWAYS:
        return True
    return _get(tags, "railway") in PUBLIC_RAILWAYS and _get(tags, "service") == ""


def keep_inside_zone(tags: Mapping[str, str]) -> bool:
    """Что из лежащего внутри зоны остаётся: природа и публичные сквозные дороги."""
    return is_nature(tags) or is_public_through(tags)

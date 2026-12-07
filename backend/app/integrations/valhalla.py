"""RoutingEngine: адаптер Valhalla (маршрутизация, map matching/покрытие, высоты SRTM).

Сервис доступен только бэкенду. Таймауты: route 5 с, match 30 с, height 10 с (настраивается).
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

log = logging.getLogger(__name__)

# Профили (раздел 5.3): ключ API -> (bicycle_type, use_roads, avoid_bad_surfaces, use_hills, подпись)
PROFILES: dict[str, dict[str, Any]] = {
    "road": {"bicycle_type": "Road", "use_roads": 0.7, "avoid_bad_surfaces": 0.9, "use_hills": 0.5, "title": "Шоссе"},
    "gravel": {"bicycle_type": "Cross", "use_roads": 0.3, "avoid_bad_surfaces": 0.3, "use_hills": 0.5, "title": "Гравий"},
    "mtb": {"bicycle_type": "Mountain", "use_roads": 0.1, "avoid_bad_surfaces": 0.0, "use_hills": 0.5, "title": "МТБ"},
    "urban": {"bicycle_type": "Hybrid", "use_roads": 0.5, "avoid_bad_surfaces": 0.6, "use_hills": 0.3, "title": "Город"},
}

# Пешеходный costing (Valhalla: costing="pedestrian"). Отдельно от PROFILES: у него нет bicycle_type
# и он не входит в набор велопрофилей раздела 5.3. Ключ профиля: "pedestrian".
PEDESTRIAN_PROFILE = "pedestrian"

SURFACE_BUCKET = {
    "paved_smooth": "asphalt", "paved": "asphalt", "paved_rough": "asphalt",
    "compacted": "compacted",
    "dirt": "gravel", "gravel": "gravel", "path": "gravel", "impassable": "gravel",
}


class RoutingUnavailable(Exception):
    """Valhalla недоступна/вернула ошибку — вызывающий код деградирует (прямые линии, без высот/покрытия)."""


class RoutingPathNotFound(Exception):
    """Valhalla ответила 4xx: нет дороги рядом с точкой или нет пути между точками.

    Это ошибка данных запроса, а не поломка сервиса: нельзя ни отдавать 503, ни переключать
    клиент на прямые линии — пользователю нужно подвинуть точку ближе к дороге.
    """


@dataclass
class RouteResult:
    coordinates: list[tuple[float, float]]   # [(lat, lon)]
    distance_km: float


@dataclass
class MatchResult:
    surface_breakdown: dict[str, float]      # доли asphalt/compacted/gravel (по известным участкам)
    coverage: float                          # доля длины трека, для которой покрытие известно


class RoutingEngine(Protocol):
    async def route(self, points: list[tuple[float, float]], profile: str) -> RouteResult: ...
    async def match(self, coords: list[tuple[float, float]], profile: str) -> MatchResult: ...
    async def heights(self, coords: list[tuple[float, float]]) -> list[float | None]: ...
    async def status(self) -> bool: ...


# ─────────────────────────── чистые функции ───────────────────────────
def decode_polyline6(encoded: str) -> list[tuple[float, float]]:
    """Google polyline с точностью 6 знаков (формат Valhalla). Возвращает [(lat, lon)]."""
    coords: list[tuple[float, float]] = []
    index = lat = lon = 0
    n = len(encoded)
    while index < n:
        for axis in (0, 1):
            shift = result = 0
            while True:
                b = ord(encoded[index]) - 63
                index += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            delta = ~(result >> 1) if result & 1 else result >> 1
            if axis == 0:
                lat += delta
            else:
                lon += delta
        coords.append((lat / 1e6, lon / 1e6))
    return coords


def encode_polyline6(coords: list[tuple[float, float]]) -> str:
    out: list[str] = []
    plat = plon = 0
    for lat, lon in coords:
        ilat, ilon = round(lat * 1e6), round(lon * 1e6)
        for delta in (ilat - plat, ilon - plon):
            v = ~(delta << 1) if delta < 0 else delta << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1F)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        plat, plon = ilat, ilon
    return "".join(out)


def costing_options(profile: str) -> dict[str, Any]:
    p = PROFILES[profile]
    return {"bicycle": {k: p[k] for k in ("bicycle_type", "use_roads", "avoid_bad_surfaces", "use_hills")}}


def costing_for(profile: str) -> tuple[str, dict[str, Any]]:
    """Пара (costing, costing_options) для запроса в Valhalla.

    "pedestrian" → пешеходный costing без опций; любой ключ из PROFILES → bicycle + bicycle_type/use_*.
    Неизвестный профиль деградирует в road (не 500): клиент не должен падать из-за нового ключа.
    """
    if profile == PEDESTRIAN_PROFILE:
        return "pedestrian", {}
    return "bicycle", costing_options(profile if profile in PROFILES else "road")


def surface_breakdown_from_edges(edges: list[dict[str, Any]]) -> MatchResult:
    """edges: элементы trace_attributes {surface, length(км)}. Неизвестные участки исключаются из знаменателя."""
    totals = {"asphalt": 0.0, "compacted": 0.0, "gravel": 0.0}
    known = total = 0.0
    for e in edges:
        length = float(e.get("length") or 0.0)
        total += length
        bucket = SURFACE_BUCKET.get(str(e.get("surface", "")))
        if bucket:
            totals[bucket] += length
            known += length
    if known <= 0:
        return MatchResult({"asphalt": 0.0, "compacted": 0.0, "gravel": 0.0}, 0.0)
    return MatchResult({k: round(v / known, 3) for k, v in totals.items()}, round(known / total, 3) if total else 0.0)


def merge_matches(parts: list[tuple[MatchResult, float]]) -> MatchResult:
    """Объединяет результаты кусков трека (взвешивание по длине куска, км)."""
    total_len = sum(w for _, w in parts)
    if total_len <= 0:
        return MatchResult({"asphalt": 0.0, "compacted": 0.0, "gravel": 0.0}, 0.0)
    known_len = sum(m.coverage * w for m, w in parts)
    if known_len <= 0:
        return MatchResult({"asphalt": 0.0, "compacted": 0.0, "gravel": 0.0}, 0.0)
    shares = {k: sum(m.surface_breakdown[k] * m.coverage * w for m, w in parts) / known_len
              for k in ("asphalt", "compacted", "gravel")}
    return MatchResult({k: round(v, 3) for k, v in shares.items()}, round(known_len / total_len, 3))


def chunk_with_overlap(items: list[Any], size: int) -> list[list[Any]]:
    if len(items) <= size:
        return [items]
    chunks, start = [], 0
    while start < len(items) - 1:
        end = min(len(items), start + size)
        chunks.append(items[start:end])
        if end == len(items):
            break
        start = end - 1          # общая точка стыка
    return chunks


# ─────────────────────────── HTTP-клиент ───────────────────────────
class ValhallaClient:
    def __init__(self, base_url: str, *, route_timeout: float = 5.0, match_timeout: float = 30.0,
                 height_timeout: float = 10.0, client: httpx.AsyncClient | None = None) -> None:
        self.base = base_url.rstrip("/")
        self.route_timeout, self.match_timeout, self.height_timeout = route_timeout, match_timeout, height_timeout
        self._client = client or httpx.AsyncClient()

    async def aclose(self) -> None:
        await self._client.aclose()

    async def _post(self, path: str, payload: dict[str, Any], timeout: float) -> dict[str, Any]:
        try:
            resp = await self._client.post(f"{self.base}{path}", json=payload, timeout=timeout)
        except (httpx.HTTPError, OSError) as exc:
            raise RoutingUnavailable(f"valhalla {path}: {type(exc).__name__}") from exc
        if resp.status_code >= 500:
            raise RoutingUnavailable(f"valhalla {path}: HTTP {resp.status_code}")
        if resp.status_code >= 400:
            raise RoutingPathNotFound(f"valhalla {path}: {resp.text[:200]}")
        data = resp.json()
        return data if isinstance(data, dict) else {}

    async def status(self) -> bool:
        try:
            return (await self._client.get(f"{self.base}/status", timeout=1.0)).status_code == 200
        except (httpx.HTTPError, OSError):
            return False

    async def route(self, points: list[tuple[float, float]], profile: str) -> RouteResult:
        locations = [{"lat": lat, "lon": lon, "type": "break" if i in (0, len(points) - 1) else "through"}
                     for i, (lat, lon) in enumerate(points)]
        costing, options = costing_for(profile)
        body: dict[str, Any] = {
            "locations": locations, "costing": costing,
            "directions_options": {"units": "kilometers"}, "shape_format": "polyline6",
        }
        if options:
            body["costing_options"] = options
        data = await self._post("/route", body, self.route_timeout)
        trip = data.get("trip") or {}
        coords: list[tuple[float, float]] = []
        for leg in trip.get("legs", []):
            leg_coords = decode_polyline6(leg.get("shape", ""))
            coords.extend(leg_coords[1:] if coords else leg_coords)
        if len(coords) < 2:
            raise RoutingUnavailable("valhalla: пустой маршрут")
        return RouteResult(coords, float((trip.get("summary") or {}).get("length", 0.0)))

    async def match(self, coords: list[tuple[float, float]], profile: str) -> MatchResult:
        from app.geo.haversine import path_length_km

        # map matching — операция для велосипедного графа; пешеходный профиль сюда не применяется
        match_profile = "road" if profile == PEDESTRIAN_PROFILE else profile
        parts: list[tuple[MatchResult, float]] = []
        for chunk in chunk_with_overlap(coords, 2000):
            data = await self._post("/trace_attributes", {
                "shape": [{"lat": lat, "lon": lon} for lat, lon in chunk], "costing": "bicycle",
                "costing_options": costing_options(match_profile), "shape_match": "map_snap",
                "filters": {"attributes": ["edge.surface", "edge.length"], "action": "include"},
                "units": "kilometers",
            }, self.match_timeout)
            parts.append((surface_breakdown_from_edges(data.get("edges", [])), path_length_km(chunk)))
        return merge_matches(parts)

    async def heights(self, coords: list[tuple[float, float]]) -> list[float | None]:
        out: list[float | None] = []

        async def one(chunk: list[tuple[float, float]]) -> list[float | None]:
            data = await self._post("/height", {"shape": [{"lat": a, "lon": b} for a, b in chunk], "height_precision": 1},
                                    self.height_timeout)
            return [None if h is None else float(h) for h in data.get("height", [])]

        chunks = [coords[i: i + 4000] for i in range(0, len(coords), 4000)]
        for res in await asyncio.gather(*(one(c) for c in chunks)):
            out.extend(res)
        if len(out) != len(coords):
            raise RoutingUnavailable("valhalla /height: число высот не совпадает с числом точек")
        return out


_client: ValhallaClient | None = None


def get_routing_engine() -> ValhallaClient:
    global _client
    if _client is None:
        from app.core.config import get_settings

        s = get_settings()
        _client = ValhallaClient(s.valhalla_url, route_timeout=s.valhalla_route_timeout_s, match_timeout=s.valhalla_match_timeout_s)
    return _client

"""Безопасный разбор GPX: defusedxml (XXE/entity expansion), лимиты, очистка, детекция «скачков».

Чистый модуль: принимает bytes, возвращает структуры. Сетевых вызовов и записи на диск нет.
"""
from __future__ import annotations

import io
from dataclasses import dataclass, field
from typing import NamedTuple

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException

from app.geo.haversine import haversine_km

MAX_BYTES = 10 * 1024 * 1024
MAX_POINTS = 200_000
MIN_POINTS = 2
JUMP_KM = 5.0
MIN_STEP_KM = 0.001   # точки ближе 1 м — дубликаты


class TrackPoint(NamedTuple):
    lat: float
    lon: float
    ele: float | None


class Waypoint(NamedTuple):
    lat: float
    lon: float
    name: str
    ele: float | None


class GeoError(Exception):
    """Ошибка геообработки; code соответствует доменному коду API (gpx_parse_error / gpx_jump_detected)."""

    def __init__(self, code: str, message: str, **details: object) -> None:
        super().__init__(message)
        self.code, self.message, self.details = code, message, details


@dataclass
class ParsedGpx:
    name: str | None
    points: list[TrackPoint]
    waypoints: list[Waypoint] = field(default_factory=list)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _float(text: str | None) -> float | None:
    if text is None:
        return None
    try:
        value = float(text.strip())
    except ValueError:
        return None
    return value if value == value and abs(value) < 1e5 else None  # отсекаем NaN/inf/мусор


def _coords(elem) -> tuple[float, float]:  # noqa: ANN001
    try:
        lat, lon = float(elem.attrib["lat"]), float(elem.attrib["lon"])
    except (KeyError, ValueError) as exc:
        raise GeoError("gpx_parse_error", "Точка без корректных атрибутов lat/lon") from exc
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0) or lat != lat or lon != lon:
        raise GeoError("gpx_parse_error", f"Координаты вне границ WGS-84: {lat}, {lon}")
    return lat, lon


def _child_text(elem, name: str) -> str | None:  # noqa: ANN001
    for child in elem:
        if _local(child.tag) == name:
            return child.text
    return None


def parse_gpx(data: bytes, *, max_bytes: int = MAX_BYTES, max_points: int = MAX_POINTS) -> ParsedGpx:
    """Разбирает GPX 1.0/1.1. Треки (trk/trkseg) склеиваются; если треков нет — используется маршрут (rte)."""
    if len(data) > max_bytes:
        raise GeoError("gpx_parse_error", "Файл GPX превышает допустимый размер")
    track: list[TrackPoint] = []
    route: list[TrackPoint] = []
    waypoints: list[Waypoint] = []
    name: str | None = None
    stack: list[str] = []
    try:
        for event, elem in SafeET.iterparse(io.BytesIO(data), events=("start", "end"), forbid_dtd=True):
            tag = _local(elem.tag)
            if event == "start":
                stack.append(tag)
                continue
            stack.pop()
            if tag in ("trkpt", "rtept", "wpt"):
                lat, lon = _coords(elem)
                ele = _float(_child_text(elem, "ele"))
                if tag == "trkpt":
                    track.append(TrackPoint(lat, lon, ele))
                elif tag == "rtept":
                    route.append(TrackPoint(lat, lon, ele))
                else:
                    waypoints.append(Waypoint(lat, lon, (_child_text(elem, "name") or "").strip()[:200], ele))
                if len(track) + len(route) > max_points:
                    raise GeoError("gpx_parse_error", f"Слишком много точек (максимум {max_points})")
                elem.clear()
            elif tag == "name" and name is None and stack and stack[-1] in ("trk", "rte", "metadata") and elem.text:
                name = elem.text.strip()[:200] or None
    except DefusedXmlException as exc:
        raise GeoError("gpx_parse_error", "Файл содержит запрещённые XML-конструкции (DTD/сущности)") from exc
    except SafeET.ParseError as exc:
        raise GeoError("gpx_parse_error", f"Некорректный XML: {exc}") from exc
    points = track or route
    if len(points) < MIN_POINTS:
        raise GeoError("gpx_parse_error", "В файле должно быть минимум 2 точки трека")
    return ParsedGpx(name=name, points=points, waypoints=waypoints)


def clean_points(points: list[TrackPoint], *, jump_km: float = JUMP_KM, min_step_km: float = MIN_STEP_KM) -> list[TrackPoint]:
    """Удаляет дубликаты (< 1 м от предыдущей точки), бросает gpx_jump_detected при «скачке» > 5 км."""
    cleaned: list[TrackPoint] = [points[0]]
    for idx in range(1, len(points)):
        p, prev = points[idx], cleaned[-1]
        step = haversine_km(prev.lat, prev.lon, p.lat, p.lon)
        if step > jump_km:
            raise GeoError("gpx_jump_detected", f"Скачок {step:.1f} км между соседними точками (точка #{idx})",
                           index=idx, lat=p.lat, lon=p.lon, jump_km=round(step, 2))
        if step < min_step_km:
            if prev.ele is None and p.ele is not None:   # сохраняем высоту, если у первой точки её не было
                cleaned[-1] = TrackPoint(prev.lat, prev.lon, p.ele)
            continue
        cleaned.append(p)
    if len(cleaned) < MIN_POINTS:
        raise GeoError("gpx_parse_error", "После очистки дубликатов осталось меньше 2 точек")
    return cleaned


def elevation_coverage(points: list[TrackPoint]) -> float:
    return sum(1 for p in points if p.ele is not None) / len(points) if points else 0.0


def to_gpx_xml(name: str, points: list[tuple[float, float, float | None]],
               waypoints: list[tuple[float, float, str, str]] | None = None) -> bytes:
    """Генерация GPX 1.1 на лету. waypoints: (lat, lon, name, type). Все значения экранируются."""
    from xml.sax.saxutils import escape

    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<gpx version="1.1" creator="43Kolesa" xmlns="http://www.topografix.com/GPX/1/1">',
           f"<metadata><name>{escape(name)}</name></metadata>"]
    for lat, lon, wname, wtype in waypoints or []:
        out.append(f'<wpt lat="{lat:.6f}" lon="{lon:.6f}"><name>{escape(wname)}</name><type>{escape(wtype)}</type></wpt>')
    out.append(f"<trk><name>{escape(name)}</name><trkseg>")
    for lat, lon, ele in points:
        out.append(f'<trkpt lat="{lat:.6f}" lon="{lon:.6f}">' + (f"<ele>{ele:.1f}</ele>" if ele is not None else "") + "</trkpt>")
    out.append("</trkseg></trk></gpx>")
    return "\n".join(out).encode("utf-8")

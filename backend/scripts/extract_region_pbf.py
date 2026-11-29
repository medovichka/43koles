"""Вырез PBF по bbox проекта (K43_ROUTING_BOUNDS) через python-osmium — без root и без osmium-tool.

Запуск:
    backend/.venv/bin/python scripts/extract_region_pbf.py \
        --src data/valhalla/volga-fed-district-latest.osm.pbf \
        --dst data/valhalla/kirov.osm.pbf

bbox по умолчанию берётся из K43_ROUTING_BOUNDS (формат "west,south,east,north").
"""
from __future__ import annotations

import argparse
import os
import sys
import time

import osmium


class RegionExtractor(osmium.SimpleHandler):
    """Пишет в выходной файл только ноды/веи/отношения, пересекающие bbox."""

    def __init__(self, writer: osmium.SimpleWriter, bbox: tuple[float, float, float, float]) -> None:
        super().__init__()
        self.writer = writer
        self.w, self.s, self.e, self.n = bbox
        self.nodes = self.ways = self.rels = 0

    def _inside(self, lat: float, lon: float) -> bool:
        return self.s <= lat <= self.n and self.w <= lon <= self.e

    def node(self, n: osmium.osm.Node) -> None:
        if n.location.valid() and self._inside(n.location.lat, n.location.lon):
            self.writer.add_node(n)
            self.nodes += 1

    def way(self, w: osmium.osm.Way) -> None:
        # Включаем веи, у которых хоть одна нода внутри bbox (маршрут может начинаться на границе).
        try:
            if any(self._inside(nd.lat, nd.lon) for nd in w.nodes if nd.location.valid()):
                self.writer.add_way(w)
                self.ways += 1
        except osmium.InvalidLocationError:
            pass

    def relation(self, r: osmium.osm.Relation) -> None:
        try:
            if any(m.type == "w" for m in r.members):
                self.writer.add_relation(r)
                self.rels += 1
        except osmium.InvalidLocationError:
            pass


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--dst", required=True)
    ap.add_argument("--bbox", default=os.environ.get("K43_ROUTING_BOUNDS", "44.0,54.5,56.0,62.5"))
    args = ap.parse_args()

    w, s, e, n = (float(x) for x in args.bbox.split(","))
    print(f"bbox: west={w} south={s} east={e} north={n}", flush=True)
    print(f"src: {args.src} ({os.path.getsize(args.src) / 2**20:.0f} МБ)", flush=True)
    t0 = time.time()
    writer = osmium.SimpleWriter(args.dst, overwrite=True)
    handler = RegionExtractor(writer, (w, s, e, n))
    # locations=True — ноды подгружаются по требованию, что нужно для проверки веев по bbox.
    handler.apply_file(args.src, locations=True)
    writer.close()
    print(f"готово за {time.time() - t0:.0f} c: nodes={handler.nodes} ways={handler.ways} rels={handler.rels}", flush=True)
    print(f"dst: {args.dst} ({os.path.getsize(args.dst) / 2**20:.1f} МБ)", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

from __future__ import annotations

from app.core.errors import AppError
from app.modules.routing.logic import cache_key, check_bounds

import pytest

BBOX = (44.0, 54.5, 56.0, 62.5)


def test_cache_key_normalizes_coordinates_and_profile():
    a = cache_key([(58.6035001, 49.6680001), (58.7, 49.7)], "road")
    assert a == cache_key([(58.6035004, 49.6680004), (58.7, 49.7)], "road")      # одинаково при шуме < 1e-6
    assert a != cache_key([(58.6035, 49.668), (58.7, 49.7)], "gravel")
    assert a != cache_key([(58.7, 49.7), (58.6035, 49.668)], "road")              # порядок важен
    assert a.startswith("route:") and len(a) == 6 + 64


def test_bounds_check():
    check_bounds([(58.6, 49.6), (57.0, 50.0)], BBOX)
    with pytest.raises(AppError) as e:
        check_bounds([(58.6, 49.6), (55.75, 37.6)], BBOX)                          # Москва
    assert e.value.code == "route_out_of_bounds" and e.value.errors[0]["field"] == "points.1"

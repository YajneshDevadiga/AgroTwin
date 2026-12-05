"""Geodesic polygon validation, land unit conversion, and WKT/GeoJSON utilities."""

import math
from typing import Any

from app.core.exceptions import AgroTwinError


EARTH_RADIUS_M = 6371008.8

LAND_UNIT_TO_SQM: dict[str, float] = {
    "sqm": 1.0,
    "sqft": 0.09290304,
    "acres": 4046.8564224,
    "hectares": 10000.0,
    "bigha": 2529.285264,   # Standard South Asian pukka bigha reference (~0.625 acre)
    "guntha": 101.17141056, # 1/40th of an acre
}


def area_to_hectares(value: float, unit: str) -> float:
    if value <= 0:
        raise AgroTwinError(detail="Land area must be positive.", status_code=422, code="INVALID_AREA")
    unit_key = unit.strip().lower()
    if unit_key not in LAND_UNIT_TO_SQM:
        raise AgroTwinError(detail=f"Unsupported land unit '{unit}'.", status_code=422, code="INVALID_UNIT")
    sqm = value * LAND_UNIT_TO_SQM[unit_key]
    return round(sqm / 10000.0, 6)


def _close_ring(coords: list[list[float]]) -> list[list[float]]:
    if len(coords) < 3:
        raise AgroTwinError(
            detail="Field boundary polygon requires at least 3 distinct vertices.",
            status_code=422,
            code="INVALID_POLYGON",
        )
    ring = [[float(pt[0]), float(pt[1])] for pt in coords]
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


def _segments_intersect(
    p1: tuple[float, float], p2: tuple[float, float], p3: tuple[float, float], p4: tuple[float, float]
) -> bool:
    def _ccw(a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    d1 = _ccw(p3, p4, p1)
    d2 = _ccw(p3, p4, p2)
    d3 = _ccw(p1, p2, p3)
    d4 = _ccw(p1, p2, p4)
    return ((d1 > 0 and d2 < 0) or (d1 < 0 and d2 > 0)) and (
        (d3 > 0 and d4 < 0) or (d3 < 0 and d4 > 0)
    )


def has_self_intersection(ring: list[list[float]]) -> bool:
    """Detect non-adjacent crossing edges for simple GeoJSON polygon rings ([lon, lat])."""
    n = len(ring) - 1
    if n < 4:
        return False
    for i in range(n):
        a1 = (ring[i][0], ring[i][1])
        a2 = (ring[i + 1][0], ring[i + 1][1])
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            b1 = (ring[j][0], ring[j][1])
            b2 = (ring[j + 1][0], ring[j + 1][1])
            if _segments_intersect(a1, a2, b1, b2):
                return True
    return False


def geodesic_polygon_area_sqm(ring: list[list[float]]) -> float:
    """Compute spherical excess geodesic area (m^2) for a closed [lon, lat] ring."""
    if len(ring) < 4:
        return 0.0
    total = 0.0
    for i in range(len(ring) - 1):
        lon1 = math.radians(ring[i][0])
        lat1 = math.radians(ring[i][1])
        lon2 = math.radians(ring[i + 1][0])
        lat2 = math.radians(ring[i + 1][1])
        total += (lon2 - lon1) * (2.0 + math.sin(lat1) + math.sin(lat2))
    return abs(total * EARTH_RADIUS_M * EARTH_RADIUS_M / 2.0)


def validate_and_measure_polygon(
    coordinates: list[list[float]], declared_hectares: float | None = None
) -> dict[str, Any]:
    """Validate [lon, lat] coordinates, detect self-intersection, compute area & centroid."""
    ring = _close_ring(coordinates)
    for lon, lat in ring:
        if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            raise AgroTwinError(
                detail="Polygon coordinates out of WGS84 bounds (-180..180, -90..90).",
                status_code=422,
                code="INVALID_COORDINATES",
            )

    if has_self_intersection(ring):
        raise AgroTwinError(
            detail="Field boundary polygon cannot cross or intersect itself.",
            status_code=422,
            code="SELF_INTERSECTING_POLYGON",
        )

    area_sqm = geodesic_polygon_area_sqm(ring)
    if area_sqm < 25.0:
        raise AgroTwinError(
            detail="Polygon area is too small (minimum 25 square meters).",
            status_code=422,
            code="POLYGON_TOO_SMALL",
        )

    computed_hectares = round(area_sqm / 10000.0, 4)
    n = len(ring) - 1
    centroid_lon = round(sum(pt[0] for pt in ring[:n]) / n, 6)
    centroid_lat = round(sum(pt[1] for pt in ring[:n]) / n, 6)

    mismatch_pct: float | None = None
    warning: str | None = None
    if declared_hectares and declared_hectares > 0:
        mismatch_pct = round(abs(computed_hectares - declared_hectares) / declared_hectares * 100.0, 2)
        if mismatch_pct > 20.0:
            warning = (
                f"Drawn boundary area ({computed_hectares:.2f} ha) differs by {mismatch_pct:.1f}% "
                f"from declared land area ({declared_hectares:.2f} ha)."
            )

    wkt_coords = ", ".join(f"{lon} {lat}" for lon, lat in ring)
    return {
        "valid": True,
        "geojson": {"type": "Polygon", "coordinates": [ring]},
        "wkt_polygon": f"POLYGON(({wkt_coords}))",
        "wkt_centroid": f"POINT({centroid_lon} {centroid_lat})",
        "area_sqm": round(area_sqm, 2),
        "area_hectares": computed_hectares,
        "centroid": {"latitude": centroid_lat, "longitude": centroid_lon},
        "mismatch_pct": mismatch_pct,
        "warning": warning,
    }


def infer_climate_zone(latitude: float) -> str:
    abs_lat = abs(latitude)
    if abs_lat <= 23.436:
        return "Tropical"
    if abs_lat <= 35.0:
        return "Subtropical"
    if abs_lat <= 55.0:
        return "Temperate"
    return "Cool Continental / Boreal"

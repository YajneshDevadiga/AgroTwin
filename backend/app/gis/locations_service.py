"""Worldwide GIS location search, reverse lookup, hierarchical browse, elevation, and caching."""

import asyncio
import time
from typing import Any

import httpx

from app.config.settings import get_settings
from app.gis.geometry import infer_climate_zone

# Curated hierarchical administrative index (Country -> State/Province -> District/County -> City/Locality)
# Supports Method 3 worldwide location browsing locally with zero scraping or satellite imagery.
WORLD_LOCATION_HIERARCHY: list[dict[str, Any]] = [
    {
        "country": "India",
        "code": "IN",
        "states": [
            {
                "name": "Karnataka",
                "districts": [
                    {
                        "name": "Mandya",
                        "localities": [
                            {"name": "Mandya", "lat": 12.5218, "lon": 76.8951, "elev_m": 678},
                            {"name": "Maddur", "lat": 12.5842, "lon": 77.0439, "elev_m": 652},
                            {"name": "Pandavapura", "lat": 12.4957, "lon": 76.6684, "elev_m": 710},
                        ],
                    },
                    {
                        "name": "Raichur",
                        "localities": [
                            {"name": "Raichur", "lat": 16.2076, "lon": 77.3463, "elev_m": 407},
                            {"name": "Sindhanur", "lat": 15.7745, "lon": 76.7568, "elev_m": 377},
                        ],
                    },
                    {
                        "name": "Belagavi",
                        "localities": [
                            {"name": "Belagavi", "lat": 15.8497, "lon": 74.4977, "elev_m": 762},
                            {"name": "Gokak", "lat": 16.1691, "lon": 74.8236, "elev_m": 554},
                        ],
                    },
                ],
            },
            {
                "name": "Punjab",
                "districts": [
                    {
                        "name": "Ludhiana",
                        "localities": [
                            {"name": "Ludhiana", "lat": 30.9010, "lon": 75.8573, "elev_m": 247},
                            {"name": "Jagraon", "lat": 30.7885, "lon": 75.4737, "elev_m": 234},
                        ],
                    },
                    {
                        "name": "Amritsar",
                        "localities": [
                            {"name": "Amritsar", "lat": 31.6340, "lon": 74.8723, "elev_m": 234},
                            {"name": "Ajnala", "lat": 31.8407, "lon": 74.7611, "elev_m": 213},
                        ],
                    },
                ],
            },
            {
                "name": "Uttar Pradesh",
                "districts": [
                    {
                        "name": "Meerut",
                        "localities": [
                            {"name": "Meerut", "lat": 28.9845, "lon": 77.7064, "elev_m": 225},
                            {"name": "Mawana", "lat": 29.1016, "lon": 77.9163, "elev_m": 221},
                        ],
                    },
                    {
                        "name": "Varanasi",
                        "localities": [
                            {"name": "Varanasi", "lat": 25.3176, "lon": 82.9739, "elev_m": 80},
                        ],
                    },
                ],
            },
            {
                "name": "Maharashtra",
                "districts": [
                    {
                        "name": "Nashik",
                        "localities": [
                            {"name": "Nashik", "lat": 19.9975, "lon": 73.7898, "elev_m": 584},
                            {"name": "Niphad", "lat": 20.0725, "lon": 74.1045, "elev_m": 550},
                        ],
                    }
                ],
            },
            {
                "name": "West Bengal",
                "districts": [
                    {
                        "name": "Purba Bardhaman",
                        "localities": [
                            {"name": "Bardhaman", "lat": 23.2324, "lon": 87.8615, "elev_m": 32},
                            {"name": "Kalna", "lat": 23.2186, "lon": 88.3688, "elev_m": 15},
                        ],
                    }
                ],
            },
        ],
    },
    {
        "country": "United States",
        "code": "US",
        "states": [
            {
                "name": "Iowa",
                "districts": [
                    {
                        "name": "Story County",
                        "localities": [
                            {"name": "Ames", "lat": 42.0308, "lon": -93.6319, "elev_m": 287},
                            {"name": "Nevada", "lat": 42.0228, "lon": -93.4524, "elev_m": 305},
                        ],
                    }
                ],
            },
            {
                "name": "Kansas",
                "districts": [
                    {
                        "name": "Riley County",
                        "localities": [
                            {"name": "Manhattan", "lat": 39.1836, "lon": -96.5717, "elev_m": 311},
                        ],
                    }
                ],
            },
            {
                "name": "California",
                "districts": [
                    {
                        "name": "Yolo County",
                        "localities": [
                            {"name": "Davis", "lat": 38.5449, "lon": -121.7405, "elev_m": 16},
                        ],
                    }
                ],
            },
        ],
    },
    {
        "country": "Brazil",
        "code": "BR",
        "states": [
            {
                "name": "Mato Grosso",
                "districts": [
                    {
                        "name": "Sorriso",
                        "localities": [
                            {"name": "Sorriso", "lat": -12.5425, "lon": -55.7211, "elev_m": 365},
                        ],
                    }
                ],
            },
            {
                "name": "Rio Grande do Sul",
                "districts": [
                    {
                        "name": "Uruguaiana",
                        "localities": [
                            {"name": "Uruguaiana", "lat": -29.7547, "lon": -57.0883, "elev_m": 66},
                        ],
                    }
                ],
            },
        ],
    },
    {
        "country": "Vietnam",
        "code": "VN",
        "states": [
            {
                "name": "Mekong Delta",
                "districts": [
                    {
                        "name": "An Giang",
                        "localities": [
                            {"name": "Long Xuyen", "lat": 10.3864, "lon": 105.4352, "elev_m": 4},
                        ],
                    },
                    {
                        "name": "Can Tho",
                        "localities": [
                            {"name": "Can Tho", "lat": 10.0452, "lon": 105.7469, "elev_m": 3},
                        ],
                    },
                ],
            }
        ],
    },
    {
        "country": "France",
        "code": "FR",
        "states": [
            {
                "name": "Centre-Val de Loire",
                "districts": [
                    {
                        "name": "Eure-et-Loir",
                        "localities": [
                            {"name": "Chartres", "lat": 48.4439, "lon": 1.4890, "elev_m": 142},
                        ],
                    }
                ],
            }
        ],
    },
    {
        "country": "Kenya",
        "code": "KE",
        "states": [
            {
                "name": "Rift Valley",
                "districts": [
                    {
                        "name": "Uasin Gishu",
                        "localities": [
                            {"name": "Eldoret", "lat": 0.5143, "lon": 35.2698, "elev_m": 2090},
                        ],
                    }
                ],
            }
        ],
    },
    {
        "country": "Australia",
        "code": "AU",
        "states": [
            {
                "name": "New South Wales",
                "districts": [
                    {
                        "name": "Griffith",
                        "localities": [
                            {"name": "Griffith", "lat": -34.2885, "lon": 146.0509, "elev_m": 129},
                        ],
                    }
                ],
            }
        ],
    },
]

_GEOCODE_CACHE: dict[str, tuple[float, Any]] = {}
_LAST_NOMINATIM_TS = 0.0
_NOMINATIM_LOCK = asyncio.Lock()


def browse_hierarchy(
    country: str | None = None, state: str | None = None, district: str | None = None
) -> dict[str, Any]:
    """Hierarchical browse for Country -> State -> District -> Locality."""
    if not country:
        return {
            "level": "countries",
            "items": [{"name": c["country"], "code": c["code"]} for c in WORLD_LOCATION_HIERARCHY],
        }

    country_obj = next(
        (c for c in WORLD_LOCATION_HIERARCHY if c["country"].lower() == country.strip().lower()),
        None,
    )
    if not country_obj:
        return {"level": "states", "items": []}

    if not state:
        return {
            "level": "states",
            "country": country_obj["country"],
            "items": [{"name": s["name"]} for s in country_obj["states"]],
        }

    state_obj = next(
        (s for s in country_obj["states"] if s["name"].lower() == state.strip().lower()),
        None,
    )
    if not state_obj:
        return {"level": "districts", "items": []}

    if not district:
        return {
            "level": "districts",
            "country": country_obj["country"],
            "state": state_obj["name"],
            "items": [{"name": d["name"]} for d in state_obj["districts"]],
        }

    district_obj = next(
        (d for d in state_obj["districts"] if d["name"].lower() == district.strip().lower()),
        None,
    )
    if not district_obj:
        return {"level": "localities", "items": []}

    return {
        "level": "localities",
        "country": country_obj["country"],
        "state": state_obj["name"],
        "district": district_obj["name"],
        "items": [
            {
                "name": loc["name"],
                "latitude": loc["lat"],
                "longitude": loc["lon"],
                "elevation_m": loc["elev_m"],
                "climate_zone": infer_climate_zone(loc["lat"]),
                "country": country_obj["country"],
                "state": state_obj["name"],
                "district": district_obj["name"],
            }
            for loc in district_obj["localities"]
        ],
    }


async def search_locations(query: str, limit: int = 8) -> list[dict[str, Any]]:
    """Search global places via Open-Meteo Geocoding API with short memory caching."""
    q = query.strip()
    if len(q) < 2:
        return []
    cache_key = f"search:{q.lower()}:{limit}"
    cached = _GEOCODE_CACHE.get(cache_key)
    if cached and cached[0] > time.time():
        return cached[1]

    settings = get_settings()
    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.get(
            f"{settings.OPEN_METEO_GEOCODING_URL}/search",
            params={"name": q, "count": min(max(limit, 1), 15), "language": "en", "format": "json"},
        )
        resp.raise_for_status()
        raw = resp.json().get("results") or []

    results = [
        {
            "name": item.get("name"),
            "country": item.get("country") or "",
            "state": item.get("admin1") or "",
            "district": item.get("admin2") or "",
            "locality": item.get("name") or "",
            "latitude": float(item["latitude"]),
            "longitude": float(item["longitude"]),
            "elevation_m": item.get("elevation"),
            "climate_zone": infer_climate_zone(float(item["latitude"])),
        }
        for item in raw
        if "latitude" in item and "longitude" in item
    ]
    _GEOCODE_CACHE[cache_key] = (time.time() + 900, results)
    return results


async def reverse_geocode(latitude: float, longitude: float) -> dict[str, Any]:
    """Rate-limited, cached reverse geocoding via Nominatim plus Open-Elevation fallback."""
    global _LAST_NOMINATIM_TS
    cache_key = f"rev:{round(latitude, 3)}:{round(longitude, 3)}"
    cached = _GEOCODE_CACHE.get(cache_key)
    if cached and cached[0] > time.time():
        return cached[1]

    settings = get_settings()
    address: dict[str, Any] = {}
    async with _NOMINATIM_LOCK:
        elapsed = time.time() - _LAST_NOMINATIM_TS
        if elapsed < 1.05:
            await asyncio.sleep(1.05 - elapsed)
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    f"{settings.NOMINATIM_BASE_URL}/reverse",
                    params={
                        "format": "jsonv2",
                        "lat": latitude,
                        "lon": longitude,
                        "zoom": 14,
                        "addressdetails": 1,
                    },
                    headers={"User-Agent": settings.NOMINATIM_USER_AGENT},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    address = data.get("address") or {}
        except Exception:
            address = {}
        finally:
            _LAST_NOMINATIM_TS = time.time()

    elevation = await lookup_elevation(latitude, longitude)
    locality = (
        address.get("village")
        or address.get("town")
        or address.get("city")
        or address.get("hamlet")
        or ""
    )
    district = address.get("state_district") or address.get("county") or ""
    state = address.get("state") or address.get("region") or ""
    country = address.get("country") or "International Coordinates"

    payload = {
        "latitude": round(latitude, 6),
        "longitude": round(longitude, 6),
        "country": country,
        "state": state,
        "district": district,
        "locality": locality,
        "elevation_m": elevation,
        "climate_zone": infer_climate_zone(latitude),
    }
    _GEOCODE_CACHE[cache_key] = (time.time() + 1800, payload)
    return payload


async def lookup_elevation(latitude: float, longitude: float) -> float | None:
    """Resolve DEM elevation in meters via Open-Meteo Elevation API."""
    cache_key = f"elev:{round(latitude, 3)}:{round(longitude, 3)}"
    cached = _GEOCODE_CACHE.get(cache_key)
    if cached and cached[0] > time.time():
        return cached[1]

    settings = get_settings()
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                f"{settings.OPEN_METEO_BASE_URL}/elevation",
                params={"latitude": latitude, "longitude": longitude},
            )
            if resp.status_code == 200:
                elevs = resp.json().get("elevation") or []
                if elevs:
                    val = round(float(elevs[0]), 1)
                    _GEOCODE_CACHE[cache_key] = (time.time() + 86400, val)
                    return val
    except Exception:
        return None
    return None

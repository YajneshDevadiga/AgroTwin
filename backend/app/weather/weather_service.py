"""Async Open-Meteo weather client with DB caching, FAO-56 ET0 enrichment, and alerts."""

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.models.farm import Farm, WeatherAlert, WeatherCache
from app.weather.et0 import compute_daily_gdd, compute_fao56_et0


WMO_CONDITION_MAP: dict[int, str] = {
    0: "Clear Sky",
    1: "Mainly Clear",
    2: "Partly Cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing Rime Fog",
    51: "Light Drizzle",
    53: "Moderate Drizzle",
    55: "Dense Drizzle",
    61: "Slight Rain",
    63: "Moderate Rain",
    65: "Heavy Rain",
    71: "Slight Snow",
    73: "Moderate Snow",
    75: "Heavy Snow",
    80: "Rain Showers",
    81: "Moderate Showers",
    82: "Violent Showers",
    95: "Thunderstorm",
}


async def _fetch_open_meteo_forecast(latitude: float, longitude: float) -> dict[str, Any]:
    settings = get_settings()
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": ",".join(
            [
                "temperature_2m",
                "relative_humidity_2m",
                "apparent_temperature",
                "precipitation",
                "rain",
                "weather_code",
                "cloud_cover",
                "wind_speed_10m",
                "wind_direction_10m",
                "surface_pressure",
            ]
        ),
        "daily": ",".join(
            [
                "weather_code",
                "temperature_2m_max",
                "temperature_2m_min",
                "precipitation_sum",
                "rain_sum",
                "et0_fao_evapotranspiration",
                "shortwave_radiation_sum",
                "wind_speed_10m_max",
                "uv_index_max",
            ]
        ),
        "past_days": 14,
        "forecast_days": 7,
        "timezone": "auto",
    }
    async with httpx.AsyncClient(timeout=12.0) as client:
        resp = await client.get(f"{settings.OPEN_METEO_BASE_URL}/forecast", params=params)
        if resp.status_code != 200:
            raise AgroTwinError(
                detail="Meteorological upstream provider returned an error.",
                status_code=502,
                code="WEATHER_PROVIDER_ERROR",
            )
        return resp.json()


async def fetch_historical_weather_span(
    latitude: float, longitude: float, start_date: date, end_date: date
) -> list[dict[str, Any]]:
    """Fetch observed daily weather from Open-Meteo Archive API for crop simulations."""
    settings = get_settings()
    today = date.today()
    capped_end = min(end_date, today - timedelta(days=2))
    if capped_end <= start_date:
        return []

    params = {
        "latitude": latitude,
        "longitude": longitude,
        "start_date": start_date.isoformat(),
        "end_date": capped_end.isoformat(),
        "daily": ",".join(
            [
                "temperature_2m_max",
                "temperature_2m_min",
                "precipitation_sum",
                "et0_fao_evapotranspiration",
                "shortwave_radiation_sum",
                "wind_speed_10m_max",
            ]
        ),
        "timezone": "UTC",
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(f"{settings.OPEN_METEO_ARCHIVE_URL}/archive", params=params)
            if resp.status_code != 200:
                return []
            daily = resp.json().get("daily") or {}
    except Exception:
        return []

    dates = daily.get("time") or []
    t_max_arr = daily.get("temperature_2m_max") or []
    t_min_arr = daily.get("temperature_2m_min") or []
    rain_arr = daily.get("precipitation_sum") or []
    et0_arr = daily.get("et0_fao_evapotranspiration") or []
    rad_arr = daily.get("shortwave_radiation_sum") or []
    wind_arr = daily.get("wind_speed_10m_max") or []

    rows: list[dict[str, Any]] = []
    for idx, dt_str in enumerate(dates):
        d = date.fromisoformat(dt_str)
        tmax = float(t_max_arr[idx]) if idx < len(t_max_arr) and t_max_arr[idx] is not None else 28.0
        tmin = float(t_min_arr[idx]) if idx < len(t_min_arr) and t_min_arr[idx] is not None else 18.0
        rain = float(rain_arr[idx]) if idx < len(rain_arr) and rain_arr[idx] is not None else 0.0
        rad = float(rad_arr[idx]) if idx < len(rad_arr) and rad_arr[idx] is not None else None
        wind_ms = (
            float(wind_arr[idx]) / 3.6 * 0.748
            if idx < len(wind_arr) and wind_arr[idx] is not None
            else None
        )
        et0_raw = et0_arr[idx] if idx < len(et0_arr) else None
        et0 = (
            float(et0_raw)
            if et0_raw is not None
            else compute_fao56_et0(tmax, tmin, None, wind_ms, rad, latitude, None, d)
        )
        rows.append(
            {
                "date": dt_str,
                "t_max_c": round(tmax, 2),
                "t_min_c": round(tmin, 2),
                "rain_mm": round(rain, 2),
                "et0_mm": round(et0, 2),
                "gdd_base10": compute_daily_gdd(tmax, tmin, 10.0, 30.0),
            }
        )
    return rows


def _normalize_weather_payload(raw: dict[str, Any], latitude: float, elevation_m: float | None) -> dict[str, Any]:
    cur = raw.get("current") or {}
    daily = raw.get("daily") or {}
    dates = daily.get("time") or []
    t_max_arr = daily.get("temperature_2m_max") or []
    t_min_arr = daily.get("temperature_2m_min") or []
    rain_arr = daily.get("precipitation_sum") or []
    et0_arr = daily.get("et0_fao_evapotranspiration") or []
    rad_arr = daily.get("shortwave_radiation_sum") or []
    wind_max_arr = daily.get("wind_speed_10m_max") or []
    code_arr = daily.get("weather_code") or []
    uv_arr = daily.get("uv_index_max") or []

    today_iso = date.today().isoformat()
    daily_rows: list[dict[str, Any]] = []
    for idx, dt_str in enumerate(dates):
        d = date.fromisoformat(dt_str)
        tmax = float(t_max_arr[idx]) if idx < len(t_max_arr) and t_max_arr[idx] is not None else 27.0
        tmin = float(t_min_arr[idx]) if idx < len(t_min_arr) and t_min_arr[idx] is not None else 17.0
        rain = float(rain_arr[idx]) if idx < len(rain_arr) and rain_arr[idx] is not None else 0.0
        rad = float(rad_arr[idx]) if idx < len(rad_arr) and rad_arr[idx] is not None else None
        wind_10_kmh = (
            float(wind_max_arr[idx]) if idx < len(wind_max_arr) and wind_max_arr[idx] is not None else 8.0
        )
        wind_2m_ms = (wind_10_kmh / 3.6) * 0.748
        et0_raw = et0_arr[idx] if idx < len(et0_arr) else None
        et0_val = (
            round(float(et0_raw), 2)
            if et0_raw is not None
            else compute_fao56_et0(
                tmax,
                tmin,
                float(cur.get("relative_humidity_2m") or 65.0),
                wind_2m_ms,
                rad,
                latitude,
                elevation_m,
                d,
            )
        )
        wcode = int(code_arr[idx]) if idx < len(code_arr) and code_arr[idx] is not None else 0
        daily_rows.append(
            {
                "date": dt_str,
                "is_forecast": dt_str >= today_iso,
                "weather_code": wcode,
                "condition": WMO_CONDITION_MAP.get(wcode, "Clear"),
                "t_max_c": round(tmax, 1),
                "t_min_c": round(tmin, 1),
                "precipitation_mm": round(rain, 1),
                "et0_mm": et0_val,
                "gdd_base10": compute_daily_gdd(tmax, tmin, 10.0, 30.0),
                "wind_max_kmh": round(wind_10_kmh, 1),
                "uv_index_max": float(uv_arr[idx]) if idx < len(uv_arr) and uv_arr[idx] is not None else None,
            }
        )

    cur_code = int(cur.get("weather_code") or 0)
    wind_kmh = float(cur.get("wind_speed_10m") or 0.0)
    current_dto = {
        "temperature": float(cur.get("temperature_2m") or 0.0),
        "apparentTemperature": float(cur.get("apparent_temperature") or cur.get("temperature_2m") or 0.0),
        "humidity": float(cur.get("relative_humidity_2m") or 0.0),
        "windSpeed": round(wind_kmh, 1),
        "windDirection": float(cur.get("wind_direction_10m") or 0.0),
        "precipitation": float(cur.get("precipitation") or 0.0),
        "cloudCover": float(cur.get("cloud_cover") or 0.0),
        "surfacePressure": float(cur.get("surface_pressure") or 1013.2),
        "weatherCode": cur_code,
        "condition": WMO_CONDITION_MAP.get(cur_code, "Clear Sky"),
        "observedAt": cur.get("time") or datetime.now(timezone.utc).isoformat(),
    }

    history_days = [r for r in daily_rows if not r["is_forecast"]][-14:]
    forecast_days = [r for r in daily_rows if r["is_forecast"]][:7]

    return {
        "current": current_dto,
        "history_14d": history_days,
        "forecast_7d": forecast_days,
        "summary": {
            "rainfall_14d_mm": round(sum(d["precipitation_mm"] for d in history_days), 1),
            "rainfall_next_7d_mm": round(sum(d["precipitation_mm"] for d in forecast_days), 1),
            "et0_next_7d_mm": round(sum(d["et0_mm"] for d in forecast_days), 1),
            "gdd_14d": round(sum(d["gdd_base10"] for d in history_days), 1),
        },
    }


def generate_weather_alerts_from_forecast(normalized: dict[str, Any]) -> list[dict[str, Any]]:
    alerts: list[dict[str, Any]] = []
    forecast = normalized.get("forecast_7d") or []
    if not forecast:
        return alerts

    max_temp = max(d["t_max_c"] for d in forecast)
    min_temp = min(d["t_min_c"] for d in forecast)
    max_rain = max(d["precipitation_mm"] for d in forecast)
    total_rain_7d = sum(d["precipitation_mm"] for d in forecast)
    total_et0_7d = sum(d["et0_mm"] for d in forecast)

    now = datetime.now(timezone.utc)
    until = now + timedelta(days=3)

    if max_temp >= 38.0:
        alerts.append(
            {
                "alert_type": "heat_stress",
                "severity": "high",
                "title": f"Extreme Heat Advisory ({max_temp:.1f}°C)",
                "message": "Forecast canopy temperatures exceed 38°C. Schedule evening irrigation and monitor pollination.",
                "valid_from": now.isoformat(),
                "valid_until": until.isoformat(),
            }
        )
    if min_temp <= 3.0:
        alerts.append(
            {
                "alert_type": "frost_risk",
                "severity": "high",
                "title": f"Low Temperature / Frost Risk ({min_temp:.1f}°C)",
                "message": "Nighttime minimum falls near freezing. Protect sensitive seedlings where possible.",
                "valid_from": now.isoformat(),
                "valid_until": until.isoformat(),
            }
        )
    if max_rain >= 55.0:
        alerts.append(
            {
                "alert_type": "heavy_rainfall",
                "severity": "medium",
                "title": f"Heavy Daily Rainfall ({max_rain:.1f} mm)",
                "message": "Pause scheduled irrigation and inspect field drainage channels for surface runoff.",
                "valid_from": now.isoformat(),
                "valid_until": until.isoformat(),
            }
        )
    if total_rain_7d < 5.0 and total_et0_7d > 32.0:
        alerts.append(
            {
                "alert_type": "evaporative_deficit",
                "severity": "medium",
                "title": "Elevated Crop Evaporative Demand",
                "message": f"7-day ET0 ({total_et0_7d:.1f} mm) significantly exceeds forecast precipitation ({total_rain_7d:.1f} mm).",
                "valid_from": now.isoformat(),
                "valid_until": until.isoformat(),
            }
        )
    return alerts


async def get_weather_bundle(
    db: AsyncSession,
    latitude: float,
    longitude: float,
    elevation_m: float | None = None,
) -> dict[str, Any]:
    lat_r = round(latitude, 2)
    lon_r = round(longitude, 2)
    now = datetime.now(timezone.utc)

    cached = await db.scalar(
        select(WeatherCache)
        .where(
            WeatherCache.lat_rounded == lat_r,
            WeatherCache.lon_rounded == lon_r,
            WeatherCache.data_type == "bundle",
            WeatherCache.expires_at > now,
        )
        .order_by(desc(WeatherCache.created_at))
    )
    if cached:
        return cached.payload_json

    raw = await _fetch_open_meteo_forecast(latitude, longitude)
    normalized = _normalize_weather_payload(raw, latitude, elevation_m)
    normalized["alerts"] = generate_weather_alerts_from_forecast(normalized)
    normalized["coordinates"] = {"latitude": latitude, "longitude": longitude}

    settings = get_settings()
    db.add(
        WeatherCache(
            lat_rounded=lat_r,
            lon_rounded=lon_r,
            provider="open-meteo",
            data_type="bundle",
            target_date=date.today(),
            et0_mm=normalized["summary"]["et0_next_7d_mm"],
            payload_json=normalized,
            expires_at=now + timedelta(seconds=settings.WEATHER_CACHE_TTL_SECONDS),
        )
    )
    await db.commit()
    return normalized


async def sync_farm_weather_alerts(
    db: AsyncSession, farm: Farm, alerts: list[dict[str, Any]]
) -> list[WeatherAlert]:
    saved: list[WeatherAlert] = []
    for item in alerts:
        row = WeatherAlert(
            farm_id=farm.id,
            alert_type=item["alert_type"],
            severity=item["severity"],
            title=item["title"],
            message=item["message"],
            valid_from=datetime.fromisoformat(item["valid_from"]),
            valid_until=datetime.fromisoformat(item["valid_until"]),
        )
        db.add(row)
        saved.append(row)
    if saved:
        await db.commit()
    return saved

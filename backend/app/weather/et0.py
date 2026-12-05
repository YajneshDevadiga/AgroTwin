"""FAO-56 Penman-Monteith reference evapotranspiration (ET0) and thermal time (GDD)."""

import math
from datetime import date


def _saturation_vapor_pressure(temp_c: float) -> float:
    return 0.6108 * math.exp((17.27 * temp_c) / (temp_c + 237.3))


def _extraterrestrial_radiation_mj_m2_day(latitude_deg: float, day_of_year: int) -> float:
    lat_rad = math.radians(max(min(latitude_deg, 66.5), -66.5))
    dr = 1.0 + 0.033 * math.cos((2.0 * math.pi / 365.0) * day_of_year)
    delta = 0.409 * math.sin((2.0 * math.pi / 365.0) * day_of_year - 1.39)
    tan_prod = -math.tan(lat_rad) * math.tan(delta)
    tan_prod = max(min(tan_prod, 1.0), -1.0)
    ws = math.acos(tan_prod)
    gsc = 0.0820
    ra = (
        (24.0 * 60.0 / math.pi)
        * gsc
        * dr
        * (
            ws * math.sin(lat_rad) * math.sin(delta)
            + math.cos(lat_rad) * math.cos(delta) * math.sin(ws)
        )
    )
    return max(ra, 1.0)


def compute_fao56_et0(
    t_max_c: float,
    t_min_c: float,
    rh_mean_pct: float | None,
    wind_speed_2m_ms: float | None,
    solar_radiation_mj_m2: float | None,
    latitude_deg: float,
    elevation_m: float | None,
    target_date: date,
) -> float:
    """Compute daily FAO-56 Penman-Monteith ET0 (mm/day).

    Falls back to Hargreaves-Samani if wind/humidity/radiation are unavailable.
    """
    t_mean = 0.5 * (t_max_c + t_min_c)
    doy = target_date.timetuple().tm_yday
    ra = _extraterrestrial_radiation_mj_m2_day(latitude_deg, doy)

    if rh_mean_pct is None or wind_speed_2m_ms is None:
        td = max(t_max_c - t_min_c, 0.5)
        et0 = 0.0023 * (t_mean + 17.8) * math.sqrt(td) * (0.408 * ra)
        return round(max(et0, 0.2), 2)

    elev = elevation_m if elevation_m is not None else 200.0
    p_kpa = 101.3 * (((293.0 - 0.0065 * elev) / 293.0) ** 5.26)
    gamma = 0.000665 * p_kpa  # psychrometric constant

    es = 0.5 * (_saturation_vapor_pressure(t_max_c) + _saturation_vapor_pressure(t_min_c))
    ea = es * max(min(rh_mean_pct, 100.0), 5.0) / 100.0
    delta = (4098.0 * _saturation_vapor_pressure(t_mean)) / ((t_mean + 237.3) ** 2)

    if solar_radiation_mj_m2 is not None and solar_radiation_mj_m2 > 0:
        rs = solar_radiation_mj_m2
    else:
        rs = 0.16 * math.sqrt(max(t_max_c - t_min_c, 1.0)) * ra

    rso = (0.75 + 2e-5 * elev) * ra
    rns = 0.77 * rs
    t_max_k4 = (t_max_c + 273.16) ** 4
    t_min_k4 = (t_min_c + 273.16) ** 4
    sigma = 4.903e-9
    rs_ratio = min(max(rs / max(rso, 1.0), 0.25), 1.0)
    rnl = (
        sigma
        * 0.5
        * (t_max_k4 + t_min_k4)
        * (0.34 - 0.14 * math.sqrt(max(ea, 0.05)))
        * (1.35 * rs_ratio - 0.35)
    )
    rn = rns - rnl
    u2 = max(wind_speed_2m_ms, 0.2)

    numerator = 0.408 * delta * rn + gamma * (900.0 / (t_mean + 273.0)) * u2 * max(es - ea, 0.0)
    denominator = delta + gamma * (1.0 + 0.34 * u2)
    et0 = numerator / denominator
    return round(max(et0, 0.2), 2)


def compute_daily_gdd(
    t_max_c: float, t_min_c: float, t_base_c: float, t_upper_c: float
) -> float:
    """Compute bounded single-sine / average Growing Degree Days."""
    tmax_adj = min(max(t_max_c, t_base_c), t_upper_c)
    tmin_adj = min(max(t_min_c, t_base_c), t_upper_c)
    return round(max(0.5 * (tmax_adj + tmin_adj) - t_base_c, 0.0), 2)

"""Cached loader for documented YAML agronomic, soil, and irrigation parameter sets."""

from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

SCIENCE_DIR = Path(__file__).resolve().parent / "science"


@lru_cache(maxsize=1)
def load_crops_catalog() -> dict[str, dict[str, Any]]:
    with (SCIENCE_DIR / "crops.yaml").open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    return dict(data.get("crops", {}))


@lru_cache(maxsize=1)
def load_soils_catalog() -> dict[str, dict[str, Any]]:
    with (SCIENCE_DIR / "soils.yaml").open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    return dict(data.get("soils", {}))


@lru_cache(maxsize=1)
def load_irrigation_catalog() -> dict[str, dict[str, Any]]:
    with (SCIENCE_DIR / "irrigation.yaml").open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    return dict(data.get("irrigation_methods", {}))


def get_crop_spec(crop: str) -> dict[str, Any]:
    catalog = load_crops_catalog()
    key = crop.strip().lower()
    if key not in catalog:
        raise ValueError(f"Unsupported crop '{crop}'. Supported crops: rice, wheat, maize.")
    return catalog[key]


def get_soil_spec(soil: str) -> dict[str, Any]:
    catalog = load_soils_catalog()
    key = soil.strip().lower()
    return catalog.get(key, catalog["unknown"])


def get_irrigation_spec(method: str) -> dict[str, Any]:
    catalog = load_irrigation_catalog()
    key = method.strip().lower()
    if key not in catalog:
        raise ValueError(f"Unsupported irrigation method '{method}'.")
    return catalog[key]

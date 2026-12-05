"""Version 1 API router aggregation."""

from fastapi import APIRouter

from app.api.v1 import (
    assistant,
    auth,
    contact,
    disease_detection,
    domains,
    farms,
    locations,
    notifications,
    reports,
    scenarios,
    simulations,
    system,
    translations,
    users,
    weather,
    yield_prediction,
)

api_v1_router = APIRouter()
api_v1_router.include_router(system.router)
api_v1_router.include_router(auth.router)
api_v1_router.include_router(users.router)
api_v1_router.include_router(notifications.router)
api_v1_router.include_router(contact.router)
api_v1_router.include_router(locations.router)
api_v1_router.include_router(domains.crops_router)
api_v1_router.include_router(domains.soils_router)
api_v1_router.include_router(domains.irrigation_router)
api_v1_router.include_router(farms.router)
api_v1_router.include_router(weather.router)
api_v1_router.include_router(simulations.router)
api_v1_router.include_router(scenarios.router)
api_v1_router.include_router(yield_prediction.router)
api_v1_router.include_router(disease_detection.router)
api_v1_router.include_router(reports.router)
api_v1_router.include_router(assistant.router)
api_v1_router.include_router(translations.router)

# AgroTwin Production Backend

FastAPI + PostgreSQL/PostGIS + Redis/Celery + AquaCrop-OSPy + ML/CNN agricultural intelligence backend for AgroTwin.

## Quick Start (Docker Compose — Recommended)

```bash
cd backend
cp .env.example .env
# Edit .env with strong JWT secrets and optional SMTP/LLM keys
docker compose up --build
```

Services started:
- **FastAPI API**: `http://localhost:8000` (OpenAPI docs: `http://localhost:8000/docs`)
- **PostgreSQL 16 + PostGIS 3.4**: `localhost:5432`
- **Redis 7 + Celery Worker**: background simulation & report processing
- **Mailpit Dev SMTP UI**: `http://localhost:8025`

## Core Academic ML Artifacts (`trained_models/`)

AgroTwin never fabricates ML metrics or disease classifications. Before calling `/api/v1/yield/predict` or `/api/v1/disease/predict`:
1. Place validated Rice/Wheat/Maize tabular yield CSV records under `backend/datasets/yield/` and run:
   ```bash
   python -m app.ml.yield_model.trainer --csv ./datasets/yield/crop_yield_records.csv
   ```
2. Place labeled leaf disease image directories (`rice/`, `wheat/`, `maize/` disease classes) under `backend/datasets/disease/` and run:
   ```bash
   python -m app.ml.disease_model.trainer --data-dir ./datasets/disease --epochs 12
   ```

## Automated Verification

```bash
cd backend
python -m unittest discover -s tests -v
```

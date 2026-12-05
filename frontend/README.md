# AgroTwin Frontend

AI-powered agricultural digital twin, multi-crop yield prediction, and leaf disease detection web application for **Rice**, **Wheat**, and **Maize**.

## Tech Stack
- **React 19 + TypeScript + Vite**
- **Tailwind CSS v4** (`DM Serif Display`, `Manrope`, `Inter`, `Noto Sans Kannada`, `Noto Sans Devanagari`)
- **Three.js + React Three Fiber + Drei** (Interactive 3D farm terrain, soil strata, roots, irrigation visualization, hotspots)
- **Recharts** (Rainfall forecast/historical & SHAP feature contribution charts)
- **Framer Motion**, **React Router**, **TanStack Query**, **React Hook Form + Zod**, **Zustand**, **i18next** (`en` / `kn` / `hi`)

## Getting Started

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

## Production Build

```bash
npm run build
```

## Notes on Assets & Data Provenance
- **Weather Center & Dashboard Weather:** Live meteorological observations and 7-day forecasts are fetched from Open-Meteo (`https://api.open-meteo.com/v1`). Modeled root-zone moisture/field guidance is strictly labeled as a simulated estimate.
- **ML Yield & CNN Disease Detection:** Connected to typed FastAPI service interfaces in `src/services/api.ts`. AgroTwin never fabricates yield predictions, model accuracy, or disease classifications when backend inference endpoints are offline.
- **Photographic Assets:** Local agricultural photography is stored under `public/assets/photographs/`.

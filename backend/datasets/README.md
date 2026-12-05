# AgroTwin Datasets Directory

Place validated training and reference datasets in the subdirectories below:

- `yield/`: Tabular CSV records for **Rice**, **Wheat**, and **Maize** (`crop_type, soil_type, irrigation_method, latitude, area_hectares, season_rain_mm, season_mean_temp_c, water_supply_mm, fertilizer_level, observed_yield_t_ha`).
- `disease/`: Labeled leaf RGB folders (`rice/`, `wheat/`, `maize/` classes) for MobileNetV2 fine-tuning and out-of-distribution calibration.
- `gis/`: Optional regional GIS boundary overrides or GeoNames dumps.
- `knowledge/`: Optional agronomic reference guides (FAO/IRRI/CIMMYT).

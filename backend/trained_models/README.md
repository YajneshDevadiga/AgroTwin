# AgroTwin Trained Model Artifacts

Generated model weights and cross-validation metric registries are written here by the offline ML training pipelines:

- `yield/` (`rf_pipeline.joblib`, `xgboost_pipeline.joblib`, `registry.json`)
- `disease/` (`mobilenetv2_leaf_disease.keras`, `registry.json`)

Until real models are trained and saved here, `/api/v1/yield/predict` and `/api/v1/disease/predict` truthfully report `503` unconfigured/untrained status rather than fabricating predictions.

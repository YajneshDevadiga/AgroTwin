"""Reproducible Leaf Disease CNN (MobileNetV2) training pipeline for Rice, Wheat & Maize.

Usage:
    python -m app.ml.disease_model.trainer --data-dir ./datasets/disease
"""

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

from app.config.settings import get_settings

SUPPORTED_DISEASE_CLASSES: dict[str, list[str]] = {
    "rice": [
        "rice_bacterial_leaf_blight",
        "rice_brown_spot",
        "rice_leaf_smut",
        "rice_blast",
        "rice_healthy",
    ],
    "wheat": [
        "wheat_septoria",
        "wheat_stripe_rust",
        "wheat_leaf_rust",
        "wheat_powdery_mildew",
        "wheat_healthy",
    ],
    "maize": [
        "maize_northern_leaf_blight",
        "maize_common_rust",
        "maize_gray_leaf_spot",
        "maize_healthy",
    ],
}


def train_disease_mobilenetv2(data_dir: Path, epochs: int = 10, batch_size: int = 32) -> dict:
    """Fine-tune MobileNetV2 on curated Rice/Wheat/Maize leaf directories."""
    if not data_dir.exists():
        raise FileNotFoundError(f"Disease image dataset directory not found: '{data_dir}'")

    try:
        import tensorflow as tf
        from tensorflow.keras import layers, models
        from tensorflow.keras.applications import MobileNetV2
        from tensorflow.keras.applications.mobilenet_v2 import preprocess_input
    except ImportError as exc:
        raise RuntimeError(
            "TensorFlow is required to train the MobileNetV2 leaf disease classifier."
        ) from exc

    img_size = (224, 224)
    train_ds = tf.keras.utils.image_dataset_from_directory(
        data_dir,
        validation_split=0.2,
        subset="training",
        seed=42,
        image_size=img_size,
        batch_size=batch_size,
        label_mode="categorical",
    )
    val_ds = tf.keras.utils.image_dataset_from_directory(
        data_dir,
        validation_split=0.2,
        subset="validation",
        seed=42,
        image_size=img_size,
        batch_size=batch_size,
        label_mode="categorical",
    )

    class_names = list(train_ds.class_names)
    base_model = MobileNetV2(
        input_shape=(224, 224, 3), include_top=False, weights="imagenet"
    )
    base_model.trainable = False

    inputs = layers.Input(shape=(224, 224, 3))
    x = layers.RandomFlip("horizontal")(inputs)
    x = layers.RandomRotation(0.08)(x)
    x = layers.Lambda(preprocess_input)(x)
    x = base_model(x, training=False)
    x = layers.GlobalAveragePooling2D()(x)
    x = layers.Dropout(0.25)(x)
    outputs = layers.Dense(len(class_names), activation="softmax")(x)

    model = models.Model(inputs, outputs)
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=1e-3),
        loss="categorical_crossentropy",
        metrics=["accuracy"],
    )
    history = model.fit(train_ds, validation_data=val_ds, epochs=epochs)
    val_acc = float(history.history.get("val_accuracy", [0.0])[-1])

    # Compute validation precision, recall, macro-F1 and confusion matrix cleanly
    import numpy as np
    from sklearn.metrics import classification_report, confusion_matrix

    y_true: list[int] = []
    y_pred: list[int] = []
    for batch_images, batch_labels in val_ds:
        preds = model.predict(batch_images, verbose=0)
        y_true.extend(np.argmax(batch_labels.numpy(), axis=1).tolist())
        y_pred.extend(np.argmax(preds, axis=1).tolist())

    report = classification_report(
        y_true, y_pred, target_names=class_names, output_dict=True, zero_division=0
    )
    cm = confusion_matrix(y_true, y_pred).tolist() if y_true else []
    macro_avg = report.get("macro avg", {})

    out_dir = get_settings().DISEASE_MODEL_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    weights_name = "mobilenetv2_leaf_disease.keras"
    model.save(out_dir / weights_name)

    registry = {
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "architecture": "MobileNetV2",
        "version": "1.0.0-mobilenetv2",
        "artifact": weights_name,
        "input_size": [224, 224],
        "class_names": class_names,
        "validation_accuracy": round(val_acc, 4),
        "macro_precision": round(float(macro_avg.get("precision", 0.0)), 4),
        "macro_recall": round(float(macro_avg.get("recall", 0.0)), 4),
        "macro_f1": round(float(macro_avg.get("f1-score", 0.0)), 4),
        "confusion_matrix": cm,
    }
    (out_dir / "registry.json").write_text(json.dumps(registry, indent=2), encoding="utf-8")
    return registry


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train AgroTwin MobileNetV2 Leaf Disease CNN")
    parser.add_argument("--data-dir", required=True, help="Directory with labeled crop leaf folders")
    parser.add_argument("--epochs", type=int, default=10)
    args = parser.parse_args()
    print(json.dumps(train_disease_mobilenetv2(Path(args.data_dir), epochs=args.epochs), indent=2))

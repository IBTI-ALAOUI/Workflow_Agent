"""
Train the Wisconsin Breast Cancer classifier and save the model.
Run once before starting the ML service:
    python train.py
"""
import os
import joblib
import numpy as np
from sklearn.datasets import load_breast_cancer
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report
from tracking import compute_metrics, log_training_run

MODEL_PATH = os.environ.get("MODEL_PATH", os.path.join(os.path.dirname(__file__), "model.joblib"))


def train():
    print("Loading Wisconsin Breast Cancer dataset...")
    data = load_breast_cancer()
    X, y = data.data, data.target           # 569 samples, 30 features
    feature_names = list(data.feature_names)
    target_names = list(data.target_names)  # ['malignant', 'benign']

    print(f"  Samples : {X.shape[0]}  |  Features : {X.shape[1]}")
    print(f"  Classes : {target_names}")

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(max_iter=10000, random_state=42)),
    ])

    pipeline.fit(X_train, y_train)

    y_pred = pipeline.predict(X_test)
    print("\nClassification report on test set:")
    print(classification_report(y_test, y_pred, target_names=target_names))

    # Save model + metadata
    artifact = {
        "pipeline": pipeline,
        "feature_names": feature_names,
        "target_names": target_names,
        "n_features": X.shape[1],
        "accuracy": compute_metrics(y_test, y_pred)["accuracy"],
    }
    log_training_run(
        pipeline,
        params={"model": "LogisticRegression", "scaler": "StandardScaler", "max_iter": 10000,
                "test_size": 0.2, "random_state": 42, "n_samples": int(X.shape[0]), "n_features": int(X.shape[1])},
        metrics=compute_metrics(y_test, y_pred),
    )

    os.makedirs(os.path.dirname(MODEL_PATH), exist_ok=True)
    joblib.dump(artifact, MODEL_PATH)
    print(f"\nModel saved to {MODEL_PATH}")
    return artifact


if __name__ == "__main__":
    train()

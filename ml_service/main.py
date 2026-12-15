"""
FlowForge ML Service — FastAPI app for breast cancer prediction.

Endpoints:
  GET  /health       → service status + model info
  GET  /features     → list of expected feature names
  POST /predict      → run prediction on 30 features
  POST /train        → retrain and reload the model

Run:
  uvicorn main:app --port 8001 --reload
Or via Docker Compose.
"""
import os
import joblib
import numpy as np
from pathlib import Path
from contextlib import asynccontextmanager
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from tracking import compute_metrics, log_training_run

# ── Model paths ───────────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).parent
MODEL_PATH = Path(os.environ.get("MODEL_PATH", BASE_DIR / "model.joblib"))

# ── Global model state ────────────────────────────────────────────────────────
_model_artifact: Optional[dict] = None


def _load_model() -> Optional[dict]:
    """Load model artifact from disk if it exists."""
    global _model_artifact
    if MODEL_PATH.exists():
        try:
            _model_artifact = joblib.load(MODEL_PATH)
            print(f"✅ Modèle chargé depuis {MODEL_PATH}")
            return _model_artifact
        except Exception as e:
            print(f"⚠️  Impossible de charger le modèle : {e}")
            _model_artifact = None
    else:
        print(f"ℹ️  Aucun modèle trouvé à {MODEL_PATH} — lancez /train ou 'python train.py'")
        _model_artifact = None
    return _model_artifact


def _train_and_save() -> dict:
    """Train a fresh model (StandardScaler → LogisticRegression) and save it."""
    from sklearn.datasets import load_breast_cancer
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    from sklearn.pipeline import Pipeline
    from sklearn.model_selection import train_test_split
    from sklearn.metrics import accuracy_score

    data = load_breast_cancer()
    X, y = data.data, data.target
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(max_iter=10000, random_state=42)),
    ])
    pipeline.fit(X_train, y_train)

    y_pred = pipeline.predict(X_test)
    acc = accuracy_score(y_test, y_pred)
    run_id = log_training_run(
        pipeline,
        params={"model": "LogisticRegression", "scaler": "StandardScaler", "max_iter": 10000,
                "test_size": 0.2, "random_state": 42, "n_samples": int(X.shape[0]), "n_features": int(X.shape[1])},
        metrics=compute_metrics(y_test, y_pred),
    )
    artifact = {
        "pipeline": pipeline,
        "feature_names": list(data.feature_names),
        "target_names": list(data.target_names),   # ['malignant', 'benign']
        "n_features": int(X.shape[1]),
        "accuracy": round(float(acc), 4),
        "mlflow_run_id": run_id,
    }
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(artifact, MODEL_PATH)
    return artifact


# ── Lifespan ──────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Auto-train if no model exists yet
    if not MODEL_PATH.exists():
        print("🔄 Pas de modèle — entraînement automatique au démarrage...")
        try:
            global _model_artifact
            _model_artifact = _train_and_save()
            print(f"✅ Modèle entraîné — précision test : {_model_artifact['accuracy']:.2%}")
        except Exception as e:
            print(f"❌ Échec de l'entraînement : {e}")
    else:
        _load_model()
    yield


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="FlowForge ML Service",
    description="Breast cancer prediction API (Wisconsin dataset, StandardScaler + LogisticRegression)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Schemas ───────────────────────────────────────────────────────────────────

class PredictRequest(BaseModel):
    features: List[float] = Field(
        ...,
        min_length=30,
        max_length=30,
        description="30 numerical features in the order of sklearn's load_breast_cancer()",
        example=[17.99, 10.38, 122.8, 1001.0, 0.1184, 0.2776, 0.3001, 0.1471,
                 0.2419, 0.07871, 1.095, 0.9053, 8.589, 153.4, 0.006399, 0.04904,
                 0.05373, 0.01587, 0.03003, 0.006193, 25.38, 17.33, 184.6, 2019.0,
                 0.1622, 0.6656, 0.7119, 0.2654, 0.4601, 0.1189],
    )


class PredictResponse(BaseModel):
    prediction: str          # "0" or "1" (class index as string)
    label: str               # "malignant" or "benign"
    probability: float       # confidence for predicted class
    probabilities: dict      # {"malignant": 0.xx, "benign": 0.xx}


class HealthResponse(BaseModel):
    status: str
    model_loaded: bool
    n_features: Optional[int] = None
    accuracy: Optional[float] = None
    target_names: Optional[List[str]] = None


class FeatureResponse(BaseModel):
    n_features: int
    feature_names: List[str]


class TrainResponse(BaseModel):
    message: str
    accuracy: float
    n_features: int


# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/health", response_model=HealthResponse, tags=["Status"])
def health():
    """Check service and model status."""
    if _model_artifact:
        return HealthResponse(
            status="ok",
            model_loaded=True,
            n_features=_model_artifact.get("n_features"),
            accuracy=_model_artifact.get("accuracy"),
            target_names=_model_artifact.get("target_names"),
        )
    return HealthResponse(status="ok", model_loaded=False)


@app.get("/features", response_model=FeatureResponse, tags=["Model"])
def features():
    """List the 30 expected feature names in order."""
    if not _model_artifact:
        raise HTTPException(
            status_code=503,
            detail="Modèle non chargé — appelez POST /train d'abord",
        )
    return FeatureResponse(
        n_features=_model_artifact["n_features"],
        feature_names=_model_artifact["feature_names"],
    )


@app.post("/predict", response_model=PredictResponse, tags=["Prediction"])
def predict(body: PredictRequest):
    """
    Predict whether a tumor is malignant or benign.

    Expects exactly 30 numerical features in the order returned by /features.
    Returns the predicted label, class index, and probabilities.
    """
    if not _model_artifact:
        raise HTTPException(
            status_code=503,
            detail="Modèle non chargé — appelez POST /train d'abord ou attendez le démarrage",
        )

    pipeline = _model_artifact["pipeline"]
    target_names: List[str] = _model_artifact["target_names"]   # ['malignant', 'benign']

    try:
        X = np.array(body.features, dtype=float).reshape(1, -1)
        pred_idx = int(pipeline.predict(X)[0])
        proba = pipeline.predict_proba(X)[0]

        label = target_names[pred_idx]
        proba_dict = {name: round(float(p), 6) for name, p in zip(target_names, proba)}
        confidence = round(float(proba[pred_idx]), 6)

        return PredictResponse(
            prediction=str(pred_idx),
            label=label,
            probability=confidence,
            probabilities=proba_dict,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erreur de prédiction : {str(e)}")


@app.post("/train", response_model=TrainResponse, tags=["Model"])
def train():
    """
    Retrain the model on the Wisconsin Breast Cancer dataset and reload it.
    This endpoint is idempotent — it can be called multiple times safely.
    """
    global _model_artifact
    try:
        _model_artifact = _train_and_save()
        return TrainResponse(
            message="Modèle entraîné et sauvegardé avec succès",
            accuracy=_model_artifact["accuracy"],
            n_features=_model_artifact["n_features"],
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Échec de l'entraînement : {str(e)}")

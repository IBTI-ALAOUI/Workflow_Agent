"""
Suivi des entraînements avec MLflow.

Chaque entraînement du modèle est enregistré : paramètres, métriques sur le jeu de test et modèle versionné
dans le registre (« breast-cancer-classifier »). Le suivi est facultatif : sans MLFLOW_TRACKING_URI, ou si le
serveur MLflow est injoignable, l'entraînement se déroule normalement et un simple avertissement est affiché.
"""
import os
from typing import Any, Dict, Optional

MODEL_NAME = "breast-cancer-classifier"
EXPERIMENT = os.environ.get("MLFLOW_EXPERIMENT", "breast-cancer")


def tracking_uri() -> str:
    return os.environ.get("MLFLOW_TRACKING_URI", "").strip()


def compute_metrics(y_true, y_pred) -> Dict[str, float]:
    """Métriques de classification sur le jeu de test (la classe positive est « benign »)."""
    from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score

    return {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred)), 4),
        "recall": round(float(recall_score(y_true, y_pred)), 4),
        "f1": round(float(f1_score(y_true, y_pred)), 4),
    }


def log_training_run(pipeline, params: Dict[str, Any], metrics: Dict[str, float]) -> Optional[str]:
    """Enregistre un entraînement dans MLflow ; renvoie l'identifiant du run, ou None si le suivi est indisponible."""
    uri = tracking_uri()
    if not uri:
        return None
    try:
        # Un serveur injoignable ne doit pas bloquer l'entraînement pendant plusieurs minutes
        os.environ.setdefault("MLFLOW_HTTP_REQUEST_MAX_RETRIES", "1")
        os.environ.setdefault("MLFLOW_HTTP_REQUEST_TIMEOUT", "10")

        import mlflow
        import mlflow.sklearn

        mlflow.set_tracking_uri(uri)
        mlflow.set_experiment(EXPERIMENT)
        with mlflow.start_run() as run:
            mlflow.log_params(params)
            mlflow.log_metrics(metrics)
            mlflow.sklearn.log_model(
                pipeline,
                artifact_path="model",
                registered_model_name=MODEL_NAME,
            )
            print(f"[MLflow] Entraînement enregistré dans MLflow (run {run.info.run_id}) — {uri}")
            return run.info.run_id
    except Exception as e:  # le suivi est un plus : on ne casse jamais l'entraînement
        print(f"[MLflow] indisponible, entraînement non enregistré : {e}")
        return None

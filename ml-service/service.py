from hmac import compare_digest
import os
from pathlib import Path
from threading import Lock
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from uuid import UUID

from forecasting import forecast
from models import artifacts, predict_anomalies, predict_category, run_training

app = FastAPI(title="OptiBud ML")
training = Lock()


def authorize(x_analytics_key: str = Header(default="")):
    if not compare_digest(x_analytics_key, os.environ["ANALYTICS_TOKEN"]):
        raise HTTPException(403)


class Classification(BaseModel):
    type: Literal["expense", "income"]
    text: str = Field(max_length=650)


class History(BaseModel):
    values: list[int] = Field(max_length=60)


class ForecastBatch(BaseModel):
    series: dict[str, list[int]] = Field(max_length=60)
    horizon: int = Field(default=1, ge=1, le=2)


class ExpenseObservation(BaseModel):
    amount_minor: int = Field(gt=0)
    median_minor: float = Field(gt=0)
    mad_minor: float = Field(ge=0)


class AnomalyBatch(BaseModel):
    observations: list[ExpenseObservation] = Field(max_length=1000)


class Training(BaseModel):
    count: int = Field(ge=1000, le=1_000_000)
    dataset_run_id: UUID | None = None


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/models", dependencies=[Depends(authorize)])
def get_models():
    return artifacts()


@app.post("/categorize", dependencies=[Depends(authorize)])
def categorize(request: Classification):
    return predict_category(request.type, request.text)


@app.post("/forecast", dependencies=[Depends(authorize)])
def get_forecast(request: History):
    return forecast(request.values)


@app.post("/forecast/batch", dependencies=[Depends(authorize)])
def get_forecasts(request: ForecastBatch):
    if any(len(series) > 60 for series in request.series.values()):
        raise HTTPException(422, "Превышена длина ряда")
    return {key: forecast(values, request.horizon) for key, values in request.series.items()}


@app.post("/anomalies/score", dependencies=[Depends(authorize)])
def score_anomalies(request: AnomalyBatch):
    return predict_anomalies([row.model_dump() for row in request.observations])


@app.post("/train", dependencies=[Depends(authorize)])
def train(request: Training):
    if not training.acquire(blocking=False):
        raise HTTPException(409, "Обучение уже выполняется")
    try:
        path = Path(os.environ["LAKE_DIR"]) / f"synthetic-{request.count}"
        if request.dataset_run_id is not None:
            path = path / "runs" / str(request.dataset_run_id)
        return run_training(path)
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        training.release()

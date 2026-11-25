from hmac import compare_digest
import os
from pathlib import Path
from threading import Lock
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from models import artifacts, forecast, predict_category, run_training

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


class Training(BaseModel):
    count: int = Field(ge=1000, le=1_000_000)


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


@app.post("/train", dependencies=[Depends(authorize)])
def train(request: Training):
    if not training.acquire(blocking=False):
        raise HTTPException(409, "Обучение уже выполняется")
    try:
        path = Path(os.environ["LAKE_DIR"]) / f"synthetic-{request.count}"
        return run_training(path)
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        training.release()

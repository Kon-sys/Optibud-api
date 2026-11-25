from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import os
from time import perf_counter

from joblib import dump, load
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.ensemble import IsolationForest
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support, silhouette_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from statsmodels.tsa.holtwinters import SimpleExpSmoothing

ROOT = Path(os.environ.get("MODEL_DIR", "./models"))
SEED = 36


def artifacts():
    return [json.loads(path.read_text()) for path in sorted(ROOT.glob("*.json"))]


def save(name, model, metrics, source):
    config = {"seed": SEED, "source": source, "training_code": hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:20]}
    version = name + "-" + hashlib.sha256(json.dumps([config, metrics], sort_keys=True).encode()).hexdigest()[:12]
    index = {"name": name, "version": version, "metrics": metrics, "config": config,
             "trained_at": datetime.now(timezone.utc).isoformat(), "data_version": source["version"]}
    ROOT.mkdir(parents=True, exist_ok=True)
    temp = ROOT / f".{name}.joblib.tmp"
    dump({"model": model, "metadata": index}, temp)
    (ROOT / "archive").mkdir(exist_ok=True)
    version_path = ROOT / "archive" / f"{version}.joblib"
    if not version_path.exists():
        temp.replace(version_path)
    else:
        temp.unlink()
    reference = ROOT / f".{name}.current"
    reference.unlink(missing_ok=True)
    reference.symlink_to(Path("archive") / version_path.name)
    reference.replace(ROOT / f"{name}.joblib")
    config_path = ROOT / f".{name}.json.tmp"
    config_path.write_text(json.dumps(index, ensure_ascii=False, indent=2))
    config_path.replace(ROOT / f"{name}.json")
    return index


def train_classifier(silver: Path, version: str):
    frame = pd.read_parquet(silver, columns=["category_text", "category_id", "operation_type"])
    frame = frame.dropna().drop_duplicates()
    if frame.category_id.nunique() < 2 or frame.groupby("category_id").size().min() < 3:
        raise ValueError("Недостаточно независимых подтверждённых примеров по категориям")
    # Recipient strings are grouped. A phrase from the evaluation split cannot appear in training.
    def split(group):
        holdout = group.sample(1, random_state=SEED).index
        return group.drop(holdout), group.loc[holdout]
    pairs = [split(g) for _, g in frame.groupby("category_id")]
    train = pd.concat([t for t, _ in pairs])
    test = pd.concat([t for _, t in pairs])
    compose = lambda data: data.operation_type + " " + data.category_text
    model = make_pipeline(TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5)),
                          LogisticRegression(random_state=SEED, C=25, max_iter=500))
    model.fit(compose(train), train.category_id)
    probs = model.predict_proba(compose(test))
    output = model.classes_[probs.argmax(axis=1)]
    precision, recall, f1, _ = precision_recall_fscore_support(test.category_id, output, average="macro", zero_division=0)
    return save("categorization", model, {
        "accuracy": float(accuracy_score(test.category_id, output)), "macro_precision": float(precision),
        "macro_recall": float(recall), "macro_f1": float(f1), "coverage": float((probs.max(axis=1) >= .8).mean()),
        "labels": model.classes_.tolist(), "confusion_matrix": confusion_matrix(test.category_id, output, labels=model.classes_).tolist(),
        "train_rows": len(train), "test_rows": len(test),
    }, {"kind": "synthetic", "version": version})


def train_anomaly(silver: Path, version: str):
    frame = pd.read_parquet(silver, columns=["operation_type", "amount_minor", "operation_date"])
    frame = frame[(frame.operation_type == "expense") & (frame.amount_minor > 0)].sort_values("operation_date")
    if len(frame) < 100:
        raise ValueError("Для обучения аномалий нужно не менее 100 расходов")
    split = int(len(frame) * .8)
    amounts = frame.amount_minor.to_numpy()
    train, test = np.log1p(amounts[:split]).reshape(-1, 1), np.log1p(amounts[split:]).reshape(-1, 1)
    model = IsolationForest(n_estimators=80, max_samples=256, contamination=.025, random_state=SEED, n_jobs=1).fit(train)
    median = np.median(amounts[:split])
    mad = np.median(abs(amounts[:split] - median))
    statistical = amounts[split:] > median + 4 * 1.4826 * max(mad, 1)
    predicted = model.predict(test) < 0
    return save("isolation", model, {"holdout_rows": len(test), "iforest_flag_rate": float(predicted.mean()),
        "mad_flag_rate": float(statistical.mean()), "agreement": float((predicted == statistical).mean())},
        {"kind": "synthetic", "version": version})


def train_clusters(gold: Path, version: str):
    df = pd.read_parquet(gold, columns=["household_key", "month", "income_minor", "net_expense_minor", "operations"])
    monthly = df.groupby(["household_key", "month"])[["income_minor", "net_expense_minor", "operations"]].sum()
    groups = monthly.groupby(level=0)
    frame = groups.mean().rename(columns={"net_expense_minor": "expense_mean"})
    frame["expense_std"] = groups.net_expense_minor.std().fillna(0)
    frame["savings"] = frame.income_minor - frame.expense_mean
    if len(frame) < 30:
        raise ValueError("Для кластеризации нужно не менее 30 домохозяйств")
    scaler = StandardScaler()
    scaled = scaler.fit_transform(frame)
    fitted = KMeans(n_clusters=4, random_state=SEED, n_init=10).fit(scaled)
    counts = np.bincount(fitted.labels_, minlength=4)
    score = silhouette_score(scaled, fitted.labels_)
    return save("clusters", {"scaler": scaler, "classifier": fitted, "features": frame.columns.tolist()}, {
        "silhouette": float(score), "families": len(frame), "cluster_sizes": counts.tolist(),
    }, {"kind": "synthetic", "version": version})


def run_training(dataset: Path):
    started = perf_counter()
    metadata = json.loads((dataset / "metrics.json").read_text())
    digest = hashlib.sha256()
    for path in [dataset / "input.jsonl"]:
        with path.open("rb") as source:
            while block := source.read(1024 * 1024):
                digest.update(block)
    version = f"synthetic-{metadata['events']}-{digest.hexdigest()[:20]}"
    result = [train_classifier(dataset / "silver", version), train_anomaly(dataset / "silver", version),
              train_clusters(dataset / "gold", version)]
    return {"models": result, "seconds": round(perf_counter() - started, 2)}


def predict_category(operation_type, text):
    path = ROOT / "categorization.joblib"
    if not path.is_file() or not text.strip():
        return {"available": False}
    entry = load(path)
    model = entry["model"]
    probs = model.predict_proba([operation_type + " " + text])[0]
    best = int(probs.argmax())
    return {"available": True, "confidence": float(probs[best]), "code": str(model.classes_[best]),
            "version": entry["metadata"]["version"], "explanation": "Сходство текста с подтверждёнными примерами категории."}


def baseline(values):
    return sum(values[-3:]) / 3


def exponential(values):
    if len(values) < 4 or max(values) == min(values):
        return baseline(values)
    return float(SimpleExpSmoothing(values, initialization_method="estimated").fit().forecast(1)[0])


def forecast(values):
    if len(values) < 3:
        return {"available": False, "history": len(values)}
    metrics = {}
    errors = {}
    for name, model in [("baseline", baseline), ("ses", exponential)]:
        errors[name] = [abs(values[i] - max(0, model(values[:i]))) for i in range(3, len(values))]
        denominator = sum(abs(v) for v in values[3:])
        metrics[name] = {"wape": sum(errors[name]) / denominator if denominator else None,
                         "mae_minor": float(np.mean(errors[name])) if errors[name] else None}
    use_ses = len(values) >= 7 and sum(errors["ses"]) < sum(errors["baseline"])
    chosen = "ses" if use_ses else "baseline"
    point = max(0, round((exponential if use_ses else baseline)(values)))
    radius = round(float(np.quantile(errors[chosen], .8, method="higher"))) if len(errors[chosen]) >= 5 else None
    return {"available": True, "point_minor": point, "method": chosen, "metrics": metrics, "history": len(values),
            "lower_minor": max(0, point - radius) if radius is not None else None,
            "upper_minor": point + radius if radius is not None else None}

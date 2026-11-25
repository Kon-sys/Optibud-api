from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import os
from time import perf_counter

from joblib import dump, load

import anomalies
import classification
import clustering

ROOT = Path(os.environ.get("MODEL_DIR", "./models"))
SEED = 36


def artifacts():
    return [json.loads(path.read_text()) for path in sorted(ROOT.glob("*.json"))]


def save(name, model, metrics, source):
    config = {"seed": SEED, "source": source, "training_code": hashlib.sha256(b"".join(path.read_bytes() for path in sorted(Path(__file__).parent.glob("*.py")))).hexdigest()[:20]}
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
    model, metrics = classification.train(silver)
    return save("categorization", model, metrics, {"kind": "synthetic", "version": version})


def train_anomaly(silver: Path, version: str):
    model, metrics, control = anomalies.fit(silver)
    artifact = save("isolation", {"relative_model": model}, metrics, {"kind": "synthetic", "version": version})
    path = ROOT / "archive" / (artifact["version"] + "-control.json")
    path.write_text(json.dumps(control, ensure_ascii=False, indent=2), encoding="utf8")
    return artifact


def train_clusters(gold: Path, version: str):
    model, metrics = clustering.fit(gold)
    return save("clusters", model, metrics, {"kind": "synthetic", "version": version})


def predict_anomalies(rows):
    path = ROOT / "isolation.joblib"
    if not path.is_file():
        return {"available": False}
    entry = load(path)
    model = entry["model"]
    if not isinstance(model, dict) or "relative_model" not in model:
        return {"available": False}
    return {"available": True, "version": entry["metadata"]["version"], "results": anomalies.score(model["relative_model"], rows)}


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
    artifact = entry["model"]
    if isinstance(artifact, dict):
        model = artifact["classifier"]
        probs = classification.probabilities(model, artifact["temperature"], [(operation_type, text)])[0]
        threshold = artifact["threshold"]
    else:
        model = artifact
        probs = model.predict_proba([operation_type + " " + text])[0]
        threshold = .8
    best = int(probs.argmax())
    confidence = float(probs[best])
    return {"available": True, "confidence": confidence, "code": str(model.classes_[best]),
            "threshold": threshold, "accepted": confidence >= threshold,
            "version": entry["metadata"]["version"], "dataset_kind": entry["metadata"]["config"]["source"]["kind"],
            "explanation": "Сходство текста с размеченными описаниями операций."}

import hashlib
from pathlib import Path
import re
import unicodedata

import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar
from scipy.special import softmax
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, log_loss
from sklearn.model_selection import StratifiedGroupKFold, cross_val_score
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import FeatureUnion, make_pipeline
from sklearn.svm import LinearSVC

SEED = 36
CORPUS = Path(__file__).with_name("category_corpus.tsv")
INCOME = {"salary", "side_income", "social", "income_other"}
ALIASES = {"зп": "зарплата", "окл": "оклад", "мес": "месяц", "азс": "автозаправка",
           "мед": "медицинский", "выпл": "выплата", "продл": "продление", "пенс": "пенсионная",
           "тр": "транспортная"}


def normalized(text):
    words = re.findall(r"[a-zа-яё]+", unicodedata.normalize("NFKC", text).casefold().replace("ё", "е"))
    return " ".join(ALIASES.get(word, word) for word in words)


def prepare(kind, text):
    return f"{kind} {normalized(text)}"


def raw_scores(model, texts):
    if hasattr(model, "decision_function"):
        scores = model.decision_function(texts)
        if scores.ndim == 1:
            return np.column_stack((-scores, scores))
        return scores
    return model.predict_log_proba(texts)


def probabilities(model, temperature, items):
    texts = [prepare(kind, text) for kind, text in items]
    scores = raw_scores(model, texts)
    for index, (kind, _) in enumerate(items):
        eligible = np.array([(label in INCOME) == (kind == "income") for label in model.classes_])
        if eligible.any():
            scores[index, ~eligible] = -1e6
    return softmax(scores / temperature, axis=1)


def corpus_rows():
    rows = []
    for line in CORPUS.read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        split, label, examples = line.split("\t")
        for group, variants in enumerate(examples.split(";")):
            for text in variants.split("/"):
                rows.append((split, label, "income" if label in INCOME else "expense", text,
                             f"{split}:{label}:{group}"))
    return pd.DataFrame(rows, columns=["split", "label", "kind", "text", "group"])


def dataset(silver):
    old = pd.read_parquet(silver, columns=["category_text", "category_id", "operation_type"]).dropna().drop_duplicates()
    old = old.rename(columns={"category_text": "text", "category_id": "label", "operation_type": "kind"})
    if old.label.nunique() < 2 or old.groupby("label").size().min() < 3:
        raise ValueError("Недостаточно независимых описаний в Silver")
    legacy = pd.concat(
        [group.sample(1, random_state=SEED) for _, group in old.groupby("label", sort=True)])
    reference = old.drop(legacy.index).assign(split="fit", group=lambda d: "silver:" + d.text.map(normalized))
    frame = pd.concat([corpus_rows(), reference], ignore_index=True)
    frame["norm"] = frame.text.map(normalized)
    legacy_norm = set(legacy.text.map(normalized))
    frame = frame[~frame.norm.isin(legacy_norm)].drop_duplicates(["split", "kind", "label", "norm"])
    overlaps = frame.groupby("norm").split.nunique()
    if (overlaps > 1).any():
        raise ValueError("Нормализованные описания пересекают выборки")
    return frame, legacy


def candidates():
    def features():
        return FeatureUnion([
            ("chars", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True)),
            ("words", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)),
        ], transformer_weights={"chars": 1.0, "words": 0.65})
    return {
        "logreg_c3": make_pipeline(features(), LogisticRegression(C=3, class_weight="balanced", max_iter=1000)),
        "logreg_c12": make_pipeline(features(), LogisticRegression(C=12, class_weight="balanced", max_iter=1000)),
        "svc_c1": make_pipeline(features(), LinearSVC(C=1, class_weight="balanced", random_state=SEED)),
        "complement_nb": make_pipeline(features(), ComplementNB(alpha=.25)),
    }


def items(frame):
    return list(zip(frame.kind, frame.text))


def acceptance(labels, actual, probs, threshold):
    flags = probs.max(axis=1) >= threshold
    matched = labels[probs.argmax(axis=1)] == np.asarray(actual)
    accepted = int(flags.sum())
    return {"threshold": threshold, "coverage": float(flags.mean()), "accepted": accepted,
            "precision": float(matched[flags].mean()) if accepted else None}


def evaluate(model, temperature, frame, threshold):
    probs = probabilities(model, temperature, items(frame))
    output = model.classes_[probs.argmax(axis=1)]
    metric_labels = sorted(set(frame.label) | set(output))
    histogram, edges = np.histogram(probs.max(axis=1), bins=np.linspace(0, 1.0, 11))
    return {
        "accuracy": float(accuracy_score(frame.label, output)),
        "macro_f1": float(f1_score(frame.label, output, labels=metric_labels, average="macro", zero_division=0)),
        "test_rows": len(frame),
        "labels": metric_labels,
        "confusion_matrix": confusion_matrix(frame.label, output, labels=metric_labels).tolist(),
        "per_class": classification_report(frame.label, output, labels=metric_labels, output_dict=True, zero_division=0),
        "confidence_histogram": {"bins": edges.tolist(), "counts": histogram.tolist()},
        "precision_coverage_curve": [acceptance(model.classes_, frame.label, probs, round(i / 100, 2)) for i in range(50, 101, 5)],
        **acceptance(model.classes_, frame.label, probs, threshold),
    }


def train(silver):
    frame, legacy = dataset(silver)
    fit = frame[frame.split == "fit"]
    calibration = frame[frame.split == "cal"]
    test = frame[frame.split == "test"]
    texts = [prepare(kind, text) for kind, text in items(fit)]
    cv = StratifiedGroupKFold(n_splits=4, shuffle=True, random_state=SEED)
    estimators = candidates()
    scores = {
        name: float(cross_val_score(model, texts, fit.label, groups=fit.group, cv=cv, scoring="f1_macro").mean())
        for name, model in estimators.items()
    }
    selected = max(scores, key=scores.get)
    model = estimators[selected].fit(texts, fit.label)
    cal_items = items(calibration)
    def loss(log_temp):
        return log_loss(calibration.label, probabilities(model, np.exp(log_temp), cal_items), labels=model.classes_)
    temperature = float(np.exp(minimize_scalar(loss, bounds=(-2.3, 2.3), method="bounded").x))
    cal_probs = probabilities(model, temperature, cal_items)
    options = [acceptance(model.classes_, calibration.label, cal_probs, value) for value in (.8, .85, .9, .95, .99)]
    admissible = [option for option in options if option["accepted"] >= 8 and option["precision"] >= .90]
    threshold = max(admissible, key=lambda option: option["accepted"])["threshold"] if admissible else 1.01
    metrics = evaluate(model, temperature, test, threshold) | {
        "legacy_holdout": evaluate(model, temperature, legacy, threshold), "validation_macro_f1": scores,
        "selected_algorithm": selected, "temperature": temperature, "calibration": options,
        "calibration_log_loss": float(loss(np.log(temperature))), "uncalibrated_log_loss": float(loss(0)),
        "train_rows": len(fit), "calibration_rows": len(calibration), "legacy_holdout_rows": len(legacy),
        "train_distribution": fit.label.value_counts().to_dict(),
        "corpus_sha256": hashlib.sha256(CORPUS.read_bytes()).hexdigest(),
    }
    return {"classifier": model, "temperature": temperature, "threshold": threshold}, metrics

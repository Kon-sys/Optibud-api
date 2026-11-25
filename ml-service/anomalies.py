from collections import defaultdict, deque
from datetime import timedelta

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import precision_recall_fscore_support

SEED = 36


def feature(amount, median, mad):
    return [np.log(max(amount, 1) / max(median, 1)), (amount - median) / max(1.4826 * mad, median * .08, 1)]


def statistics(amounts):
    median = float(np.median(amounts))
    return median, float(np.median(np.abs(np.asarray(amounts) - median)))


def score(model, rows):
    if not rows:
        return []
    features = [feature(row["amount_minor"], row["median_minor"], row["mad_minor"]) for row in rows]
    decisions = model.decision_function(features)
    return [{"score": float(value), "anomaly": bool(value < 0 and features[i][0] >= np.log(1.6))}
            for i, value in enumerate(decisions)]


def control_set():
    rng = np.random.default_rng(73102)
    cases = []
    for bucket in range(12):
        base = int(rng.integers(1000, 45_000))
        window = (rng.lognormal(np.log(base), .29, 60)).astype(int)
        median, mad = statistics(window)
        for index in range(50):
            anomalous = index < 7
            # The injected values include subtle shifts and overlap the genuine long tail.
            multiplier = float(rng.uniform(1.42, 3.2)) if anomalous else 1.0
            amount = int(rng.lognormal(np.log(base), .29) * multiplier)
            cases.append({"case": f"{bucket}:{index}", "amount_minor": amount, "median_minor": median,
                          "mad_minor": mad, "known_anomaly": anomalous})
    return cases


def evaluate(actual, predicted):
    precision, recall, f1, _ = precision_recall_fscore_support(actual, predicted, average="binary", zero_division=0)
    return {"precision": float(precision), "recall": float(recall), "f1": float(f1),
            "flagged": sum(predicted)}


def fit(silver):
    frame = pd.read_parquet(silver, columns=["operation_type", "amount_minor", "operation_date",
                                            "household_key", "category_id", "entity_id"])
    frame = frame[(frame.operation_type == "expense") & (frame.amount_minor > 0)].copy()
    frame["operation_date"] = pd.to_datetime(frame.operation_date)
    days = sorted(frame.operation_date.unique())
    if len(days) < 15:
        raise ValueError("Недостаточно дат для модели аномалий")
    split = days[int(len(days) * .8)]
    histories = defaultdict(lambda: deque(maxlen=100))
    train = []
    for row in frame[frame.operation_date < split].sort_values(["operation_date", "entity_id"]).itertuples():
        queue = histories[(row.household_key, row.category_id)]
        while queue and queue[0][0] < row.operation_date - timedelta(days=90):
            queue.popleft()
        prior = [amount for day, amount in queue if day < row.operation_date]
        if len(prior) >= 20:
            median, mad = statistics(prior)
            train.append(feature(row.amount_minor, median, mad))
        queue.append((row.operation_date, row.amount_minor))
    if len(train) < 100:
        raise ValueError("Недостаточно расходов с 20 предшествующими наблюдениями по категории")
    model = IsolationForest(n_estimators=100, max_samples=512, contamination=.025, random_state=SEED, n_jobs=1)
    model.fit(train)
    cases = control_set()
    actual = [case["known_anomaly"] for case in cases]
    scored = score(model, cases)
    statistical = [case["amount_minor"] > max(case["median_minor"] * 2,
                  case["median_minor"] + 4 * 1.4826 * case["mad_minor"]) for case in cases]
    metrics = {
        "train_rows": len(train), "train_before": str(split), "control_rows": len(cases),
        "control_positives": sum(actual), "control_seed": 73102, "control_kind": "synthetic_injections",
        "isolation_forest": evaluate(actual, [row["anomaly"] for row in scored]),
        "statistical": evaluate(actual, statistical),
        "combined": evaluate(actual, [mad or ml["anomaly"] for mad, ml in zip(statistical, scored)]),
    }
    return model, metrics, [case | result | {"statistical_anomaly": mad} for case, result, mad in zip(cases, scored, statistical)]

from itertools import product

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, calinski_harabasz_score, davies_bouldin_score, silhouette_score
from sklearn.preprocessing import RobustScaler, StandardScaler

SEED = 36
MIN_GROUP = 30


def fit(gold):
    df = pd.read_parquet(gold, columns=["household_key", "month", "income_minor", "net_expense_minor", "operations"])
    monthly = df.groupby(["household_key", "month"], observed=True)[["income_minor", "net_expense_minor", "operations"]].sum()
    groups = monthly.groupby(level=0)
    frame = groups.mean().rename(columns={"net_expense_minor": "expense_mean"})
    frame["expense_std"] = groups.net_expense_minor.std().fillna(0)
    frame["savings"] = frame.income_minor - frame.expense_mean
    if len(frame) < 2 * MIN_GROUP:
        raise ValueError("Для двух непересекающихся групп нужно не менее 60 домохозяйств")
    candidates = []
    for count, method in product(range(2, min(7, len(frame) // MIN_GROUP + 1)), (StandardScaler, RobustScaler)):
        scaler = method().fit(frame)
        scaled = scaler.transform(frame)
        estimator = KMeans(n_clusters=count, random_state=SEED, n_init=15).fit(scaled)
        sizes = np.bincount(estimator.labels_, minlength=count).tolist()
        stability = []
        for seed in (11, 41, 93):
            rng = np.random.default_rng(seed)
            sample = rng.choice(len(scaled), size=round(len(scaled) * .8), replace=False)
            perturbed = KMeans(n_clusters=count, random_state=seed, n_init=10).fit(scaled[sample])
            stability.append(adjusted_rand_score(estimator.labels_, perturbed.predict(scaled)))
        values = {
            "silhouette": float(silhouette_score(scaled, estimator.labels_)),
            "davies_bouldin": float(davies_bouldin_score(scaled, estimator.labels_)),
            "calinski_harabasz": float(calinski_harabasz_score(scaled, estimator.labels_)),
            "cluster_sizes": sizes, "k": count, "scaler": method.__name__,
            "min_group_met": min(sizes) >= MIN_GROUP, "stability_mean_ari": float(np.mean(stability)),
        }
        candidates.append((values, scaler, estimator))
    selected, scaler, estimator = max(candidates, key=lambda candidate: (
        candidate[0]["min_group_met"], candidate[0]["silhouette"], candidate[0]["stability_mean_ari"],
    ))
    centers = scaler.inverse_transform(estimator.cluster_centers_)
    return {"scaler": scaler, "classifier": estimator, "features": frame.columns.tolist()}, selected | {
        "families": len(frame), "minimum_group_size": MIN_GROUP,
        "profiles": [{"size": size, "averages": dict(zip(frame.columns, row.tolist()))}
                     for size, row in zip(selected["cluster_sizes"], centers) if size >= MIN_GROUP],
        "alternatives": [metrics for metrics, _, _ in candidates],
    }

import math

import numpy as np
from statsmodels.tsa.holtwinters import SimpleExpSmoothing


def baseline(values):
    return sum(values[-3:]) / 3


def exponential(values):
    if len(values) < 4 or max(values) == min(values):
        return baseline(values)
    fitted = SimpleExpSmoothing(values, initialization_method="estimated").fit()
    return float(fitted.forecast(1)[0])


METHODS = {"baseline": baseline, "naive": lambda values: values[-1], "ses": exponential}


def interval(point, residuals):
    if len(residuals) < 5:
        return None, None
    ordered = sorted(abs(error) for error in residuals)
    radius = ordered[min(len(ordered), math.ceil((len(ordered) + 1) * .8)) - 1]
    return max(0, math.floor(point - radius)), math.ceil(point + radius)


def statistics(origins):
    if not origins:
        return {"origins": 0, "mae_minor": None, "rmse_minor": None, "wape": None,
                "interval_origins": 0, "interval_coverage": None, "mean_interval_width_minor": None}
    absolute = [abs(point - actual) for point, actual, _, _ in origins]
    denominator = sum(abs(actual) for _, actual, _, _ in origins)
    checked = [(lower <= actual <= upper, upper - lower) for _, actual, lower, upper in origins if lower is not None]
    return {
        "origins": len(origins), "mae_minor": sum(absolute) / len(absolute),
        "rmse_minor": math.sqrt(sum(error ** 2 for error in absolute) / len(absolute)),
        "wape": sum(absolute) / denominator if denominator else None,
        "interval_origins": len(checked),
        "interval_coverage": sum(hit for hit, _ in checked) / len(checked) if checked else None,
        "mean_interval_width_minor": sum(width for _, width in checked) / len(checked) if checked else None,
    }


def estimate(method, values):
    return max(0, round(METHODS[method](values)))


def forecast(values, horizon=1):
    if len(values) < 3:
        return {"available": False, "history": len(values)}
    past_errors = {name: [] for name in METHODS}
    records = {name: [] for name in METHODS}
    selected_records = []
    for end in range(3, len(values) - horizon + 1):
        # An earlier origin's error is available only after its target has been observed.
        available_errors = {
            name: errors[:max(0, len(errors) - horizon + 1)] for name, errors in past_errors.items()
        }
        past = np.asarray(values[:end], dtype=float)
        actual = int(values[end + horizon - 1])
        active = min(METHODS, key=lambda name: sum(abs(error) for error in available_errors[name]))
        for name in METHODS:
            point = estimate(name, past)
            lower, upper = interval(point, available_errors[name])
            observation = (point, actual, lower, upper)
            records[name].append(observation)
            if name == active:
                selected_records.append(observation)
            past_errors[name].append(actual - point)
    chosen = min(METHODS, key=lambda name: sum(abs(error) for error in past_errors[name]))
    point = estimate(chosen, np.asarray(values, dtype=float))
    lower, upper = interval(point, past_errors[chosen])
    return {
        "available": True, "point_minor": point, "method": chosen, "history": len(values), "horizon": horizon,
        "lower_minor": lower, "upper_minor": upper, "interval_level": .8 if lower is not None else None,
        "metrics": {name: statistics(entries) for name, entries in records.items()}
        | {"rolling_selected": statistics(selected_records)},
    }

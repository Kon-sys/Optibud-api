from collections import defaultdict, deque
from datetime import timedelta
import logging
import os
import uuid
from statistics import median
from urllib.error import URLError

from sqlalchemy import select, update

from app.core.connectors import get_json
from app.core.utils import add_months, first_day_of_month, last_day_of_month, today_in, utcnow
from app.crud import analytics, insights
from app.crud._common import add_outbox
from app.crud.notification import create_notification
from app.models import AnalyticsSnapshot, Anomaly, Budget, Forecast, HistoryMonth, HouseholdMember, Recommendation, Transaction

logger = logging.getLogger(__name__)


def predict(values):
    if len(values) < 3:
        return None
    base = max(0, round(sum(values[-3:]) / 3))
    try:
        return get_json(os.environ["ML_URL"], "/forecast", {"values": values}, timeout=4, internal=True)
    except (OSError, URLError, KeyError, ValueError):
        return {"point_minor": base, "method": "baseline", "lower_minor": None, "upper_minor": None, "metrics": {}}


def period_data(db, household_id, start, end, data_version=None):
    if data_version is not None:
        snapshot = db.scalar(select(AnalyticsSnapshot).where(
            AnalyticsSnapshot.household_id == household_id, AnalyticsSnapshot.month == start.strftime("%Y-%m"),
            AnalyticsSnapshot.data_version == data_version,
        ))
        if snapshot:
            return [(uuid.UUID(row["category_id"]) if row["category_id"] else None, row["income_minor"], row["net_expense_minor"]) for row in snapshot.metrics["categories"]]
    summary = analytics.period_totals(db, household_id, start, end)
    return [(row.category_id, 0, row.net_expense_minor) for row in analytics.category_totals(db, household_id, start, end)] + [
        (None, summary["income_minor"], 0),
    ]


def alert(db, household_id, kind, key, title):
    user_ids = db.scalars(select(HouseholdMember.user_id).where(
        HouseholdMember.household_id == household_id, HouseholdMember.status == "active",
    ))
    for user_id in user_ids:
        create_notification(db, user_id=user_id, household_id=household_id, event_key=key, type_=kind, payload={"title": title})


def recalculate(db, household):
    start_now = first_day_of_month(today_in(household.timezone))
    target_month = add_months(start_now, 1)
    complete = set(db.scalars(select(HistoryMonth.month).where(
        HistoryMonth.household_id == household.id, HistoryMonth.completeness == "complete", HistoryMonth.month < start_now,
    )))
    months = [add_months(start_now, -step) for step in range(1, 25)]
    recent = []
    for month in months:
        if month not in complete:
            break
        recent.append(month)
    recent.reverse()
    version = int(household.data_version)
    forecast = None
    if len(recent) >= 3:
        existing = db.scalar(select(Forecast).where(
            Forecast.household_id == household.id, Forecast.target_month == target_month,
            Forecast.status == "current", Forecast.data_version == version,
        ))
        if existing is not None:
            forecast = existing
        else:
            expenses = defaultdict(lambda: [0] * len(recent))
            incomes = [0] * len(recent)
            for index, month in enumerate(recent):
                for category, income, net in period_data(db, household.id, month, last_day_of_month(month), version):
                    incomes[index] += income
                    expenses[category][index] += net
            totals = [sum(max(0, amounts[i]) for amounts in expenses.values()) for i in range(len(recent))]
            result = predict(totals)
            income = predict(incomes)
            total = result["point_minor"]
            weights = {category: max(0, sum(values[-3:])) for category, values in expenses.items()}
            denom = sum(weights.values())
            categorized = []
            if denom and None not in weights and weights:
                allocated = 0
                for index, category in enumerate(sorted(weights, key=str)):
                    amount = total * weights[category] // denom if index < len(weights) - 1 else total - allocated
                    allocated += amount
                    categorized.append({"category_id": category, "predicted_minor": amount})
            forecast = insights.create_forecast(
                db, household.id, target_month=target_month, predicted_minor=total, categories=categorized,
                predicted_income_minor=income["point_minor"], lower_minor=result["lower_minor"], upper_minor=result["upper_minor"],
                interval_level=.8 if result["lower_minor"] is not None else None, model_version=f"{result['method']}-v1",
                data_version=version, history_start=recent[0], history_end=recent[-1],
            )
            add_outbox(db, event_type="ForecastCreated", aggregate_id=forecast.id, household_id=household.id,
                       payload={"data_version": version})
            alert(db, household.id, "forecast", f"forecast:{target_month}", "Доступен финансовый прогноз")
    check_anomalies(db, household)
    recommend(db, household, start_now, forecast)
    return forecast


def check_anomalies(db, household):
    end = today_in(household.timezone)
    start = end - timedelta(days=180)
    transactions = db.execute(select(Transaction.id, Transaction.operation_date, Transaction.category_id,
        Transaction.amount_minor, Transaction.version).where(Transaction.household_id == household.id,
        Transaction.type == "expense", Transaction.deleted_at.is_(None), Transaction.operation_date >= start,
    ).order_by(Transaction.operation_date, Transaction.created_at, Transaction.id)).all()
    scores = defaultdict(deque)
    active_keys = set()
    for row in transactions:
        history = scores[row.category_id]
        limit = row.operation_date - timedelta(days=90)
        while history and history[0][0] < limit:
            history.popleft()
        if len(history) >= 20 and row.operation_date >= end - timedelta(days=90):
            amounts = [amount for _, amount in history]
            mid = median(amounts)
            mad = median(abs(amount - mid) for amount in amounts)
            threshold = max(mid * 2, mid + 4 * 1.4826 * mad)
            if row.amount_minor > threshold:
                key = f"mad:{row.id}:{row.version}"
                active_keys.add(key)
                anomaly, made = insights.create_anomaly(
                    db, household.id, dedup_key=key, transaction_id=row.id, category_id=row.category_id,
                    period_start=limit, period_end=row.operation_date, rule_code="expense_mad_v1",
                    actual_minor=row.amount_minor, baseline_minor=round(mid),
                    explanation="Необычно высокий расход по сравнению с этой категорией за предыдущие 90 дней.",
                )
                if not made and anomaly.status == "resolved":
                    anomaly.status = "active"
                if made:
                    add_outbox(db, event_type="AnomalyDetected", household_id=household.id, aggregate_id=anomaly.id,
                               payload={"data_version": int(household.data_version)})
                    alert(db, household.id, "anomaly", key, "Обнаружен необычный расход")
        history.append((row.operation_date, row.amount_minor))
    active = db.scalars(select(Anomaly).where(
        Anomaly.household_id == household.id, Anomaly.status == "active", Anomaly.rule_code == "expense_mad_v1",
    )).all()
    for anomaly in active:
        if anomaly.dedup_key not in active_keys:
            anomaly.status = "resolved"


def recommend(db, household, month, forecast):
    budget = db.scalar(select(Budget).where(Budget.household_id == household.id, Budget.month == month))
    totals = analytics.period_totals(db, household.id, month, last_day_of_month(month))
    net = totals["net_expense_minor"]
    rules = []
    if budget and budget.total_limit_minor:
        limit = budget.total_limit_minor
        for percent in (80, 100):
            if net * 100 >= limit * percent:
                alert(db, household.id, "budget", f"budget:{month}:{percent}", f"Достигнут порог использования бюджета {percent}%")
        if net * 100 >= limit * 80:
            rules.append(("budget_limit", "Просмотрите расходы с наибольшим вкладом и запланируйте оставшиеся покупки. Это поможет ограничить перерасход.",
                          {"spent_minor": net, "limit_minor": limit, "period": str(month)}))
        if forecast and forecast.predicted_minor > limit:
            rules.append(("projected_overage", "Прогноз выше текущего лимита. Сравните категорийные расходы и заложите резерв на следующий месяц.",
                          {"predicted_minor": forecast.predicted_minor, "limit_minor": limit, "period": str(forecast.target_month)}))
    cats = analytics.category_totals(db, household.id, month, last_day_of_month(month))
    if cats and (cats[0].share_percent or 0) >= 40:
        top = cats[0]
        rules.append(("expense_concentration", "Проверьте операции крупнейшей категории. Сокращение повторяющихся покупок даст больший эффект, чем сокращение мелких статей.",
                      {"category": top.category_name, "share_percent": top.share_percent, "period": str(month)}))
    active = {row.rule_code: row for row in db.scalars(select(Recommendation).where(
        Recommendation.household_id == household.id, Recommendation.status == "active",
    )).all()}
    for priority, (rule, text, facts) in enumerate(rules, 1):
        old = active.pop(rule, None)
        if old is not None:
            if old.facts == facts:
                continue
            old.status = "expired"
        rec = insights.create_recommendation(db, household.id, rule_code=rule, text=text, facts=facts,
                                             priority=6 - priority, data_version=int(household.data_version))
        add_outbox(db, event_type="RecommendationGenerated", household_id=household.id, aggregate_id=rec.id,
                   payload={"data_version": int(household.data_version)})
    for old in active.values():
        old.status = "expired"

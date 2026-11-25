import csv
from datetime import timedelta
from io import StringIO
from typing import Literal
import uuid

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import get_db, get_household_ctx
from app.core.context import RequestContext
from app.core.errors import NotFound, ValidationFailed
from app.core.utils import utcnow
from app.crud._common import add_outbox, authorize
from app.crud.csv_io import MAX_BYTES, OPTIONAL, REQUIRED, analyze, commit_batch, safe_cell
from app.models import Budget, FinancialGoal, GoalContribution, ImportBatch, Transaction

router = APIRouter(prefix="/households/{h}", tags=["csv"])


def output(batch):
    return {"id": batch.id, "status": batch.status, "report": batch.report}


def load_batch(db, ctx, batch_id, *, lock=False):
    query = select(ImportBatch).where(
        ImportBatch.id == batch_id, ImportBatch.household_id == ctx.household_id, ImportBatch.user_id == ctx.user_id,
    )
    batch = db.scalar(query.with_for_update() if lock else query)
    if batch is None or batch.created_at < utcnow() - timedelta(hours=24):
        raise NotFound("Импорт не найден или срок его хранения истёк")
    return batch


def store(db, ctx, raw, source, delimiter):
    household, _ = authorize(db, ctx, lock=True)
    batch = ImportBatch(id=uuid.uuid4(), household_id=ctx.household_id, user_id=ctx.user_id, raw_csv=raw,
                        source=source, delimiter=delimiter, status="preview", mapping={})
    try:
        _, _, batch.report = analyze(db, batch, household.timezone)
    except ValidationFailed as exc:
        batch.report = {"message": exc.message}
    db.add(batch)
    db.commit()
    return output(batch)


@router.post("/imports", status_code=201)
async def upload(request: Request, source: str = Query(min_length=1, max_length=50),
                 delimiter: Literal[",", ";"] = ",", ctx: RequestContext = Depends(get_household_ctx),
                 db: Session = Depends(get_db)):
    if request.headers.get("content-type", "").split(";")[0] not in {"text/csv", "text/plain", "application/octet-stream"}:
        raise ValidationFailed("Отправьте CSV в формате UTF-8")
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > MAX_BYTES:
            raise ValidationFailed("Файл должен быть не более 10 МБ")
        payload.extend(chunk)
    try:
        raw = payload.decode("utf-8-sig")
    except UnicodeError as exc:
        raise ValidationFailed("Файл должен иметь кодировку UTF-8") from exc
    return await run_in_threadpool(store, db, ctx, raw, source, delimiter)


@router.put("/imports/{batch_id}/mapping")
def mapping(batch_id: uuid.UUID, fields: dict[str, str], ctx=Depends(get_household_ctx), db=Depends(get_db)):
    household, _ = authorize(db, ctx, lock=True)
    batch = load_batch(db, ctx, batch_id, lock=True)
    if batch.status != "preview" or set(fields) - (REQUIRED | OPTIONAL) or any(not v or len(v) > 100 for v in fields.values()):
        raise ValidationFailed("Проверьте сопоставление колонок")
    batch.mapping = fields
    _, _, batch.report = analyze(db, batch, household.timezone)
    db.commit()
    return output(batch)


@router.get("/imports/{batch_id}")
def preview(batch_id: uuid.UUID, ctx=Depends(get_household_ctx), db=Depends(get_db)):
    authorize(db, ctx)
    return output(load_batch(db, ctx, batch_id))


@router.post("/imports/{batch_id}/commit")
def finish(batch_id: uuid.UUID, ctx=Depends(get_household_ctx), db=Depends(get_db)):
    household, _ = authorize(db, ctx, lock=True)
    batch = load_batch(db, ctx, batch_id, lock=True)
    if batch.status == "preview":
        batch.report = commit_batch(db, ctx, batch, household.timezone)
        batch.raw_csv = None
        batch.status = "done"
        add_outbox(db, event_type="ImportCompleted", household_id=ctx.household_id, aggregate_id=batch.id,
                   payload={"written": batch.report["written"], "data_version": int(household.data_version)})
    db.commit()
    return output(batch)


@router.delete("/imports/{batch_id}", status_code=204)
def cancel(batch_id: uuid.UUID, ctx=Depends(get_household_ctx), db=Depends(get_db)):
    authorize(db, ctx, lock=True)
    batch = load_batch(db, ctx, batch_id, lock=True)
    if batch.status != "preview":
        raise ValidationFailed("Импорт уже завершён")
    db.delete(batch)
    db.commit()
    return Response(status_code=204)


def download(text: str, filename: str):
    return Response(text, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/imports/{batch_id}/errors")
def errors(batch_id: uuid.UUID, ctx=Depends(get_household_ctx), db=Depends(get_db)):
    authorize(db, ctx)
    batch = load_batch(db, ctx, batch_id)
    stream = StringIO()
    writer = csv.writer(stream)
    writer.writerow(["line", "message"])
    writer.writerows((error["line"], safe_cell(error["message"])) for error in batch.report.get("errors", []))
    return download(stream.getvalue(), "optibud-import-errors.csv")


@router.get("/exports/transactions")
def export_transactions(ctx=Depends(get_household_ctx), db=Depends(get_db)):
    authorize(db, ctx)
    rows = db.scalars(select(Transaction).where(
        Transaction.household_id == ctx.household_id, Transaction.deleted_at.is_(None),
    ).order_by(Transaction.operation_date, Transaction.id)).all()
    stream = StringIO()
    writer = csv.writer(stream)
    writer.writerow(["id", "date", "type", "amount", "currency", "category_id", "merchant", "description"])
    for row in rows:
        whole, fraction = divmod(row.amount_minor, 100)
        writer.writerow([row.id, row.operation_date, row.type, f"{whole}.{fraction:02d}", row.currency,
                         row.category_id, safe_cell(row.merchant), safe_cell(row.description)])
    return download(stream.getvalue(), "optibud-transactions.csv")


@router.get("/exports/budgets")
def export_budgets(ctx=Depends(get_household_ctx), db=Depends(get_db)):
    authorize(db, ctx)
    budgets = db.scalars(select(Budget).where(Budget.household_id == ctx.household_id).order_by(Budget.month)).all()
    stream = StringIO()
    writer = csv.writer(stream)
    writer.writerow(["month", "currency", "total_limit_minor", "planned_income_minor", "category_id", "category_limit_minor"])
    for budget in budgets:
        header = [budget.month.strftime("%Y-%m"), budget.currency, budget.total_limit_minor, budget.planned_income_minor]
        writer.writerow([*header, None, None])
        for limit in sorted(budget.limits, key=lambda row: row.category_id):
            writer.writerow([budget.month.strftime("%Y-%m"), budget.currency, None, None, limit.category_id, limit.limit_minor])
    return download(stream.getvalue(), "optibud-budgets.csv")


@router.get("/exports/goals")
def export_goals(ctx=Depends(get_household_ctx), db=Depends(get_db)):
    authorize(db, ctx)
    balances = select(GoalContribution.goal_id, func.sum(GoalContribution.signed_amount_minor).label("amount")).where(
        GoalContribution.household_id == ctx.household_id,
    ).group_by(GoalContribution.goal_id).subquery()
    rows = db.execute(select(FinancialGoal, func.coalesce(balances.c.amount, 0)).outerjoin(
        balances, balances.c.goal_id == FinancialGoal.id,
    ).where(FinancialGoal.household_id == ctx.household_id).order_by(FinancialGoal.target_date, FinancialGoal.id))
    stream = StringIO()
    writer = csv.writer(stream)
    writer.writerow(["id", "title", "target_date", "status", "currency", "target_minor", "accumulated_minor"])
    writer.writerows((goal.id, safe_cell(goal.title), goal.target_date, goal.status, "BYN", goal.target_minor, balance)
                     for goal, balance in rows)
    return download(stream.getvalue(), "optibud-goals.csv")

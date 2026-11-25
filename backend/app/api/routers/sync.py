"""Синхронизация (архитектура 8.2): push и pull."""
from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import select
from app.core.cursor import encode_cursor
from app.core.errors import NotFound
from app.core.utils import utcnow
from app.crud._common import authorize
from app.models import OfflineSnapshot, Transaction
from app.schemas.transaction import TransactionOut

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_household_ctx
from app.core.context import RequestContext
from app.crud import sync as sync_crud
from app.schemas.sync import SyncOperationResult, SyncPullOut, SyncPushIn

router = APIRouter(prefix="/households/{h}/sync", tags=["sync"])


@router.post("/push", response_model=list[SyncOperationResult], operation_id="sync_push")
def push(body: SyncPushIn, ctx: RequestContext = Depends(get_household_ctx), db: Session = Depends(get_db)):
    """До 100 операций. Результат у каждой свой (accepted/replayed/conflict/rejected)."""
    results = sync_crud.push_operations(db, ctx, body.operations)
    db.commit()
    return results


@router.get("/pull", response_model=SyncPullOut, operation_id="sync_pull")
def pull(
    cursor: str | None = None, limit: int = Query(200, ge=1, le=500),
    ctx: RequestContext = Depends(get_household_ctx), db: Session = Depends(get_db),
):
    out = sync_crud.pull_changes(db, ctx, cursor, limit)
    db.commit()
    return out


@router.post("/snapshots", status_code=201)
def snapshot_create(ctx: RequestContext = Depends(get_household_ctx), db: Session = Depends(get_db)):
    household, _ = authorize(db, ctx, lock=True)
    rows = db.scalars(select(Transaction).where(
        Transaction.household_id == household.id, Transaction.deleted_at.is_(None),
    ).order_by(Transaction.operation_date.desc(), Transaction.id.desc()).limit(10_000)).all()
    snapshot = OfflineSnapshot(
        id=uuid.uuid4(), household_id=household.id, user_id=ctx.user_id, sequence=household.change_seq,
        membership_version=household.membership_version, expires_at=utcnow() + timedelta(hours=1),
        entries=[TransactionOut.model_validate(row).model_dump(mode="json") for row in rows],
    )
    db.add(snapshot)
    db.commit()
    return {"snapshot_id": snapshot.id, "snapshot_seq": snapshot.sequence, "schema_version": 1,
            "expires_at": snapshot.expires_at, "server_time": utcnow()}


@router.get("/snapshots/{snapshot_id}")
def snapshot_page(snapshot_id: uuid.UUID, offset: int = Query(0, ge=0, le=10_000), ctx: RequestContext = Depends(get_household_ctx),
                  db: Session = Depends(get_db)):
    household, _ = authorize(db, ctx)
    snapshot = db.scalar(select(OfflineSnapshot).where(
        OfflineSnapshot.id == snapshot_id, OfflineSnapshot.household_id == household.id,
        OfflineSnapshot.user_id == ctx.user_id, OfflineSnapshot.membership_version == household.membership_version,
        OfflineSnapshot.expires_at > utcnow(),
    ))
    if snapshot is None:
        raise NotFound("Снимок недоступен")
    next_offset = offset + 250
    return {"items": snapshot.entries[offset:next_offset],
            "next_offset": next_offset if next_offset < len(snapshot.entries) else None,
            "cursor": encode_cursor({"h": str(household.id), "s": snapshot.sequence, "m": household.membership_version})}

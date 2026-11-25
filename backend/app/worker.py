"""Publish transactionally recorded events. Kafka is acknowledged before marking delivery."""
import json
import logging
import os
import uuid
from datetime import timedelta
from time import monotonic
from time import sleep

from confluent_kafka import Producer
from confluent_kafka.admin import AdminClient, NewTopic
from sqlalchemy import select, delete

from app.core.connectors import get_json, pseudonym
from app.core.database import SessionLocal
from app.core.utils import utcnow
from app.crud.product_insights import recalculate
from app.crud.sync import prune_sync_data
from app.crud.user import purge_user
from app.models import Household, ImportBatch, OfflineSnapshot, OutboxEvent, PipelineRun, User

TOPIC = "optibud.financial.v1"
DLT = "optibud.financial.dlt.v1"
log = logging.getLogger(__name__)


def envelope(row):
    payload = row.payload
    return {
        "event_id": str(row.id), "entity_id": pseudonym(row.aggregate_id), "kind": row.event_type,
        "household_key": pseudonym(row.household_id) if row.household_id is not None else None,
        "schema_version": row.event_version, "entity_version": payload.get("version"),
        "data_version": payload.get("data_version"), "action": payload.get("action"),
        "operation_type": payload.get("type"), "operation_date": payload.get("operation_date"),
        "amount_minor": payload.get("amount_minor"), "category_id": payload.get("category_id"),
        "currency": payload.get("currency"), "occurred_at": row.occurred_at.isoformat(), "synthetic": False,
        "pipeline_id": payload.get("pipeline_id"), "requested_rows": payload.get("requested_rows"),
    }


def publish_once(producer):
    with SessionLocal.begin() as db:
        rows = db.scalars(select(OutboxEvent).where(OutboxEvent.status == "pending")
                          .order_by(OutboxEvent.occurred_at, OutboxEvent.id).limit(100)
                          .with_for_update(skip_locked=True)).all()
        if not rows:
            return 0
        errors = []

        def ack(error, _message):
            if error:
                errors.append(error.code())

        for row in rows:
            event = envelope(row)
            producer.produce(TOPIC, key=event["household_key"] or event["entity_id"],
                             value=json.dumps(event, separators=(",", ":")).encode(), on_delivery=ack)
        if producer.flush(12) or errors:
            raise RuntimeError("Kafka delivery failed")
        for row in rows:
            row.status = "delivered"
            row.delivered_at = utcnow()
        return len(rows)


def maintenance():
    with SessionLocal.begin() as db:
        db.execute(delete(ImportBatch).where(ImportBatch.created_at < utcnow() - timedelta(hours=24)))
        db.execute(delete(OfflineSnapshot).where(OfflineSnapshot.expires_at <= utcnow()))
        prune_sync_data(db)
        users = db.scalars(select(User.id).where(User.status == "deletion_pending", User.password_hash != "!").limit(50)).all()
        for user_id in users:
            purge_user(db, user_id)


def train_once():
    with SessionLocal.begin() as db:
        run = db.scalar(select(PipelineRun).where(PipelineRun.kind == "train", PipelineRun.status == "queued")
                        .order_by(PipelineRun.created_at).limit(1).with_for_update(skip_locked=True))
        if not run:
            return
        run.status = "running"
        job_id, count = run.id, run.statistics["requested_rows"]
        batches = db.scalars(select(PipelineRun).where(
            PipelineRun.kind == "synthetic", PipelineRun.status == "complete",
        ).order_by(PipelineRun.finished_at.desc()).limit(100))
        dataset_run_id = next((row.statistics["dataset_run_id"] for row in batches
                               if row.statistics.get("requested_rows") == count and row.statistics.get("dataset_run_id")), None)
    try:
        result = get_json(os.environ["ML_URL"], "/train", {"count": count, "dataset_run_id": dataset_run_id},
                          timeout=180, internal=True)
        status = "complete"
    except (OSError, KeyError, ValueError) as error:
        result, status = {"error": "Модели не обучены. Проверьте наличие Bronze, Silver и Gold заданного набора.",
                          "kind": type(error).__name__}, "failed"
    with SessionLocal.begin() as db:
        run = db.get(PipelineRun, job_id)
        run.statistics = run.statistics | result
        run.status, run.finished_at = status, utcnow()


def insight_once():
    with SessionLocal.begin() as db:
        run = db.scalar(select(PipelineRun).where(PipelineRun.kind == "insight", PipelineRun.status == "queued")
                        .order_by(PipelineRun.created_at).limit(1).with_for_update(skip_locked=True))
        if run is None:
            return
        household = db.scalar(select(Household).where(Household.id == uuid.UUID(run.statistics["household"]))
                              .with_for_update())
        if household and household.status == "active" and household.data_version == run.statistics["data_version"]:
            try:
                with db.begin_nested():
                    recalculate(db, household)
            except Exception as error:
                run.status = "failed"
                run.statistics = run.statistics | {"error": type(error).__name__}
            else:
                run.status = "complete"
        else:
            run.status = "superseded"
        run.finished_at = utcnow()


def main():
    logging.basicConfig(level=logging.INFO)
    bootstrap = os.environ["KAFKA_BOOTSTRAP"]
    admin = AdminClient({"bootstrap.servers": bootstrap})
    for future in admin.create_topics([NewTopic(TOPIC, 2, 1), NewTopic(DLT, 1, 1)], operation_timeout=10).values():
        try:
            future.result()
        except Exception as error:
            if not error.args or error.args[0].name() != "TOPIC_ALREADY_EXISTS":
                raise
    producer = Producer({"bootstrap.servers": bootstrap, "enable.idempotence": True, "message.timeout.ms": 10000})
    maintenance_at = 0.0
    while True:
        try:
            if not publish_once(producer):
                train_once()
                insight_once()
                if monotonic() >= maintenance_at:
                    maintenance()
                    maintenance_at = monotonic() + 300
                sleep(2)
        except Exception as error:
            log.warning("Фоновая задача повторится после сбоя kind=%s", type(error).__name__)
            sleep(5)


if __name__ == "__main__":
    main()

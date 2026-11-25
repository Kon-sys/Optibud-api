import argparse
import json
import os
from pathlib import Path
from time import perf_counter
from urllib.request import Request, urlopen

from generate import generate

from pyspark.sql import SparkSession, Window, functions as F
from pyspark.sql.types import BooleanType, LongType, StringType, StructField, StructType

TOPIC = "optibud.financial.v1"
DLT = "optibud.financial.dlt.v1"
schema = StructType([
    StructField(name, StringType()) for name in (
        "event_id", "entity_id", "household_key", "kind", "action", "operation_date",
        "operation_type", "category_id", "currency", "occurred_at", "category_text", "pipeline_id",
    )
] + [
    StructField(name, LongType()) for name in ("schema_version", "entity_version", "data_version", "amount_minor",
                                               "adults_count", "children_count", "income_band", "requested_rows")
] + [StructField("synthetic", BooleanType())])


def quality(events):
    base = (
        F.col("event_id").isNotNull() & F.col("entity_id").isNotNull() & F.col("kind").isNotNull()
        & (F.col("schema_version") == 1) & F.to_date(F.substring("occurred_at", 1, 10)).isNotNull()
    )
    transaction = (
        F.col("household_key").isNotNull() & (F.col("entity_version") >= 1)
        & F.col("action").isin("create", "update", "delete")
        & ((F.col("action") == "delete") | (
            F.col("operation_type").isin("income", "expense", "refund", "transfer")
            & F.col("amount_minor").between(1, 999_999_999_999) & (F.col("currency") == "BYN")
            & F.to_date("operation_date").isNotNull()
        ))
    )
    return events.withColumn(
        "valid", F.coalesce(base & ((F.col("kind") != "TransactionChanged") | transaction), F.lit(False)),
    )


def bronze_write(events, root, batch_id):
    dated = events.withColumn("event_month", F.substring("occurred_at", 1, 7))
    dated.coalesce(2).write.mode("overwrite").partitionBy("event_month").parquet(str(root / "bronze" / f"batch-{batch_id:020}"))


def parquet_bytes(path):
    return sum(file.stat().st_size for file in path.rglob("*.parquet"))


def build_gold(spark, root, *, input_count, duplicates, rejected, publish=False):
    started = perf_counter()
    bronze = spark.read.option("recursiveFileLookup", "true").parquet(str(root / "bronze"))
    versions = bronze.where(F.col("household_key").isNotNull()).groupBy("household_key").agg(
        F.max("data_version").alias("data_version"),
    )
    distinct = bronze.where(F.col("kind") == "TransactionChanged").dropDuplicates(["event_id"])
    order = Window.partitionBy("household_key", "entity_id").orderBy(F.desc("entity_version"), F.desc("event_id"))
    silver = (distinct.withColumn("rank", F.row_number().over(order))
              .where((F.col("rank") == 1) & (F.col("action") != "delete"))
              .drop("rank").withColumn("month", F.substring("operation_date", 1, 7)))
    silver.coalesce(2).write.mode("overwrite").partitionBy("month").parquet(str(root / "silver"))
    hydrated = spark.read.parquet(str(root / "silver"))
    totals = hydrated.groupBy("household_key", "month", "category_id", "synthetic").agg(
        F.count("*").alias("operations"),
        F.sum(F.when(F.col("operation_type") == "income", F.col("amount_minor")).otherwise(0)).alias("income_minor"),
        F.sum(F.when(F.col("operation_type") == "expense", F.col("amount_minor")).otherwise(0)).alias("gross_expense_minor"),
        F.sum(F.when(F.col("operation_type") == "refund", F.col("amount_minor")).otherwise(0)).alias("refund_minor"),
    ).withColumn("net_expense_minor", F.col("gross_expense_minor") - F.col("refund_minor"))
    gold = totals.join(versions, "household_key")
    gold.coalesce(2).write.mode("overwrite").partitionBy("month").parquet(str(root / "gold"))
    statistics = {
        "events": input_count, "rejected": rejected, "duplicates": duplicates,
        "silver_rows": hydrated.count(),
        "gold_rows": spark.read.parquet(str(root / "gold")).count(),
        "seconds": round(perf_counter() - started, 2),
        "bronze_bytes": parquet_bytes(root / "bronze"),
        "silver_bytes": parquet_bytes(root / "silver"),
        "gold_bytes": parquet_bytes(root / "gold"),
    }
    statistics["rows_per_second"] = round(input_count / max(statistics["seconds"], 0.01), 2)
    (root / "metrics.json").write_text(json.dumps(statistics), encoding="utf8")
    print(json.dumps(statistics), flush=True)
    if publish:
        batches = []
        live = gold.where(~F.coalesce(F.col("synthetic"), F.lit(False))).groupBy(
            "household_key", "month", "data_version",
        ).agg(F.collect_list(F.struct("category_id", "operations", "income_minor", "gross_expense_minor",
                                      "refund_minor", "net_expense_minor")).alias("categories"))
        for row in live.toLocalIterator():
            batches.append(row.asDict(recursive=True))
            if len(batches) >= 400:
                send("/internal/pipeline/snapshots", {"rows": batches})
                batches.clear()
        if batches:
            send("/internal/pipeline/snapshots", {"rows": batches})
        send("/internal/pipeline/runs", {"kind": "stream", "statistics": statistics})
    return statistics


def send(path, payload):
    base = os.environ["OPTIBUD_API"]
    request = Request(base + "/v1" + path, data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json", "X-Analytics-Key": os.environ["ANALYTICS_TOKEN"]})
    with urlopen(request, timeout=30) as response:
        response.read()


def batch(spark, source, root):
    root.mkdir(parents=True, exist_ok=True)
    data = quality(spark.read.schema(schema).json(str(source))).cache()
    good = data.where("valid").drop("valid")
    count = data.count()
    valid_count = good.count()
    events = good.dropDuplicates(["event_id"])
    unique_count = events.count()
    if unique_count == 0:
        raise ValueError("В наборе нет валидных событий")
    bronze_write(events, root, 0)
    try:
        return build_gold(spark, root, input_count=count, duplicates=valid_count - unique_count, rejected=count - valid_count)
    finally:
        data.unpersist()


def stream(spark, root):
    root.mkdir(parents=True, exist_ok=True)
    bootstrap = os.environ["KAFKA_BOOTSTRAP"]
    events = (spark.readStream.format("kafka").option("kafka.bootstrap.servers", bootstrap)
              .option("subscribe", TOPIC).option("startingOffsets", "earliest")
              .option("maxOffsetsPerTrigger", 2000).load()
              .select(F.from_json(F.col("value").cast("string"), schema).alias("event")).select("event.*"))

    def process(frame, batch_id):
        data = quality(frame).cache()
        incoming = data.count()
        if not incoming:
            data.unpersist()
            return
        accepted = data.where("valid").drop("valid")
        rejected = incoming - accepted.count()
        if rejected:
            (data.where("NOT valid").select(F.to_json(F.struct("event_id", "kind", "schema_version")).alias("value"))
             .write.format("kafka").option("kafka.bootstrap.servers", bootstrap).option("topic", DLT).save())
        distinct = accepted.dropDuplicates(["event_id"])
        unique_count = distinct.count()
        if unique_count:
            bronze_write(distinct, root, batch_id)
            if distinct.where(F.col("kind") == "TransactionChanged").count() or (root / "silver").exists():
                build_gold(spark, root, input_count=incoming, duplicates=incoming - unique_count - rejected,
                           rejected=rejected, publish=True)
        jobs = distinct.where(F.col("kind") == "PipelineRequested").select("pipeline_id", "requested_rows").dropDuplicates().collect()
        data.unpersist()
        for row in jobs:
            if not row.pipeline_id or row.requested_rows is None or not 1000 <= row.requested_rows <= 1_000_000:
                continue
            ticket = {"kind": "synthetic", "id": row.pipeline_id}
            send("/internal/pipeline/runs", ticket | {"status": "running", "statistics": {"stage": "generation"}})
            directory = root.parent / f"synthetic-{row.requested_rows}"
            try:
                source = directory / "input.jsonl"
                generate(source, count=row.requested_rows, seed=36)
                send("/internal/pipeline/runs", ticket | {"status": "running", "statistics": {"stage": "spark_batch"}})
                stats = batch(spark, source, directory)
                send("/internal/pipeline/runs", ticket | {"status": "complete", "statistics": stats | {"stage": "published"}})
            except Exception as exc:
                send("/internal/pipeline/runs", ticket | {"status": "failed", "statistics": {"error": type(exc).__name__}})

    query = (events.writeStream.foreachBatch(process).option("checkpointLocation", str(root / "checkpoint"))
             .trigger(processingTime="15 seconds").start())
    query.awaitTermination()


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("mode", choices=["batch", "stream"])
    cli.add_argument("--input", type=Path)
    cli.add_argument("--output", type=Path)
    args = cli.parse_args()
    session = (SparkSession.builder.appName("OptiBud-" + args.mode)
               .config("spark.sql.shuffle.partitions", os.environ.get("SPARK_SHUFFLE_PARTITIONS", "4"))
               .config("spark.sql.session.timeZone", "UTC").getOrCreate())
    session.sparkContext.setLogLevel("WARN")
    try:
        lake = Path(os.environ.get("LAKE_DIR", ".runtime/lake"))
        if args.mode == "stream":
            stream(session, args.output or lake / "live")
        else:
            if args.input is None:
                cli.error("--input обязателен для batch")
            batch(session, args.input, args.output or lake / "synthetic")
    finally:
        session.stop()

"""Cold JVM plus three comparable warmed batch runs against the same input."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import statistics
from time import perf_counter

from pyspark.sql import SparkSession

from pipeline import batch


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("source", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)

    started = perf_counter()
    session = (SparkSession.builder.appName("OptiBud-benchmark")
               .config("spark.sql.shuffle.partitions", "4")
               .config("spark.sql.session.timeZone", "UTC").getOrCreate())
    session.sparkContext.setLogLevel("WARN")
    startup = round(perf_counter() - started, 3)
    try:
        trials = []
        for index in range(4):
            result = batch(session, args.source, args.output / f"trial-{index}")
            jvm = session.sparkContext._jvm
            heap = jvm.java.lang.management.ManagementFactory.getMemoryMXBean().getHeapMemoryUsage()
            result.update(mode="cold" if index == 0 else "warm", trial=index,
                          jvm_heap_used_after_bytes=heap.getUsed(),
                          output_bytes=sum(result[key] for key in ("bronze_bytes", "silver_bytes", "gold_bytes")))
            if index == 0:
                result["spark_startup_seconds"] = startup
                result["cold_total_seconds"] = round(perf_counter() - started, 3)
            trials.append(result)
            session.catalog.clearCache()
        values = [result["batch_seconds"] for result in trials if result["mode"] == "warm"]
        report = {
            "measured_at": datetime.now(timezone.utc).isoformat(),
            "spark_version": session.version,
            "master": session.sparkContext.master,
            "driver_memory": session.sparkContext.getConf().get("spark.driver.memory"),
            "shuffle_partitions": 4,
            "input": args.source.name,
            "trials": trials,
            "warm_batch_seconds": {"mean": round(statistics.mean(values), 3), "median": statistics.median(values),
                                   "min": min(values), "max": max(values)},
        }
        (args.output / "results.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        print(json.dumps(report), flush=True)
    finally:
        session.stop()


if __name__ == "__main__":
    main()

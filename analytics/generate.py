import argparse
from datetime import date, timedelta
import json
from pathlib import Path
from random import Random
from time import perf_counter
from uuid import NAMESPACE_DNS, uuid5

CATEGORIES = {
    "groceries": ("Евроопт продукты", "Рынок овощи", "Корона супермаркет", "Гиппо покупки"),
    "housing": ("Коммунальные услуги", "Аренда квартиры", "Электроэнергия", "Водоканал"),
    "transport": ("Автозаправка", "Метро проезд", "Автобус билет", "Такси поездка"),
    "health": ("Аптека лекарства", "Клиника осмотр", "Стоматология", "Медицинская лаборатория"),
    "education": ("Книжный магазин", "Курсы английского", "Учебники школа", "Обучение"),
    "leisure": ("Кинотеатр", "Спортивный клуб", "Билеты театр", "Боулинг"),
    "subscriptions": ("Мобильная связь", "Интернет провайдер", "Видео подписка", "Музыкальный сервис"),
    "salary": ("Зарплата", "Вознаграждение", "Доход работодателя", "Оплата труда"),
}


def generate(path: Path, *, count: int, seed: int) -> None:
    rng = Random(seed)
    path.parent.mkdir(parents=True, exist_ok=True)
    start = date(2024, 1, 1)
    with path.open("w", encoding="utf8") as stream:
        for index in range(count):
            household = index % 160
            day = start + timedelta(days=index // 160 % 730)
            income = index // 160 % 28 == household % 28
            category = "salary" if income else rng.choices(tuple(CATEGORIES)[:-1], (35, 15, 17, 8, 5, 11, 9))[0]
            base = (household % 5 + 3) * 100
            seasonal = (120 if day.month in (1, 12) else 100)
            amount = (rng.randint(100, 450) * base if income else rng.randint(2, 70) * base) * seasonal // 100
            if not income and index % 1139 == 0:
                amount *= 18
            text = rng.choice(CATEGORIES[category])
            identifier = str(uuid5(NAMESPACE_DNS, f"optibud-synthetic:{seed}:{index}"))
            event = {
                "event_id": identifier, "entity_id": identifier,
                "household_key": f"synthetic-{household:03}", "kind": "TransactionChanged",
                "schema_version": 1, "entity_version": 1, "data_version": index + 1,
                "action": "create", "operation_date": day.isoformat(), "operation_type": "income" if income else "expense",
                "category_id": category, "amount_minor": amount, "currency": "BYN",
                "occurred_at": day.isoformat() + "T12:00:00Z", "synthetic": True,
                "category_text": text, "adults_count": household % 3 + 1,
                "children_count": household % 4, "income_band": household % 5 + 1,
            }
            stream.write(json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--count", type=int, default=10_000)
    parser.add_argument("--seed", type=int, default=36)
    args = parser.parse_args()
    if args.count < 1:
        parser.error("--count должен быть положительным")
    started = perf_counter()
    generate(args.output, count=args.count, seed=args.seed)
    print(json.dumps({"generated": args.count, "seconds": round(perf_counter() - started, 2), "bytes": args.output.stat().st_size}))

from dataclasses import dataclass
from datetime import date
import csv
from io import StringIO
import re
import uuid

from pydantic import ValidationError
from sqlalchemy import or_, select

from app.core.errors import DomainError, ValidationFailed
from app.core.utils import today_in
from app.crud import transaction
from app.models import Category, Transaction
from app.schemas.transaction import TransactionCreate

REQUIRED = {"external_id", "date", "type", "amount", "currency"}
OPTIONAL = {"category", "merchant", "description", "original_external_id"}
MAX_ROWS = 10_000
MAX_BYTES = 10 * 1024 * 1024


@dataclass
class Row:
    line: int
    external_id: str
    original_external_id: str
    operation: TransactionCreate


def parse_money(amount: str) -> int:
    source = amount.strip().replace(",", ".")
    if not re.fullmatch(r"[0-9]{1,10}(?:\.[0-9]{1,2})?", source):
        raise ValueError("Сумма должна содержать не более двух знаков после запятой")
    integer, _, fraction = source.partition(".")
    return int(integer) * 100 + int(fraction.ljust(2, "0"))


def analyze(db, batch, timezone: str):
    reader = csv.DictReader(StringIO(batch.raw_csv), delimiter=batch.delimiter, strict=True)
    mapping = batch.mapping
    try:
        headings = reader.fieldnames
        if not headings or len(headings) != len(set(headings)):
            raise ValidationFailed("CSV должен содержать уникальные заголовки")
        absent = sorted(name for name in REQUIRED if mapping.get(name, name) not in headings)
        if absent:
            raise ValidationFailed("Сопоставьте обязательные столбцы: " + ", ".join(absent))
        existing = dict(db.execute(select(Transaction.external_id, Transaction.id).where(
            Transaction.household_id == batch.household_id, Transaction.source == batch.source,
            Transaction.external_id.is_not(None),
        )).all())
        categories = db.scalars(select(Category).where(
            or_(Category.household_id.is_(None), Category.household_id == batch.household_id),
            Category.is_archived.is_(False),
        )).all()
        rows, errors = [], []
        seen = set(existing)
        duplicate = 0
        last_allowed = today_in(timezone)
        for position, wire in enumerate(reader, 2):
            if position > MAX_ROWS + 1:
                raise ValidationFailed("В CSV допускается не более 10 000 строк")
            def value(name):
                return (wire.get(mapping.get(name, name)) or "").strip()
            external = value("external_id")
            try:
                if None in wire or any(item is None for item in wire.values()):
                    raise ValueError("Число значений не совпадает с заголовками")
                if not external or len(external) > 255:
                    raise ValueError("Требуется external_id длиной до 255 символов")
                if external in seen:
                    duplicate += 1
                    continue
                day = date.fromisoformat(value("date"))
                if str(day) != value("date") or day > last_allowed:
                    raise ValueError("Укажите прошедшую или текущую дату в формате ГГГГ-ММ-ДД")
                type_ = value("type")
                category_name = value("category")
                matches = [c for c in categories if c.type == type_ and c.name.casefold() == category_name.casefold()]
                if category_name and len(matches) != 1:
                    raise ValueError("Категория неизвестна или неоднозначна")
                original = value("original_external_id")
                if type_ == "refund" and (not original or original not in seen):
                    raise ValueError("Исходный расход должен предшествовать возврату")
                if type_ != "refund" and original:
                    raise ValueError("Исходная операция допустима только для возврата")
                data = TransactionCreate(
                    id=uuid.uuid5(batch.household_id, f"csv:{batch.source}:{external}"),
                    type=type_, amount_minor=parse_money(value("amount")), currency=value("currency"),
                    operation_date=day, category_id=matches[0].id if matches else None,
                    merchant=value("merchant") or None, description=value("description") or None,
                )
                rows.append(Row(position, external, original, data))
                seen.add(external)
            except (ValueError, ValidationError) as exc:
                message = "Проверьте тип, BYN, дату и ограничения значений" if isinstance(exc, ValidationError) else str(exc)
                errors.append({"line": position, "message": message})
    except (csv.Error, UnicodeError) as exc:
        raise ValidationFailed("Неверный формат CSV или выбранный разделитель") from exc
    return rows, existing, {"valid": len(rows), "duplicate": duplicate, "error_count": len(errors), "errors": errors}


def commit_batch(db, ctx, batch, timezone):
    rows, original_ids, report = analyze(db, batch, timezone)
    written = 0
    for row in rows:
        try:
            with db.begin_nested():
                original = original_ids.get(row.original_external_id)
                tx, created = transaction.create_transaction(
                    db, ctx, row.operation.model_copy(update={"original_transaction_id": original}),
                    source=batch.source, external_id=row.external_id, import_batch_id=batch.id,
                    correlation_id=batch.id,
                )
            original_ids[row.external_id] = tx.id
            written += int(created)
            report["duplicate"] += int(not created)
        except DomainError as exc:
            report["errors"].append({"line": row.line, "message": exc.message})
    return report | {"written": written, "error_count": len(report["errors"])}


def safe_cell(value):
    if not isinstance(value, str):
        return value
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n")) else value

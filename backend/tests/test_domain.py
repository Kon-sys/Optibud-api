from datetime import date

import pytest
from fastapi import HTTPException

from app.core.errors import ValidationFailed
from app.core.rate_limit import RateLimiter
from app.core.security import validate_password_policy
from app.crud.analytics import period_totals
from app.crud.csv_io import parse_money, safe_cell
from app.crud.goal import suggested_monthly


@pytest.mark.parametrize(("wire", "minor"), [("0,01", 1), ("20.5", 2050), ("9999999999.99", 999999999999)])
def test_parse_financial_amount(wire, minor):
    assert parse_money(wire) == minor


@pytest.mark.parametrize("wire", ["1.005", "1e4", "-5", "1 000,00", "NaN"])
def test_reject_ambiguous_csv_money(wire):
    with pytest.raises(ValueError):
        parse_money(wire)


def test_spreadsheet_export_escapes_formulas():
    assert safe_cell(" =10+1").startswith("'")
    assert safe_cell("Магазин") == "Магазин"


def test_exact_period_netting():
    class FakeResult:
        def all(self):
            return [("income", 110_001), ("expense", 99_998), ("refund", 1), ("transfer", 7_000)]

    class FakeDb:
        def execute(self, statement):
            assert "transactions.household_id" in str(statement)
            return FakeResult()

    output = period_totals(FakeDb(), "scope", date(2026, 1, 1), date(2026, 1, 31))
    assert output["net_expense_minor"] == 99_997
    assert output["cashflow_minor"] == 10_004


def test_goal_rounds_contribution_up_to_exact_minor():
    assert suggested_monthly(100, 0, date(2026, 1, 4), date(2026, 3, 31)) == 34


def test_password_length_contract():
    with pytest.raises(ValidationFailed):
        validate_password_policy("1" * 11)
    validate_password_policy("1" * 12)


def test_limiter_blocks_additional_requests_in_window():
    limiter = RateLimiter()
    for _ in range(5):
        limiter.check("a", 5)
    with pytest.raises(HTTPException) as limited:
        limiter.check("a", 5)
    assert limited.value.status_code == 429
    limiter.check("b", 5)

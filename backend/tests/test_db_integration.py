from concurrent.futures import ThreadPoolExecutor
import os
import uuid

import pytest
from sqlalchemy import select

pytestmark = pytest.mark.skipif(
    os.getenv("OPTIBUD_TEST_DATABASE") != "1", reason="Требуется отдельная тестовая база с применёнными миграциями",
)


def test_household_roles_and_idempotent_writes():
    from app.core.context import RequestContext
    from app.core.database import SessionLocal, database_url
    from app.core.errors import NotFound
    from app.core.utils import today_in, utcnow
    from app.crud._common import build_context
    from app.crud.category import seed_system_categories
    from app.crud.household import create_household
    from app.crud.transaction import create_transaction
    from app.models import Transaction, User
    from app.schemas.household import HouseholdCreate
    from app.schemas.transaction import TransactionCreate

    assert "test" in database_url().database
    owner, other = uuid.uuid4(), uuid.uuid4()
    with SessionLocal.begin() as db:
        seed_system_categories(db)
        for key in [owner, other]:
            db.add(User(id=key, email_normalized=f"{key}@optibud.test", display_name="Test",
                        password_hash="!", verified_at=utcnow(), status="active"))
        db.flush()
        family, _ = create_household(db, owner, HouseholdCreate(name="Test", adults_count=1, children_count=0))
        family_id = family.id
    with SessionLocal.begin() as db:
        assert build_context(db, owner, family_id).household_id == family_id
        with pytest.raises(NotFound):
            build_context(db, other, family_id)

    entity = uuid.uuid4()
    operation = TransactionCreate(id=entity, type="income", amount_minor=1023, operation_date=today_in())

    def write():
        with SessionLocal.begin() as db:
            return create_transaction(db, RequestContext(owner, family_id), operation)[1]

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: write(), range(2)))
    assert sorted(results) == [False, True]
    with SessionLocal.begin() as db:
        found = db.scalars(select(Transaction).where(Transaction.id == entity)).all()
        assert len(found) == 1 and found[0].amount_minor == 1023


def test_comparison_requires_thirty_households_with_unanimous_consent():
    from app.api.routers.product import compare
    from app.core.context import RequestContext
    from app.core.database import SessionLocal
    from app.core.utils import add_months, first_day_of_month, today_in, utcnow
    from app.crud.consent import set_consent
    from app.crud.household import create_household
    from app.models import AnalyticsSnapshot, HouseholdMember, User
    from app.schemas.household import HouseholdCreate

    purpose = "cross_household_analytics"

    def create_user(db):
        user_id = uuid.uuid4()
        db.add(User(id=user_id, email_normalized=f"{user_id}@optibud.test", display_name="Test",
                    password_hash="!", verified_at=utcnow(), status="active"))
        db.flush()
        return user_id

    with SessionLocal() as db:
        families = []
        for index in range(30):
            owner = create_user(db)
            household, _ = create_household(db, owner, HouseholdCreate(
                name="Test", adults_count=7, children_count=17,
            ))
            month = add_months(first_day_of_month(today_in(household.timezone)), -1)
            db.add(AnalyticsSnapshot(household_id=household.id, month=month.strftime("%Y-%m"),
                                     data_version=household.data_version,
                                     metrics={"categories": [{"net_expense_minor": 1000 + index * 100}]}))
            if index < 29:
                set_consent(db, owner, purpose, True, "test-v1")
            families.append((owner, household.id))
        db.flush()

        ctx = RequestContext(*families[0])
        assert compare(ctx, db)["available"] is False
        set_consent(db, families[-1][0], purpose, True, "test-v1")
        result = compare(ctx, db)
        assert result["available"] is True
        assert result["cohort_size"] == 30 and result["expense_median_minor"] == 2450
        assert set(result) == {"available", "cohort_size", "expense_median_minor", "expense_p25_minor",
                               "expense_p75_minor", "month"}

        member = create_user(db)
        db.add(HouseholdMember(household_id=families[-1][1], user_id=member, role="member", status="active"))
        db.flush()
        assert compare(ctx, db)["available"] is False
        set_consent(db, member, purpose, True, "test-v1")
        assert compare(ctx, db)["available"] is True
        set_consent(db, families[0][0], purpose, False, "test-v1")
        assert compare(ctx, db)["available"] is False


@pytest.mark.parametrize("provider_error", [TimeoutError, ConnectionRefusedError, ValueError])
def test_assistant_keeps_financial_facts_if_provider_fails(monkeypatch, provider_error):
    from app.api.routers import product
    from app.core.context import RequestContext
    from app.core.database import SessionLocal
    from app.core.utils import today_in, utcnow
    from app.crud.category import seed_system_categories
    from app.crud.consent import set_consent
    from app.crud.household import create_household
    from app.crud.transaction import create_transaction
    from app.models import User
    from app.schemas.household import HouseholdCreate
    from app.schemas.transaction import TransactionCreate

    def fail(*args, **kwargs):
        assert kwargs["timeout"] == 28
        raise provider_error()

    monkeypatch.setattr(product, "get_json", fail)
    monkeypatch.setenv("OLLAMA_URL", "http://provider.test")
    with SessionLocal() as db:
        seed_system_categories(db)
        owner = uuid.uuid4()
        db.add(User(id=owner, email_normalized=f"{owner}@optibud.test", display_name="Test",
                    password_hash="!", verified_at=utcnow(), status="active"))
        db.flush()
        family, _ = create_household(db, owner, HouseholdCreate(name="Test", adults_count=1, children_count=0))
        ctx = RequestContext(owner, family.id)
        set_consent(db, owner, "assistant", True, "test-v1")
        create_transaction(db, ctx, TransactionCreate(id=uuid.uuid4(), type="income",
                                                     amount_minor=123456, operation_date=today_in()))
        result = product.question(product.Question(question="Каков доход?"), ctx, db)
        assert result["available"] is False
        facts = {fact["label"]: fact["amount_minor"] for fact in result["facts"]}
        assert facts["Доходы за месяц"] == facts["Баланс за месяц"] == 123456
        assert facts["Чистые расходы за месяц"] == 0

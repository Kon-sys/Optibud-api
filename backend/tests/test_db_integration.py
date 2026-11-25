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

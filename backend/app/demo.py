from datetime import timedelta
import os
from random import Random
import uuid

from sqlalchemy import select

from app.core.context import RequestContext
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.core.utils import add_months, first_day_of_month, today_in, utcnow
from app.crud import budget, goal, household, transaction
from app.crud.category import seed_system_categories
from app.crud.consent import set_consent
from app.models import Budget, Category, FinancialGoal, HistoryMonth, HouseholdMember, User
from app.schemas.budget import BudgetUpsert
from app.schemas.goal import ContributionCreate, GoalCreate
from app.schemas.household import HouseholdCreate
from app.schemas.transaction import TransactionCreate

OWNER = uuid.UUID("122aa17c-42bc-4713-9fb9-66a986873c40")
EMAIL = "demo@optibud.local"


def user(db, user_id, email, name, password):
    found = db.get(User, user_id)
    if found is None:
        if db.scalar(select(User.id).where(User.email_normalized == email)):
            raise RuntimeError("Адрес уже занят другим аккаунтом")
        found = User(id=user_id, email_normalized=email, display_name=name, password_hash=hash_password(password),
                     status="active", verified_at=utcnow(), terms_version="1", terms_accepted_at=utcnow())
        db.add(found)
        db.flush()
    return found


def main():
    if os.environ["APP_ENV"] != "local":
        raise RuntimeError("Набор разрешён только в локальном контуре")
    password = os.environ["DEMO_PASSWORD"]
    with SessionLocal.begin() as db:
        seed_system_categories(db)
        owner = user(db, OWNER, EMAIL, "Алексей", password)
        current = household.get_current_household(db, owner.id)
        if current:
            family, _ = current
            if family.name != "Семья Морозовых":
                raise RuntimeError("Демонстрационный аккаунт уже связан с другим домохозяйством")
        else:
            family, _ = household.create_household(db, owner.id, HouseholdCreate(name="Семья Морозовых", adults_count=2,
                                                       children_count=1, region_code="Минск", income_band="medium"))
        ctx = RequestContext(owner.id, family.id, "owner")
        participant = user(db, uuid.uuid5(OWNER, "partner"), "partner@optibud.local", "Мария", password)
        member = db.scalar(select(HouseholdMember).where(HouseholdMember.user_id == participant.id, HouseholdMember.status == "active"))
        if member is None:
            db.add(HouseholdMember(id=uuid.uuid4(), user_id=participant.id, household_id=family.id, role="member", status="active"))
        set_consent(db, owner.id, "assistant", True, "1")
        month = first_day_of_month(today_in())
        today = today_in()
        regular = {"groceries": ("Евроопт", 2950), "housing": ("Коммунальные услуги", 26600),
                   "transport": ("Метро", 1350), "leisure": ("Кинотеатр", 4500),
                   "subscriptions": ("Интернет", 5700), "health": ("Аптека", 3600)}
        codes = {row.system_code: row.id for row in db.scalars(select(Category).where(Category.household_id.is_(None)))}
        rng = Random(36)
        created = 0
        for offset in range(-12, 1):
            start = add_months(month, offset)
            available = min(26, (today - start).days)
            if offset < 0 and db.get(HistoryMonth, (family.id, start)) is None:
                db.add(HistoryMonth(household_id=family.id, month=start, confirmed_by=owner.id,
                                   completeness="complete", confirmed_at=utcnow(), version=1))
            schedule = [(1, "salary", "Заработная плата", 428000 + rng.randrange(-9000, 9000), "income")]
            for index in range(30):
                category = "groceries" if index < 18 else list(regular)[index % len(regular)]
                merchant, expected = regular[category]
                day = (index * 3) % 26
                amount = expected * rng.randrange(75, 133) // 100
                schedule.append((day, category, merchant, amount, "expense"))
            if offset == 0:
                schedule.append((min(available, 19), "groceries", "Гипермаркет", 49000, "expense"))
            for index, (day, category, merchant, amount, kind) in enumerate(schedule):
                if day > available:
                    continue
                key = uuid.uuid5(family.id, f"fixture:{start}:{index}")
                if db.get(transaction.Transaction, key) is None:
                    transaction.create_transaction(db, ctx, TransactionCreate(
                        id=key, type=kind, amount_minor=amount, operation_date=start + timedelta(days=day),
                        category_id=codes[category], merchant=merchant,
                    ), source="demo")
                    created += 1
        current_budget = db.scalar(select(Budget).where(Budget.household_id == family.id, Budget.month == month))
        if current_budget and current_budget.total_limit_minor is None:
            budget.upsert_budget(db, ctx, month, BudgetUpsert(total_limit_minor=225000, planned_income_minor=430000),
                                 expected_version=current_budget.version)
        for title, amount, saved, months in (("Отпуск", 510000, 186000, 6), ("Финансовая подушка", 1220000, 425000, 12)):
            if db.scalar(select(FinancialGoal.id).where(FinancialGoal.household_id == family.id, FinancialGoal.title == title)):
                continue
            target = goal.create_goal(db, ctx, GoalCreate(title=title, target_minor=amount, target_date=add_months(month, months)))
            goal.add_contribution(db, ctx, target.id, ContributionCreate(id=uuid.uuid5(target.id, "starter"), signed_amount_minor=saved, occurred_on=today))
        print(f"{EMAIL} · семья {family.id} · добавлено операций: {created}")


if __name__ == "__main__":
    main()

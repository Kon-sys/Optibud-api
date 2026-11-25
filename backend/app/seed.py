from uuid import NAMESPACE_DNS, uuid5

from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.crud.category import seed_system_categories
from app.models import Category, CategoryRule

DEFAULT_RULES = {
    "groceries": ("евроопт", "гиппо", "супермаркет"),
    "transport": ("метро", "автозаправка"),
    "housing": ("коммунальные услуги", "водоканал"),
    "subscriptions": ("интернет провайдер", "мобильная связь"),
    "health": ("аптека",),
    "salary": ("заработная плата", "зарплата"),
}


def main():
    with SessionLocal.begin() as db:
        db.execute(text("SELECT pg_advisory_xact_lock(367201)"))
        print(f"Добавлено системных категорий: {seed_system_categories(db)}")
        codes = {c.system_code: c.id for c in db.scalars(select(Category).where(Category.household_id.is_(None)))}
        for code, patterns in DEFAULT_RULES.items():
            for pattern in patterns:
                rule_id = uuid5(NAMESPACE_DNS, f"optibud:v1:rules:{code}:{pattern}")
                if db.get(CategoryRule, rule_id) is None:
                    db.add(CategoryRule(id=rule_id, category_id=codes[code], match_type="contains", pattern=pattern, priority=10))


if __name__ == "__main__":
    main()

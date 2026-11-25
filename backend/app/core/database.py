import os

from dotenv import load_dotenv
from sqlalchemy import URL, create_engine, make_url
from sqlalchemy.orm import sessionmaker

load_dotenv()


def database_url() -> URL:
    if explicit := os.getenv("DATABASE_URL"):
        return make_url(explicit)
    values = {key: os.environ["POSTGRES_" + key] for key in ("USER", "PASSWORD", "HOST", "PORT", "DB")}
    return URL.create(
        "postgresql+psycopg",
        username=values["USER"], password=values["PASSWORD"], host=values["HOST"],
        port=int(values["PORT"]), database=values["DB"],
    )


engine = create_engine(database_url(), hide_parameters=True, pool_pre_ping=True, pool_size=5, max_overflow=3)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)

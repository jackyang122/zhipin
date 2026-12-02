"""Idempotent schema bootstrap run on every container start.

Applies Alembic migrations, creates ORM tables the migrations do not cover
(e.g. mobile_auth_states), and loads the demo data from mock_data/ into tables
that are still empty (experts, sample conversations, knowledge items).
Safe to run repeatedly; MGX_IGNORE_INIT_DATA=true skips the demo data.
"""
import asyncio
import importlib
import os
import pkgutil
import sys
from datetime import datetime, timezone

from alembic import command
from alembic.config import Config
from dotenv import load_dotenv

BACKEND_DIR = "/app/backend"
sys.path.insert(0, BACKEND_DIR)


def run_migrations() -> None:
    cfg = Config(f"{BACKEND_DIR}/alembic.ini")
    cfg.set_main_option("sqlalchemy.url", os.environ["DATABASE_URL"])
    command.upgrade(cfg, "head")


# alembic/env.py evicts core.database / models from sys.modules, so import them only after it has run.
def create_uncovered_tables() -> None:
    from core.database import Base, db_manager
    import models

    for _, name, _ in pkgutil.iter_modules(models.__path__):
        importlib.import_module(f"{models.__name__}.{name}")

    async def run() -> None:
        engine = await db_manager.get_engine()
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await db_manager.close_db()

    asyncio.run(run())


def seed_mock_data() -> None:
    import services.mock_data as mock_data
    from core.database import db_manager

    # Migrated tables declare `DEFAULT (now())` (PostgreSQL syntax) that SQLite cannot evaluate,
    # so timestamps are supplied explicitly and the default is never reached.
    prepare_records = mock_data._prepare_records

    def prepare_records_with_timestamps(raw_data, table):
        records = prepare_records(raw_data, table)
        columns = {column.name for column in table.columns}
        if records and "created_at" in columns:
            now = datetime.now(timezone.utc)
            for record in records:
                record.setdefault("created_at", now)
                if "updated_at" in columns:
                    record.setdefault("updated_at", now)
        return records

    mock_data._prepare_records = prepare_records_with_timestamps

    async def run() -> None:
        await mock_data.initialize_mock_data()
        await db_manager.close_db()

    asyncio.run(run())


if __name__ == "__main__":
    # override=False: variables passed via `docker run -e` take precedence over the file.
    load_dotenv(f"{BACKEND_DIR}/.env")
    run_migrations()
    create_uncovered_tables()
    seed_mock_data()
    print("Database schema is up to date", flush=True)

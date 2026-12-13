"""SQLite connection helpers, 4-table schema and startup migrations."""
from __future__ import annotations
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BACKEND_DIR.parent
FRONTEND_DIR = PROJECT_DIR / "frontend"
IS_VERCEL = bool(os.environ.get("VERCEL"))
# Vercel's deployment directory is read-only at runtime; only /tmp is writable.
DB_PATH = Path("/tmp/stockledger.db") if IS_VERCEL else PROJECT_DIR / "stockledger.db"

IST = timezone(timedelta(hours=5, minutes=30))

TEAM_ACCOUNTS = [
    ("Rihab Shariff", "admin@hkbkstore.in", "ADMIN"),
    ("N Mohammed Fareed", "owner@hkbkstore.in", "OWNER"),
    ("P Pavan Kumar", "staff1@hkbkstore.in", "STAFF"),
    ("R Sarvesh", "staff2@hkbkstore.in", "STAFF"),
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    user_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name     TEXT NOT NULL,
    email         TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('ADMIN', 'OWNER', 'STAFF')),
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    product_id          INTEGER PRIMARY KEY AUTOINCREMENT,
    sku                 TEXT UNIQUE NOT NULL,
    product_name        TEXT NOT NULL,
    category            TEXT NOT NULL,
    unit_price          REAL NOT NULL CHECK (unit_price > 0),
    stock_quantity      INTEGER NOT NULL CHECK (stock_quantity >= 0),
    low_stock_threshold INTEGER NOT NULL CHECK (low_stock_threshold >= 0),
    updated_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales (
    sale_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_number TEXT UNIQUE NOT NULL,
    staff_id       INTEGER NOT NULL REFERENCES users(user_id),
    customer_name  TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    subtotal       REAL NOT NULL,
    tax_amount     REAL NOT NULL,
    total_amount   REAL NOT NULL,
    payment_method TEXT NOT NULL,
    sale_date      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_items (
    item_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id       INTEGER NOT NULL REFERENCES sales(sale_id) ON DELETE CASCADE,
    product_id    INTEGER NOT NULL REFERENCES products(product_id),
    quantity_sold INTEGER NOT NULL CHECK (quantity_sold > 0),
    unit_price    REAL NOT NULL,
    subtotal      REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date);
CREATE INDEX IF NOT EXISTS idx_sales_phone ON sales(customer_phone);
CREATE INDEX IF NOT EXISTS idx_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_items_product ON sale_items(product_id);
"""


def now_ist() -> datetime:
    return datetime.now(IST)


def timestamp(moment: datetime | None = None) -> str:
    return (moment or now_ist()).strftime("%Y-%m-%d %H:%M:%S")


def connect() -> sqlite3.Connection:
    """Open a connection in autocommit mode so transactions are explicit."""
    conn = sqlite3.connect(
        DB_PATH, timeout=10, isolation_level=None, check_same_thread=False
    )
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def db():
    """Connection for reads and single-statement writes."""
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def transaction():
    """ACID write transaction: BEGIN IMMEDIATE, then COMMIT or ROLLBACK."""
    conn = connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        yield conn
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


def migrate_team_names() -> None:
    """Keep the four team emails mapped to the correct full names."""
    with transaction() as conn:
        for full_name, email, _role in TEAM_ACCOUNTS:
            conn.execute(
                "UPDATE users SET full_name = ? WHERE email = ?", (full_name, email)
            )


def init_db() -> None:
    with db() as conn:
        conn.executescript(SCHEMA)
    migrate_team_names()

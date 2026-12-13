"""Idempotent seeder: 4 users, 26 products, 45 sales, 22 returning customers."""
from __future__ import annotations
import random
from datetime import timedelta

from .auth import hash_password
from .database import TEAM_ACCOUNTS, init_db, now_ist, timestamp, transaction

DEFAULT_PASSWORD = "password123"

# (sku, name, category, price INR, stock, low-stock threshold)
PRODUCTS = [
    ("SKU-101", "Classmate Notebook A4 172 Pages", "Stationery", 75, 64, 15),
    ("SKU-102", "Reynolds 045 Ball Pen (Pack of 10)", "Stationery", 90, 6, 15),
    ("SKU-103", "Apsara Platinum Pencils (Pack of 10)", "Stationery", 60, 48, 12),
    ("SKU-104", "Camlin Geometry Box", "Stationery", 140, 22, 8),
    ("SKU-105", "Faber-Castell Highlighters (Set of 5)", "Stationery", 125, 31, 10),
    ("SKU-106", "Natraj Eraser and Sharpener Kit", "Stationery", 35, 90, 20),
    ("SKU-107", "A4 Graph Record Book", "Stationery", 55, 8, 10),
    ("SKU-108", "JK Copier A4 Paper 75 GSM (500 Sheets)", "Office Supplies", 340, 40, 10),
    ("SKU-109", "Kangaro No.10 Stapler with Pins", "Office Supplies", 95, 27, 8),
    ("SKU-110", "Solo Ring Binder File", "Office Supplies", 130, 4, 10),
    ("SKU-111", "Casio MJ-12D Desk Calculator", "Office Supplies", 475, 14, 5),
    ("SKU-112", "Whiteboard Markers (Pack of 4)", "Office Supplies", 110, 36, 10),
    ("SKU-113", "Logitech B100 USB Mouse", "Computer Accessories", 349, 25, 8),
    ("SKU-114", "Dell KB216 USB Keyboard", "Computer Accessories", 649, 3, 6),
    ("SKU-115", "SanDisk Ultra 64GB USB 3.0 Drive", "Computer Accessories", 525, 33, 10),
    ("SKU-116", "HDMI Cable 1.5 m", "Computer Accessories", 249, 19, 6),
    ("SKU-117", "Zebronics 10000mAh Compact Power Bank", "Computer Accessories", 899, 0, 5),
    ("SKU-118", "boAt Type-C Charging Cable", "Computer Accessories", 299, 42, 12),
    ("SKU-119", "Brown Packing Tape 48 mm", "Packaging", 55, 70, 20),
    ("SKU-120", "Bubble Wrap Roll 5 m", "Packaging", 180, 5, 8),
    ("SKU-121", "Corrugated Carton Boxes (Pack of 10)", "Packaging", 260, 18, 6),
    ("SKU-122", "Kraft Paper Courier Bags (Pack of 50)", "Packaging", 225, 24, 8),
    ("SKU-123", "Dettol Liquid Handwash 200 ml", "Daily Essentials", 99, 38, 10),
    ("SKU-124", "Bisleri Water Bottle 1 L", "Daily Essentials", 20, 120, 30),
    ("SKU-125", "Eveready AA Batteries (Pack of 4)", "Daily Essentials", 88, 7, 12),
    ("SKU-126", "Origami Face Tissue Box", "Daily Essentials", 80, 29, 10),
]

CUSTOMERS = [
    ("Arjun Nair", "9845012301"), ("Sneha Reddy", "9880123402"),
    ("Mohammed Irfan", "9900234503"), ("Kavya Gowda", "9741345604"),
    ("Rahul Shetty", "9632456705"), ("Ayesha Siddiqua", "9535567806"),
    ("Karthik Iyer", "9448678907"), ("Divya Menon", "9986789008"),
    ("Imran Pasha", "9019890109"), ("Lakshmi Narayan", "8861901210"),
    ("Suresh Babu", "8970012311"), ("Fathima Zahra", "8123123412"),
    ("Naveen Kumar", "8095234513"), ("Meghana Rao", "7899345614"),
    ("Syed Abrar", "7760456715"), ("Deepak Hegde", "7676567816"),
    ("Pooja Kulkarni", "7411678917"), ("Vinay Prasad", "7353789018"),
    ("Nida Fathima", "7204890119"), ("Harish Murthy", "6361901220"),
    ("Shruthi Bhat", "6364012321"), ("Abdul Rahman", "9342123422"),
]

# Indexes into TEAM_ACCOUNTS: Pavan and Sarvesh handle most counter billing.
CASHIER_ROTATION = [2, 3, 2, 3, 1, 0]
SALES_COUNT = 45


def seed_users(conn) -> None:
    for full_name, email, role in TEAM_ACCOUNTS:
        if conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            continue
        conn.execute(
            "INSERT INTO users (full_name, email, password_hash, role, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (full_name, email, hash_password(DEFAULT_PASSWORD), role, timestamp()),
        )


def seed_products(conn) -> None:
    if conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]:
        return
    conn.executemany(
        "INSERT INTO products (sku, product_name, category, unit_price, "
        "stock_quantity, low_stock_threshold, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [(*product, timestamp()) for product in PRODUCTS],
    )


def seed_sales(conn) -> None:
    if conn.execute("SELECT COUNT(*) FROM sales").fetchone()[0]:
        return
    rng = random.Random(2026)
    now = now_ist()
    products = conn.execute(
        "SELECT product_id, unit_price FROM products ORDER BY product_id"
    ).fetchall()
    staff_ids = [
        conn.execute("SELECT user_id FROM users WHERE email = ?", (email,)).fetchone()[0]
        for _name, email, _role in TEAM_ACCOUNTS
    ]

    for index in range(SALES_COUNT):
        days_ago = 29 - (index * 29) // (SALES_COUNT - 1)
        if days_ago:
            moment = (now - timedelta(days=days_ago)).replace(
                hour=10 + index % 10, minute=rng.randrange(60), second=0
            )
        else:
            moment = now - timedelta(seconds=(SALES_COUNT - index) * 30)

        lines = []
        for product in rng.sample(products, rng.randint(2, 4)):
            quantity = rng.randint(1, 2 if product["unit_price"] > 300 else 5)
            line_total = round(product["unit_price"] * quantity, 2)
            lines.append(
                (product["product_id"], quantity, product["unit_price"], line_total)
            )

        subtotal = round(sum(line[3] for line in lines), 2)
        tax = round(subtotal * 0.18, 2)
        name, phone = CUSTOMERS[index % len(CUSTOMERS)]
        sale_id = conn.execute(
            "INSERT INTO sales (invoice_number, staff_id, customer_name, "
            "customer_phone, subtotal, tax_amount, total_amount, payment_method, "
            "sale_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                f"INV-2026-{1001 + index}",
                staff_ids[CASHIER_ROTATION[index % len(CASHIER_ROTATION)]],
                name,
                phone,
                subtotal,
                tax,
                round(subtotal + tax, 2),
                rng.choice(["UPI", "UPI", "Cash", "Card"]),
                timestamp(moment),
            ),
        ).lastrowid
        conn.executemany(
            "INSERT INTO sale_items (sale_id, product_id, quantity_sold, unit_price, "
            "subtotal) VALUES (?, ?, ?, ?, ?)",
            [(sale_id, *line) for line in lines],
        )


def seed_database() -> None:
    """Safe to run on every startup."""
    init_db()
    with transaction() as conn:
        seed_users(conn)
        seed_products(conn)
        seed_sales(conn)


if __name__ == "__main__":
    seed_database()
    print("StockLedger database is ready.")

"""StockLedger FastAPI application: REST APIs, live QA tests and static files."""
from __future__ import annotations
import json
import os
import sqlite3
import time
import urllib.error
import urllib.request
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .auth import (create_token, get_current_user, hash_password, require_roles,
                   verify_password)
from .database import FRONTEND_DIR, db, now_ist, timestamp, transaction
from .models import (CheckoutIn, LoginIn, LoginOut, ProductIn, RestockIn,
                     RoleUpdateIn, UserCreateIn, UserOut)
from .seed import seed_database

any_role = get_current_user
managers = require_roles("ADMIN", "OWNER")
admin_only = require_roles("ADMIN")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    seed_database()
    yield


if os.environ.get("VERCEL"):
    seed_database()  # idempotent; creates /tmp/stockledger.db on cold start

app = FastAPI(title="StockLedger API", version="2.0", lifespan=lifespan)


@app.exception_handler(sqlite3.IntegrityError)
def integrity_error(_request: Request, exc: sqlite3.IntegrityError):
    text = str(exc)
    if "products.sku" in text:
        detail = "That SKU already exists."
    elif "users.email" in text:
        detail = "That email is already registered."
    elif "FOREIGN KEY" in text:
        detail = "This record is used by past sales and cannot be deleted."
    else:
        detail = "The change breaks a database constraint."
    return JSONResponse({"detail": detail}, status_code=409)


def rows(conn, sql: str, params: tuple = ()) -> list[dict]:
    return [dict(row) for row in conn.execute(sql, params)]


def one(conn, sql: str, params: tuple = (), missing: str = "Record not found.") -> dict:
    row = conn.execute(sql, params).fetchone()
    if row is None:
        raise HTTPException(404, missing)
    return dict(row)


# ---------------------------------------------------------------- Auth
@app.post("/api/auth/login", response_model=LoginOut)
def login(body: LoginIn):
    with db() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE email = ?", (body.email.lower(),)
        ).fetchone()
    if row is None or not verify_password(body.password, row["password_hash"]):
        raise HTTPException(401, "Incorrect email or password.")
    return {"access_token": create_token(row["user_id"], row["role"]), "user": dict(row)}


@app.get("/api/auth/me", response_model=UserOut)
def me(user: dict = Depends(any_role)):
    return user


# ---------------------------------------------------------------- Products
def product_by_id(conn, product_id: int) -> dict:
    return one(conn, "SELECT * FROM products WHERE product_id = ?",
               (product_id,), "Product not found.")


def product_values(body: ProductIn) -> tuple:
    return (body.sku.upper(), body.product_name, body.category,
            round(body.unit_price, 2), body.stock_quantity,
            body.low_stock_threshold, timestamp())


@app.get("/api/products")
def list_products(_user: dict = Depends(any_role)):
    with db() as conn:
        return rows(conn, "SELECT * FROM products ORDER BY sku")


@app.post("/api/products", status_code=201)
def create_product(body: ProductIn, _user: dict = Depends(managers)):
    with transaction() as conn:
        new_id = conn.execute(
            "INSERT INTO products (sku, product_name, category, unit_price, "
            "stock_quantity, low_stock_threshold, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)", product_values(body)).lastrowid
        return product_by_id(conn, new_id)


@app.put("/api/products/{product_id}")
def update_product(product_id: int, body: ProductIn, _user: dict = Depends(managers)):
    with transaction() as conn:
        product_by_id(conn, product_id)
        conn.execute(
            "UPDATE products SET sku = ?, product_name = ?, category = ?, "
            "unit_price = ?, stock_quantity = ?, low_stock_threshold = ?, "
            "updated_at = ? WHERE product_id = ?",
            (*product_values(body), product_id))
        return product_by_id(conn, product_id)


@app.post("/api/products/{product_id}/restock")
def restock(product_id: int, body: RestockIn, _user: dict = Depends(managers)):
    with transaction() as conn:
        product_by_id(conn, product_id)
        conn.execute(
            "UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? "
            "WHERE product_id = ?", (body.quantity, timestamp(), product_id))
        return product_by_id(conn, product_id)


@app.delete("/api/products/{product_id}")
def delete_product(product_id: int, _user: dict = Depends(managers)):
    with transaction() as conn:
        product_by_id(conn, product_id)
        conn.execute("DELETE FROM products WHERE product_id = ?", (product_id,))
    return {"deleted": product_id}


# ---------------------------------------------------------------- Sales
SALE_SELECT = ("SELECT s.*, u.full_name AS cashier_name FROM sales s "
               "JOIN users u ON u.user_id = s.staff_id ")


def invoice(conn, sale_id: int) -> dict:
    sale = one(conn, SALE_SELECT + "WHERE s.sale_id = ?", (sale_id,), "Invoice not found.")
    sale["items"] = rows(
        conn,
        "SELECT i.*, p.sku, p.product_name FROM sale_items i "
        "JOIN products p ON p.product_id = i.product_id "
        "WHERE i.sale_id = ? ORDER BY i.item_id", (sale_id,))
    return sale


@app.post("/api/sales/checkout", status_code=201)
def checkout(body: CheckoutIn, user: dict = Depends(any_role)):
    wanted: dict[int, int] = {}
    for item in body.items:
        wanted[item.product_id] = wanted.get(item.product_id, 0) + item.quantity

    # Any exception inside this block rolls back every stock deduction.
    with transaction() as conn:
        lines = []
        for product_id, quantity in wanted.items():
            product = product_by_id(conn, product_id)
            if quantity > product["stock_quantity"]:
                raise HTTPException(
                    400, f"Only {product['stock_quantity']} of "
                         f"{product['product_name']} ({product['sku']}) in stock.")
            conn.execute(
                "UPDATE products SET stock_quantity = stock_quantity - ?, "
                "updated_at = ? WHERE product_id = ?",
                (quantity, timestamp(), product_id))
            lines.append((product_id, quantity, product["unit_price"],
                          round(product["unit_price"] * quantity, 2)))

        subtotal = round(sum(line[3] for line in lines), 2)
        tax = round(subtotal * 0.18, 2)
        number = conn.execute(
            "SELECT COALESCE(MAX(CAST(SUBSTR(invoice_number, 10) AS INTEGER)), 1000) + 1 "
            "FROM sales").fetchone()[0]
        sale_id = conn.execute(
            "INSERT INTO sales (invoice_number, staff_id, customer_name, "
            "customer_phone, subtotal, tax_amount, total_amount, payment_method, "
            "sale_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (f"INV-{now_ist().year}-{number}", user["user_id"], body.customer_name,
             body.customer_phone, subtotal, tax, round(subtotal + tax, 2),
             body.payment_method, timestamp())).lastrowid
        conn.executemany(
            "INSERT INTO sale_items (sale_id, product_id, quantity_sold, unit_price, "
            "subtotal) VALUES (?, ?, ?, ?, ?)",
            [(sale_id, *line) for line in lines])
        return invoice(conn, sale_id)


@app.get("/api/sales")
def list_sales(_user: dict = Depends(any_role)):
    with db() as conn:
        return rows(conn, SALE_SELECT + "ORDER BY s.sale_date DESC, s.sale_id DESC")


@app.get("/api/sales/{sale_id}")
def get_sale(sale_id: int, _user: dict = Depends(any_role)):
    with db() as conn:
        return invoice(conn, sale_id)


@app.get("/api/customers")
def list_customers(_user: dict = Depends(any_role)):
    # SQLite takes customer_name from the row holding MAX(sale_date).
    with db() as conn:
        return rows(
            conn,
            "SELECT customer_phone, customer_name, MAX(sale_date) AS last_visit, "
            "COUNT(*) AS visits, ROUND(SUM(total_amount), 2) AS total_spend "
            "FROM sales GROUP BY customer_phone ORDER BY last_visit DESC")


@app.get("/api/customers/{phone}/history")
def customer_history(phone: str, _user: dict = Depends(any_role)):
    with db() as conn:
        found = rows(conn, "SELECT sale_id FROM sales WHERE customer_phone = ? "
                           "ORDER BY sale_date DESC", (phone,))
        return [invoice(conn, row["sale_id"]) for row in found]


# ---------------------------------------------------------------- Dashboard
@app.get("/api/dashboard")
def dashboard(days: int = Query(30, ge=7, le=30), _user: dict = Depends(managers)):
    today = now_ist().date()
    since_30 = str(today - timedelta(days=29))
    with db() as conn:
        kpis = one(conn, """
            SELECT COUNT(*) AS total_products,
                   COALESCE(ROUND(SUM(unit_price * stock_quantity), 2), 0) AS valuation,
                   COALESCE(SUM(stock_quantity > 0 AND
                       stock_quantity <= low_stock_threshold), 0) AS low_stock,
                   COALESCE(SUM(stock_quantity = 0), 0) AS out_of_stock
            FROM products""")
        kpis.update(one(conn, """
            SELECT COUNT(*) AS invoice_count,
                   COALESCE(ROUND(SUM(total_amount), 2), 0) AS revenue_30d,
                   COALESCE(ROUND(AVG(total_amount), 2), 0) AS average_order
            FROM sales WHERE sale_date >= ?""", (since_30,)))
        totals = {r["day"]: r["revenue"] for r in rows(conn, """
            SELECT SUBSTR(sale_date, 1, 10) AS day,
                   ROUND(SUM(total_amount), 2) AS revenue
            FROM sales WHERE sale_date >= ? GROUP BY day""", (since_30,))}
        categories = rows(conn, """
            SELECT p.category,
                   ROUND(SUM(p.unit_price * p.stock_quantity), 2) AS stock_value,
                   SUM(p.stock_quantity) AS stock_units,
                   ROUND(COALESCE(SUM(x.revenue), 0), 2) AS revenue_30d,
                   COALESCE(SUM(x.units), 0) AS units_sold
            FROM products p LEFT JOIN (
                SELECT i.product_id, SUM(i.subtotal) AS revenue,
                       SUM(i.quantity_sold) AS units
                FROM sale_items i JOIN sales s ON s.sale_id = i.sale_id
                WHERE s.sale_date >= ? GROUP BY i.product_id
            ) x ON x.product_id = p.product_id
            GROUP BY p.category ORDER BY p.category""", (since_30,))
        queue = rows(conn, "SELECT * FROM products WHERE stock_quantity <= "
                           "low_stock_threshold ORDER BY stock_quantity, sku")
    daily = []
    for offset in range(days - 1, -1, -1):
        day = str(today - timedelta(days=offset))
        daily.append({"date": day, "revenue": totals.get(day, 0)})
    return {"kpis": kpis, "daily": daily, "categories": categories, "restock_queue": queue}


# ---------------------------------------------------------------- Users (ADMIN)
USER_COLUMNS = "user_id, full_name, email, role, created_at"


@app.get("/api/users")
def list_users(_admin: dict = Depends(admin_only)):
    with db() as conn:
        return rows(conn, f"SELECT {USER_COLUMNS} FROM users ORDER BY user_id")


@app.post("/api/users", status_code=201)
def create_user(body: UserCreateIn, _admin: dict = Depends(admin_only)):
    with transaction() as conn:
        new_id = conn.execute(
            "INSERT INTO users (full_name, email, password_hash, role, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (body.full_name, body.email.lower(), hash_password(body.password),
             body.role, timestamp())).lastrowid
        return one(conn, f"SELECT {USER_COLUMNS} FROM users WHERE user_id = ?", (new_id,))


@app.put("/api/users/{user_id}/role")
def change_role(user_id: int, body: RoleUpdateIn, admin: dict = Depends(admin_only)):
    if user_id == admin["user_id"]:
        raise HTTPException(400, "You cannot change your own role.")
    with transaction() as conn:
        query = f"SELECT {USER_COLUMNS} FROM users WHERE user_id = ?"
        one(conn, query, (user_id,), "User not found.")
        conn.execute("UPDATE users SET role = ? WHERE user_id = ?", (body.role, user_id))
        return one(conn, query, (user_id,))


@app.delete("/api/users/{user_id}")
def delete_user(user_id: int, admin: dict = Depends(admin_only)):
    if user_id == admin["user_id"]:
        raise HTTPException(400, "You cannot delete the account you are signed in with.")
    with transaction() as conn:
        one(conn, "SELECT user_id FROM users WHERE user_id = ?", (user_id,), "User not found.")
        conn.execute("DELETE FROM users WHERE user_id = ?", (user_id,))
    return {"deleted": user_id}


# ---------------------------------------------------------------- System and QA
@app.get("/api/system/schema-stats")
def schema_stats(_user: dict = Depends(any_role)):
    with db() as conn:
        return {
            "foreign_keys_on": bool(conn.execute("PRAGMA foreign_keys").fetchone()[0]),
            "tables": [{
                "name": name,
                "row_count": conn.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0],
                "columns": rows(conn, f"PRAGMA table_info({name})"),
                "foreign_keys": rows(conn, f"PRAGMA foreign_key_list({name})"),
                "ddl": one(conn, "SELECT sql FROM sqlite_master WHERE name = ?", (name,))["sql"],
            } for name in ("users", "products", "sales", "sale_items")],
        }


def call_api(base: str, method: str, path: str, token: str, payload=None) -> int:
    """Send a real HTTP request to this server and return the status code."""
    request = urllib.request.Request(
        base + path, method=method,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    # An empty ProxyHandler keeps system proxies away from localhost calls.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=10) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


@app.post("/api/system/run-qa-tests")
def run_qa_tests(request: Request, _user: dict = Depends(any_role)):
    if os.environ.get("VERCEL"):
        proto = request.headers.get("x-forwarded-proto", "https")
        base = f"{proto}://{request.headers.get('x-forwarded-host') or request.headers['host']}"
    else:
        host, port = request.scope["server"]
        base = f"http://{host}:{port}"
    with db() as conn:
        staff = one(conn, "SELECT * FROM users WHERE role = 'STAFF' LIMIT 1",
                    missing="QA tests need at least one STAFF account.")
        manager = one(conn, "SELECT * FROM users WHERE role IN ('ADMIN','OWNER') LIMIT 1")
        empty = conn.execute(
            "SELECT * FROM products WHERE stock_quantity = 0 "
            "ORDER BY sku = 'SKU-117' DESC LIMIT 1").fetchone()
        stocked = rows(conn, "SELECT * FROM products WHERE stock_quantity BETWEEN 1 "
                             "AND 9000 ORDER BY sku LIMIT 2")
    staff_token = create_token(staff["user_id"], staff["role"])
    manager_token = create_token(manager["user_id"], manager["role"])

    def sale(items):
        return {"customer_name": "QA Probe", "customer_phone": "9000000000",
                "payment_method": "Cash", "items": items}

    def snapshot():
        with db() as conn:
            return rows(conn, "SELECT product_id, stock_quantity FROM products "
                              "ORDER BY product_id"), \
                   conn.execute("SELECT COUNT(*) FROM sales").fetchone()[0]

    results = []

    def run(name, expected, check):
        started = time.perf_counter()
        code, unchanged, note = check()
        outcome = "SKIPPED" if code is None else (
            "PASS" if code == expected and unchanged else "FAIL")
        results.append({
            "name": name, "status": outcome, "expected": expected, "actual": code,
            "detail": note,
            "duration_ms": round((time.perf_counter() - started) * 1000, 1)})

    def zero_stock():
        if empty is None:
            return None, True, "No product is at zero stock, so nothing was sent."
        before = snapshot()
        code = call_api(base, "POST", "/api/sales/checkout", staff_token,
                        sale([{"product_id": empty["product_id"], "quantity": 1}]))
        return code, snapshot() == before, f"Checkout of {empty['sku']} with 0 stock."

    def over_stock():
        if len(stocked) < 2:
            return None, True, "Needs two products in stock."
        first, second = stocked
        before = snapshot()
        code = call_api(base, "POST", "/api/sales/checkout", staff_token, sale([
            {"product_id": first["product_id"], "quantity": 1},
            {"product_id": second["product_id"],
             "quantity": second["stock_quantity"] + 5}]))
        return code, snapshot() == before, (
            f"Valid {first['sku']} line, then {second['sku']} at stock + 5. "
            "Stock and sales count must stay unchanged.")

    def staff_delete():
        # A non-existent ID means a broken guard cannot delete real data.
        code = call_api(base, "DELETE", "/api/products/999999", staff_token)
        return code, True, "STAFF token on DELETE /api/products/{id}."

    def negative_input():
        before = snapshot()
        code = call_api(base, "POST", "/api/products", manager_token, {
            "sku": "QA-NEG", "product_name": "Invalid probe", "category": "Stationery",
            "unit_price": -10, "stock_quantity": -5, "low_stock_threshold": 1})
        return code, snapshot() == before, "Negative price and stock payload."

    run("Zero-Stock Checkout Rejection", 400, zero_stock)
    run("Over-Stock Boundary and ACID Rollback", 400, over_stock)
    run("JWT RBAC Enforcement", 403, staff_delete)
    run("Pydantic Input Validation", 422, negative_input)
    return {"results": results, "total": len(results),
            "passed": sum(r["status"] == "PASS" for r in results)}


@app.get("/", include_in_schema=False)
def root():
    return FileResponse(FRONTEND_DIR / "login.html")


# Mounted last so that /api routes take priority.
FRONTEND_DIR.mkdir(exist_ok=True)
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")

"""Pydantic request/response schemas with strict input validation."""
from __future__ import annotations
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["ADMIN", "OWNER", "STAFF"]
Category = Literal[
    "Stationery",
    "Office Supplies",
    "Computer Accessories",
    "Packaging",
    "Daily Essentials",
]
PaymentMethod = Literal["UPI", "Cash", "Card"]
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class StrictInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class LoginIn(StrictInput):
    email: str = Field(pattern=EMAIL_PATTERN, max_length=120)
    password: str = Field(min_length=6, max_length=128)


class ProductIn(StrictInput):
    sku: str = Field(pattern=r"^[A-Za-z0-9-]{3,20}$")
    product_name: str = Field(min_length=2, max_length=120)
    category: Category
    unit_price: float = Field(gt=0, le=1_000_000, allow_inf_nan=False)
    stock_quantity: int = Field(ge=0, le=100_000, strict=True)
    low_stock_threshold: int = Field(ge=0, le=100_000, strict=True)


class RestockIn(StrictInput):
    quantity: int = Field(gt=0, le=10_000, strict=True)


class CartItemIn(StrictInput):
    product_id: int = Field(gt=0, strict=True)
    quantity: int = Field(gt=0, le=10_000, strict=True)


class CheckoutIn(StrictInput):
    customer_name: str = Field(min_length=2, max_length=80)
    customer_phone: str = Field(pattern=r"^[6-9][0-9]{9}$")
    payment_method: PaymentMethod
    items: list[CartItemIn] = Field(min_length=1, max_length=50)


class UserCreateIn(StrictInput):
    full_name: str = Field(min_length=2, max_length=80)
    email: str = Field(pattern=EMAIL_PATTERN, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: Role


class RoleUpdateIn(StrictInput):
    role: Role


class UserOut(BaseModel):
    user_id: int
    full_name: str
    email: str
    role: Role


class LoginOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut

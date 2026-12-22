"""Shared Pydantic schemas: enums, error shapes, and domain exception."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

Diet = Literal["veg", "jain", "eggetarian", "nonveg"]
VegType = Literal["veg", "egg", "nonveg"]
OrderState = Literal["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]
SortBy = Literal["relevance", "eta", "rating", "price"]


class ApiError(Exception):
    """Domain/HTTP error carrying the contract error shape."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        details: dict | None = None,
    ) -> None:
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        super().__init__(message)

    def body(self) -> dict:
        return {"error": {"code": self.code, "message": self.message, "details": self.details}}


class UserContext(BaseModel):
    city: str
    diet: Diet
    allergens: list[str]
    lat: float
    lng: float

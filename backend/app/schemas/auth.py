"""Auth, profile, and eval-token request/response schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.schemas.common import Diet
from app.services.guardrails import normalize_allergens
from app.config import CITY_CENTERS

CITY_ALIASES = {"bangalore": "Bengaluru", "bengaluru": "Bengaluru", "bombay": "Mumbai", "mumbai": "Mumbai", "delhi": "Delhi", "new delhi": "Delhi", "hyderabad": "Hyderabad", "chennai": "Chennai", "madras": "Chennai", "pune": "Pune"}


def validate_city(value: str) -> str:
    normalized = CITY_ALIASES.get(value.strip().lower(), value.strip())
    if normalized not in CITY_CENTERS:
        raise ValueError(f"city must be one of {sorted(CITY_CENTERS)}")
    return normalized


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    phone: str | None
    address: str
    city: str
    lat: float
    lng: float
    diet: Diet
    allergens: list[str]
    budget: float
    is_eval: bool
    created_at: datetime


class UserEnvelope(BaseModel):
    user: UserOut


class AuthOut(UserEnvelope):
    token: str
    token_type: str = "bearer"


class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    name: str = Field(min_length=1)
    phone: str | None = None
    address: str = Field(min_length=1)
    city: str
    diet: Diet
    allergens: list[str] = Field(default_factory=list)
    budget: float = Field(default=500, ge=0)
    lat: float | None = None
    lng: float | None = None

    @field_validator("city")
    @classmethod
    def _city(cls, value: str) -> str:
        return validate_city(value)

    @field_validator("allergens")
    @classmethod
    def _allergens(cls, values: list[str]) -> list[str]:
        return normalize_allergens(values)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class ProfilePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1)
    phone: str | None = None
    address: str | None = Field(default=None, min_length=1)
    city: str | None = None
    lat: float | None = None
    lng: float | None = None
    diet: Diet | None = None
    allergens: list[str] | None = None
    budget: float | None = Field(default=None, ge=0)

    @field_validator("city")
    @classmethod
    def _city(cls, value: str | None) -> str | None:
        return validate_city(value) if value is not None else None

    @field_validator("allergens")
    @classmethod
    def _allergens(cls, values: list[str] | None) -> list[str] | None:
        return normalize_allergens(values) if values is not None else None


class EvalTokenIn(BaseModel):
    diet: Diet
    allergens: list[str] = Field(default_factory=list)
    city: str = "Bengaluru"
    budget: float = Field(default=500, ge=0)

    @field_validator("city")
    @classmethod
    def _city(cls, value: str) -> str:
        return validate_city(value)

    @field_validator("allergens")
    @classmethod
    def _allergens(cls, values: list[str]) -> list[str]:
        return normalize_allergens(values)


class EvalTokenOut(BaseModel):
    token: str
    token_type: str = "bearer"
    user_id: str
    profile: dict

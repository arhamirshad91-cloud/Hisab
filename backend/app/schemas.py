import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class RegisterRequest(BaseModel):
    display_name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    workspace_name: str = Field(default="Sunday market", min_length=1, max_length=100)

    @field_validator("display_name", "workspace_name")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("This field cannot be blank.")
        return stripped


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    id: uuid.UUID
    email: EmailStr
    display_name: str
    workspace_id: uuid.UUID
    workspace_name: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserResponse


class OrderInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    item: str = Field(min_length=1, max_length=120)
    amount: int = Field(ge=0, le=2_000_000_000)
    paid: bool = False

    @field_validator("name", "item")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned


class OrderBatch(BaseModel):
    orders: list[OrderInput] = Field(min_length=1, max_length=500)


class OrderPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    item: str | None = Field(default=None, min_length=1, max_length=120)
    amount: int | None = Field(default=None, ge=0, le=2_000_000_000)
    paid: bool | None = None

    @field_validator("name", "item")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned


class OrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    item: str
    amount: int
    paid: bool
    added: str


class OrdersPageResponse(BaseModel):
    items: list[OrderResponse]
    total: int


class SummaryResponse(BaseModel):
    order_count: int
    paid_count: int
    unpaid_count: int
    collected: int
    outstanding: int


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[ChatMessage] = Field(default_factory=list, max_length=12)

    @field_validator("message")
    @classmethod
    def strip_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message cannot be blank.")
        return cleaned


class ChatResponse(BaseModel):
    answer: str
    agent: str


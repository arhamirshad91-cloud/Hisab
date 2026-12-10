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


class WhatsAppConnectionResponse(BaseModel):
    connected: bool = False
    status: Literal["disconnected", "pending", "connected", "failed"] = "disconnected"
    qr_code: str | None = None
    phone_number: str | None = None
    last_synced_at: datetime | None = None
    history_sync_status: Literal["not_started", "syncing", "complete", "paused"] = "not_started"
    history_sync_progress: int | None = Field(default=None, ge=0, le=100)
    history_message_count: int = Field(default=0, ge=0)


class WhatsAppConnectResponse(WhatsAppConnectionResponse):
    connected: bool = True
    status: Literal["pending", "connected"] = "pending"


class WhatsAppMakeMessage(BaseModel):
    message_id: str = Field(min_length=1, max_length=255)
    chat_id: str | None = Field(default=None, max_length=128)
    chat_name: str | None = Field(default=None, max_length=120)
    sender_id: str | None = Field(default=None, max_length=128)
    sender_name: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=16_384)
    received_at: datetime

    @field_validator("message_id", "sender_name", "body")
    @classmethod
    def strip_make_message_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned

    @field_validator("received_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("A timezone-aware ISO timestamp is required.")
        return value


class WhatsAppMakeWebhook(BaseModel):
    messages: list[WhatsAppMakeMessage] = Field(min_length=1, max_length=100)

    @field_validator("messages")
    @classmethod
    def unique_message_ids(cls, value: list[WhatsAppMakeMessage]) -> list[WhatsAppMakeMessage]:
        ids = [message.message_id for message in value]
        if len(ids) != len(set(ids)):
            raise ValueError("Each WhatsApp message can only be sent once per batch.")
        return value


class WhatsAppQrWebhook(BaseModel):
    workspace_id: uuid.UUID
    status: Literal["pending", "connected", "failed"] | None = None
    phone_number: str | None = Field(default=None, max_length=32)
    messages: list[WhatsAppMakeMessage] = Field(default_factory=list, max_length=100)


class WhatsAppMessageResponse(BaseModel):
    id: uuid.UUID
    chat_name: str | None = None
    sender_name: str
    body: str
    received_at: datetime


class WhatsAppInboxResponse(BaseModel):
    items: list[WhatsAppMessageResponse]
    pending_count: int


class WhatsAppOrderImport(BaseModel):
    message_id: uuid.UUID
    name: str = Field(min_length=1, max_length=80)
    item: str = Field(min_length=1, max_length=120)
    amount: int = Field(ge=0, le=2_000_000_000)
    paid: bool = False

    @field_validator("name", "item")
    @classmethod
    def strip_import_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned


class WhatsAppImportRequest(BaseModel):
    messages: list[WhatsAppOrderImport] = Field(min_length=1, max_length=500)

    @field_validator("messages")
    @classmethod
    def unique_message_ids(cls, value: list[WhatsAppOrderImport]) -> list[WhatsAppOrderImport]:
        ids = [message.message_id for message in value]
        if len(ids) != len(set(ids)):
            raise ValueError("Each WhatsApp message can only be imported once per batch.")
        return value


class WhatsAppImportResponse(BaseModel):
    imported_count: int


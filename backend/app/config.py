from functools import lru_cache

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql+asyncpg://hisab:hisab@localhost:5432/hisab"
    jwt_secret: str = "development-only-change-this-secret-before-deploying"
    environment: str = "development"
    access_token_minutes: int = Field(default=30, ge=5, le=1440)
    cors_origins: str = "http://localhost:5173"
    ai_base_url: str = "https://api.groq.com/openai/v1"
    ai_api_key: str = ""
    ai_model: str = ""
    ai_timeout_seconds: float = Field(default=30, gt=0, le=120)
    whatsapp_service_url: str = "http://whatsapp:3000"
    whatsapp_service_token: str = "development-only-whatsapp-service-token"

    @field_validator("database_url")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        if value.startswith("postgres://"):
            return value.replace("postgres://", "postgresql+asyncpg://", 1)
        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+asyncpg://", 1)
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @model_validator(mode="after")
    def validate_production_settings(self):
        if self.environment.lower() == "production":
            if len(self.jwt_secret) < 32 or self.jwt_secret.startswith("replace-with-"):
                raise ValueError("Production requires a unique JWT_SECRET of at least 32 characters.")
            if "replace-with-" in self.database_url:
                raise ValueError("Production DATABASE_URL must not contain an example credential.")
            if "*" in self.cors_origin_list:
                raise ValueError("Production CORS_ORIGINS must list exact trusted origins.")
            if (
                len(self.whatsapp_service_token) < 32
                or self.whatsapp_service_token.startswith("replace-with-")
            ):
                raise ValueError(
                    "Production requires a unique WHATSAPP_SERVICE_TOKEN of at least 32 characters."
                )
            if not self.ai_base_url.startswith("https://"):
                raise ValueError("Production AI_BASE_URL must use HTTPS.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


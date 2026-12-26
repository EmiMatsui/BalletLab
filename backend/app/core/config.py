"""Environment-based settings, validated once at startup."""

from pathlib import Path
from typing import Literal, Self

from pydantic import (
    Field,
    HttpUrl,
    PostgresDsn,
    SecretStr,
    ValidationInfo,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, SettingsConfigDict

DeploymentProfile = Literal["full_local", "public_demo"]


class Settings(BaseSettings):
    """All variables are prefixed with BALLET_, e.g. BALLET_DATABASE_URL."""

    # A wrong setting stops the server with an error, which must not contain the secrets.
    model_config = SettingsConfigDict(env_prefix="BALLET_", hide_input_in_errors=True)

    database_url: PostgresDsn
    profile: DeploymentProfile = "full_local"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    db_connect_timeout_s: int = Field(default=3, ge=1, le=30)

    # Where kept videos live. Without it, this server refuses to keep any.
    asset_dir: Path | None = None
    max_video_bytes: int = Field(default=200_000_000, gt=0)
    max_video_seconds: int = Field(default=60, gt=0, le=600)
    user_quota_bytes: int = Field(default=2_000_000_000, gt=0)

    # Public keys that verify sign-in tokens: a provider's URL, or a local
    # file for development. With neither, private endpoints refuse everyone.
    auth_issuer: str | None = None
    auth_audience: str = "authenticated"
    auth_jwks_url: HttpUrl | None = None
    auth_jwks_file: Path | None = None

    # Optional. With a key from Google AI Studio, dancers can choose to have their
    # results explained by Gemini. SecretStr keeps the key out of logs and errors.
    gemini_api_key: SecretStr | None = None
    gemini_model: str = Field(default="gemini-3.8-flash", pattern=r"^gemini-[a-z0-9.-]{1,60}$")

    @field_validator("gemini_api_key", "gemini_model", mode="before")
    @classmethod
    def empty_is_unset(cls, value: object, info: ValidationInfo) -> object:
        """Docker Compose passes a missing variable on as an empty one."""
        if value != "":
            return value
        return None if info.field_name == "gemini_api_key" else "gemini-3.8-flash"

    @model_validator(mode="after")
    def check_auth(self) -> Self:
        if self.auth_jwks_url and self.auth_jwks_file:
            raise ValueError("set auth_jwks_url or auth_jwks_file, not both")
        if (self.auth_jwks_url or self.auth_jwks_file) and not self.auth_issuer:
            raise ValueError("auth_issuer is required when token keys are configured")
        if self.profile == "public_demo":
            if self.gemini_api_key:
                # Google's free tier is not meant for apps used by the public.
                raise ValueError("gemini_api_key is for local use only")
            if self.auth_jwks_file:
                raise ValueError("auth_jwks_file is for local development only")
            if self.auth_jwks_url and self.auth_jwks_url.scheme != "https":
                raise ValueError("auth_jwks_url must use https")
        return self

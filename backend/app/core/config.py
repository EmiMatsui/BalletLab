"""Environment-based settings, validated once at startup."""

from typing import Literal

from pydantic import Field, PostgresDsn
from pydantic_settings import BaseSettings, SettingsConfigDict

DeploymentProfile = Literal["full_local", "public_demo"]


class Settings(BaseSettings):
    """All variables are prefixed with BALLET_, e.g. BALLET_DATABASE_URL."""

    model_config = SettingsConfigDict(env_prefix="BALLET_")

    database_url: PostgresDsn
    profile: DeploymentProfile = "full_local"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    db_connect_timeout_s: int = Field(default=3, ge=1, le=30)

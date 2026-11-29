"""Конфигурация приложения (Pydantic Settings из env / Docker secrets).

Любая переменная K43_<NAME> может быть передана файлом: K43_<NAME>_FILE=/run/secrets/<name>.
"""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_PREFIX = "K43_"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix=ENV_PREFIX, env_file=".env", env_file_encoding="utf-8", extra="ignore")

    env: Literal["dev", "test", "prod"] = "dev"
    debug: bool = False
    public_base_url: str = "http://localhost:8080"
    service_name: str = "kolesa-api"

    # ── БД ──
    database_url: str = "postgresql+asyncpg://kolesa:kolesa@db:5432/kolesa"
    db_pool_size: int = 8
    db_max_overflow: int = 2
    db_statement_timeout_ms: int = 15_000

    # ── Valkey (кэш, rate limit, брокер Taskiq) ──
    valkey_url: str = "redis://cache:6379/0"
    valkey_socket_timeout_s: float = 0.25  # короткий тайм-аут: Valkey не должен тормозить API (деградация)

    # ── Токены и сессии ──
    jwt_secret: SecretStr = SecretStr("change-me-change-me-change-me-change-me-0123456789")
    jwt_kid: str = "k1"
    jwt_previous_keys: dict[str, SecretStr] = Field(default_factory=dict)  # kid -> ключ (ротация)
    access_ttl_minutes: int = 15
    refresh_ttl_days: int = 30
    email_verify_ttl_hours: int = 24
    password_reset_ttl_hours: int = 1
    vk_link_code_ttl_minutes: int = 10
    cookie_secure: bool = True
    cookie_domain: str | None = None
    allowed_origins: list[str] = Field(default_factory=list)  # пусто -> только public_base_url

    # ── Argon2id (OWASP) ──
    argon2_time_cost: int = 3
    argon2_memory_kib: int = 19_456
    argon2_parallelism: int = 1

    # ── Файлы ──
    storage_dir: Path = Path("/var/lib/kolesa/files")
    files_url_prefix: str = "/files"
    max_gpx_bytes: int = 10 * 1024 * 1024
    max_image_bytes: int = 5 * 1024 * 1024
    max_csv_bytes: int = 5 * 1024 * 1024

    # ── Rate limits (запросов в минуту) ──
    rl_general_per_min: int = 120
    rl_auth_per_min: int = 10
    rl_routing_per_min: int = 60
    rl_vk_callback_per_min: int = 600

    # ── SMTP ──
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: SecretStr = SecretStr("")
    smtp_from: str = "43Колеса <noreply@43kolesa.ru>"
    smtp_starttls: bool = True
    smtp_timeout_s: float = 5.0

    # ── VK ──
    vk_group_id: int | None = None
    vk_callback_secret: SecretStr = SecretStr("")
    vk_confirmation_code: str = ""
    vk_access_token: SecretStr = SecretStr("")
    vk_api_version: str = "5.199"
    vk_api_timeout_s: float = 5.0
    vk_id_client_id: str = ""
    vk_id_redirect_uri: str = ""
    vk_messages_per_second: int = 10

    # ── Open-Meteo ──
    open_meteo_url: str = "https://api.open-meteo.com/v1/forecast"
    open_meteo_timeout_s: float = 2.0

    # ── Valhalla ──
    valhalla_url: str = "http://valhalla:8002"
    valhalla_route_timeout_s: float = 5.0
    valhalla_match_timeout_s: float = 30.0
    routing_bounds: str = "44.0,54.5,56.0,62.5"  # w,s,e,n — обслуживаемая область
    routing_cache_ttl_s: int = 7 * 24 * 3600

    # ── Прочее ──
    default_timezone: str = "Europe/Kirov"
    results_preview_ttl_s: int = 30 * 60
    metrics_enabled: bool = True

    @field_validator("vk_group_id", mode="before")
    @classmethod
    def _empty_int_is_none(cls, v: object) -> object:
        """`K43_VK_GROUP_ID=` в .env — это «не задано», а не ошибка типов.

        docker compose подхватывает из .env пустую строку, и pydantic не может
        превратить её в int | None → падал и api, и worker, и scheduler.
        """
        if isinstance(v, str) and not v.strip():
            return None
        return v

    @model_validator(mode="after")
    def _check_prod(self) -> Settings:
        if self.env == "prod":
            if len(self.jwt_secret.get_secret_value()) < 32:
                raise ValueError("K43_JWT_SECRET: в prod нужен ключ >= 256 бит")
            if "change-me" in self.jwt_secret.get_secret_value():
                raise ValueError("K43_JWT_SECRET: замените значение по умолчанию")
            if not self.cookie_secure:
                raise ValueError("K43_COOKIE_SECURE должен быть true в prod")
        return self

    # ── производные ──
    @property
    def origins(self) -> list[str]:
        return self.allowed_origins or [self.public_base_url.rstrip("/")]

    @property
    def jwt_keys(self) -> dict[str, str]:
        keys = {kid: v.get_secret_value() for kid, v in self.jwt_previous_keys.items()}
        keys[self.jwt_kid] = self.jwt_secret.get_secret_value()
        return keys

    @property
    def routing_bbox(self) -> tuple[float, float, float, float]:
        w, s, e, n = (float(x) for x in self.routing_bounds.split(","))
        return w, s, e, n

    @property
    def is_prod(self) -> bool:
        return self.env == "prod"


def _load_file_secrets() -> None:
    """K43_X_FILE=/path -> K43_X=<содержимое файла> (если K43_X не задан)."""
    for key, path in list(os.environ.items()):
        if key.startswith(ENV_PREFIX) and key.endswith("_FILE"):
            target = key[: -len("_FILE")]
            if target not in os.environ and Path(path).is_file():
                os.environ[target] = Path(path).read_text(encoding="utf-8").strip()


@lru_cache
def get_settings() -> Settings:
    _load_file_secrets()
    return Settings()

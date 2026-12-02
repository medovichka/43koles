from __future__ import annotations

from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from app.modules.users.schemas import Gender, Name, OptName, Role, UserOut

Password = Annotated[str, Field(min_length=1, max_length=128)]  # сложность проверяет validate_password_strength
Token = Annotated[str, StringConstraints(strip_whitespace=True, min_length=16, max_length=256)]


class RegisterIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: Password
    last_name: Name
    first_name: Name
    middle_name: OptName | None = None
    city: OptName | None = None
    birth_year: int | None = Field(default=None, ge=1900, le=2100)
    gender: Gender | None = None
    pd_consent: bool = Field(description="Согласие на обработку персональных данных (152-ФЗ) — обязательно true")


class LoginIn(BaseModel):
    email: EmailStr
    password: Password


class SessionOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class SavedAccountOut(BaseModel):
    """Аккаунт, сохранённый в этом браузере для быстрого переключения (токены — только в HttpOnly-cookie)."""
    id: UUID
    email: EmailStr
    last_name: str
    first_name: str
    role: Role
    avatar_url: str | None = None
    active: bool = False


class SwitchAccountIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: UUID


class TokenIn(BaseModel):
    token: Token


class EmailIn(BaseModel):
    email: EmailStr


class PasswordResetIn(BaseModel):
    token: Token
    new_password: Password


class PasswordChangeIn(BaseModel):
    current_password: Password
    new_password: Password


class LogoutIn(BaseModel):
    all_devices: bool = False


class VkExchangeIn(BaseModel):
    code: str = Field(min_length=4, max_length=2048)
    code_verifier: str = Field(min_length=43, max_length=128)
    device_id: str = Field(min_length=1, max_length=256)
    state: str | None = Field(default=None, max_length=256)
    pd_consent: bool = False   # требуется только при первой регистрации через VK ID

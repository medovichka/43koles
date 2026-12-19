"""Аутентификация: регистрация, вход, ротация refresh-токенов с детекцией кражи, сброс/смена пароля."""
from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.cache import Cache
from app.core.config import Settings
from app.core.errors import AppError, validation_error
from app.core.rate_limit import LoginThrottle
from app.core.security import (
    burn_password_time, create_access_token, decode_access_token, hash_password, new_csrf_token,
    new_opaque_token, password_needs_rehash, sha256_hex, validate_password_strength, verify_password,
)
from app.core.text import utcnow
from app.integrations.email import SmtpMailer
from app.modules.auth.mail import password_reset_message, verify_email_message
from app.modules.auth.models import OneTimeToken, RefreshToken
from app.modules.auth.repository import AuthRepository
from app.modules.auth.schemas import RegisterIn, SavedAccountOut, SessionOut, VkExchangeIn
from app.modules.users.models import User
from app.modules.users.schemas import UserOut
from app.modules.users.service import UsersService, get_auth_state, invalidate_auth_state

log = logging.getLogger(__name__)
RESEND_COOLDOWN_S = 120


@dataclass(frozen=True)
class ClientInfo:
    ip: str | None
    user_agent: str | None


@dataclass(frozen=True)
class IssuedSession:
    access_token: str
    expires_in: int
    refresh_token: str
    csrf_token: str
    user: UserOut


@dataclass(frozen=True)
class PendingMail:
    to: str
    subject: str
    text: str


async def send_pending_mail(mailer: SmtpMailer, mail: PendingMail | None) -> None:
    """Прямая отправка (минуя outbox) с коротким тайм-аутом; ошибки не должны ломать запрос."""
    if mail is None:
        return
    try:
        await mailer.send_mail(mail.to, mail.subject, mail.text)
    except Exception as exc:  # noqa: BLE001
        log.warning("auth_mail_failed", extra={"error": type(exc).__name__, "to_domain": mail.to.split("@")[-1]})


class AuthService:
    def __init__(self, session: AsyncSession, cache: Cache, settings: Settings, users: UsersService) -> None:
        self.session, self.cache, self.settings, self.users = session, cache, settings, users
        self.repo = AuthRepository(session)
        self.user_repo = users.repo
        self.throttle = LoginThrottle(cache)

    # ───────────────────────── сессии ─────────────────────────
    async def _issue_session(self, user: User, client: ClientInfo, *, family_id: uuid.UUID | None = None,
                             replacing: RefreshToken | None = None) -> IssuedSession:
        s = self.settings
        now = utcnow()
        raw = new_opaque_token()
        tok = RefreshToken(
            user_id=user.id, family_id=family_id or uuid.uuid4(), token_hash=sha256_hex(raw),
            expires_at=now + timedelta(days=s.refresh_ttl_days), ip=client.ip,
            user_agent=(client.user_agent or "")[:300] or None)
        await self.repo.add_refresh(tok)
        if replacing is not None:
            replacing.revoked_at, replacing.replaced_by = now, tok.id
        access, _ = create_access_token(
            user_id=str(user.id), role=user.role, ver=user.token_version, key=s.jwt_secret.get_secret_value(),
            kid=s.jwt_kid, ttl_seconds=s.access_ttl_minutes * 60)
        return IssuedSession(access, s.access_ttl_minutes * 60, raw, new_csrf_token(), await self.users.to_out(user))

    async def extend_access(self, token: str, raw_refresh: str | None) -> SessionOut:
        """Продление access-токена без ротации refresh: перезагрузка страницы (F5) не тратит refresh-токен.

        Мобильный браузер может отправить два параллельных /auth/refresh с одной cookie — ротация с
        детекцией кражи считает это повторным использованием и отзывает всю семью сессий. Поэтому
        восстановление при загрузке идёт сюда: подпись проверяется, срок не важен (клиент мог проспать),
        а актуальность версии, блокировка и удаление — по auth_state, как у обычного access-токена.

        Продлевается только токен живой сессии: refresh-cookie этого же пользователя должна принадлежать
        неотозванной семье. Иначе утёкший (пусть и давно истёкший) access-токен продлевался бы бессрочно —
        даже после выхода с устройства и истечения refresh-сессии.
        """
        claims = decode_access_token(token, self.settings.jwt_keys, verify_exp=False)
        user_id = uuid.UUID(claims.sub)
        owner = await self.repo.live_session_owner(sha256_hex(raw_refresh), utcnow()) if raw_refresh else None
        if owner is None or owner != user_id:
            raise AppError("token_revoked", "Сессия завершена — войдите заново")
        state = await get_auth_state(self.session, self.cache, user_id)
        if state is None or state["deleted"]:
            raise AppError("token_revoked", "Учётная запись не найдена")
        if int(state["ver"]) != claims.ver:
            raise AppError("token_revoked", "Токен аннулирован (смена пароля, роли или блокировка)")
        if state["blocked"]:
            raise AppError("user_blocked", "Учётная запись заблокирована")
        s = self.settings
        access, _ = create_access_token(
            user_id=str(user_id), role=str(state["role"]), ver=int(state["ver"]), key=s.jwt_secret.get_secret_value(),
            kid=s.jwt_kid, ttl_seconds=s.access_ttl_minutes * 60)
        user = await self.user_repo.get(user_id)
        if user is None:
            raise AppError("token_revoked", "Учётная запись не найдена")
        return SessionOut(
            access_token=access, expires_in=s.access_ttl_minutes * 60, user=await self.users.to_out(user))

    async def _make_one_time(self, user_id: uuid.UUID, purpose: str, ttl: timedelta) -> str:
        raw = new_opaque_token()
        await self.repo.invalidate_one_time(user_id, purpose, utcnow())
        await self.repo.add_one_time(OneTimeToken(
            user_id=user_id, purpose=purpose, token_hash=sha256_hex(raw), expires_at=utcnow() + ttl))
        return raw

    # ───────────────────────── регистрация / вход ─────────────────────────
    async def register(self, data: RegisterIn, client: ClientInfo) -> tuple[IssuedSession, PendingMail]:
        if not data.pd_consent:
            raise validation_error("pd_consent", "Необходимо согласие на обработку персональных данных", "consent_required")
        email = str(data.email).strip().lower()
        validate_password_strength(data.password, email=email, names=(data.last_name, data.first_name))
        if await self.user_repo.get_by_email(email):
            raise AppError("email_already_exists", "Пользователь с таким e-mail уже зарегистрирован")
        user = User(
            email=email, password_hash=await hash_password(data.password), last_name=data.last_name,
            first_name=data.first_name, middle_name=data.middle_name or None, city=data.city or None,
            birth_year=data.birth_year, gender=data.gender, role="athlete", profile_public=True,
            pd_consent_at=utcnow(), token_version=0)
        try:
            await self.user_repo.add(user)
        except IntegrityError as exc:  # гонка параллельных регистраций
            await self.session.rollback()
            raise AppError("email_already_exists", "Пользователь с таким e-mail уже зарегистрирован") from exc
        token = await self._make_one_time(user.id, "email_verify", timedelta(hours=self.settings.email_verify_ttl_hours))
        session = await self._issue_session(user, client)
        await self.session.commit()
        subject, text = verify_email_message(self.settings.public_base_url, token, user.first_name)
        return session, PendingMail(email, subject, text)

    async def login(self, email: str, password: str, client: ClientInfo) -> IssuedSession:
        email = email.strip().lower()
        ip = client.ip or "unknown"
        await self.throttle.check(ip, email)
        user = await self.user_repo.get_by_email(email)
        if user is None or user.deleted_at is not None:
            await burn_password_time(password)
            await self.throttle.fail(ip, email)
            raise AppError("invalid_credentials", "Неверный e-mail или пароль")
        if not await verify_password(user.password_hash, password):
            await self.throttle.fail(ip, email)
            raise AppError("invalid_credentials", "Неверный e-mail или пароль")
        if user.blocked_at is not None:
            raise AppError("user_blocked", "Учётная запись заблокирована. Обратитесь к администратору")
        await self.throttle.success(ip, email)
        if password_needs_rehash(user.password_hash):
            user.password_hash = await hash_password(password)
        session = await self._issue_session(user, client)
        await self.session.commit()
        return session

    async def refresh(self, raw_refresh: str | None, client: ClientInfo) -> IssuedSession:
        """Ротация: старый токен отзывается, выдаётся новый в той же family. Повтор отозванного = кража -> отзыв семьи."""
        if not raw_refresh:
            raise AppError("unauthorized", "Отсутствует refresh-токен")
        tok = await self.repo.get_refresh_for_update(sha256_hex(raw_refresh))
        if tok is None:
            raise AppError("token_revoked", "Refresh-токен не найден или отозван")
        now = utcnow()
        if tok.revoked_at is not None:
            await self.repo.revoke_family(tok.family_id, now)
            await write_audit(self.session, actor_id=tok.user_id, action="auth.refresh_reuse_detected", entity_type="user",
                              entity_id=tok.user_id, data={"family_id": str(tok.family_id)}, ip=client.ip)
            await self.session.commit()  # фиксируем отзыв семьи ДО выброса исключения
            raise AppError("refresh_reuse_detected", "Сессия завершена: обнаружено повторное использование токена")
        if tok.expires_at <= now:
            raise AppError("token_expired", "Сессия истекла, войдите заново")
        user = await self.user_repo.get(tok.user_id)
        if user is None or user.deleted_at is not None:
            await self.repo.revoke_family(tok.family_id, now)
            await self.session.commit()
            raise AppError("token_revoked", "Учётная запись не найдена")
        if user.blocked_at is not None:
            await self.repo.revoke_family(tok.family_id, now)
            await self.session.commit()
            raise AppError("user_blocked", "Учётная запись заблокирована")
        session = await self._issue_session(user, client, family_id=tok.family_id, replacing=tok)
        await self.session.commit()
        return session

    async def list_saved_accounts(self, bag: dict[str, str], active_refresh: str | None) -> list[SavedAccountOut]:
        """Аккаунты из cookie kolesa_sessions, у которых refresh-токен ещё живой.

        Клиент не знает, чьи токены лежат в cookie (она HttpOnly), поэтому список собирается на сервере:
        недействительные записи (отозваны, истекли, пользователь заблокирован/удалён) молча отбрасываются.
        """
        known: dict[str, str] = {}
        for uid, token in bag.items():
            try:
                known[str(uuid.UUID(uid))] = token
            except ValueError:
                continue   # мусор в cookie — пропускаем
        if not known:
            return []
        active_hash = sha256_hex(active_refresh) if active_refresh else None
        hashes = {uid: sha256_hex(tok) for uid, tok in known.items()}
        live = await self.repo.live_tokens(set(hashes.values()))   # {sha256(token): uid}
        active_uid = live.get(active_hash) if active_hash else None
        out: list[SavedAccountOut] = []
        users = await self.user_repo.get_many([uuid.UUID(u) for u in hashes])
        for uid, token_hash in hashes.items():
            user = users.get(uuid.UUID(uid))
            if user is None or user.deleted_at is not None or user.blocked_at is not None or token_hash not in live:
                continue
            out.append(SavedAccountOut(
                id=user.id, email=user.email, last_name=user.last_name, first_name=user.first_name,
                role=user.role, avatar_url=await self.users.files.url_by_id(user.avatar_file_id),  # type: ignore[arg-type]
                active=active_uid == uid,
            ))
        out.sort(key=lambda a: (not a.active, a.last_name.lower(), a.first_name.lower()))
        return out

    async def drop_session_family(self, raw_refresh: str | None) -> None:
        """Отозвать семью токенов битого сохранённого аккаунта (чтобы он не висел в списке переключения)."""
        if not raw_refresh:
            return
        family = await self.repo.family_of(sha256_hex(raw_refresh))
        if family is not None:
            await self.repo.revoke_family(family, utcnow())
            await self.session.commit()

    async def logout(self, user_id: uuid.UUID, raw_refresh: str | None, *, all_devices: bool) -> None:
        now = utcnow()
        if all_devices:
            await self.repo.revoke_all_for_user(user_id, now)
            await self.user_repo.bump_token_version(user_id)
        elif raw_refresh:
            family = await self.repo.family_of(sha256_hex(raw_refresh))
            if family is not None:
                await self.repo.revoke_family(family, now)
        await self.session.commit()
        if all_devices:
            await invalidate_auth_state(self.cache, user_id)

    # ───────────────────────── e-mail ─────────────────────────
    async def verify_email(self, token: str) -> None:
        user_id = await self.repo.consume_one_time(sha256_hex(token), "email_verify", utcnow())
        if user_id is None:
            raise AppError("invalid_token", "Ссылка подтверждения недействительна или устарела")
        user = await self.user_repo.get(user_id)
        if user is not None and user.email_verified_at is None:
            user.email_verified_at = utcnow()
        await self.session.commit()
        await invalidate_auth_state(self.cache, user_id)

    async def resend_verification(self, user_id: uuid.UUID) -> PendingMail | None:
        user = await self.user_repo.get(user_id)
        if user is None or user.deleted_at is not None or user.email_verified_at is not None:
            return None
        if not await self.cache.set_if_absent(f"resend_verify:{user_id}", RESEND_COOLDOWN_S):
            raise AppError("rate_limit_exceeded", "Повторную отправку можно запросить раз в 2 минуты",
                           headers={"Retry-After": str(RESEND_COOLDOWN_S)})
        token = await self._make_one_time(user_id, "email_verify", timedelta(hours=self.settings.email_verify_ttl_hours))
        await self.session.commit()
        subject, text = verify_email_message(self.settings.public_base_url, token, user.first_name)
        return PendingMail(user.email, subject, text)

    # ───────────────────────── пароли ─────────────────────────
    async def forgot_password(self, email: str) -> PendingMail | None:
        """Всегда одинаковый внешний результат (защита от перечисления аккаунтов)."""
        user = await self.user_repo.get_by_email(email.strip().lower())
        if user is None or user.deleted_at is not None or user.blocked_at is not None:
            return None
        token = await self._make_one_time(user.id, "password_reset", timedelta(hours=self.settings.password_reset_ttl_hours))
        await self.session.commit()
        subject, text = password_reset_message(self.settings.public_base_url, token, user.first_name)
        return PendingMail(user.email, subject, text)

    async def reset_password(self, token: str, new_password: str) -> None:
        validate_password_strength(new_password)
        user_id = await self.repo.consume_one_time(sha256_hex(token), "password_reset", utcnow())
        if user_id is None:
            raise AppError("invalid_token", "Ссылка сброса недействительна или устарела")
        user = await self.user_repo.get(user_id, for_update=True)
        if user is None or user.deleted_at is not None:
            raise AppError("invalid_token", "Ссылка сброса недействительна")
        validate_password_strength(new_password, email=user.email, names=(user.last_name, user.first_name))
        user.password_hash = await hash_password(new_password)
        if user.email_verified_at is None:          # доступ к ящику подтверждён самим фактом сброса
            user.email_verified_at = utcnow()
        await self.user_repo.bump_token_version(user_id)
        await self.repo.revoke_all_for_user(user_id, utcnow())
        await self.session.commit()
        await invalidate_auth_state(self.cache, user_id)

    async def change_password(self, user_id: uuid.UUID, current: str, new: str, client: ClientInfo) -> IssuedSession:
        user = await self.user_repo.get(user_id, for_update=True)
        if user is None or user.deleted_at is not None:
            raise AppError("unauthorized", "Требуется авторизация")
        if not await verify_password(user.password_hash, current):
            raise AppError("invalid_credentials", "Текущий пароль указан неверно")
        validate_password_strength(new, email=user.email, names=(user.last_name, user.first_name))
        user.password_hash = await hash_password(new)
        user.token_version = await self.user_repo.bump_token_version(user_id)
        await self.repo.revoke_all_for_user(user_id, utcnow())
        session = await self._issue_session(user, client)   # свежая пара для текущего устройства
        await self.session.commit()
        await invalidate_auth_state(self.cache, user_id)
        return session

    # ───────────────────────── VK ID (v1.1) ─────────────────────────
    async def vk_exchange(self, data: VkExchangeIn, client: ClientInfo) -> IssuedSession:
        from app.integrations.vk import VkIdClient  # лениво: адаптер появляется в этапе 4

        profile = await VkIdClient.from_settings(self.settings).exchange(
            code=data.code, code_verifier=data.code_verifier, device_id=data.device_id, state=data.state)
        user = await self.user_repo.get_by_vk_id(profile.user_id)
        if user is not None:
            if user.deleted_at is not None:
                raise AppError("invalid_credentials", "Учётная запись удалена")
            if user.blocked_at is not None:
                raise AppError("user_blocked", "Учётная запись заблокирована")
        else:
            if not data.pd_consent:
                raise validation_error("pd_consent", "Необходимо согласие на обработку персональных данных", "consent_required")
            if not profile.email:
                raise validation_error("email", "VK ID не передал e-mail: зарегистрируйтесь по e-mail и привяжите VK в профиле")
            if await self.user_repo.get_by_email(profile.email.lower()):
                raise AppError("email_already_exists", "Этот e-mail уже зарегистрирован: войдите по паролю и привяжите VK в профиле")
            user = User(
                email=profile.email.lower(), password_hash=await hash_password(new_opaque_token()),
                last_name=profile.last_name or "—", first_name=profile.first_name or "—", role="athlete",
                vk_user_id=profile.user_id, email_verified_at=utcnow(), pd_consent_at=utcnow(), profile_public=True)
            try:
                await self.user_repo.add(user)
            except IntegrityError as exc:
                await self.session.rollback()
                raise AppError("vk_already_linked", "Аккаунт VK уже используется") from exc
        session = await self._issue_session(user, client)
        await self.session.commit()
        return session

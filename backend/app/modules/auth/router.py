from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Request, Response
from fastapi.responses import JSONResponse

from app.api_deps import CacheDep, CurrentUser, FilesDep, SessionDep, SettingsDep, client_ip
from app.core.config import Settings
from app.core.errors import AppError
from app.core.problem import problem_response
from app.core.rate_limit import rate_limited
from app.core.security import CSRF_COOKIE, REFRESH_COOKIE
from app.integrations.email import SmtpMailer, get_mailer
from app.modules.auth.deps import csrf_protected
from app.modules.auth.schemas import (
    EmailIn, LoginIn, LogoutIn, PasswordChangeIn, PasswordResetIn, RegisterIn, SessionOut, TokenIn, VkExchangeIn,
)
from app.modules.auth.service import AuthService, ClientInfo, IssuedSession, send_pending_mail
from app.modules.users.service import UsersService

router = APIRouter(prefix="/auth", tags=["auth"])
_auth_limit = Depends(rate_limited("auth", 10, 60))


def get_auth_service(session: SessionDep, cache: CacheDep, settings: SettingsDep, files: FilesDep) -> AuthService:
    return AuthService(session, cache, settings, UsersService(session, cache, settings, files))


Svc = Annotated[AuthService, Depends(get_auth_service)]
Mailer = Annotated[SmtpMailer, Depends(get_mailer)]


def _client(request: Request) -> ClientInfo:
    return ClientInfo(ip=client_ip(request), user_agent=request.headers.get("user-agent"))


def set_session_cookies(response: Response, settings: Settings, issued: IssuedSession) -> None:
    max_age = settings.refresh_ttl_days * 86400
    common = {"max_age": max_age, "secure": settings.cookie_secure, "samesite": "lax", "domain": settings.cookie_domain}
    response.set_cookie(REFRESH_COOKIE, issued.refresh_token, httponly=True, path="/api/v1/auth", **common)  # type: ignore[arg-type]
    response.set_cookie(CSRF_COOKIE, issued.csrf_token, httponly=False, path="/", **common)  # type: ignore[arg-type]


def clear_session_cookies(response: Response, settings: Settings) -> None:
    response.delete_cookie(REFRESH_COOKIE, path="/api/v1/auth", domain=settings.cookie_domain)
    response.delete_cookie(CSRF_COOKIE, path="/", domain=settings.cookie_domain)


def _session_out(issued: IssuedSession) -> SessionOut:
    return SessionOut(access_token=issued.access_token, expires_in=issued.expires_in, user=issued.user)


@router.post("/register", status_code=201, response_model=SessionOut, dependencies=[_auth_limit],
             summary="Регистрация (пароль ≥ 10 симв., согласие 152-ФЗ)")
async def register(body: RegisterIn, request: Request, response: Response, bg: BackgroundTasks, svc: Svc,
                   settings: SettingsDep, mailer: Mailer) -> SessionOut:
    issued, mail = await svc.register(body, _client(request))
    set_session_cookies(response, settings, issued)
    bg.add_task(send_pending_mail, mailer, mail)
    return _session_out(issued)


@router.post("/login", response_model=SessionOut, dependencies=[_auth_limit], summary="Вход по e-mail и паролю")
async def login(body: LoginIn, request: Request, response: Response, svc: Svc, settings: SettingsDep) -> SessionOut:
    issued = await svc.login(str(body.email), body.password, _client(request))
    set_session_cookies(response, settings, issued)
    return _session_out(issued)


@router.post("/refresh", response_model=SessionOut, dependencies=[Depends(csrf_protected)],
             summary="Ротация refresh-токена (cookie + CSRF)")
async def refresh(request: Request, svc: Svc, settings: SettingsDep,
                  refresh_cookie: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None) -> Response:
    try:
        issued = await svc.refresh(refresh_cookie, _client(request))
    except AppError as exc:
        resp = problem_response(request, exc)
        clear_session_cookies(resp, settings)
        return resp
    resp = JSONResponse(_session_out(issued).model_dump(mode="json"))
    set_session_cookies(resp, settings, issued)
    return resp


@router.post("/token", response_model=SessionOut, summary="Продление access-токена без ротации refresh (восстановление после F5)")
async def extend_token(request: Request, svc: Svc) -> SessionOut:
    """
    Восстановление сессии при загрузке страницы: клиент присылает прежний access-токен, получает новый
    на полный срок. Refresh-токен не тратится, поэтому повторная загрузка (две вкладки, два параллельных
    запроса на холодном старте) не выглядит кражей и не отзывает сессию. Нужен только Bearer-заголовок:
    CSRF здесь не требуется — эндпоинт не читает cookie и ничего не меняет, кроме выдачи токена.
    """
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        raise AppError("unauthorized", "Требуется авторизация")
    return await svc.extend_access(auth[7:].strip())


@router.post("/logout", status_code=204, dependencies=[Depends(csrf_protected)], summary="Выход (текущая или все сессии)")
async def logout(user: CurrentUser, svc: Svc, settings: SettingsDep, body: LogoutIn | None = None,
                 refresh_cookie: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None) -> Response:
    await svc.logout(user.id, refresh_cookie, all_devices=bool(body and body.all_devices))
    resp = Response(status_code=204)
    clear_session_cookies(resp, settings)
    return resp


@router.post("/email/verify", status_code=204, summary="Подтверждение e-mail по одноразовому токену")
async def verify_email(body: TokenIn, svc: Svc) -> Response:
    await svc.verify_email(body.token)
    return Response(status_code=204)


@router.post("/email/resend", status_code=202, summary="Повторная отправка письма подтверждения (1 раз в 2 мин)")
async def resend_email(user: CurrentUser, svc: Svc, bg: BackgroundTasks, mailer: Mailer) -> dict[str, str]:
    bg.add_task(send_pending_mail, mailer, await svc.resend_verification(user.id))
    return {"status": "accepted"}


@router.post("/password/forgot", status_code=202, dependencies=[_auth_limit],
             summary="Запрос сброса пароля (ответ всегда одинаков)")
async def forgot_password(body: EmailIn, svc: Svc, bg: BackgroundTasks, mailer: Mailer) -> dict[str, str]:
    bg.add_task(send_pending_mail, mailer, await svc.forgot_password(str(body.email)))
    return {"status": "accepted"}


@router.post("/password/reset", status_code=204, summary="Установка нового пароля по токену из письма")
async def reset_password(body: PasswordResetIn, svc: Svc) -> Response:
    await svc.reset_password(body.token, body.new_password)
    return Response(status_code=204)


@router.post("/password/change", response_model=SessionOut, summary="Смена пароля из личного кабинета")
async def change_password(body: PasswordChangeIn, request: Request, response: Response, user: CurrentUser, svc: Svc,
                          settings: SettingsDep) -> SessionOut:
    issued = await svc.change_password(user.id, body.current_password, body.new_password, _client(request))
    set_session_cookies(response, settings, issued)
    return _session_out(issued)


@router.post("/vk/exchange", response_model=SessionOut, dependencies=[_auth_limit],
             summary="(v1.1) Обмен кода VK ID (PKCE) на сессию платформы")
async def vk_exchange(body: VkExchangeIn, request: Request, response: Response, svc: Svc, settings: SettingsDep) -> SessionOut:
    issued = await svc.vk_exchange(body, _client(request))
    set_session_cookies(response, settings, issued)
    return _session_out(issued)

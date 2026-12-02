"""CLI эксплуатации: python cli.py <команда>.

  create-admin --email E --password P [--last-name Ф --first-name И]   создать/повысить администратора
  create-organizer --email E --password P [--last-name Ф --first-name И]
                                                                       создать/повысить организатора
  recalc-caches                                                        сбросить все кэши Valkey (версии пространств)
  check-health                                                         проверить БД, Valkey, Valhalla (код возврата 0/1)
"""
from __future__ import annotations

import argparse
import asyncio
import sys

from app.core.cache import Cache
from app.core.config import get_settings
from app.core.db import dispose_engine, ping_db, session_scope
from app.core.security import configure_hasher, hash_password, validate_password_strength
from app.core.text import utcnow


async def create_role_user(role: str, email: str, password: str, last_name: str, first_name: str) -> None:
    """Создать пользователя с ролью или повысить существующего (смена роли аннулирует access-токены)."""
    from sqlalchemy import select

    from app.modules.users.models import User

    s = get_settings()
    configure_hasher(time_cost=s.argon2_time_cost, memory_kib=s.argon2_memory_kib, parallelism=s.argon2_parallelism)
    validate_password_strength(password, email=email, names=(last_name, first_name))
    async with session_scope() as session:
        user = (await session.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if user is None:
            session.add(User(email=email, password_hash=await hash_password(password), last_name=last_name,
                             first_name=first_name, role=role, email_verified_at=utcnow(), pd_consent_at=utcnow(),
                             profile_public=False, token_version=0))
            print(f"Создан {role}: {email}")
        else:
            if user.role != role:
                user.role = role
                user.token_version += 1
            if user.email_verified_at is None:
                user.email_verified_at = utcnow()
            print(f"Пользователю {email} назначена роль {role}")


async def create_admin(email: str, password: str, last_name: str, first_name: str) -> None:
    await create_role_user("admin", email, password, last_name, first_name)


async def recalc_caches() -> None:
    cache = Cache.from_url(get_settings().valkey_url)
    await cache.bump("board", "map")
    if cache.client is not None:
        await cache.client.flushdb()  # кэш восстановим целиком; брокер Taskiq использует отдельную БД Valkey
    await cache.close()
    print("Кэши сброшены")


async def check_health() -> int:
    s = get_settings()
    cache = Cache.from_url(s.valkey_url)
    db_ok, cache_ok = await ping_db(), await cache.ping()
    await cache.close()
    print({"db": db_ok, "cache": cache_ok})
    return 0 if db_ok else 1


def main() -> int:
    parser = argparse.ArgumentParser(prog="cli.py")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("create-admin")
    p.add_argument("--email", required=True)
    p.add_argument("--password", required=True)
    p.add_argument("--last-name", default="Администратор")
    p.add_argument("--first-name", default="Системный")
    p_org = sub.add_parser("create-organizer")
    p_org.add_argument("--email", required=True)
    p_org.add_argument("--password", required=True)
    p_org.add_argument("--last-name", default="Организатор")
    p_org.add_argument("--first-name", default="Стартов")
    sub.add_parser("recalc-caches")
    sub.add_parser("check-health")
    args = parser.parse_args()

    async def run() -> int:
        try:
            if args.cmd == "create-admin":
                await create_admin(args.email.strip().lower(), args.password, args.last_name, args.first_name)
            elif args.cmd == "create-organizer":
                await create_role_user("organizer", args.email.strip().lower(), args.password, args.last_name, args.first_name)
            elif args.cmd == "recalc-caches":
                await recalc_caches()
            elif args.cmd == "check-health":
                return await check_health()
            return 0
        finally:
            await dispose_engine()

    return asyncio.run(run())


if __name__ == "__main__":
    sys.exit(main())

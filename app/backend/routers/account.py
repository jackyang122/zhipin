"""Account summary for the sidebar user panel (display name, plan, credits).

Identity comes from the Atoms auth token when present; otherwise a single
persisted ``default`` workspace profile is used so the panel always has a
real, backend-owned data source.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AccessTokenError, decode_access_token
from core.database import get_db
from models.account_profiles import AccountProfiles

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/account", tags=["account"])

_optional_bearer = HTTPBearer(auto_error=False)

DEFAULT_KEY = "default"
DEFAULT_NAME = "业务工作空间"
DEFAULT_PLAN = "基础版"
DEFAULT_CREDITS = 2000


def _identity(credentials: Optional[HTTPAuthorizationCredentials]) -> tuple[str, str, str]:
    """Return (user_key, display_name, source) from an optional bearer token."""
    if credentials and credentials.scheme.lower() == "bearer":
        try:
            claims = decode_access_token(credentials.credentials)
        except AccessTokenError:
            claims = {}
        sub = claims.get("sub")
        if sub:
            name = claims.get("name") or (claims.get("email") or "").split("@")[0] or "智品用户"
            return f"user:{sub}", str(name), "auth"
    return DEFAULT_KEY, DEFAULT_NAME, "default"


@router.get("/profile")
async def get_profile(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_optional_bearer),
    db: AsyncSession = Depends(get_db),
):
    user_key, display_name, source = _identity(credentials)
    profile = await db.scalar(select(AccountProfiles).where(AccountProfiles.user_key == user_key))
    if profile is None:
        profile = AccountProfiles(
            user_key=user_key,
            display_name=display_name,
            plan=DEFAULT_PLAN,
            credits=DEFAULT_CREDITS,
            updated_at=datetime.now(timezone.utc),
        )
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    return {
        "id": profile.id,
        "display_name": profile.display_name,
        "plan": profile.plan,
        "credits": profile.credits,
        "source": source,
    }

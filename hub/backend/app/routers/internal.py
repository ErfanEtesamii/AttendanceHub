"""Engine → Hub service calls (signed with the shared internal secret; not for browsers).

POST /api/v1/internal/telegram/join — the engine owns the bot webhook, so when a person opens `/start join_<token>` the engine
asks the Hub to redeem the single-use token. Hub answers with the company and Hub user so the engine can bind the Telegram id
to the right user of the right tenant (no cross-company leakage: the token itself names the company).
"""

import json

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_session
from app.engine_signing import verify_internal_request
from app.routers.telegram import redeem_join

router = APIRouter(prefix="/api/v1/internal", tags=["internal"])


@router.post("/telegram/join")
async def telegram_join(request: Request, session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    raw = (await request.body()).decode()
    if not settings.engine_internal_secret or not verify_internal_request(settings.engine_internal_secret, "POST", request.url.path, raw, request.headers):
        raise HTTPException(status_code=403, detail="Forbidden")
    try:
        data = json.loads(raw)
        token, tg_id, bot_id = data["token"], data["telegram_user_id"], str(data.get("bot_id", "shared"))
    except (ValueError, KeyError, TypeError):
        raise HTTPException(status_code=422, detail="Invalid body")
    if not isinstance(token, str) or not 20 <= len(token) <= 100 or isinstance(tg_id, bool) or not isinstance(tg_id, int) or tg_id <= 0:
        raise HTTPException(status_code=422, detail="Invalid body")
    from uuid import UUID
    dedicated = None
    if bot_id != "shared":
        try:
            dedicated = UUID(bot_id)
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid body")
    status_, join = redeem_join(session, join_token=token, telegram_id=tg_id, dedicated_company_id=dedicated)
    if join is None:
        return {"status": status_}
    return {"status": status_, "company_id": str(join.company_id), "hub_user_id": str(join.user_id)}

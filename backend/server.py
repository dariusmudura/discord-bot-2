"""FastAPI server for Discord Bot Dashboard."""
import os
import logging
import secrets
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import List, Optional

import httpx
from fastapi import FastAPI, APIRouter, HTTPException, Request, Response, Depends, Cookie, UploadFile, File, Form
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
import uuid

from leave_status import get_leave_status

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

# Env
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
DISCORD_BOT_TOKEN = os.environ["DISCORD_BOT_TOKEN"]
DISCORD_CLIENT_ID = os.environ["DISCORD_CLIENT_ID"]
DISCORD_CLIENT_SECRET = os.environ["DISCORD_CLIENT_SECRET"]
DISCORD_GUILD_ID = os.environ["DISCORD_GUILD_ID"]
PUBLIC_BASE_URL = os.environ["PUBLIC_BASE_URL"]
FRONTEND_BASE_URL = os.environ["FRONTEND_BASE_URL"]

REDIRECT_URI = f"{PUBLIC_BASE_URL}/api/auth/discord/callback"
DISCORD_API = "https://discord.com/api/v10"

# Discord permission bit
ADMINISTRATOR_PERM = 0x8
MANAGE_GUILD_PERM = 0x20

# Session TTL — long-lived sessions with sliding renewal so users stay logged in
SESSION_TTL_DAYS = 365
SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * SESSION_TTL_DAYS

# DB
mongo_client = AsyncIOMotorClient(MONGO_URL)
db = mongo_client[DB_NAME]

# App
app = FastAPI()
api = APIRouter(prefix="/api")

# Upload dir for action photos
UPLOADS_DIR = ROOT_DIR / "uploads"
UPLOADS_DIR.mkdir(exist_ok=True)
app.mount("/api/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger("server")


# ==================== Models ====================
class Settings(BaseModel):
    entry_role_id: Optional[str] = None
    member_role_id: Optional[str] = None
    cv_channel_id: Optional[str] = None
    leave_channel_id: Optional[str] = None
    log_channel_id: Optional[str] = None


class CVOut(BaseModel):
    id: str
    discord_user_id: str
    discord_username: str
    poza_buletin: str
    nume: str
    luni_in_oras: str
    telefon: str
    status: str
    submitted_at: str
    processed_at: Optional[str] = None
    processed_by: Optional[str] = None
    edited_at: Optional[str] = None
    edited_by: Optional[str] = None
    deleted_at: Optional[str] = None


class LeaveOut(BaseModel):
    id: str
    discord_user_id: str
    discord_username: str
    data_invoirii: str
    motiv: str
    perioada: str
    mentiuni: str
    status: str
    submitted_at: str
    processed_at: Optional[str] = None
    processed_by: Optional[str] = None
    deleted_at: Optional[str] = None


class FineOut(BaseModel):
    id: str
    target_user_id: str
    target_username: str
    nume_sanctionat: str
    rank: str
    motiv: str
    suma: str
    acordata_de: str
    acordata_de_id: str
    data: str
    dm_sent: bool = False
    paid: bool = False
    paid_at: Optional[str] = None
    paid_by: Optional[str] = None


class MeOut(BaseModel):
    discord_user_id: str
    username: str
    avatar_url: Optional[str] = None
    is_admin: bool


class UserStatsOut(BaseModel):
    discord_user_id: str
    username: str
    avatar_url: Optional[str] = None
    cvs_approved: int
    cvs_rejected: int
    leaves_approved: int
    leaves_rejected: int
    fines_paid: int
    fines_unpaid: int
    fines_issued_total: int = 0


# ==================== Helpers ====================
async def get_session(session_id: Optional[str] = Cookie(default=None, alias="session_id")):
    if not session_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    sess = await db.sessions.find_one({"_id": session_id})
    if not sess:
        raise HTTPException(status_code=401, detail="Invalid session")
    now = datetime.now(timezone.utc)
    if datetime.fromisoformat(sess["expires_at"]) < now:
        await db.sessions.delete_one({"_id": session_id})
        raise HTTPException(status_code=401, detail="Session expired")
    if not sess.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
    # Sliding window: extend expiry on every authenticated call so active users stay logged in
    new_expiry = (now + timedelta(days=SESSION_TTL_DAYS)).isoformat()
    await db.sessions.update_one(
        {"_id": session_id},
        {"$set": {"expires_at": new_expiry, "last_seen_at": now.isoformat()}},
    )
    sess["expires_at"] = new_expiry
    return sess


def avatar_url(user_id: str, avatar_hash: Optional[str]) -> Optional[str]:
    if not avatar_hash:
        return None
    ext = "gif" if avatar_hash.startswith("a_") else "png"
    return f"https://cdn.discordapp.com/avatars/{user_id}/{avatar_hash}.{ext}"


async def discord_bot_request(method: str, path: str, **kwargs):
    """Make a request to Discord REST API using the bot token."""
    headers = kwargs.pop("headers", {})
    headers["Authorization"] = f"Bot {DISCORD_BOT_TOKEN}"
    headers.setdefault("Content-Type", "application/json")
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.request(method, f"{DISCORD_API}{path}", headers=headers, **kwargs)
    if resp.status_code >= 400:
        logger.error(f"Discord API error {resp.status_code} on {path}: {resp.text}")
    return resp


# ==================== Auth ====================
@api.get("/auth/discord/login")
async def discord_login():
    state = secrets.token_urlsafe(24)
    await db.oauth_states.insert_one({
        "_id": state,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    scope = "identify guilds guilds.members.read"
    url = (
        f"https://discord.com/oauth2/authorize?client_id={DISCORD_CLIENT_ID}"
        f"&redirect_uri={REDIRECT_URI}"
        f"&response_type=code&scope={scope.replace(' ', '%20')}&state={state}&prompt=consent"
    )
    return {"url": url}


@api.get("/auth/discord/callback")
async def discord_callback(
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
    error_description: Optional[str] = None,
):
    # Discord returned an error (user canceled, redirect_uri mismatch, etc.)
    if error or not code or not state:
        reason = error or "missing_code"
        logger.warning(f"Discord callback error: {reason} desc={error_description}")
        return RedirectResponse(f"{FRONTEND_BASE_URL}/login?error={reason}")

    # Validate state
    found = await db.oauth_states.find_one_and_delete({"_id": state})
    if not found:
        return RedirectResponse(f"{FRONTEND_BASE_URL}/login?error=invalid_state")

    # Exchange code for token
    async with httpx.AsyncClient(timeout=15.0) as client:
        token_resp = await client.post(
            f"{DISCORD_API}/oauth2/token",
            data={
                "client_id": DISCORD_CLIENT_ID,
                "client_secret": DISCORD_CLIENT_SECRET,
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": REDIRECT_URI,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
    if token_resp.status_code != 200:
        logger.error(f"Token exchange failed: {token_resp.text}")
        return RedirectResponse(f"{FRONTEND_BASE_URL}/login?error=token_exchange_failed")
    token_data = token_resp.json()
    access_token = token_data["access_token"]

    # Get user info
    async with httpx.AsyncClient(timeout=15.0) as client:
        user_resp = await client.get(
            f"{DISCORD_API}/users/@me",
            headers={"Authorization": f"Bearer {access_token}"},
        )
    if user_resp.status_code != 200:
        return RedirectResponse(f"{FRONTEND_BASE_URL}/login?error=user_fetch_failed")
    user = user_resp.json()
    discord_user_id = user["id"]
    username = user.get("global_name") or user.get("username") or "Unknown"
    avatar = avatar_url(discord_user_id, user.get("avatar"))

    # Check if user is admin in the guild — query guild member via Bot Token
    member_resp = await discord_bot_request(
        "GET", f"/guilds/{DISCORD_GUILD_ID}/members/{discord_user_id}"
    )
    is_admin = False
    if member_resp.status_code == 200:
        member = member_resp.json()
        member_role_ids = set(member.get("roles", []))
        # Fetch guild roles to check Administrator permission
        roles_resp = await discord_bot_request("GET", f"/guilds/{DISCORD_GUILD_ID}/roles")
        # Also check if user is guild owner
        guild_resp = await discord_bot_request("GET", f"/guilds/{DISCORD_GUILD_ID}")
        if guild_resp.status_code == 200 and guild_resp.json().get("owner_id") == discord_user_id:
            is_admin = True
        elif roles_resp.status_code == 200:
            for role in roles_resp.json():
                if role["id"] in member_role_ids:
                    try:
                        perms = int(role.get("permissions", "0"))
                    except (TypeError, ValueError):
                        perms = 0
                    if perms & ADMINISTRATOR_PERM or perms & MANAGE_GUILD_PERM:
                        is_admin = True
                        break

    # Create session
    session_id = secrets.token_urlsafe(32)
    expires_at = (datetime.now(timezone.utc) + timedelta(days=SESSION_TTL_DAYS)).isoformat()
    await db.sessions.insert_one({
        "_id": session_id,
        "discord_user_id": discord_user_id,
        "username": username,
        "avatar_url": avatar,
        "is_admin": is_admin,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "expires_at": expires_at,
    })

    target = f"{FRONTEND_BASE_URL}/dashboard" if is_admin else f"{FRONTEND_BASE_URL}/login?error=not_admin"
    response = RedirectResponse(target)
    response.set_cookie(
        key="session_id",
        value=session_id,
        max_age=SESSION_COOKIE_MAX_AGE,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
    )
    return response


@api.get("/auth/me", response_model=MeOut)
async def auth_me(sess=Depends(get_session)):
    return MeOut(
        discord_user_id=sess["discord_user_id"],
        username=sess["username"],
        avatar_url=sess.get("avatar_url"),
        is_admin=sess["is_admin"],
    )


@api.post("/auth/logout")
async def logout(response: Response, session_id: Optional[str] = Cookie(default=None, alias="session_id")):
    if session_id:
        await db.sessions.delete_one({"_id": session_id})
    response.delete_cookie("session_id", path="/")
    return {"ok": True}


# ==================== Password Login (alternative auth) ====================
SITE_PASSWORD = "losvaros200"


@api.get("/auth/admins-list")
async def list_admin_candidates():
    """Public: list of approved CV members. Used on login page dropdown."""
    cursor = db.cv_submissions.find(
        {"status": "approved", "deleted_at": {"$exists": False}},
        {"_id": 0, "discord_user_id": 1, "discord_username": 1, "nume": 1},
    )
    cvs = await cursor.to_list(length=None)
    by_user = {}
    for c in cvs:
        uid = c.get("discord_user_id")
        if uid and uid not in by_user:
            by_user[uid] = c

    nick_docs = await db.member_meta.find(
        {"discord_user_id": {"$in": list(by_user.keys())}},
        {"_id": 0},
    ).to_list(length=None)
    nick_by_id = {n.get("discord_user_id"): n.get("nickname") for n in nick_docs}

    result = []
    for c in by_user.values():
        uid = c.get("discord_user_id")
        result.append({
            "discord_user_id": uid,
            "nume": c.get("nume"),
            "nickname": nick_by_id.get(uid),
            "discord_username": c.get("discord_username"),
        })
    result.sort(key=lambda x: ((x.get("nickname") or x.get("nume") or "").strip().lower()))
    return result


class PasswordLoginBody(BaseModel):
    discord_user_id: str
    password: str


@api.post("/auth/password-login")
async def password_login(payload: PasswordLoginBody, response: Response):
    if payload.password != SITE_PASSWORD:
        raise HTTPException(status_code=401, detail="Parolă incorectă.")

    cv = await db.cv_submissions.find_one(
        {
            "discord_user_id": payload.discord_user_id,
            "status": "approved",
            "deleted_at": {"$exists": False},
        },
        {"_id": 0},
    )
    if not cv:
        raise HTTPException(status_code=403, detail="Userul nu are CV aprobat.")

    approval = await db.access_approvals.find_one({"discord_user_id": payload.discord_user_id})
    now_iso = datetime.now(timezone.utc).isoformat()
    nick_doc = await db.member_meta.find_one({"discord_user_id": payload.discord_user_id})
    display_username = (nick_doc.get("nickname") if nick_doc else None) or cv.get("nume") or cv.get("discord_username")

    if not approval:
        await db.access_approvals.insert_one({
            "discord_user_id": payload.discord_user_id,
            "discord_username": cv.get("discord_username"),
            "nume": cv.get("nume"),
            "status": "pending",
            "requested_at": now_iso,
            "approved_by": None,
            "approved_at": None,
        })
        return {"status": "pending", "message": "Cererea ta a fost înregistrată. Așteaptă aprobarea unui administrator."}

    if approval.get("status") == "rejected":
        raise HTTPException(status_code=403, detail="Cererea ta de acces a fost respinsă. Contactează un administrator.")

    if approval.get("status") == "pending":
        return {"status": "pending", "message": "Cererea ta este în curs de aprobare. Te rugăm așteaptă."}

    # Approved → create session
    session_id = secrets.token_urlsafe(32)
    expires_at = (datetime.now(timezone.utc) + timedelta(days=SESSION_TTL_DAYS)).isoformat()
    await db.sessions.insert_one({
        "_id": session_id,
        "discord_user_id": payload.discord_user_id,
        "username": display_username,
        "avatar_url": None,
        "is_admin": True,
        "auth_method": "password",
        "created_at": now_iso,
        "expires_at": expires_at,
    })
    response.set_cookie(
        key="session_id",
        value=session_id,
        max_age=SESSION_COOKIE_MAX_AGE,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
    )
    return {"status": "ok", "username": display_username}


@api.get("/access-approvals")
async def list_access_approvals(status: Optional[str] = None, sess=Depends(get_session)):
    q = {}
    if status:
        q["status"] = status
    cursor = db.access_approvals.find(q, {"_id": 0}).sort("requested_at", -1)
    return await cursor.to_list(length=None)


class ApprovalAction(BaseModel):
    reason: Optional[str] = None


@api.post("/access-approvals/{discord_user_id}/approve")
async def approve_access(discord_user_id: str, payload: ApprovalAction, sess=Depends(get_session)):
    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()
    res = await db.access_approvals.update_one(
        {"discord_user_id": discord_user_id},
        {"$set": {
            "status": "approved",
            "approved_by": actor,
            "approved_at": now_iso,
            "reason": payload.reason,
        }},
        upsert=True,
    )
    return {"ok": True, "discord_user_id": discord_user_id, "matched": res.matched_count}


@api.post("/access-approvals/{discord_user_id}/reject")
async def reject_access(discord_user_id: str, payload: ApprovalAction, sess=Depends(get_session)):
    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.access_approvals.update_one(
        {"discord_user_id": discord_user_id},
        {"$set": {
            "status": "rejected",
            "approved_by": actor,
            "approved_at": now_iso,
            "reason": payload.reason,
        }},
        upsert=True,
    )
    await db.sessions.delete_many({"discord_user_id": discord_user_id, "auth_method": "password"})
    return {"ok": True}


@api.delete("/access-approvals/{discord_user_id}")
async def delete_access_approval(discord_user_id: str, sess=Depends(get_session)):
    """Revoke access — clears the approval record and active password sessions."""
    await db.access_approvals.delete_one({"discord_user_id": discord_user_id})
    await db.sessions.delete_many({"discord_user_id": discord_user_id, "auth_method": "password"})
    return {"ok": True}


# ==================== Settings ====================
@api.get("/settings", response_model=Settings)
async def get_settings(sess=Depends(get_session)):
    s = await db.settings.find_one({"_id": "main"}, {"_id": 0})
    if not s:
        return Settings()
    return Settings(**s)


@api.put("/settings", response_model=Settings)
async def update_settings(payload: Settings, sess=Depends(get_session)):
    data = payload.model_dump()
    await db.settings.update_one({"_id": "main"}, {"$set": data}, upsert=True)
    # Notify bot to refresh cached settings
    await enqueue_command("settings_updated", {})
    return payload


# ==================== Discord meta (roles/channels) ====================
@api.get("/discord/roles")
async def get_roles(sess=Depends(get_session)):
    resp = await discord_bot_request("GET", f"/guilds/{DISCORD_GUILD_ID}/roles")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Discord roles fetch failed: {resp.text}")
    roles = resp.json()
    # Sort by position desc, exclude @everyone & managed roles (e.g., bot roles you can't assign)
    out = [
        {"id": r["id"], "name": r["name"], "color": r.get("color", 0), "position": r.get("position", 0),
         "managed": r.get("managed", False)}
        for r in roles if r["name"] != "@everyone"
    ]
    out.sort(key=lambda r: -r["position"])
    return out


_channels_cache = {"data": None, "ts": 0.0}
_CHANNELS_CACHE_TTL = 60.0  # seconds


@api.get("/discord/channels")
async def get_channels(sess=Depends(get_session)):
    import time
    now = time.time()
    cached = _channels_cache.get("data")
    if cached and (now - _channels_cache["ts"] < _CHANNELS_CACHE_TTL):
        return cached

    resp = await discord_bot_request("GET", f"/guilds/{DISCORD_GUILD_ID}/channels")
    if resp.status_code != 200:
        # On Discord error, return last cached value (if any) so UI keeps working
        if cached:
            logger.warning(f"Discord channels fetch failed ({resp.status_code}), returning stale cache")
            return cached
        raise HTTPException(status_code=502, detail=f"Discord channels fetch failed: {resp.text}")
    channels = resp.json()
    # Type 0 = text channel
    text_channels = [
        {"id": c["id"], "name": c["name"], "position": c.get("position", 0)}
        for c in channels if c.get("type") == 0
    ]
    text_channels.sort(key=lambda c: c["position"])
    _channels_cache["data"] = text_channels
    _channels_cache["ts"] = now
    return text_channels


# ==================== Bot commands queue ====================
async def enqueue_command(cmd_type: str, payload: dict):
    await db.bot_commands.insert_one({
        "id": str(uuid.uuid4()),
        "type": cmd_type,
        "payload": payload,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })


@api.get("/ping")
async def ping():
    return {"status": "ok"}


@api.get("/health")
async def health_check():
    return {"service": "discord-bot-dashboard", "status": "ok"}


@api.post("/discord/setup-cv-button")
async def setup_cv_button(sess=Depends(get_session)):
    s = await db.settings.find_one({"_id": "main"}) or {}
    if not s.get("cv_channel_id"):
        raise HTTPException(status_code=400, detail="Setează mai întâi canalul pentru CV-uri")
    await enqueue_command("post_cv_button", {})
    return {"ok": True, "message": "Comandă trimisă către bot"}


@api.post("/discord/setup-leave-button")
async def setup_leave_button(sess=Depends(get_session)):
    s = await db.settings.find_one({"_id": "main"}) or {}
    if not s.get("leave_channel_id"):
        raise HTTPException(status_code=400, detail="Setează mai întâi canalul pentru învoiri")
    await enqueue_command("post_leave_button", {})
    return {"ok": True, "message": "Comandă trimisă către bot"}


# ==================== CV Submissions ====================
@api.get("/cvs", response_model=List[CVOut])
async def list_cvs(status: Optional[str] = None, sess=Depends(get_session)):
    query = {"deleted_at": {"$exists": False}}
    if status:
        query["status"] = status
    docs = await db.cv_submissions.find(query, {"_id": 0}).sort("submitted_at", -1).to_list(500)
    return docs


@api.post("/cvs/{cv_id}/approve", response_model=CVOut)
async def approve_cv(cv_id: str, sess=Depends(get_session)):
    cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
    if not cv:
        raise HTTPException(status_code=404, detail="CV not found")
    if cv["status"] != "pending":
        raise HTTPException(status_code=400, detail="CV already processed")
    updated = await db.cv_submissions.find_one_and_update(
        {"id": cv_id},
        {"$set": {
            "status": "approved",
            "processed_at": datetime.now(timezone.utc).isoformat(),
            "processed_by": sess["username"],
        }},
        return_document=True,
        projection={"_id": 0},
    )
    await enqueue_command("cv_approved", {"cv_id": cv_id})
    return updated


@api.post("/cvs/{cv_id}/reject", response_model=CVOut)
async def reject_cv(cv_id: str, sess=Depends(get_session)):
    cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
    if not cv:
        raise HTTPException(status_code=404, detail="CV not found")
    if cv["status"] != "pending":
        raise HTTPException(status_code=400, detail="CV already processed")
    updated = await db.cv_submissions.find_one_and_update(
        {"id": cv_id},
        {"$set": {
            "status": "rejected",
            "processed_at": datetime.now(timezone.utc).isoformat(),
            "processed_by": sess["username"],
        }},
        return_document=True,
        projection={"_id": 0},
    )
    await enqueue_command("cv_rejected", {"cv_id": cv_id})
    return updated


@api.delete("/cvs/{cv_id}")
async def delete_cv(cv_id: str, sess=Depends(get_session)):
    cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
    if not cv:
        raise HTTPException(status_code=404, detail="CV not found")
    if cv.get("deleted_at"):
        raise HTTPException(status_code=400, detail="CV already deleted")
    await db.cv_submissions.update_one(
        {"id": cv_id},
        {"$set": {"deleted_at": datetime.now(timezone.utc).isoformat()}}
    )
    await enqueue_command("cv_deleted", {
        "discord_user_id": cv.get("discord_user_id"),
        "nume": cv.get("nume"),
        "deleted_by": sess["username"],
    })
    return {"ok": True}


class CVUpdate(BaseModel):
    nume: Optional[str] = Field(None, min_length=1, max_length=120)
    telefon: Optional[str] = Field(None, min_length=1, max_length=40)
    luni_in_oras: Optional[str] = Field(None, min_length=1, max_length=120)
    poza_buletin: Optional[str] = Field(None, min_length=1, max_length=1000)


@api.patch("/cvs/{cv_id}", response_model=CVOut)
async def update_cv(cv_id: str, payload: CVUpdate, sess=Depends(get_session)):
    cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
    if not cv:
        raise HTTPException(status_code=404, detail="CV not found")
    if cv.get("deleted_at"):
        raise HTTPException(status_code=400, detail="CV is in trash")

    update_fields: dict = {}
    for k in ("nume", "telefon", "luni_in_oras", "poza_buletin"):
        v = getattr(payload, k)
        if v is not None:
            v = v.strip()
            if not v:
                raise HTTPException(status_code=400, detail=f"Câmpul '{k}' nu poate fi gol.")
            update_fields[k] = v

    if not update_fields:
        raise HTTPException(status_code=400, detail="Niciun câmp de modificat.")

    update_fields["edited_at"] = datetime.now(timezone.utc).isoformat()
    update_fields["edited_by"] = sess.get("username") or "admin"

    updated = await db.cv_submissions.find_one_and_update(
        {"id": cv_id},
        {"$set": update_fields},
        return_document=True,
        projection={"_id": 0},
    )
    return updated


class BatchAction(BaseModel):
    action: str  # "approve" | "reject" | "delete"
    ids: List[str]


@api.post("/cvs/batch")
async def batch_cvs(payload: BatchAction, sess=Depends(get_session)):
    if payload.action not in ("approve", "reject", "delete"):
        raise HTTPException(status_code=400, detail="Invalid action")
    succeeded, failed = [], []
    now_iso = datetime.now(timezone.utc).isoformat()
    for cv_id in payload.ids:
        try:
            cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
            if not cv:
                failed.append({"id": cv_id, "error": "Not found"})
                continue
            if payload.action == "delete":
                if cv.get("deleted_at"):
                    failed.append({"id": cv_id, "error": "Already deleted"})
                    continue
                await db.cv_submissions.update_one(
                    {"id": cv_id},
                    {"$set": {"deleted_at": datetime.now(timezone.utc).isoformat()}}
                )
                await enqueue_command("cv_deleted", {
                    "discord_user_id": cv.get("discord_user_id"),
                    "nume": cv.get("nume"),
                    "deleted_by": sess["username"],
                })
                succeeded.append(cv_id)
            else:
                if cv["status"] != "pending":
                    failed.append({"id": cv_id, "error": "Already processed"})
                    continue
                new_status = "approved" if payload.action == "approve" else "rejected"
                await db.cv_submissions.update_one(
                    {"id": cv_id},
                    {"$set": {
                        "status": new_status,
                        "processed_at": now_iso,
                        "processed_by": sess["username"],
                    }},
                )
                await enqueue_command(f"cv_{new_status}", {"cv_id": cv_id})
                succeeded.append(cv_id)
        except Exception as e:
            failed.append({"id": cv_id, "error": str(e)})
    return {"succeeded": succeeded, "failed": failed, "action": payload.action}



# ==================== Leave Requests ====================
@api.get("/leaves", response_model=List[LeaveOut])
async def list_leaves(status: Optional[str] = None, sess=Depends(get_session)):
    query = {"deleted_at": {"$exists": False}}
    if status:
        query["status"] = status
    docs = await db.leave_requests.find(query, {"_id": 0}).sort("submitted_at", -1).to_list(500)
    return docs


@api.post("/leaves/{leave_id}/approve", response_model=LeaveOut)
async def approve_leave(leave_id: str, sess=Depends(get_session)):
    item = await db.leave_requests.find_one({"id": leave_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Leave not found")
    if item["status"] != "pending":
        raise HTTPException(status_code=400, detail="Already processed")
    updated = await db.leave_requests.find_one_and_update(
        {"id": leave_id},
        {"$set": {
            "status": "approved",
            "processed_at": datetime.now(timezone.utc).isoformat(),
            "processed_by": sess["username"],
        }},
        return_document=True,
        projection={"_id": 0},
    )
    await enqueue_command("leave_approved", {"leave_id": leave_id})
    return updated


@api.post("/leaves/{leave_id}/reject", response_model=LeaveOut)
async def reject_leave(leave_id: str, sess=Depends(get_session)):
    item = await db.leave_requests.find_one({"id": leave_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Leave not found")
    if item["status"] != "pending":
        raise HTTPException(status_code=400, detail="Already processed")
    updated = await db.leave_requests.find_one_and_update(
        {"id": leave_id},
        {"$set": {
            "status": "rejected",
            "processed_at": datetime.now(timezone.utc).isoformat(),
            "processed_by": sess["username"],
        }},
        return_document=True,
        projection={"_id": 0},
    )
    await enqueue_command("leave_rejected", {"leave_id": leave_id})
    return updated


@api.delete("/leaves/{leave_id}")
async def delete_leave(leave_id: str, sess=Depends(get_session)):
    item = await db.leave_requests.find_one({"id": leave_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Leave not found")
    if item.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Leave already deleted")
    await db.leave_requests.update_one(
        {"id": leave_id},
        {"$set": {"deleted_at": datetime.now(timezone.utc).isoformat()}}
    )
    await enqueue_command("leave_deleted", {
        "discord_user_id": item.get("discord_user_id"),
        "data_invoirii": item.get("data_invoirii"),
        "deleted_by": sess["username"],
    })
    return {"ok": True}


@api.post("/leaves/batch")
async def batch_leaves(payload: BatchAction, sess=Depends(get_session)):
    if payload.action not in ("approve", "reject", "delete"):
        raise HTTPException(status_code=400, detail="Invalid action")
    succeeded, failed = [], []
    now_iso = datetime.now(timezone.utc).isoformat()
    for leave_id in payload.ids:
        try:
            item = await db.leave_requests.find_one({"id": leave_id}, {"_id": 0})
            if not item:
                failed.append({"id": leave_id, "error": "Not found"})
                continue
            if payload.action == "delete":
                if item.get("deleted_at"):
                    failed.append({"id": leave_id, "error": "Already deleted"})
                    continue
                await db.leave_requests.update_one(
                    {"id": leave_id},
                    {"$set": {"deleted_at": datetime.now(timezone.utc).isoformat()}}
                )
                await enqueue_command("leave_deleted", {
                    "discord_user_id": item.get("discord_user_id"),
                    "data_invoirii": item.get("data_invoirii"),
                    "deleted_by": sess["username"],
                })
                succeeded.append(leave_id)
            else:
                if item["status"] != "pending":
                    failed.append({"id": leave_id, "error": "Already processed"})
                    continue
                new_status = "approved" if payload.action == "approve" else "rejected"
                await db.leave_requests.update_one(
                    {"id": leave_id},
                    {"$set": {
                        "status": new_status,
                        "processed_at": now_iso,
                        "processed_by": sess["username"],
                    }},
                )
                await enqueue_command(f"leave_{new_status}", {"leave_id": leave_id})
                succeeded.append(leave_id)
        except Exception as e:
            failed.append({"id": leave_id, "error": str(e)})
    return {"succeeded": succeeded, "failed": failed, "action": payload.action}


# ==================== Trash ====================
@api.get("/trash/cvs", response_model=List[CVOut])
async def list_deleted_cvs(sess=Depends(get_session)):
    docs = await db.cv_submissions.find({"deleted_at": {"$exists": True}}, {"_id": 0}).sort("deleted_at", -1).to_list(500)
    return docs


@api.get("/trash/leaves", response_model=List[LeaveOut])
async def list_deleted_leaves(sess=Depends(get_session)):
    docs = await db.leave_requests.find({"deleted_at": {"$exists": True}}, {"_id": 0}).sort("deleted_at", -1).to_list(500)
    return docs


@api.delete("/trash/cvs/{cv_id}")
async def permanent_delete_cv(cv_id: str, sess=Depends(get_session)):
    cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
    if not cv:
        raise HTTPException(status_code=404, detail="CV not found")
    if not cv.get("deleted_at"):
        raise HTTPException(status_code=400, detail="CV not deleted")
    await db.cv_submissions.delete_one({"id": cv_id})
    return {"ok": True}


@api.post("/trash/cvs/{cv_id}/restore")
async def restore_cv(cv_id: str, sess=Depends(get_session)):
    cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
    if not cv:
        raise HTTPException(status_code=404, detail="CV not found")
    if not cv.get("deleted_at"):
        raise HTTPException(status_code=400, detail="CV not deleted")
    await db.cv_submissions.update_one(
        {"id": cv_id},
        {"$unset": {"deleted_at": ""}}
    )
    return {"ok": True}


@api.post("/trash/leaves/{leave_id}/restore")
async def restore_leave(leave_id: str, sess=Depends(get_session)):
    item = await db.leave_requests.find_one({"id": leave_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Leave not found")
    if not item.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Leave not deleted")
    await db.leave_requests.update_one(
        {"id": leave_id},
        {"$unset": {"deleted_at": ""}}
    )
    return {"ok": True}


@api.delete("/trash/leaves/{leave_id}")
async def permanent_delete_leave(leave_id: str, sess=Depends(get_session)):
    item = await db.leave_requests.find_one({"id": leave_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Leave not found")
    if not item.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Leave not deleted")
    await db.leave_requests.delete_one({"id": leave_id})
    return {"ok": True}


class TrashBatchAction(BaseModel):
    action: str  # "restore" | "delete"
    ids: List[str]


@api.post("/trash/cvs/batch")
async def batch_trash_cvs(payload: TrashBatchAction, sess=Depends(get_session)):
    if payload.action not in ("restore", "delete"):
        raise HTTPException(status_code=400, detail="Invalid action")
    succeeded, failed = [], []
    for cv_id in payload.ids:
        try:
            cv = await db.cv_submissions.find_one({"id": cv_id}, {"_id": 0})
            if not cv:
                failed.append({"id": cv_id, "error": "Not found"})
                continue
            if not cv.get("deleted_at"):
                failed.append({"id": cv_id, "error": "Not deleted"})
                continue
            if payload.action == "delete":
                await db.cv_submissions.delete_one({"id": cv_id})
            else:
                await db.cv_submissions.update_one({"id": cv_id}, {"$unset": {"deleted_at": ""}})
            succeeded.append(cv_id)
        except Exception as e:
            failed.append({"id": cv_id, "error": str(e)})
    return {"succeeded": succeeded, "failed": failed, "action": payload.action}


@api.post("/trash/leaves/batch")
async def batch_trash_leaves(payload: TrashBatchAction, sess=Depends(get_session)):
    if payload.action not in ("restore", "delete"):
        raise HTTPException(status_code=400, detail="Invalid action")
    succeeded, failed = [], []
    for leave_id in payload.ids:
        try:
            item = await db.leave_requests.find_one({"id": leave_id}, {"_id": 0})
            if not item:
                failed.append({"id": leave_id, "error": "Not found"})
                continue
            if not item.get("deleted_at"):
                failed.append({"id": leave_id, "error": "Not deleted"})
                continue
            if payload.action == "delete":
                await db.leave_requests.delete_one({"id": leave_id})
            else:
                await db.leave_requests.update_one({"id": leave_id}, {"$unset": {"deleted_at": ""}})
            succeeded.append(leave_id)
        except Exception as e:
            failed.append({"id": leave_id, "error": str(e)})
    return {"succeeded": succeeded, "failed": failed, "action": payload.action}


# ==================== Stats ====================
@api.get("/stats")
async def stats(sess=Depends(get_session)):
    cv_pending = await db.cv_submissions.count_documents({"status": "pending", "deleted_at": {"$exists": False}})
    cv_approved = await db.cv_submissions.count_documents({"status": "approved", "deleted_at": {"$exists": False}})
    cv_rejected = await db.cv_submissions.count_documents({"status": "rejected", "deleted_at": {"$exists": False}})
    lv_pending = await db.leave_requests.count_documents({"status": "pending", "deleted_at": {"$exists": False}})
    lv_approved = await db.leave_requests.count_documents({"status": "approved", "deleted_at": {"$exists": False}})
    lv_rejected = await db.leave_requests.count_documents({"status": "rejected", "deleted_at": {"$exists": False}})
    fines_total = await db.fines.count_documents({})
    return {
        "cv": {"pending": cv_pending, "approved": cv_approved, "rejected": cv_rejected},
        "leaves": {"pending": lv_pending, "approved": lv_approved, "rejected": lv_rejected},
        "fines": {"total": fines_total},
    }


# ==================== Connected Users ====================
@api.get("/users", response_model=List[UserStatsOut])
async def list_connected_users(sess=Depends(get_session)):
    """Get currently connected active users with their action stats."""
    now = datetime.now(timezone.utc)
    # Only get active (non-expired) sessions
    users = await db.sessions.find(
        {"expires_at": {"$gt": now.isoformat()}},
        {"_id": 0}
    ).sort("created_at", -1).to_list(500)
    
    # Remove duplicates by username
    seen_usernames = set()
    unique_users = []
    for user in users:
        username = user.get("username")
        if username and username not in seen_usernames:
            seen_usernames.add(username)
            unique_users.append(user)
    
    result = []
    for user in unique_users:
        username = user.get("username")
        if not username:
            continue
        
        # Count CVs approved/rejected BY this user
        cvs_approved = await db.cv_submissions.count_documents({
            "processed_by": username,
            "status": "approved",
            "deleted_at": {"$exists": False}
        })
        cvs_rejected = await db.cv_submissions.count_documents({
            "processed_by": username,
            "status": "rejected",
            "deleted_at": {"$exists": False}
        })
        
        # Count leaves approved/rejected BY this user
        leaves_approved = await db.leave_requests.count_documents({
            "processed_by": username,
            "status": "approved",
            "deleted_at": {"$exists": False}
        })
        leaves_rejected = await db.leave_requests.count_documents({
            "processed_by": username,
            "status": "rejected",
            "deleted_at": {"$exists": False}
        })
        
        # Count fines ISSUED BY this user (match by Discord ID first, fallback to username)
        discord_user_id = user.get("discord_user_id")
        issuer_filter = (
            {"$or": [{"acordata_de_id": discord_user_id}, {"acordata_de": username}]}
            if discord_user_id else {"acordata_de": username}
        )
        fines_paid = await db.fines.count_documents({**issuer_filter, "paid": True})
        fines_unpaid = await db.fines.count_documents({
            "$and": [
                issuer_filter,
                {"$or": [{"paid": False}, {"paid": {"$exists": False}}]},
            ]
        })
        fines_issued_total = await db.fines.count_documents(issuer_filter)
        
        result.append({
            "discord_user_id": user.get("discord_user_id"),
            "username": username,
            "avatar_url": user.get("avatar_url"),
            "cvs_approved": cvs_approved,
            "cvs_rejected": cvs_rejected,
            "leaves_approved": leaves_approved,
            "leaves_rejected": leaves_rejected,
            "fines_paid": fines_paid,
            "fines_unpaid": fines_unpaid,
            "fines_issued_total": fines_issued_total,
        })
    
    return result


# ==================== Fines ====================
@api.get("/fines", response_model=List[FineOut])
async def list_fines(paid: Optional[bool] = None, sess=Depends(get_session)):
    query = {}
    if paid is True:
        query["paid"] = True
    elif paid is False:
        query["$or"] = [{"paid": False}, {"paid": {"$exists": False}}]
    docs = await db.fines.find(query, {"_id": 0}).sort("data", -1).to_list(500)
    # Ensure paid defaults for legacy records
    for d in docs:
        d.setdefault("paid", False)
        d.setdefault("paid_at", None)
        d.setdefault("paid_by", None)
    return docs


class FineCreate(BaseModel):
    target_user_id: str
    rank: Optional[str] = ""
    motiv: str = Field(..., min_length=1, max_length=500)
    suma: str = Field(..., min_length=1, max_length=50)
    termen: Optional[str] = None  # free-form deadline e.g. "până duminică"
    channel_id: Optional[str] = None  # channel where to post the fine


@api.post("/fines", response_model=FineOut)
async def create_fine(payload: FineCreate, sess=Depends(get_session)):
    # Resolve target user info from the approved CVs (deduped)
    cv = await db.cv_submissions.find_one(
        {
            "discord_user_id": payload.target_user_id,
            "status": "approved",
            "deleted_at": {"$exists": False},
        },
        {"_id": 0},
    )
    target_username = cv.get("discord_username") if cv else None
    target_display = (cv.get("nume") if cv else None) or target_username or payload.target_user_id

    fine_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()
    actor = sess.get("username") or "admin"

    fine_doc = {
        "id": fine_id,
        "target_user_id": payload.target_user_id,
        "target_username": target_username or target_display,
        "nume_sanctionat": target_display,
        "rank": payload.rank or "",
        "motiv": payload.motiv,
        "suma": payload.suma,
        "termen": payload.termen,
        "acordata_de": actor,
        "acordata_de_id": sess.get("discord_user_id") or "",
        "data": now_iso,
        "dm_sent": False,
        "paid": False,
        "paid_at": None,
        "paid_by": None,
    }
    await db.fines.insert_one(fine_doc)

    # DM the user
    dm_sent = False
    try:
        dm_create = await discord_bot_request(
            "POST", "/users/@me/channels", json={"recipient_id": payload.target_user_id}
        )
        if dm_create.status_code == 200:
            dm_channel_id = dm_create.json().get("id")
            if dm_channel_id:
                text = (
                    f"⚠️ **Ai primit o amendă pe server!**\n\n"
                    f"**Nume sancționat:** {target_display}\n"
                    f"**Motiv:** {payload.motiv}\n"
                    f"**Suma:** {payload.suma}\n"
                )
                if payload.rank:
                    text += f"**Rank:** {payload.rank}\n"
                if payload.termen:
                    text += f"**Termen:** {payload.termen}\n"
                text += f"**Acordată de:** {actor}\n"
                r = await discord_bot_request(
                    "POST", f"/channels/{dm_channel_id}/messages", json={"content": text}
                )
                dm_sent = r.status_code in (200, 201)
    except Exception as e:
        logger.warning(f"Fine DM failed: {e}")

    if dm_sent:
        await db.fines.update_one({"id": fine_id}, {"$set": {"dm_sent": True}})

    # Post to fine channel (selected) and/or log channel
    settings = await db.settings.find_one({"_id": "main"}) or {}

    def build_embed():
        embed = {
            "title": "⚠️ Amendă Acordată",
            "color": 0xF59E0B,
            "fields": [
                {"name": "Nume sancționat", "value": f"<@{payload.target_user_id}>", "inline": False},
                {"name": "Suma", "value": payload.suma, "inline": True},
                {"name": "Acordată de", "value": actor, "inline": True},
                {"name": "Motiv", "value": payload.motiv[:1024], "inline": False},
            ],
            "footer": {"text": f"DM trimis: {'Da' if dm_sent else 'Nu'}"},
            "timestamp": now_iso,
        }
        if payload.rank:
            embed["fields"].insert(1, {"name": "Rank", "value": payload.rank, "inline": True})
        if payload.termen:
            embed["fields"].append({"name": "Termen", "value": payload.termen, "inline": True})
        return embed

    posted_channels = []
    target_channels = []
    if payload.channel_id:
        target_channels.append(payload.channel_id)
    if settings.get("log_channel_id") and settings["log_channel_id"] not in target_channels:
        target_channels.append(settings["log_channel_id"])

    for ch_id in target_channels:
        try:
            r = await discord_bot_request(
                "POST",
                f"/channels/{ch_id}/messages",
                json={"embeds": [build_embed()]},
            )
            posted_channels.append({"channel_id": ch_id, "ok": r.status_code in (200, 201)})
        except Exception as e:
            posted_channels.append({"channel_id": ch_id, "ok": False, "error": str(e)})

    final = await db.fines.find_one({"id": fine_id}, {"_id": 0})
    return final


@api.post("/fines/{fine_id}/mark-paid", response_model=FineOut)
async def mark_fine_paid(fine_id: str, sess=Depends(get_session)):
    updated = await db.fines.find_one_and_update(
        {"id": fine_id},
        {"$set": {
            "paid": True,
            "paid_at": datetime.now(timezone.utc).isoformat(),
            "paid_by": sess["username"],
        }},
        return_document=True,
        projection={"_id": 0},
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Fine not found")
    updated.setdefault("paid_at", None)
    updated.setdefault("paid_by", None)
    return updated


@api.post("/fines/{fine_id}/mark-unpaid", response_model=FineOut)
async def mark_fine_unpaid(fine_id: str, sess=Depends(get_session)):
    updated = await db.fines.find_one_and_update(
        {"id": fine_id},
        {"$set": {"paid": False, "paid_at": None, "paid_by": None}},
        return_document=True,
        projection={"_id": 0},
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Fine not found")
    return updated


def _parse_amount(suma_str: str) -> float:
    """Extract a numeric amount from a string like '5000 RON', '500k', or '1,500.50 €'."""
    if not suma_str:
        return 0.0
    s = str(suma_str).strip().lower()
    multiplier = 1.0
    if s.endswith("k"):
        multiplier = 1000.0
        s = s[:-1].strip()
    elif s.endswith("m") or s.endswith("mil"):
        multiplier = 1_000_000.0
        s = s.rstrip("ml").strip()
    import re
    # Remove all non-digit/separator chars then normalise
    cleaned = re.sub(r"[^\d.,-]", "", s)
    # If both comma and dot exist, assume comma is thousands separator
    if "," in cleaned and "." in cleaned:
        cleaned = cleaned.replace(",", "")
    else:
        cleaned = cleaned.replace(",", ".")
    try:
        return float(cleaned) * multiplier
    except ValueError:
        return 0.0


@api.get("/fines/summary")
async def fines_summary(sess=Depends(get_session)):
    """Aggregated total owed per user (only unpaid fines)."""
    docs = await db.fines.find({}, {"_id": 0}).to_list(2000)
    per_user = {}
    for d in docs:
        uid = d.get("target_user_id")
        if not uid:
            continue
        is_paid = bool(d.get("paid", False))
        amount = _parse_amount(d.get("suma", ""))
        entry = per_user.setdefault(uid, {
            "target_user_id": uid,
            "target_username": d.get("nume_sanctionat") or d.get("target_username"),
            "total_owed": 0.0,
            "total_paid": 0.0,
            "unpaid_count": 0,
            "paid_count": 0,
        })
        # Use the latest username
        entry["target_username"] = d.get("nume_sanctionat") or entry["target_username"]
        if is_paid:
            entry["total_paid"] += amount
            entry["paid_count"] += 1
        else:
            entry["total_owed"] += amount
            entry["unpaid_count"] += 1
    out = list(per_user.values())
    out.sort(key=lambda x: -x["total_owed"])
    return out


@api.get("/")
async def root():
    return {"service": "discord-bot-dashboard", "status": "ok"}


@api.api_route("/health", methods=["GET", "HEAD"])
async def health():
    """
    Public health endpoint (no auth) for external uptime monitors like UptimeRobot.
    Returns 200 OK if backend is responsive. Also includes Discord bot heartbeat status.
    Use this URL in UptimeRobot to keep the pod awake 24/7.
    """
    bot_online = False
    last_heartbeat = None
    try:
        hb = await db.bot_status.find_one({"_id": "heartbeat"})
        if hb and hb.get("ts"):
            last_heartbeat = hb["ts"]
            try:
                ts = datetime.fromisoformat(hb["ts"].replace("Z", "+00:00"))
                bot_online = (datetime.now(timezone.utc) - ts).total_seconds() < 60
            except Exception:
                bot_online = False
    except Exception:
        pass
    return {
        "status": "ok",
        "service": "discord-bot-dashboard",
        "bot_online": bot_online,
        "bot_last_heartbeat": last_heartbeat,
        "ts": datetime.now(timezone.utc).isoformat(),
    }


# ==================== Bot status ====================
@api.get("/bot/status")
async def bot_status(sess=Depends(get_session)):
    """Returns bot online status based on heartbeat (updated by bot every 10s)."""
    hb = await db.bot_status.find_one({"_id": "heartbeat"})
    if not hb:
        return {"online": False, "last_seen": None}
    last_seen_iso = hb.get("ts")
    try:
        last_seen = datetime.fromisoformat(last_seen_iso)
    except Exception:
        return {"online": False, "last_seen": last_seen_iso}
    age = (datetime.now(timezone.utc) - last_seen).total_seconds()
    return {"online": age < 30, "last_seen": last_seen_iso, "age_seconds": int(age)}


# ==================== Activity feed ====================
@api.get("/activity")
async def activity(limit: int = 10, sess=Depends(get_session)):
    """Combined recent activity across CV, leaves, fines."""
    cvs = await db.cv_submissions.find({}, {"_id": 0}).sort("submitted_at", -1).to_list(limit)
    leaves = await db.leave_requests.find({}, {"_id": 0}).sort("submitted_at", -1).to_list(limit)
    fines = await db.fines.find({}, {"_id": 0}).sort("data", -1).to_list(limit)

    events = []
    for c in cvs:
        events.append({
            "type": "cv",
            "id": c["id"],
            "ts": c.get("submitted_at"),
            "user": c.get("discord_username"),
            "status": c.get("status"),
            "summary": f"CV depus de {c.get('nume', '—')}",
        })
    for lv in leaves:
        events.append({
            "type": "leave",
            "id": lv["id"],
            "ts": lv.get("submitted_at"),
            "user": lv.get("discord_username"),
            "status": lv.get("status"),
            "summary": f"Învoire — {lv.get('data_invoirii', '—')}",
        })
    for f in fines:
        events.append({
            "type": "fine",
            "id": f["id"],
            "ts": f.get("data"),
            "user": f.get("nume_sanctionat"),
            "status": "paid" if f.get("paid") else "unpaid",
            "summary": f"Amendă {f.get('suma', '—')} — {f.get('motiv', '')[:50]}",
        })
    events.sort(key=lambda x: x.get("ts") or "", reverse=True)
    return events[:limit]


# ==================== Members ====================
@api.get("/members")
async def list_members(sess=Depends(get_session)):
    """Return unique approved CV holders (deduplicated by Discord user ID) sorted by rank."""
    cursor = db.cv_submissions.find(
        {"status": "approved", "deleted_at": {"$exists": False}},
        {"_id": 0},
    ).sort("processed_at", -1)
    cvs = await cursor.to_list(length=None)

    # Deduplicate by discord_user_id, keep the most recent approved CV per user
    by_user = {}
    for c in cvs:
        uid = c.get("discord_user_id")
        if not uid:
            continue
        if uid not in by_user:
            by_user[uid] = c

    # Load all member nicknames in one query
    nick_docs = await db.member_meta.find(
        {"discord_user_id": {"$in": list(by_user.keys())}},
        {"_id": 0},
    ).to_list(length=None)
    nick_by_id = {n.get("discord_user_id"): n.get("nickname") for n in nick_docs}

    # ----- Rank resolution from Discord -----
    # Priority: jefe (highest) > subjefe > og > cabron > vato > cholo > chico
    RANK_PRIORITY = {
        "jefe": 7,
        "subjefe": 6,
        "og": 5,
        "cabron": 4,
        "vato": 3,
        "cholo": 2,
        "chico": 1,
    }

    def _normalize_rank_name(s: str) -> str:
        # lowercase, strip spaces/dashes/diacritics-ish
        s = (s or "").lower().strip()
        s = s.replace("-", "").replace("_", "").replace(" ", "")
        s = s.replace("ó", "o").replace("á", "a").replace("é", "e")
        return s

    rank_by_role_id: dict[str, dict] = {}
    member_roles_by_uid: dict[str, list[str]] = {}

    try:
        # Fetch guild roles (color + name + position)
        roles_resp = await discord_bot_request("GET", f"/guilds/{DISCORD_GUILD_ID}/roles")
        if roles_resp.status_code == 200:
            for r in roles_resp.json():
                key = _normalize_rank_name(r.get("name", ""))
                if key in RANK_PRIORITY:
                    color_int = r.get("color", 0) or 0
                    color_hex = f"#{color_int:06x}" if color_int else None
                    rank_by_role_id[r["id"]] = {
                        "name": r.get("name"),
                        "key": key,
                        "priority": RANK_PRIORITY[key],
                        "color": color_hex,
                    }

        # Fetch up to 1000 guild members in one call (paginated otherwise)
        members_resp = await discord_bot_request(
            "GET", f"/guilds/{DISCORD_GUILD_ID}/members?limit=1000"
        )
        if members_resp.status_code == 200:
            for gm in members_resp.json():
                u = gm.get("user") or {}
                uid = u.get("id")
                if uid:
                    member_roles_by_uid[uid] = gm.get("roles", []) or []
    except Exception as e:
        logger.warning(f"Could not fetch Discord ranks for members: {e}")

    def _resolve_rank(uid: str):
        role_ids = member_roles_by_uid.get(uid, [])
        best = None
        for rid in role_ids:
            info = rank_by_role_id.get(rid)
            if info and (best is None or info["priority"] > best["priority"]):
                best = info
        return best

    members = []
    for c in by_user.values():
        uid = c.get("discord_user_id")
        rank = _resolve_rank(uid)
        members.append({
            "id": c.get("id"),
            "discord_user_id": uid,
            "discord_username": c.get("discord_username"),
            "nume": c.get("nume"),
            "nickname": nick_by_id.get(uid),
            "luni_in_oras": c.get("luni_in_oras"),
            "telefon": c.get("telefon"),
            "buletin_url": c.get("buletin_url"),
            "approved_at": c.get("processed_at") or c.get("submitted_at"),
            "processed_by": c.get("processed_by"),
            "rank_name": rank["name"] if rank else None,
            "rank_color": rank["color"] if rank else None,
            "rank_priority": rank["priority"] if rank else 0,
        })

    # Sort: rank desc (jefe first, no-rank last), then by display name asc
    members.sort(key=lambda m: (
        -(m.get("rank_priority") or 0),
        ((m.get("nickname") or m.get("nume") or "")).strip().lower(),
    ))
    return members


class NicknameBody(BaseModel):
    nickname: Optional[str] = None


@api.put("/members/{discord_user_id}/nickname")
async def set_member_nickname(discord_user_id: str, payload: NicknameBody, sess=Depends(get_session)):
    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()
    new_nick = (payload.nickname or "").strip() or None

    if new_nick:
        if len(new_nick) > 60:
            raise HTTPException(status_code=400, detail="Porecla este prea lungă (max 60 caractere).")
        await db.member_meta.update_one(
            {"discord_user_id": discord_user_id},
            {"$set": {
                "discord_user_id": discord_user_id,
                "nickname": new_nick,
                "updated_by": actor,
                "updated_at": now_iso,
            }},
            upsert=True,
        )
    else:
        await db.member_meta.delete_one({"discord_user_id": discord_user_id})

    return {"ok": True, "discord_user_id": discord_user_id, "nickname": new_nick}


class RemoveMemberBody(BaseModel):
    reason: Optional[str] = None
    kick: bool = False  # If True, kick the user from the guild


@api.post("/members/{discord_user_id}/remove")
async def remove_member(discord_user_id: str, payload: RemoveMemberBody, sess=Depends(get_session)):
    """
    Remove a member: marks their CV(s) as rejected (so they lose member status),
    removes the member role and reverts to entry role, optionally kicks them from the guild.
    """
    cvs = await db.cv_submissions.find(
        {"discord_user_id": discord_user_id, "status": "approved", "deleted_at": {"$exists": False}},
        {"_id": 0},
    ).to_list(length=None)

    if not cvs:
        raise HTTPException(status_code=404, detail="Member has no approved CV.")

    settings = await db.settings.find_one({"_id": "main"}) or {}
    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()

    # Mark CVs as rejected with a special marker
    for cv in cvs:
        await db.cv_submissions.update_one(
            {"id": cv["id"]},
            {"$set": {
                "status": "rejected",
                "processed_at": now_iso,
                "processed_by": actor,
                "removal_reason": payload.reason or "Scos manual din echipă",
            }}
        )

    # Try to swap roles in Discord guild
    role_actions = {"removed_member_role": False, "added_entry_role": False, "kicked": False}
    member_role_id = settings.get("member_role_id")
    entry_role_id = settings.get("entry_role_id")

    if member_role_id:
        r = await discord_bot_request(
            "DELETE",
            f"/guilds/{DISCORD_GUILD_ID}/members/{discord_user_id}/roles/{member_role_id}",
        )
        role_actions["removed_member_role"] = r.status_code in (200, 204)

    if entry_role_id and not payload.kick:
        r = await discord_bot_request(
            "PUT",
            f"/guilds/{DISCORD_GUILD_ID}/members/{discord_user_id}/roles/{entry_role_id}",
        )
        role_actions["added_entry_role"] = r.status_code in (200, 204)

    if payload.kick:
        r = await discord_bot_request(
            "DELETE",
            f"/guilds/{DISCORD_GUILD_ID}/members/{discord_user_id}",
        )
        role_actions["kicked"] = r.status_code in (200, 204)

    # DM the user with the reason
    try:
        dm_create = await discord_bot_request(
            "POST", "/users/@me/channels", json={"recipient_id": discord_user_id}
        )
        if dm_create.status_code == 200:
            dm_channel_id = dm_create.json().get("id")
            if dm_channel_id:
                text = (
                    "❌ **Ai fost scos din echipă.**\n"
                    f"**Motiv:** {payload.reason or 'Nespecificat'}\n"
                )
                if payload.kick:
                    text += "\nAi fost și dat afară de pe server."
                await discord_bot_request(
                    "POST",
                    f"/channels/{dm_channel_id}/messages",
                    json={"content": text},
                )
    except Exception as e:
        logger.warning(f"DM remove failed: {e}")

    # Log to log channel
    if settings.get("log_channel_id"):
        try:
            embed = {
                "title": "🗑️ Membru scos din echipă",
                "color": 0xEF4444,
                "fields": [
                    {"name": "Membru", "value": f"<@{discord_user_id}>", "inline": True},
                    {"name": "Scos de", "value": actor, "inline": True},
                    {"name": "Motiv", "value": payload.reason or "—", "inline": False},
                    {"name": "Kick server", "value": "Da" if payload.kick else "Nu", "inline": True},
                ],
                "timestamp": now_iso,
            }
            await discord_bot_request(
                "POST",
                f"/channels/{settings['log_channel_id']}/messages",
                json={"embeds": [embed]},
            )
        except Exception as e:
            logger.warning(f"Log channel write failed: {e}")

    await db.activity_log.insert_one({
        "type": "member_removed",
        "discord_user_id": discord_user_id,
        "by": actor,
        "reason": payload.reason,
        "kick": payload.kick,
        "ts": now_iso,
    })

    return {"ok": True, **role_actions, "cvs_marked": len(cvs)}


# ==================== Weekly Tasks ====================
class TaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field(..., min_length=1, max_length=2000)
    deadline: Optional[str] = None  # free-form text e.g. "Duminică 23:59"
    assignee_user_ids: List[str]  # Discord user IDs of members
    channel_id: Optional[str] = None  # Channel to also announce in


@api.post("/tasks")
async def create_task(payload: TaskCreate, sess=Depends(get_session)):
    if not payload.assignee_user_ids:
        raise HTTPException(status_code=400, detail="Cel puțin un destinatar este necesar.")

    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()
    task_id = str(uuid.uuid4())

    # Resolve member info from CVs
    cvs = await db.cv_submissions.find(
        {
            "discord_user_id": {"$in": payload.assignee_user_ids},
            "status": "approved",
            "deleted_at": {"$exists": False},
        },
        {"_id": 0},
    ).to_list(length=None)
    name_by_id = {c.get("discord_user_id"): c.get("nume") for c in cvs}
    username_by_id = {c.get("discord_user_id"): c.get("discord_username") for c in cvs}

    # Send DM to each assignee
    delivery = []
    for uid in payload.assignee_user_ids:
        ok = False
        err = None
        dm_channel_id = None
        dm_message_id = None
        try:
            dm_create = await discord_bot_request(
                "POST", "/users/@me/channels", json={"recipient_id": uid}
            )
            if dm_create.status_code == 200:
                dm_channel_id = dm_create.json().get("id")
                personalized = (
                    f"📋 **Task săptămânal — {payload.title}**\n\n"
                    f"Salut, **{name_by_id.get(uid, 'membru')}**! Ai primit un task nou:\n\n"
                    f"{payload.description}\n"
                )
                if payload.deadline:
                    personalized += f"\n⏰ **Termen:** {payload.deadline}\n"
                personalized += f"\n_— Acordat de {actor}_"
                msg = await discord_bot_request(
                    "POST",
                    f"/channels/{dm_channel_id}/messages",
                    json={"content": personalized},
                )
                ok = msg.status_code in (200, 201)
                if ok:
                    try:
                        dm_message_id = msg.json().get("id")
                    except Exception:
                        dm_message_id = None
                if not ok:
                    err = f"send_failed_{msg.status_code}"
            else:
                err = f"dm_create_{dm_create.status_code}"
        except Exception as e:
            err = str(e)
        delivery.append({
            "discord_user_id": uid,
            "discord_username": username_by_id.get(uid),
            "nume": name_by_id.get(uid),
            "dm_sent": ok,
            "error": err,
            "dm_channel_id": dm_channel_id,
            "dm_message_id": dm_message_id,
        })

    # Channel announcement
    channel_announcement = None
    if payload.channel_id:
        mentions = " ".join([f"<@{uid}>" for uid in payload.assignee_user_ids])
        names_line = ", ".join(
            [name_by_id.get(uid) or username_by_id.get(uid) or f"<@{uid}>" for uid in payload.assignee_user_ids]
        )
        embed = {
            "title": f"📋 Task săptămânal — {payload.title}",
            "description": payload.description,
            "color": 0x10B981,
            "fields": [
                {"name": "Membri", "value": names_line[:1024] or "—", "inline": False},
            ],
            "footer": {"text": f"Acordat de {actor}"},
            "timestamp": now_iso,
        }
        if payload.deadline:
            embed["fields"].append({"name": "Termen", "value": payload.deadline, "inline": True})
        try:
            r = await discord_bot_request(
                "POST",
                f"/channels/{payload.channel_id}/messages",
                json={"content": mentions, "embeds": [embed]},
            )
            ok_ch = r.status_code in (200, 201)
            ch_message_id = None
            if ok_ch:
                try:
                    ch_message_id = r.json().get("id")
                except Exception:
                    ch_message_id = None
            channel_announcement = {"ok": ok_ch, "status": r.status_code, "message_id": ch_message_id}
        except Exception as e:
            channel_announcement = {"ok": False, "error": str(e)}

    # Persist task
    task_doc = {
        "id": task_id,
        "title": payload.title,
        "description": payload.description,
        "deadline": payload.deadline,
        "created_by": actor,
        "created_at": now_iso,
        "channel_id": payload.channel_id,
        "channel_announcement": channel_announcement,
        "assignees": delivery,
    }
    await db.weekly_tasks.insert_one(task_doc)
    return task_doc


@api.get("/tasks")
async def list_tasks(limit: int = 50, sess=Depends(get_session)):
    cursor = db.weekly_tasks.find({}, {"_id": 0}).sort("created_at", -1).limit(limit)
    return await cursor.to_list(length=limit)


@api.delete("/tasks/{task_id}")
async def delete_task(task_id: str, sess=Depends(get_session)):
    r = await db.weekly_tasks.delete_one({"id": task_id})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Task not found")
    return {"ok": True}


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, min_length=1, max_length=2000)
    deadline: Optional[str] = None  # pass empty string to clear
    add_assignee_user_ids: Optional[List[str]] = None  # extra discord user ids to add


async def _get_bot_user_id_cached() -> Optional[str]:
    try:
        r = await discord_bot_request("GET", "/users/@me")
        if r.status_code == 200:
            return r.json().get("id")
    except Exception as e:
        logger.warning(f"Could not fetch bot user id: {e}")
    return None


async def _refresh_task_channel_embed(task_id: str, editor: Optional[str] = None, search_title: Optional[str] = None) -> dict:
    """Rebuild and PATCH the channel announcement embed for a task using current DB state
    (includes paid assignees). Backfills `channel_announcement.message_id` if missing by
    searching the channel for the bot's matching embed.
    `search_title` is used for backfill lookup if the title changed (pass the OLD title)."""
    out = {"channel_edited": None, "channel_backfilled": False, "skipped": False}
    task = await db.weekly_tasks.find_one({"id": task_id}, {"_id": 0})
    if not task:
        out["skipped"] = True
        return out
    ch_id = task.get("channel_id")
    if not ch_id:
        out["skipped"] = True
        return out

    ch_msg_id = (task.get("channel_announcement") or {}).get("message_id")

    # Backfill: search channel for the bot's announcement matching old or current title
    if not ch_msg_id:
        bot_user_id = await _get_bot_user_id_cached()
        title_to_match = search_title or task.get("title") or ""
        try:
            r = await discord_bot_request("GET", f"/channels/{ch_id}/messages?limit=100")
            if r.status_code == 200 and bot_user_id:
                target_prefix = f"📋 Task săptămânal — {title_to_match}".strip()
                paid_prefix = f"✅ Task plătit — {title_to_match}".strip()
                for m in r.json():
                    if (m.get("author") or {}).get("id") != bot_user_id:
                        continue
                    for e in (m.get("embeds") or []):
                        t = (e.get("title") or "").strip()
                        if t.startswith(target_prefix) or t == target_prefix or t.startswith(paid_prefix):
                            ch_msg_id = m.get("id")
                            break
                    if ch_msg_id:
                        break
            if ch_msg_id:
                out["channel_backfilled"] = True
                await db.weekly_tasks.update_one(
                    {"id": task_id},
                    {"$set": {"channel_announcement.message_id": ch_msg_id, "channel_announcement.ok": True}},
                )
        except Exception as e:
            logger.warning(f"Channel backfill search failed: {e}")

    if not ch_msg_id:
        out["skipped"] = True
        return out

    assignees = task.get("assignees") or []
    paid_list = [a for a in assignees if a.get("paid")]
    paid_count = len(paid_list)
    total_count = len(assignees)
    all_paid = paid_count == total_count and total_count > 0

    names_line = ", ".join([
        a.get("nume") or a.get("discord_username") or f"<@{a.get('discord_user_id')}>"
        for a in assignees
    ])

    paid_names_line = ", ".join([
        a.get("nume") or a.get("discord_username") or f"<@{a.get('discord_user_id')}>"
        for a in paid_list
    ]) if paid_list else "—"

    embed_title = f"📋 Task săptămânal — {task.get('title') or ''}"
    if all_paid:
        embed_title = f"✅ Task plătit — {task.get('title') or ''}"

    footer_parts = [f"Acordat de {task.get('created_by') or 'admin'}"]
    if editor:
        footer_parts.append(f"Actualizat de {editor}")

    embed = {
        "title": embed_title,
        "description": task.get("description") or "",
        "color": (0x10B981 if not all_paid else 0x059669),
        "fields": [
            {"name": "Membri", "value": (names_line[:1024] or "—"), "inline": False},
            {"name": f"Plătit ({paid_count}/{total_count})", "value": paid_names_line[:1024], "inline": False},
        ],
        "footer": {"text": " • ".join(footer_parts)},
        "timestamp": task.get("created_at") or datetime.now(timezone.utc).isoformat(),
    }
    if task.get("deadline"):
        embed["fields"].append({"name": "Termen", "value": task["deadline"], "inline": True})

    mentions = " ".join([f"<@{a.get('discord_user_id')}>" for a in assignees if a.get("discord_user_id")])
    try:
        r = await discord_bot_request(
            "PATCH",
            f"/channels/{ch_id}/messages/{ch_msg_id}",
            json={"content": mentions, "embeds": [embed]},
        )
        out["channel_edited"] = r.status_code in (200, 201)
    except Exception as e:
        logger.warning(f"Channel embed refresh failed: {e}")
        out["channel_edited"] = False
    return out


@api.patch("/tasks/{task_id}")
async def update_task(task_id: str, payload: TaskUpdate, sess=Depends(get_session)):
    """Edit a task's title/description/deadline. Edits all existing Discord messages
    (channel announcement + each DM) in place — does NOT send new messages."""
    task = await db.weekly_tasks.find_one({"id": task_id}, {"_id": 0})
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()

    new_title = payload.title.strip() if payload.title is not None else task.get("title")
    new_desc = payload.description.strip() if payload.description is not None else task.get("description")
    # deadline: None means "not provided", empty string means "clear it"
    if payload.deadline is None:
        new_deadline = task.get("deadline")
    else:
        new_deadline = payload.deadline.strip() or None

    if not new_title or not new_desc:
        raise HTTPException(status_code=400, detail="Titlu și descriere sunt obligatorii.")

    # Persist updates
    await db.weekly_tasks.update_one(
        {"id": task_id},
        {"$set": {
            "title": new_title,
            "description": new_desc,
            "deadline": new_deadline,
            "edited_at": now_iso,
            "edited_by": actor,
        }},
    )

    edits = {"channel_edited": None, "dm_edited": 0, "dm_failed": 0, "dm_skipped": 0, "dm_backfilled": 0, "channel_backfilled": False}

    old_title = task.get("title") or ""

    async def _get_bot_user_id() -> Optional[str]:
        return await _get_bot_user_id_cached()

    bot_user_id = await _get_bot_user_id()

    async def _find_dm_message_id(dm_channel_id: str) -> Optional[str]:
        """Search the DM channel for the bot's task message. Match by prefix
        `📋 **Task săptămânal — ` (the title in DM may already have been edited).
        If multiple matches, pick the one closest in time to task.created_at."""
        if not (dm_channel_id and bot_user_id):
            return None
        try:
            r = await discord_bot_request("GET", f"/channels/{dm_channel_id}/messages?limit=100")
            if r.status_code != 200:
                return None
            generic_prefix = "📋 **Task săptămânal — "
            old_title_prefix = f"📋 **Task săptămânal — {old_title}**"
            desc_snippet = (task.get("description") or "")[:60]
            created_at = task.get("created_at") or ""
            candidates = []
            for m in r.json():
                if (m.get("author") or {}).get("id") != bot_user_id:
                    continue
                content = m.get("content") or ""
                if not content.startswith(generic_prefix):
                    continue
                score = 0
                if content.startswith(old_title_prefix):
                    score += 100
                if desc_snippet and desc_snippet in content:
                    score += 50
                candidates.append((score, m.get("timestamp") or "", m.get("id")))
            if not candidates:
                return None
            # Highest score first, then nearest timestamp to created_at
            def _key(c):
                score, ts, _mid = c
                # ts is ISO date string; lexicographic comparison ok for ISO 8601
                # we want score desc, abs-diff from created_at asc → emulate with negative score
                return (-score, abs((ts or "") < created_at) if False else 0)
            candidates.sort(key=lambda c: (-c[0]))
            return candidates[0][2]
        except Exception as e:
            logger.warning(f"DM backfill search failed: {e}")
            return None

    async def _ensure_dm_channel_id(uid: str) -> Optional[str]:
        try:
            r = await discord_bot_request("POST", "/users/@me/channels", json={"recipient_id": uid})
            if r.status_code == 200:
                return r.json().get("id")
        except Exception as e:
            logger.warning(f"DM channel open failed for {uid}: {e}")
        return None

    # ----- Add NEW members to the task (send fresh DMs) -----
    add_ids = [str(u) for u in (payload.add_assignee_user_ids or []) if u]
    existing_ids = {a.get("discord_user_id") for a in (task.get("assignees") or [])}
    new_ids = [uid for uid in add_ids if uid and uid not in existing_ids]
    edits["dm_new_sent"] = 0
    edits["dm_new_failed"] = 0
    if new_ids:
        # Look up name/username for added members from CVs (most-recent approved CV per user)
        from_cv = await db.cv_submissions.find(
            {"discord_user_id": {"$in": new_ids}, "status": "approved"},
            {"_id": 0, "discord_user_id": 1, "discord_username": 1, "nume": 1, "processed_at": 1},
        ).sort("processed_at", -1).to_list(length=None)
        name_by_id: dict[str, str] = {}
        username_by_id: dict[str, str] = {}
        for c in from_cv:
            uid = c.get("discord_user_id")
            if uid and uid not in name_by_id:
                name_by_id[uid] = c.get("nume") or ""
                username_by_id[uid] = c.get("discord_username") or ""

        new_assignees: list[dict] = []
        for uid in new_ids:
            dm_channel_id = None
            dm_message_id = None
            sent = False
            err = None
            try:
                dm_create = await discord_bot_request(
                    "POST", "/users/@me/channels", json={"recipient_id": uid}
                )
                if dm_create.status_code == 200:
                    dm_channel_id = dm_create.json().get("id")
                    personalized = (
                        f"📋 **Task săptămânal — {new_title}**\n\n"
                        f"Salut, **{name_by_id.get(uid, 'membru')}**! Ai primit un task nou:\n\n"
                        f"{new_desc}\n"
                    )
                    if new_deadline:
                        personalized += f"\n⏰ **Termen:** {new_deadline}\n"
                    personalized += f"\n_— Acordat de {actor}_"
                    msg = await discord_bot_request(
                        "POST",
                        f"/channels/{dm_channel_id}/messages",
                        json={"content": personalized},
                    )
                    sent = msg.status_code in (200, 201)
                    if sent:
                        try:
                            dm_message_id = msg.json().get("id")
                        except Exception:
                            dm_message_id = None
                    else:
                        err = f"send_failed_{msg.status_code}"
                else:
                    err = f"dm_create_{dm_create.status_code}"
            except Exception as e:
                err = str(e)

            if sent:
                edits["dm_new_sent"] += 1
            else:
                edits["dm_new_failed"] += 1

            new_assignees.append({
                "discord_user_id": uid,
                "discord_username": username_by_id.get(uid),
                "nume": name_by_id.get(uid),
                "dm_sent": sent,
                "error": err,
                "dm_channel_id": dm_channel_id,
                "dm_message_id": dm_message_id,
                "paid": False,
            })

        if new_assignees:
            await db.weekly_tasks.update_one(
                {"id": task_id},
                {"$push": {"assignees": {"$each": new_assignees}}},
            )
            # Refresh local task snapshot so the channel embed lists added members
            task = await db.weekly_tasks.find_one({"id": task_id}, {"_id": 0})

    # Refresh channel announcement embed (handles backfill + includes paid info + new members)
    refresh = await _refresh_task_channel_embed(task_id, editor=actor, search_title=old_title)
    edits["channel_edited"] = refresh.get("channel_edited")
    edits["channel_backfilled"] = bool(refresh.get("channel_backfilled"))
    ch_id = task.get("channel_id")

    # Edit DM messages. Backfill missing channel/message IDs by searching DM history.
    just_added = set(new_ids)  # already received a fresh DM above
    assignees = task.get("assignees") or []
    for idx, a in enumerate(assignees):
        uid = a.get("discord_user_id")
        if uid in just_added:
            # Just sent fresh DM above; no need to PATCH it
            continue
        dm_ch = a.get("dm_channel_id")
        dm_msg = a.get("dm_message_id")

        # Backfill DM channel ID if missing
        if not dm_ch and uid:
            dm_ch = await _ensure_dm_channel_id(uid)

        # Backfill DM message ID if missing
        if dm_ch and not dm_msg:
            dm_msg = await _find_dm_message_id(dm_ch)

        if not (dm_ch and dm_msg):
            edits["dm_skipped"] += 1
            continue

        # Persist backfilled IDs so future edits skip the search
        if (not a.get("dm_channel_id")) or (not a.get("dm_message_id")):
            edits["dm_backfilled"] += 1
            await db.weekly_tasks.update_one(
                {"id": task_id},
                {"$set": {
                    f"assignees.{idx}.dm_channel_id": dm_ch,
                    f"assignees.{idx}.dm_message_id": dm_msg,
                }},
            )

        try:
            personalized = (
                f"📋 **Task săptămânal — {new_title}**\n\n"
                f"Salut, **{a.get('nume') or 'membru'}**! Task-ul tău:\n\n"
                f"{new_desc}\n"
            )
            if new_deadline:
                personalized += f"\n⏰ **Termen:** {new_deadline}\n"
            personalized += f"\n_— Acordat de {task.get('created_by') or actor} (editat de {actor})_"
            r = await discord_bot_request(
                "PATCH",
                f"/channels/{dm_ch}/messages/{dm_msg}",
                json={"content": personalized},
            )
            if r.status_code in (200, 201):
                edits["dm_edited"] += 1
            else:
                edits["dm_failed"] += 1
        except Exception as e:
            logger.warning(f"DM edit failed for {uid}: {e}")
            edits["dm_failed"] += 1

    updated = await db.weekly_tasks.find_one({"id": task_id}, {"_id": 0})
    return {"task": updated, "edits": edits}


@api.post("/tasks/{task_id}/assignees/{discord_user_id}/toggle-paid")
async def toggle_task_paid(task_id: str, discord_user_id: str, sess=Depends(get_session)):
    """Mark a member's task as paid/unpaid. Sends DM on mark-paid."""
    task = await db.weekly_tasks.find_one({"id": task_id}, {"_id": 0})
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    assignees = task.get("assignees") or []
    target = next((a for a in assignees if a.get("discord_user_id") == discord_user_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Assignee not found on this task")

    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()
    new_paid = not bool(target.get("paid"))

    # Update the specific assignee inside the array
    await db.weekly_tasks.update_one(
        {"id": task_id, "assignees.discord_user_id": discord_user_id},
        {"$set": {
            "assignees.$.paid": new_paid,
            "assignees.$.paid_at": now_iso if new_paid else None,
            "assignees.$.paid_by": actor if new_paid else None,
        }},
    )

    # DM the user only when marking as paid
    dm_sent = False
    if new_paid:
        try:
            dm_create = await discord_bot_request(
                "POST", "/users/@me/channels", json={"recipient_id": discord_user_id}
            )
            if dm_create.status_code == 200:
                dm_channel_id = dm_create.json().get("id")
                if dm_channel_id:
                    text = (
                        f"✅ **Ai plătit task-ul săptămânal: {task.get('title', '—')}**\n\n"
                        f"Mulțumim! Task-ul tău a fost marcat ca plătit de **{actor}**.\n"
                    )
                    if task.get("description"):
                        snippet = task["description"][:200]
                        if len(task["description"]) > 200:
                            snippet += "..."
                        text += f"\n_Detalii task:_ {snippet}"
                    msg = await discord_bot_request(
                        "POST",
                        f"/channels/{dm_channel_id}/messages",
                        json={"content": text},
                    )
                    dm_sent = msg.status_code in (200, 201)
        except Exception as e:
            logger.warning(f"Paid DM failed: {e}")

    # Refresh channel announcement embed to show updated "Plătit" list
    try:
        await _refresh_task_channel_embed(task_id, editor=actor)
    except Exception as e:
        logger.warning(f"Channel refresh on toggle-paid failed: {e}")

    # Log to log channel
    settings = await db.settings.find_one({"_id": "main"}) or {}
    if settings.get("log_channel_id"):
        try:
            embed = {
                "title": ("💰 Task plătit" if new_paid else "↩️ Task marcat ca neplătit"),
                "color": (0x10B981 if new_paid else 0x6366F1),
                "fields": [
                    {"name": "Task", "value": task.get("title", "—"), "inline": False},
                    {"name": "Membru", "value": f"<@{discord_user_id}>", "inline": True},
                    {"name": "Acțiune de", "value": actor, "inline": True},
                ],
                "timestamp": now_iso,
            }
            await discord_bot_request(
                "POST",
                f"/channels/{settings['log_channel_id']}/messages",
                json={"embeds": [embed]},
            )
        except Exception as e:
            logger.warning(f"Log channel paid task: {e}")

    return {
        "ok": True,
        "paid": new_paid,
        "paid_at": now_iso if new_paid else None,
        "paid_by": actor if new_paid else None,
        "dm_sent": dm_sent,
    }


# ==================== Attendance / Prezențe ====================
class AttendanceEntry(BaseModel):
    discord_user_id: str
    discord_username: Optional[str] = None
    nume: Optional[str] = None
    status: str  # "present" | "absent"


class AttendanceCreate(BaseModel):
    title: Optional[str] = None
    note: Optional[str] = None
    channel_id: Optional[str] = None
    entries: List[AttendanceEntry]


async def _active_leave_user_ids() -> set[str]:
    """Returns the set of discord_user_id values that currently have an active leave."""
    try:
        docs = await db.leave_requests.find(
            {"status": "approved", "deleted_at": {"$exists": False}},
            {"_id": 0, "discord_user_id": 1, "data_invoirii": 1, "perioada": 1},
        ).to_list(2000)
    except Exception as e:
        logger.warning(f"Could not fetch leaves for attendance tagging: {e}")
        return set()
    active: set[str] = set()
    for d in docs:
        if get_leave_status(d) == "active":
            uid = d.get("discord_user_id")
            if uid:
                active.add(str(uid))
    return active


@api.post("/attendance")
async def create_attendance(payload: AttendanceCreate, sess=Depends(get_session)):
    if not payload.entries:
        raise HTTPException(status_code=400, detail="Lista de prezență este goală.")

    valid_status = {"present", "absent"}
    for e in payload.entries:
        if e.status not in valid_status:
            raise HTTPException(status_code=400, detail=f"Status invalid: {e.status}")

    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()
    report_id = str(uuid.uuid4())

    present = [e for e in payload.entries if e.status == "present"]
    absent = [e for e in payload.entries if e.status == "absent"]

    doc = {
        "id": report_id,
        "title": payload.title or "Raport prezență",
        "note": payload.note,
        "channel_id": payload.channel_id,
        "created_by": actor,
        "created_at": now_iso,
        "entries": [e.model_dump() for e in payload.entries],
        "present_count": len(present),
        "absent_count": len(absent),
    }
    await db.attendance_reports.insert_one(doc)

    channel_result = None
    discord_message_id = None
    if payload.channel_id:
        active_leave_ids = await _active_leave_user_ids()

        def name_of(e):
            return e.nume or e.discord_username or f"<@{e.discord_user_id}>"

        def fmt(e):
            tag = " *(învoit)*" if e.discord_user_id in active_leave_ids else ""
            return f"• {name_of(e)} (<@{e.discord_user_id}>){tag}"

        present_lines = [fmt(e) for e in present] or ["_— niciunul —_"]
        absent_lines = [fmt(e) for e in absent] or ["_— niciunul —_"]

        # Trim to Discord field limit of 1024 chars
        def trim(lines):
            text = "\n".join(lines)
            if len(text) > 1024:
                text = text[:1000] + "\n_…trunchiat_"
            return text

        embed = {
            "title": f"📋 {payload.title or 'Raport prezență'}",
            "color": 0x10B981,
            "fields": [
                {"name": f"✅ Prezenți ({len(present)})", "value": trim(present_lines), "inline": False},
                {"name": f"❌ Absenți ({len(absent)})", "value": trim(absent_lines), "inline": False},
            ],
            "footer": {"text": f"Întocmit de {actor}"},
            "timestamp": now_iso,
        }
        if payload.note:
            embed["description"] = payload.note[:2000]

        try:
            r = await discord_bot_request(
                "POST",
                f"/channels/{payload.channel_id}/messages",
                json={"embeds": [embed]},
            )
            ok = r.status_code in (200, 201)
            channel_result = {"ok": ok, "status": r.status_code}
            if ok:
                try:
                    discord_message_id = str(r.json().get("id"))
                except Exception:
                    discord_message_id = None
        except Exception as e:
            channel_result = {"ok": False, "error": str(e)}

    await db.attendance_reports.update_one(
        {"id": report_id},
        {"$set": {"channel_result": channel_result, "channel_message_id": discord_message_id}},
    )

    final = await db.attendance_reports.find_one({"id": report_id}, {"_id": 0})
    return final


class AttendanceUpdate(BaseModel):
    title: Optional[str] = None
    note: Optional[str] = None
    entries: Optional[List[AttendanceEntry]] = None


@api.patch("/attendance/{report_id}")
async def update_attendance(report_id: str, payload: AttendanceUpdate, sess=Depends(get_session)):
    report = await db.attendance_reports.find_one({"id": report_id}, {"_id": 0})
    if not report:
        raise HTTPException(status_code=404, detail="Raport negăsit.")

    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()

    update_data = {"updated_at": now_iso, "updated_by": actor}
    if payload.title is not None:
        update_data["title"] = payload.title or "Raport prezență"
    if payload.note is not None:
        update_data["note"] = payload.note or None
    if payload.entries is not None:
        valid_status = {"present", "absent"}
        for e in payload.entries:
            if e.status not in valid_status:
                raise HTTPException(status_code=400, detail=f"Status invalid: {e.status}")
        entries_dump = [e.model_dump() for e in payload.entries]
        update_data["entries"] = entries_dump
        update_data["present_count"] = sum(1 for e in entries_dump if e["status"] == "present")
        update_data["absent_count"] = sum(1 for e in entries_dump if e["status"] == "absent")

    await db.attendance_reports.update_one({"id": report_id}, {"$set": update_data})
    updated = await db.attendance_reports.find_one({"id": report_id}, {"_id": 0})

    # Try to edit the Discord message if it exists, else send a new one
    msg_id = updated.get("channel_message_id")
    ch_id = updated.get("channel_id")
    edit_result = None
    if ch_id:
        entries = updated.get("entries") or []
        present = [e for e in entries if e.get("status") == "present"]
        absent = [e for e in entries if e.get("status") == "absent"]
        active_leave_ids = await _active_leave_user_ids()

        def name_of(e):
            return e.get("nume") or e.get("discord_username") or f"<@{e.get('discord_user_id')}>"

        def fmt(e):
            tag = " *(învoit)*" if e.get("discord_user_id") in active_leave_ids else ""
            return f"• {name_of(e)} (<@{e.get('discord_user_id')}>){tag}"

        present_lines = [fmt(e) for e in present] or ["_— niciunul —_"]
        absent_lines = [fmt(e) for e in absent] or ["_— niciunul —_"]

        def trim(lines):
            text = "\n".join(lines)
            if len(text) > 1024:
                text = text[:1000] + "\n_…trunchiat_"
            return text

        embed = {
            "title": f"📋 {updated.get('title') or 'Raport prezență'}",
            "color": 0x10B981,
            "fields": [
                {"name": f"✅ Prezenți ({len(present)})", "value": trim(present_lines), "inline": False},
                {"name": f"❌ Absenți ({len(absent)})", "value": trim(absent_lines), "inline": False},
            ],
            "footer": {"text": f"Editat de {actor}"},
            "timestamp": now_iso,
        }
        if updated.get("note"):
            embed["description"] = updated["note"][:2000]

        try:
            if msg_id:
                # Edit existing message
                r = await discord_bot_request(
                    "PATCH",
                    f"/channels/{ch_id}/messages/{msg_id}",
                    json={"embeds": [embed]},
                )
                ok = r.status_code in (200, 201)
                edit_result = {"ok": ok, "status": r.status_code, "mode": "edit"}
                if not ok:
                    logger.warning(f"Attendance edit msg failed [{r.status_code}]: {r.text}")
                    # Fall back to sending a new message if edit fails
                    embed["footer"] = {"text": f"Actualizare raport vechi — editat de {actor}"}
                    r2 = await discord_bot_request(
                        "POST",
                        f"/channels/{ch_id}/messages",
                        json={"embeds": [embed]},
                    )
                    if r2.status_code in (200, 201):
                        try:
                            new_msg_id = str(r2.json().get("id"))
                            await db.attendance_reports.update_one(
                                {"id": report_id},
                                {"$set": {"channel_message_id": new_msg_id}},
                            )
                            edit_result = {"ok": True, "status": r2.status_code, "mode": "repost"}
                        except Exception:
                            edit_result = {"ok": True, "status": r2.status_code, "mode": "repost_no_id"}
            else:
                # No original message_id — send a fresh message (older report)
                embed["footer"] = {"text": f"Actualizare raport — {actor}"}
                r = await discord_bot_request(
                    "POST",
                    f"/channels/{ch_id}/messages",
                    json={"embeds": [embed]},
                )
                if r.status_code in (200, 201):
                    try:
                        new_msg_id = str(r.json().get("id"))
                        await db.attendance_reports.update_one(
                            {"id": report_id},
                            {"$set": {"channel_message_id": new_msg_id}},
                        )
                    except Exception:
                        new_msg_id = None
                    edit_result = {"ok": True, "status": r.status_code, "mode": "first_post"}
                else:
                    edit_result = {"ok": False, "status": r.status_code, "mode": "first_post_failed"}
                    logger.warning(f"Attendance first-post failed [{r.status_code}]: {r.text}")
        except Exception as e:
            logger.error(f"Attendance edit exception: {e}")
            edit_result = {"ok": False, "error": str(e)}

    updated["edit_result"] = edit_result
    return updated


@api.get("/attendance")
async def list_attendance(limit: int = 50, sess=Depends(get_session)):
    cursor = db.attendance_reports.find({}, {"_id": 0}).sort("created_at", -1).limit(limit)
    return await cursor.to_list(length=limit)


@api.delete("/attendance/{report_id}")
async def delete_attendance(report_id: str, sess=Depends(get_session)):
    r = await db.attendance_reports.delete_one({"id": report_id})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Report not found")
    return {"ok": True}


# ==================== Acțiuni (events with photo) ====================
ALLOWED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp"}
MAX_IMAGE_SIZE = 10 * 1024 * 1024  # 10 MB


@api.post("/actions")
async def create_action(
    locatie: str = Form(...),
    total_cules: Optional[str] = Form(None),
    note: Optional[str] = Form(None),
    channel_id: Optional[str] = Form(None),
    member_ids: str = Form(""),  # comma-separated discord user IDs
    photo: UploadFile = File(...),
    sess=Depends(get_session),
):
    # Validate image
    ext = Path(photo.filename or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"Format imagine invalid: {ext}. Acceptate: png, jpg, jpeg, gif, webp.")
    data = await photo.read()
    if len(data) > MAX_IMAGE_SIZE:
        raise HTTPException(status_code=400, detail="Imagine prea mare (max 10 MB).")

    action_id = str(uuid.uuid4())
    filename = f"action_{action_id}{ext}"
    file_path = UPLOADS_DIR / filename
    file_path.write_bytes(data)

    # Resolve members
    ids = [s.strip() for s in member_ids.split(",") if s.strip()]
    members_data = []
    if ids:
        cvs = await db.cv_submissions.find(
            {
                "discord_user_id": {"$in": ids},
                "status": "approved",
                "deleted_at": {"$exists": False},
            },
            {"_id": 0},
        ).to_list(length=None)
        by_id = {}
        for c in cvs:
            uid = c.get("discord_user_id")
            if uid and uid not in by_id:
                by_id[uid] = c
        for uid in ids:
            c = by_id.get(uid)
            members_data.append({
                "discord_user_id": uid,
                "discord_username": c.get("discord_username") if c else None,
                "nume": c.get("nume") if c else None,
            })

    actor = sess.get("username") or "admin"
    now_iso = datetime.now(timezone.utc).isoformat()

    # Public URL for photo (served via /api/uploads)
    frontend_base = os.environ.get("FRONTEND_BASE_URL", "").rstrip("/")
    if frontend_base:
        photo_url = f"{frontend_base}/api/uploads/{filename}"
    else:
        photo_url = f"/api/uploads/{filename}"

    doc = {
        "id": action_id,
        "locatie": locatie,
        "total_cules": total_cules,
        "note": note,
        "channel_id": channel_id,
        "photo_filename": filename,
        "photo_url": photo_url,
        "members": members_data,
        "created_by": actor,
        "created_at": now_iso,
        "updated_at": now_iso,
        "channel_message_id": None,
        "channel_result": None,
    }

    # Send to Discord channel if specified
    channel_result = None
    discord_message_id = None
    if channel_id:
        names_line = ", ".join(
            [m.get("nume") or m.get("discord_username") or f"<@{m['discord_user_id']}>" for m in members_data]
        ) or "_— niciun membru —_"
        mentions = " ".join([f"<@{m['discord_user_id']}>" for m in members_data])
        embed = {
            "title": f"📍 Acțiune — {locatie}",
            "color": 0x10B981,
            "fields": [
                {"name": "Membri prezenți", "value": names_line[:1024], "inline": False},
            ],
            "image": {"url": photo_url},
            "footer": {"text": f"Întocmit de {actor}"},
            "timestamp": now_iso,
        }
        if total_cules:
            embed["fields"].append({"name": "💰 Total cules", "value": str(total_cules)[:1024], "inline": True})
        if note:
            embed["description"] = note[:2000]

        try:
            r = await discord_bot_request(
                "POST",
                f"/channels/{channel_id}/messages",
                json={"content": mentions or None, "embeds": [embed]},
            )
            ok = r.status_code in (200, 201)
            channel_result = {"ok": ok, "status": r.status_code}
            if ok:
                try:
                    discord_message_id = str(r.json().get("id"))
                except Exception:
                    discord_message_id = None
        except Exception as e:
            channel_result = {"ok": False, "error": str(e)}

    doc["channel_result"] = channel_result
    doc["channel_message_id"] = discord_message_id
    await db.actions.insert_one(doc)
    final = await db.actions.find_one({"id": action_id}, {"_id": 0})
    return final


@api.get("/actions")
async def list_actions(limit: int = 50, sess=Depends(get_session)):
    cursor = db.actions.find({}, {"_id": 0}).sort("created_at", -1).limit(limit)
    return await cursor.to_list(length=limit)


class ActionUpdate(BaseModel):
    total_cules: Optional[str] = None
    note: Optional[str] = None
    locatie: Optional[str] = None
    member_ids: Optional[List[str]] = None  # full replacement of attendees list


@api.patch("/actions/{action_id}")
async def update_action(action_id: str, payload: ActionUpdate, sess=Depends(get_session)):
    action = await db.actions.find_one({"id": action_id}, {"_id": 0})
    if not action:
        raise HTTPException(status_code=404, detail="Acțiune negăsită.")

    update_data = {}
    if payload.total_cules is not None:
        update_data["total_cules"] = payload.total_cules
    if payload.note is not None:
        update_data["note"] = payload.note
    if payload.locatie is not None:
        update_data["locatie"] = payload.locatie

    # Replace members list (full replacement) using approved CV data for names
    if payload.member_ids is not None:
        new_ids = [str(u) for u in payload.member_ids if u]
        # Preserve existing rich data where possible; look up missing ones in CVs
        existing_by_id = {m.get("discord_user_id"): m for m in (action.get("members") or [])}
        missing = [uid for uid in new_ids if uid not in existing_by_id]
        lookup_by_id: dict[str, dict] = {}
        if missing:
            cvs = await db.cv_submissions.find(
                {"discord_user_id": {"$in": missing}, "status": "approved"},
                {"_id": 0, "discord_user_id": 1, "discord_username": 1, "nume": 1, "processed_at": 1},
            ).sort("processed_at", -1).to_list(length=None)
            for c in cvs:
                uid = c.get("discord_user_id")
                if uid and uid not in lookup_by_id:
                    lookup_by_id[uid] = c
        new_members = []
        for uid in new_ids:
            if uid in existing_by_id:
                new_members.append(existing_by_id[uid])
            elif uid in lookup_by_id:
                c = lookup_by_id[uid]
                new_members.append({
                    "discord_user_id": uid,
                    "discord_username": c.get("discord_username"),
                    "nume": c.get("nume"),
                })
            else:
                new_members.append({"discord_user_id": uid})
        update_data["members"] = new_members

    if not update_data:
        raise HTTPException(status_code=400, detail="Nimic de actualizat.")

    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    update_data["updated_by"] = sess.get("username") or "admin"

    await db.actions.update_one({"id": action_id}, {"$set": update_data})
    updated = await db.actions.find_one({"id": action_id}, {"_id": 0})

    # Try to edit the Discord message if it exists
    msg_id = updated.get("channel_message_id")
    ch_id = updated.get("channel_id")
    if msg_id and ch_id:
        members_data = updated.get("members") or []
        names_line = ", ".join(
            [m.get("nume") or m.get("discord_username") or f"<@{m['discord_user_id']}>" for m in members_data]
        ) or "_— niciun membru —_"
        mentions = " ".join([f"<@{m['discord_user_id']}>" for m in members_data if m.get("discord_user_id")])
        embed = {
            "title": f"📍 Acțiune — {updated.get('locatie')}",
            "color": 0x10B981,
            "fields": [
                {"name": "Membri prezenți", "value": names_line[:1024], "inline": False},
            ],
            "image": {"url": updated.get("photo_url")},
            "footer": {"text": f"Editat de {update_data['updated_by']}"},
            "timestamp": update_data["updated_at"],
        }
        if updated.get("total_cules"):
            embed["fields"].append({"name": "💰 Total cules", "value": str(updated["total_cules"])[:1024], "inline": True})
        if updated.get("note"):
            embed["description"] = updated["note"][:2000]
        try:
            await discord_bot_request(
                "PATCH",
                f"/channels/{ch_id}/messages/{msg_id}",
                json={"content": mentions or None, "embeds": [embed]},
            )
        except Exception as e:
            logger.warning(f"Could not update action message: {e}")

    return updated


@api.delete("/actions/{action_id}")
async def delete_action(action_id: str, sess=Depends(get_session)):
    action = await db.actions.find_one({"id": action_id}, {"_id": 0})
    if not action:
        raise HTTPException(status_code=404, detail="Acțiune negăsită.")

    # Delete the photo from disk
    try:
        f = UPLOADS_DIR / (action.get("photo_filename") or "")
        if f.exists():
            f.unlink()
    except Exception as e:
        logger.warning(f"Could not delete action photo: {e}")

    await db.actions.delete_one({"id": action_id})
    return {"ok": True}


# Mount router
app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    mongo_client.close()

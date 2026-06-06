"""FastAPI server for Discord Bot Dashboard."""
import os
import logging
import secrets
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import List, Optional

import httpx
from fastapi import FastAPI, APIRouter, HTTPException, Request, Response, Depends, Cookie
from fastapi.responses import RedirectResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
import uuid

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

# DB
mongo_client = AsyncIOMotorClient(MONGO_URL)
db = mongo_client[DB_NAME]

# App
app = FastAPI()
api = APIRouter(prefix="/api")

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


# ==================== Helpers ====================
async def get_session(session_id: Optional[str] = Cookie(default=None, alias="session_id")):
    if not session_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    sess = await db.sessions.find_one({"_id": session_id})
    if not sess:
        raise HTTPException(status_code=401, detail="Invalid session")
    if datetime.fromisoformat(sess["expires_at"]) < datetime.now(timezone.utc):
        await db.sessions.delete_one({"_id": session_id})
        raise HTTPException(status_code=401, detail="Session expired")
    if not sess.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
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
async def discord_callback(code: str, state: str):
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
    expires_at = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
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
        max_age=60 * 60 * 24 * 7,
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


@api.get("/discord/channels")
async def get_channels(sess=Depends(get_session)):
    resp = await discord_bot_request("GET", f"/guilds/{DISCORD_GUILD_ID}/channels")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Discord channels fetch failed: {resp.text}")
    channels = resp.json()
    # Type 0 = text channel
    text_channels = [
        {"id": c["id"], "name": c["name"], "position": c.get("position", 0)}
        for c in channels if c.get("type") == 0
    ]
    text_channels.sort(key=lambda c: c["position"])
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
        
        # Count fines created BY this user
        fines_paid = await db.fines.count_documents({
            "acordata_de": username,
            "paid": True
        })
        fines_unpaid = await db.fines.count_documents({
            "$or": [
                {"acordata_de": username, "paid": False},
                {"acordata_de": username, "paid": {"$exists": False}}
            ]
        })
        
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

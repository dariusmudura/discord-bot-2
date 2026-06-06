"""Backend API tests for Discord Bot Dashboard.

Covers:
- Health endpoint
- Auth (login URL, /me, logout)
- Settings CRUD
- CV submissions: list/approve/reject + bot_commands queue
- Leaves: list/approve/reject + bot_commands queue
- Discord roles/channels (real Discord API)
- Stats
"""
import os
import sys
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlparse, parse_qs

import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

# Load backend env so test runner can connect to mongo
BACKEND_ENV = Path("/app/backend/.env")
load_dotenv(BACKEND_ENV)

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    # Read from frontend/.env
    fe_env = Path("/app/frontend/.env").read_text()
    for line in fe_env.splitlines():
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip()
            break
BASE_URL = BASE_URL.rstrip("/")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

mongo = MongoClient(MONGO_URL)
db = mongo[DB_NAME]

SESSION_ID = f"TEST_session_{uuid.uuid4().hex[:8]}"
TEST_CV_IDS = []
TEST_LEAVE_IDS = []


# ============================== Fixtures ==============================
@pytest.fixture(scope="session", autouse=True)
def seed_admin_session():
    """Create a fake admin session for protected endpoint tests."""
    now = datetime.now(timezone.utc)
    db.sessions.insert_one({
        "_id": SESSION_ID,
        "discord_user_id": "111111111111111111",
        "username": "TEST_AdminUser",
        "avatar_url": None,
        "is_admin": True,
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(days=1)).isoformat(),
    })
    yield
    # Cleanup
    db.sessions.delete_one({"_id": SESSION_ID})
    db.cv_submissions.delete_many({"id": {"$in": TEST_CV_IDS}})
    db.leave_requests.delete_many({"id": {"$in": TEST_LEAVE_IDS}})
    db.bot_commands.delete_many({"payload.cv_id": {"$in": TEST_CV_IDS}})
    db.bot_commands.delete_many({"payload.leave_id": {"$in": TEST_LEAVE_IDS}})


@pytest.fixture
def unauth():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture
def auth():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    s.cookies.set("session_id", SESSION_ID)
    return s


# ============================== Health ==============================
class TestHealth:
    def test_root_health(self, unauth):
        r = unauth.get(f"{BASE_URL}/api/")
        assert r.status_code == 200
        data = r.json()
        assert data.get("service") == "discord-bot-dashboard"
        assert data.get("status") == "ok"


# ============================== Auth ==============================
class TestAuth:
    def test_discord_login_returns_oauth_url(self, unauth):
        r = unauth.get(f"{BASE_URL}/api/auth/discord/login")
        assert r.status_code == 200
        data = r.json()
        assert "url" in data
        url = data["url"]
        parsed = urlparse(url)
        assert parsed.netloc == "discord.com"
        assert parsed.path == "/oauth2/authorize"
        qs = parse_qs(parsed.query)
        assert "client_id" in qs and qs["client_id"][0]
        assert "redirect_uri" in qs and "/api/auth/discord/callback" in qs["redirect_uri"][0]
        assert "state" in qs and qs["state"][0]
        assert "scope" in qs and "identify" in qs["scope"][0]
        assert qs.get("response_type") == ["code"]

    def test_me_unauthenticated_returns_401(self, unauth):
        r = unauth.get(f"{BASE_URL}/api/auth/me")
        assert r.status_code == 401

    def test_me_authenticated(self, auth):
        r = auth.get(f"{BASE_URL}/api/auth/me")
        assert r.status_code == 200
        data = r.json()
        assert data["discord_user_id"] == "111111111111111111"
        assert data["username"] == "TEST_AdminUser"
        assert data["is_admin"] is True

    def test_logout(self, unauth):
        """Create disposable session, then logout."""
        sid = f"TEST_logout_{uuid.uuid4().hex[:8]}"
        now = datetime.now(timezone.utc)
        db.sessions.insert_one({
            "_id": sid,
            "discord_user_id": "222",
            "username": "TEST_LogoutUser",
            "is_admin": True,
            "created_at": now.isoformat(),
            "expires_at": (now + timedelta(days=1)).isoformat(),
        })
        s = requests.Session()
        s.cookies.set("session_id", sid)
        r = s.post(f"{BASE_URL}/api/auth/logout")
        assert r.status_code == 200
        assert r.json().get("ok") is True
        # Verify session deleted
        assert db.sessions.find_one({"_id": sid}) is None


# ============================== Admin endpoints require auth ==============================
class TestAuthGuards:
    @pytest.mark.parametrize("method,path", [
        ("GET", "/api/settings"),
        ("PUT", "/api/settings"),
        ("GET", "/api/cvs"),
        ("GET", "/api/leaves"),
        ("GET", "/api/discord/roles"),
        ("GET", "/api/discord/channels"),
        ("POST", "/api/discord/setup-cv-button"),
        ("POST", "/api/discord/setup-leave-button"),
        ("GET", "/api/stats"),
    ])
    def test_unauth_returns_401(self, unauth, method, path):
        r = unauth.request(method, f"{BASE_URL}{path}", json={})
        assert r.status_code == 401, f"{method} {path} expected 401 got {r.status_code}: {r.text[:200]}"


# ============================== Settings ==============================
class TestSettings:
    def test_get_settings(self, auth):
        r = auth.get(f"{BASE_URL}/api/settings")
        assert r.status_code == 200
        data = r.json()
        for k in ["entry_role_id", "member_role_id", "cv_channel_id", "leave_channel_id", "log_channel_id"]:
            assert k in data

    def test_update_settings_persists(self, auth):
        payload = {
            "entry_role_id": "100000000000000001",
            "member_role_id": "100000000000000002",
            "cv_channel_id": "200000000000000001",
            "leave_channel_id": "200000000000000002",
            "log_channel_id": "200000000000000003",
        }
        r = auth.put(f"{BASE_URL}/api/settings", json=payload)
        assert r.status_code == 200
        assert r.json() == payload

        # Re-GET to confirm persistence
        r2 = auth.get(f"{BASE_URL}/api/settings")
        assert r2.status_code == 200
        assert r2.json() == payload

        # Verify settings_updated bot_command queued
        cmd = db.bot_commands.find_one({"type": "settings_updated"}, sort=[("created_at", -1)])
        assert cmd is not None


# ============================== Discord roles & channels ==============================
class TestDiscordMeta:
    def test_get_roles(self, auth):
        r = auth.get(f"{BASE_URL}/api/discord/roles")
        assert r.status_code == 200, r.text
        roles = r.json()
        assert isinstance(roles, list)
        assert len(roles) > 0
        # Each role must have id/name/position
        for role in roles:
            assert "id" in role
            assert "name" in role
            assert "position" in role
        # @everyone should be filtered out
        assert all(r["name"] != "@everyone" for r in roles)

    def test_get_channels(self, auth):
        r = auth.get(f"{BASE_URL}/api/discord/channels")
        assert r.status_code == 200, r.text
        channels = r.json()
        assert isinstance(channels, list)
        for ch in channels:
            assert "id" in ch
            assert "name" in ch


# ============================== CV Submissions ==============================
class TestCVs:
    def _insert_pending_cv(self):
        cv_id = str(uuid.uuid4())
        TEST_CV_IDS.append(cv_id)
        db.cv_submissions.insert_one({
            "id": cv_id,
            "discord_user_id": "999999999999999999",
            "discord_username": "TEST_user#0001",
            "poza_buletin": "https://example.com/test.png",
            "nume": "TEST_Nume",
            "luni_in_oras": "6",
            "telefon": "0712345678",
            "status": "pending",
            "submitted_at": datetime.now(timezone.utc).isoformat(),
            "processed_at": None,
            "processed_by": None,
        })
        return cv_id

    def test_list_cvs_includes_inserted(self, auth):
        cv_id = self._insert_pending_cv()
        r = auth.get(f"{BASE_URL}/api/cvs")
        assert r.status_code == 200
        ids = [c["id"] for c in r.json()]
        assert cv_id in ids

    def test_list_cvs_filtered_by_status(self, auth):
        cv_id = self._insert_pending_cv()
        r = auth.get(f"{BASE_URL}/api/cvs?status=pending")
        assert r.status_code == 200
        for c in r.json():
            assert c["status"] == "pending"
        assert cv_id in [c["id"] for c in r.json()]

    def test_approve_cv_flow(self, auth):
        cv_id = self._insert_pending_cv()
        r = auth.post(f"{BASE_URL}/api/cvs/{cv_id}/approve")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "approved"
        assert body["processed_by"] == "TEST_AdminUser"
        # Verify persisted
        doc = db.cv_submissions.find_one({"id": cv_id})
        assert doc["status"] == "approved"
        # Verify bot_commands entry
        cmd = db.bot_commands.find_one({"type": "cv_approved", "payload.cv_id": cv_id})
        assert cmd is not None
        # Approve again should fail
        r2 = auth.post(f"{BASE_URL}/api/cvs/{cv_id}/approve")
        assert r2.status_code == 400

    def test_reject_cv_flow(self, auth):
        cv_id = self._insert_pending_cv()
        r = auth.post(f"{BASE_URL}/api/cvs/{cv_id}/reject")
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "rejected"
        cmd = db.bot_commands.find_one({"type": "cv_rejected", "payload.cv_id": cv_id})
        assert cmd is not None

    def test_approve_nonexistent_cv_404(self, auth):
        r = auth.post(f"{BASE_URL}/api/cvs/does-not-exist-{uuid.uuid4()}/approve")
        assert r.status_code == 404


# ============================== Leave Requests ==============================
class TestLeaves:
    def _insert_pending_leave(self):
        lid = str(uuid.uuid4())
        TEST_LEAVE_IDS.append(lid)
        db.leave_requests.insert_one({
            "id": lid,
            "discord_user_id": "888888888888888888",
            "discord_username": "TEST_user#0002",
            "data_invoirii": "15 Martie 2026",
            "motiv": "TEST motiv",
            "perioada": "15-17 Martie",
            "mentiuni": "",
            "status": "pending",
            "submitted_at": datetime.now(timezone.utc).isoformat(),
            "processed_at": None,
            "processed_by": None,
        })
        return lid

    def test_list_leaves(self, auth):
        lid = self._insert_pending_leave()
        r = auth.get(f"{BASE_URL}/api/leaves")
        assert r.status_code == 200
        assert lid in [l["id"] for l in r.json()]

    def test_approve_leave_flow(self, auth):
        lid = self._insert_pending_leave()
        r = auth.post(f"{BASE_URL}/api/leaves/{lid}/approve")
        assert r.status_code == 200
        assert r.json()["status"] == "approved"
        cmd = db.bot_commands.find_one({"type": "leave_approved", "payload.leave_id": lid})
        assert cmd is not None

    def test_reject_leave_flow(self, auth):
        lid = self._insert_pending_leave()
        r = auth.post(f"{BASE_URL}/api/leaves/{lid}/reject")
        assert r.status_code == 200
        assert r.json()["status"] == "rejected"
        cmd = db.bot_commands.find_one({"type": "leave_rejected", "payload.leave_id": lid})
        assert cmd is not None

    def test_approve_nonexistent_leave_404(self, auth):
        r = auth.post(f"{BASE_URL}/api/leaves/does-not-exist-{uuid.uuid4()}/approve")
        assert r.status_code == 404


# ============================== Stats ==============================
class TestStats:
    def test_stats(self, auth):
        r = auth.get(f"{BASE_URL}/api/stats")
        assert r.status_code == 200
        data = r.json()
        assert "cv" in data and "leaves" in data
        for k in ["pending", "approved", "rejected"]:
            assert k in data["cv"]
            assert k in data["leaves"]
            assert isinstance(data["cv"][k], int)
            assert isinstance(data["leaves"][k], int)


# ============================== Setup buttons (requires settings) ==============================
class TestSetupButtons:
    def test_setup_cv_button_with_settings(self, auth):
        # Settings already set in TestSettings; if not, ensure it
        auth.put(f"{BASE_URL}/api/settings", json={
            "entry_role_id": "100000000000000001",
            "member_role_id": "100000000000000002",
            "cv_channel_id": "200000000000000001",
            "leave_channel_id": "200000000000000002",
            "log_channel_id": "200000000000000003",
        })
        r = auth.post(f"{BASE_URL}/api/discord/setup-cv-button")
        assert r.status_code == 200
        assert r.json().get("ok") is True
        cmd = db.bot_commands.find_one({"type": "post_cv_button"}, sort=[("created_at", -1)])
        assert cmd is not None

    def test_setup_leave_button_with_settings(self, auth):
        r = auth.post(f"{BASE_URL}/api/discord/setup-leave-button")
        assert r.status_code == 200
        assert r.json().get("ok") is True
        cmd = db.bot_commands.find_one({"type": "post_leave_button"}, sort=[("created_at", -1)])
        assert cmd is not None


if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-v", "--tb=short"]))

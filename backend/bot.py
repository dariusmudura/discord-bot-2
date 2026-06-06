"""Discord Bot — runs as a separate supervisor process.

Responsibilities:
- Listen for member join → auto-assign entry role
- Provide a persistent "Depune CV" button → opens modal → saves to DB
- Provide a persistent "Cere învoire" button → opens modal → saves to DB
- Poll DB for admin actions (approve/reject CV/leave + setup buttons)
- On approve CV → change user role + DM + log
- On approve/reject leave → DM user + log
"""
import os
import asyncio
import logging
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

import discord
from discord import app_commands
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

DISCORD_BOT_TOKEN = os.environ["DISCORD_BOT_TOKEN"]
DISCORD_GUILD_ID = int(os.environ["DISCORD_GUILD_ID"])
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

logging.basicConfig(level=logging.INFO, format="%(asctime)s [BOT] %(levelname)s: %(message)s")
log = logging.getLogger("bot")

mongo = AsyncIOMotorClient(MONGO_URL)
db = mongo[DB_NAME]

intents = discord.Intents.default()
intents.members = True  # needed for on_member_join


class BotClient(discord.Client):
    def __init__(self):
        super().__init__(intents=intents)
        self.tree = app_commands.CommandTree(self)
        self._poller_started = False

    async def setup_hook(self):
        # Persistent views (button custom_ids)
        self.add_view(CVButtonView())
        self.add_view(LeaveButtonView())
        # Register slash commands and sync to guild
        register_slash_commands(self.tree)
        guild = discord.Object(id=DISCORD_GUILD_ID)
        try:
            self.tree.copy_global_to(guild=guild)
            await self.tree.sync(guild=guild)
            log.info("Slash commands synced to guild")
        except Exception as e:
            log.warning(f"Slash sync failed: {e}")

    async def on_ready(self):
        log.info(f"Bot logged in as {self.user} (id={self.user.id})")
        if not self._poller_started:
            self._poller_started = True
            self.loop.create_task(command_poller(self))
            self.loop.create_task(heartbeat_task(self))
            self.loop.create_task(reminder_task(self))

    async def on_member_join(self, member: discord.Member):
        if member.guild.id != DISCORD_GUILD_ID:
            return
        settings = await db.settings.find_one({"_id": "main"})
        if not settings or not settings.get("entry_role_id"):
            log.info("No entry_role_id set — skipping auto role")
            return
        role = member.guild.get_role(int(settings["entry_role_id"]))
        if not role:
            log.warning(f"Entry role {settings['entry_role_id']} not found in guild")
            return
        try:
            await member.add_roles(role, reason="Bot: rol automat la intrare")
            log.info(f"Assigned entry role {role.name} to {member}")
        except discord.Forbidden:
            log.error("Bot lacks permission to assign entry role — check role hierarchy")
        except Exception as e:
            log.error(f"Failed to assign entry role: {e}")


client = BotClient()


# ==================== Persistent Views ====================
class CVButtonView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="Depune CV", style=discord.ButtonStyle.primary, custom_id="cv_submit_btn", emoji="📝")
    async def submit_cv(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.send_modal(CVModal())


class LeaveButtonView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(label="Cere învoire", style=discord.ButtonStyle.success, custom_id="leave_submit_btn", emoji="📅")
    async def submit_leave(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.send_modal(LeaveModal())


# ==================== Modals ====================
class CVModal(discord.ui.Modal, title="Depunere CV"):
    poza_buletin = discord.ui.TextInput(
        label="Poză buletin (link URL)",
        placeholder="https://imgur.com/...",
        required=True,
        max_length=500,
    )
    nume = discord.ui.TextInput(
        label="Nume complet",
        placeholder="Ex: Ion Popescu",
        required=True,
        max_length=100,
    )
    luni_in_oras = discord.ui.TextInput(
        label="De câte luni ești în oraș",
        placeholder="Ex: 6 luni",
        required=True,
        max_length=50,
    )
    telefon = discord.ui.TextInput(
        label="Număr de telefon",
        placeholder="Ex: 0712345678",
        required=True,
        max_length=20,
    )

    async def on_submit(self, interaction: discord.Interaction):
        # Check existing CV (any status) — one CV per user lifetime, reset via /resetcv
        existing = await db.cv_submissions.find_one({
            "discord_user_id": str(interaction.user.id),
        })
        if existing:
            status_text = {
                "pending": "În așteptare — un administrator îl va analiza în curând.",
                "approved": "Deja aprobat — ești membru cu drepturi depline.",
                "rejected": "A fost respins anterior. Contactează un administrator pentru a-l reseta.",
            }.get(existing.get("status"), "Există deja un CV depus de tine.")
            await interaction.response.send_message(
                f"❌ **Ai depus deja un CV.** Status actual: {status_text}\n"
                f"Dacă vrei să depui din nou, un administrator trebuie să folosească comanda `/resetcv @tine`.",
                ephemeral=True,
            )
            return

        doc = {
            "id": str(uuid.uuid4()),
            "discord_user_id": str(interaction.user.id),
            "discord_username": str(interaction.user),
            "poza_buletin": str(self.poza_buletin.value),
            "nume": str(self.nume.value),
            "luni_in_oras": str(self.luni_in_oras.value),
            "telefon": str(self.telefon.value),
            "status": "pending",
            "submitted_at": datetime.now(timezone.utc).isoformat(),
            "processed_at": None,
            "processed_by": None,
        }
        await db.cv_submissions.insert_one(doc)
        await interaction.response.send_message(
            "✅ CV-ul tău a fost depus cu succes! Vei fi notificat când va fi procesat.",
            ephemeral=True,
        )
        log.info(f"CV submitted by {interaction.user}")
        # Log to log channel
        settings = await db.settings.find_one({"_id": "main"})
        if settings and settings.get("log_channel_id"):
            ch = client.get_channel(int(settings["log_channel_id"]))
            if ch:
                embed = discord.Embed(
                    title="📝 CV nou depus",
                    color=0x2563EB,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="Utilizator", value=interaction.user.mention, inline=False)
                embed.add_field(name="Nume", value=str(self.nume.value), inline=True)
                embed.add_field(name="Luni în oraș", value=str(self.luni_in_oras.value), inline=True)
                embed.add_field(name="Telefon", value=str(self.telefon.value), inline=True)
                embed.add_field(name="Poza buletin", value=str(self.poza_buletin.value), inline=False)
                embed.set_footer(text="În așteptare aprobare admin")
                try:
                    await ch.send(embed=embed)
                except Exception as e:
                    log.warning(f"Could not post to log channel: {e}")


class LeaveModal(discord.ui.Modal, title="Cerere Învoire"):
    data_invoirii = discord.ui.TextInput(
        label="Data învoirii",
        placeholder="Ex: 15 Martie 2026",
        required=True,
        max_length=100,
    )
    motiv = discord.ui.TextInput(
        label="Motivul învoirii",
        placeholder="Scrie motivul...",
        required=True,
        style=discord.TextStyle.paragraph,
        max_length=500,
    )
    perioada = discord.ui.TextInput(
        label="De când până când",
        placeholder="Ex: 15 Martie 10:00 - 17 Martie 18:00",
        required=True,
        max_length=200,
    )
    mentiuni = discord.ui.TextInput(
        label="Alte mențiuni",
        placeholder="Detalii suplimentare (opțional)",
        required=False,
        style=discord.TextStyle.paragraph,
        max_length=500,
    )

    async def on_submit(self, interaction: discord.Interaction):
        doc = {
            "id": str(uuid.uuid4()),
            "discord_user_id": str(interaction.user.id),
            "discord_username": str(interaction.user),
            "data_invoirii": str(self.data_invoirii.value),
            "motiv": str(self.motiv.value),
            "perioada": str(self.perioada.value),
            "mentiuni": str(self.mentiuni.value) if self.mentiuni.value else "",
            "status": "pending",
            "submitted_at": datetime.now(timezone.utc).isoformat(),
            "processed_at": None,
            "processed_by": None,
        }
        await db.leave_requests.insert_one(doc)
        await interaction.response.send_message(
            "✅ Cererea de învoire a fost trimisă! Vei fi notificat când va fi procesată.",
            ephemeral=True,
        )
        log.info(f"Leave request submitted by {interaction.user}")
        settings = await db.settings.find_one({"_id": "main"})
        if settings and settings.get("log_channel_id"):
            ch = client.get_channel(int(settings["log_channel_id"]))
            if ch:
                embed = discord.Embed(
                    title="📅 Cerere nouă de învoire",
                    color=0xF59E0B,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="Utilizator", value=interaction.user.mention, inline=False)
                embed.add_field(name="Data", value=str(self.data_invoirii.value), inline=True)
                embed.add_field(name="Perioada", value=str(self.perioada.value), inline=True)
                embed.add_field(name="Motiv", value=str(self.motiv.value), inline=False)
                if self.mentiuni.value:
                    embed.add_field(name="Alte mențiuni", value=str(self.mentiuni.value), inline=False)
                embed.set_footer(text="În așteptare aprobare admin")
                try:
                    await ch.send(embed=embed)
                except Exception as e:
                    log.warning(f"Could not post to log channel: {e}")


# ==================== Command poller (dashboard ↔ bot) ====================
async def command_poller(client_: BotClient):
    """Polls bot_commands queue for dashboard-triggered actions."""
    log.info("Command poller started")
    await asyncio.sleep(2)
    while True:
        try:
            doc = await db.bot_commands.find_one_and_update(
                {"status": "pending"},
                {"$set": {"status": "processing",
                          "started_at": datetime.now(timezone.utc).isoformat()}},
                sort=[("created_at", 1)],
            )
            if doc:
                await handle_command(client_, doc)
                await db.bot_commands.update_one(
                    {"id": doc["id"]},
                    {"$set": {"status": "done",
                              "finished_at": datetime.now(timezone.utc).isoformat()}}
                )
            else:
                await asyncio.sleep(2)
        except Exception as e:
            log.exception(f"Poller error: {e}")
            await asyncio.sleep(3)


async def heartbeat_task(client_: BotClient):
    """Updates a heartbeat doc every 10s so dashboard knows bot is alive."""
    log.info("Heartbeat task started")
    while True:
        try:
            await db.bot_status.update_one(
                {"_id": "heartbeat"},
                {"$set": {
                    "ts": datetime.now(timezone.utc).isoformat(),
                    "bot_user": str(client_.user) if client_.user else None,
                    "bot_user_id": str(client_.user.id) if client_.user else None,
                    "guild_count": len(client_.guilds),
                }},
                upsert=True,
            )
        except Exception as e:
            log.warning(f"Heartbeat failed: {e}")
        await asyncio.sleep(10)


# Reminder configuration
REMINDER_OVERDUE_DAYS = 7      # consider a fine overdue after N days
REMINDER_COOLDOWN_DAYS = 3     # don't re-remind same fine within N days
REMINDER_CHECK_INTERVAL = 6 * 60 * 60  # check every 6 hours


def _parse_amount_total(suma_str: str) -> float:
    """Local copy of fine amount parser for reminder calculation."""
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
    cleaned = re.sub(r"[^\d.,-]", "", s)
    if "," in cleaned and "." in cleaned:
        cleaned = cleaned.replace(",", "")
    else:
        cleaned = cleaned.replace(",", ".")
    try:
        return float(cleaned) * multiplier
    except ValueError:
        return 0.0


def _fmt_amount(n: float) -> str:
    if n == int(n):
        return f"{int(n):,}".replace(",", ".")
    return f"{n:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


async def reminder_task(client_: BotClient):
    """Sends DM reminders to users with unpaid fines older than N days."""
    log.info(f"Reminder task started (overdue={REMINDER_OVERDUE_DAYS}d, cooldown={REMINDER_COOLDOWN_DAYS}d)")
    # Small delay so the bot is fully ready
    await asyncio.sleep(60)
    while True:
        try:
            await process_reminders(client_)
        except Exception as e:
            log.exception(f"Reminder task error: {e}")
        await asyncio.sleep(REMINDER_CHECK_INTERVAL)


async def process_reminders(client_: BotClient):
    overdue_cutoff = (datetime.now(timezone.utc) - timedelta(days=REMINDER_OVERDUE_DAYS)).isoformat()
    cooldown_cutoff = (datetime.now(timezone.utc) - timedelta(days=REMINDER_COOLDOWN_DAYS)).isoformat()

    # Find unpaid fines older than 7 days, not reminded recently
    cursor = db.fines.find({
        "$and": [
            {"$or": [{"paid": False}, {"paid": {"$exists": False}}]},
            {"data": {"$lt": overdue_cutoff}},
            {"$or": [
                {"last_reminder_at": {"$exists": False}},
                {"last_reminder_at": None},
                {"last_reminder_at": {"$lt": cooldown_cutoff}},
            ]},
        ]
    }, {"_id": 0})
    fines = await cursor.to_list(1000)
    if not fines:
        log.info("Reminder check: no overdue fines to remind")
        return

    # Group by user
    per_user = {}
    for f in fines:
        uid = f.get("target_user_id")
        if not uid:
            continue
        per_user.setdefault(uid, []).append(f)

    log.info(f"Reminder check: {len(per_user)} users with overdue unpaid fines")

    sent_count = 0
    failed_count = 0
    now_iso = datetime.now(timezone.utc).isoformat()

    for uid, user_fines in per_user.items():
        try:
            user = await client_.fetch_user(int(uid))
        except Exception as e:
            log.warning(f"Could not fetch user {uid} for reminder: {e}")
            failed_count += 1
            continue

        total_owed = sum(_parse_amount_total(f.get("suma", "")) for f in user_fines)
        lines = []
        for f in user_fines[:10]:
            try:
                date_str = datetime.fromisoformat(f.get("data", "")).strftime("%d.%m.%Y")
            except Exception:
                date_str = "—"
            motiv = (f.get("motiv") or "")[:50]
            lines.append(f"• **{f.get('suma', '—')}** — {motiv} *(acordată {date_str})*")

        more = ""
        if len(user_fines) > 10:
            more = f"\n*...și încă {len(user_fines) - 10} amenzi.*"

        embed = discord.Embed(
            title="⏰ Reminder: ai amenzi neplătite",
            description=(
                f"Salut! Ai **{len(user_fines)}** "
                f"{'amendă neplătită' if len(user_fines) == 1 else 'amenzi neplătite'} "
                f"mai vechi de {REMINDER_OVERDUE_DAYS} zile pe server.\n\n"
                f"💸 **Total de plătit: {_fmt_amount(total_owed)}**\n\u200b"
            ),
            color=0xF59E0B,
        )
        embed.add_field(
            name="📋 Detalii amenzi",
            value="\n".join(lines) + more,
            inline=False,
        )
        embed.add_field(
            name="ℹ️ Ce poți face?",
            value=(
                "1. Plătește amenzile prin metoda agreată cu administratorii.\n"
                "2. Folosește `/amenzi-mele` în Discord pentru detalii complete.\n"
                "3. Contactează un administrator pentru orice neînțelegere."
            ),
            inline=False,
        )
        embed.set_footer(
            text="Vei primi un nou reminder dacă amenzile rămân neplătite. Acesta este un mesaj automat."
        )

        try:
            await user.send(embed=embed)
            sent_count += 1
            # Mark all these fines as reminded
            fine_ids = [f["id"] for f in user_fines]
            await db.fines.update_many(
                {"id": {"$in": fine_ids}},
                {"$set": {"last_reminder_at": now_iso}},
            )
            log.info(f"Reminder sent to {user} ({uid}): {len(user_fines)} fines, total {total_owed}")
        except discord.Forbidden:
            log.warning(f"User {uid} has DMs closed — skipping reminder")
            failed_count += 1
        except Exception as e:
            log.warning(f"Failed to send reminder to {uid}: {e}")
            failed_count += 1

    # Log summary to log channel if configured
    settings = await db.settings.find_one({"_id": "main"}) or {}
    if settings.get("log_channel_id") and (sent_count > 0 or failed_count > 0):
        guild = client_.get_guild(DISCORD_GUILD_ID)
        if guild:
            log_ch = guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="⏰ Remindere amenzi expirate",
                    description=(
                        f"Reminderele automate au fost trimise pentru amenzi mai vechi de "
                        f"{REMINDER_OVERDUE_DAYS} zile."
                    ),
                    color=0xF59E0B,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="✅ Trimise", value=str(sent_count), inline=True)
                if failed_count > 0:
                    embed.add_field(
                        name="⚠️ Eșuate (DM închis)", value=str(failed_count), inline=True
                    )
                try:
                    await log_ch.send(embed=embed)
                except Exception:
                    pass


async def handle_command(client_: BotClient, doc: dict):
    cmd_type = doc["type"]
    payload = doc.get("payload", {})
    log.info(f"Processing command: {cmd_type}")
    guild = client_.get_guild(DISCORD_GUILD_ID)
    if not guild:
        log.error("Guild not found")
        return

    if cmd_type == "post_cv_button":
        settings = await db.settings.find_one({"_id": "main"})
        if not settings or not settings.get("cv_channel_id"):
            return
        ch = guild.get_channel(int(settings["cv_channel_id"]))
        if not ch:
            log.error("CV channel not found")
            return
        embed = discord.Embed(
            title="📝 Depunere CV",
            description=(
                "Pentru a deveni membru cu drepturi depline, apasă pe butonul de mai jos "
                "și completează formularul.\n\n"
                "**Informații necesare:**\n"
                "• Poză buletin (link URL)\n"
                "• Nume complet\n"
                "• De câte luni ești în oraș\n"
                "• Număr de telefon"
            ),
            color=0x2563EB,
        )
        embed.set_footer(text="Doar formularul tău va fi vizibil administratorilor")
        await ch.send(embed=embed, view=CVButtonView())
        log.info("Posted CV button")

    elif cmd_type == "post_leave_button":
        settings = await db.settings.find_one({"_id": "main"})
        if not settings or not settings.get("leave_channel_id"):
            return
        ch = guild.get_channel(int(settings["leave_channel_id"]))
        if not ch:
            log.error("Leave channel not found")
            return
        embed = discord.Embed(
            title="📅 Cerere Învoire",
            description=(
                "Pentru a depune o cerere de învoire, apasă pe butonul de mai jos și completează formularul.\n\n"
                "**Informații necesare:**\n"
                "• Data învoirii\n"
                "• Motivul învoirii\n"
                "• De când până când\n"
                "• Alte mențiuni (opțional)"
            ),
            color=0x10B981,
        )
        embed.set_footer(text="Cererea ta va fi analizată de administratori")
        await ch.send(embed=embed, view=LeaveButtonView())
        log.info("Posted Leave button")

    elif cmd_type == "cv_approved":
        cv = await db.cv_submissions.find_one({"id": payload["cv_id"]})
        if not cv:
            return
        settings = await db.settings.find_one({"_id": "main"}) or {}
        member = guild.get_member(int(cv["discord_user_id"]))
        if not member:
            try:
                member = await guild.fetch_member(int(cv["discord_user_id"]))
            except Exception:
                member = None
        # Change role
        role_changed = False
        if member and settings.get("member_role_id"):
            new_role = guild.get_role(int(settings["member_role_id"]))
            old_role = guild.get_role(int(settings["entry_role_id"])) if settings.get("entry_role_id") else None
            try:
                if new_role:
                    await member.add_roles(new_role, reason="CV aprobat")
                if old_role and old_role in member.roles:
                    await member.remove_roles(old_role, reason="CV aprobat — eliminare rol intrare")
                role_changed = True
            except discord.Forbidden:
                log.error("Bot can't manage roles — check hierarchy")
            except Exception as e:
                log.error(f"Role change failed: {e}")
        # DM user
        if member:
            try:
                await member.send(
                    f"✅ **CV-ul tău a fost APROBAT!** Bine ai venit ca membru cu drepturi depline. "
                    f"{'Rolul ți-a fost actualizat automat.' if role_changed else ''}"
                )
            except Exception:
                log.warning("Could not DM user (DMs closed)")
        # Log channel
        if settings.get("log_channel_id"):
            log_ch = guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="✅ CV Aprobat",
                    color=0x10B981,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="Utilizator", value=f"<@{cv['discord_user_id']}>", inline=True)
                embed.add_field(name="Nume", value=cv["nume"], inline=True)
                embed.add_field(name="Procesat de", value=cv.get("processed_by", "admin"), inline=True)
                await log_ch.send(embed=embed)

    elif cmd_type == "cv_rejected":
        cv = await db.cv_submissions.find_one({"id": payload["cv_id"]})
        if not cv:
            return
        settings = await db.settings.find_one({"_id": "main"}) or {}
        try:
            user = await client_.fetch_user(int(cv["discord_user_id"]))
            await user.send("❌ **CV-ul tău a fost RESPINS.** Te rugăm contactează un administrator pentru detalii.")
        except Exception:
            log.warning("Could not DM user")
        if settings.get("log_channel_id"):
            log_ch = guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="❌ CV Respins",
                    color=0xEF4444,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="Utilizator", value=f"<@{cv['discord_user_id']}>", inline=True)
                embed.add_field(name="Nume", value=cv["nume"], inline=True)
                embed.add_field(name="Procesat de", value=cv.get("processed_by", "admin"), inline=True)
                await log_ch.send(embed=embed)

    elif cmd_type == "leave_approved":
        lv = await db.leave_requests.find_one({"id": payload["leave_id"]})
        if not lv:
            return
        settings = await db.settings.find_one({"_id": "main"}) or {}
        try:
            user = await client_.fetch_user(int(lv["discord_user_id"]))
            await user.send(
                f"✅ **Cererea ta de învoire a fost APROBATĂ!**\n"
                f"📅 Data: {lv['data_invoirii']}\n"
                f"⏰ Perioada: {lv['perioada']}"
            )
        except Exception:
            log.warning("Could not DM user")
        if settings.get("log_channel_id"):
            log_ch = guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="✅ Învoire Aprobată",
                    color=0x10B981,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="Utilizator", value=f"<@{lv['discord_user_id']}>", inline=False)
                embed.add_field(name="Data", value=lv["data_invoirii"], inline=True)
                embed.add_field(name="Perioada", value=lv["perioada"], inline=True)
                embed.add_field(name="Procesat de", value=lv.get("processed_by", "admin"), inline=True)
                await log_ch.send(embed=embed)

    elif cmd_type == "leave_rejected":
        lv = await db.leave_requests.find_one({"id": payload["leave_id"]})
        if not lv:
            return
        settings = await db.settings.find_one({"_id": "main"}) or {}
        try:
            user = await client_.fetch_user(int(lv["discord_user_id"]))
            await user.send(
                f"❌ **Cererea ta de învoire a fost RESPINSĂ.**\n"
                f"📅 Data: {lv['data_invoirii']}\n"
                f"Pentru detalii, contactează un administrator."
            )
        except Exception:
            log.warning("Could not DM user")
        if settings.get("log_channel_id"):
            log_ch = guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="❌ Învoire Respinsă",
                    color=0xEF4444,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="Utilizator", value=f"<@{lv['discord_user_id']}>", inline=False)
                embed.add_field(name="Data", value=lv["data_invoirii"], inline=True)
                embed.add_field(name="Procesat de", value=lv.get("processed_by", "admin"), inline=True)
                await log_ch.send(embed=embed)

    elif cmd_type == "settings_updated":
        # Just a no-op refresh signal
        log.info("Settings updated notification received")

    elif cmd_type == "cv_deleted":
        settings = await db.settings.find_one({"_id": "main"}) or {}
        if settings.get("log_channel_id"):
            log_ch = guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="🗑️ CV Șters",
                    color=0x6366F1,
                    timestamp=datetime.now(timezone.utc),
                )
                uid = payload.get("discord_user_id")
                if uid:
                    embed.add_field(name="Utilizator", value=f"<@{uid}>", inline=True)
                embed.add_field(name="Nume", value=payload.get("nume", "—"), inline=True)
                embed.add_field(name="Șters de", value=payload.get("deleted_by", "admin"), inline=True)
                try:
                    await log_ch.send(embed=embed)
                except Exception:
                    pass

    elif cmd_type == "leave_deleted":
        settings = await db.settings.find_one({"_id": "main"}) or {}
        if settings.get("log_channel_id"):
            log_ch = guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="🗑️ Învoire Ștearsă",
                    color=0x6366F1,
                    timestamp=datetime.now(timezone.utc),
                )
                uid = payload.get("discord_user_id")
                if uid:
                    embed.add_field(name="Utilizator", value=f"<@{uid}>", inline=True)
                embed.add_field(name="Data", value=payload.get("data_invoirii", "—"), inline=True)
                embed.add_field(name="Ștearsă de", value=payload.get("deleted_by", "admin"), inline=True)
                try:
                    await log_ch.send(embed=embed)
                except Exception:
                    pass


# ==================== Slash Commands ====================
def is_admin_member(member: discord.Member) -> bool:
    """Check if a member has Administrator or Manage Guild permission, or is the owner."""
    if member.guild and member.guild.owner_id == member.id:
        return True
    perms = member.guild_permissions
    return perms.administrator or perms.manage_guild


def _parse_amount(suma_str: str) -> float:
    """Extract numeric amount from strings like '5000 RON', '500k', '1,500.50'."""
    if not suma_str:
        return 0.0
    s = str(suma_str).strip().lower()
    # Handle "k" suffix (e.g., "500k" = 500000)
    multiplier = 1.0
    if s.endswith("k"):
        multiplier = 1000.0
        s = s[:-1].strip()
    elif s.endswith("m") or s.endswith("mil"):
        multiplier = 1_000_000.0
        s = s.rstrip("ml").strip()
    import re
    cleaned = re.sub(r"[^\d.,-]", "", s)
    if "," in cleaned and "." in cleaned:
        cleaned = cleaned.replace(",", "")
    else:
        cleaned = cleaned.replace(",", ".")
    try:
        return float(cleaned) * multiplier
    except ValueError:
        return 0.0


def _format_amount(n: float) -> str:
    if n == int(n):
        return f"{int(n):,}".replace(",", ".")
    return f"{n:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


class FineModal(discord.ui.Modal, title="Acordă Amendă"):
    def __init__(self, target_user: discord.Member | discord.User, target_display: str):
        super().__init__()
        self.target_user = target_user
        self.target_display = target_display

    rank = discord.ui.TextInput(
        label="Rank",
        placeholder="Ex: Civilian / Polițist / Membru",
        required=True,
        max_length=100,
    )
    motiv = discord.ui.TextInput(
        label="Motiv",
        placeholder="Motivul amenzii...",
        required=True,
        style=discord.TextStyle.paragraph,
        max_length=500,
    )
    suma = discord.ui.TextInput(
        label="Suma",
        placeholder="Ex: 5000 RON",
        required=True,
        max_length=50,
    )

    async def on_submit(self, interaction: discord.Interaction):
        now = datetime.now(timezone.utc)
        amount = _parse_amount(self.suma.value)
        if amount == int(amount):
            amount_text = str(int(amount))
        else:
            amount_text = _format_amount(amount)

        fine_doc = {
            "id": str(uuid.uuid4()),
            "target_user_id": str(self.target_user.id),
            "target_username": self.target_display,
            "nume_sanctionat": self.target_display,
            "rank": str(self.rank.value),
            "motiv": str(self.motiv.value),
            "suma": amount_text,
            "acordata_de": str(interaction.user),
            "acordata_de_id": str(interaction.user.id),
            "data": now.isoformat(),
            "dm_sent": False,
        }
        await db.fines.insert_one(fine_doc)

        # DM user
        dm_text = (
            f"⚠️ **Ai primit o amendă pe server!**\n\n"
            f"**Nume sancționat:** {self.target_display}\n"
            f"**Rank:** {self.rank.value}\n"
            f"**Motiv:** {self.motiv.value}\n"
            f"**Suma:** {amount_text}\n"
            f"**Acordată de:** {interaction.user}\n"
            f"**Data:** {now.strftime('%d.%m.%Y %H:%M UTC')}"
        )
        dm_sent = False
        try:
            await self.target_user.send(dm_text)
            dm_sent = True
        except discord.Forbidden:
            log.warning(f"Could not DM user {self.target_user} — DMs closed")
        except Exception as e:
            log.warning(f"DM failed: {e}")

        if dm_sent:
            await db.fines.update_one({"id": fine_doc["id"]}, {"$set": {"dm_sent": True}})

        # Log channel
        settings = await db.settings.find_one({"_id": "main"}) or {}
        if settings.get("log_channel_id"):
            guild = interaction.guild
            log_ch = guild.get_channel(int(settings["log_channel_id"])) if guild else None
            if log_ch:
                embed = discord.Embed(
                    title="⚠️ Amendă Acordată",
                    color=0xF59E0B,
                    timestamp=now,
                )
                embed.add_field(name="Nume sancționat", value=self.target_user.mention, inline=False)
                embed.add_field(name="Rank", value=str(self.rank.value), inline=True)
                embed.add_field(name="Suma", value=amount_text, inline=True)
                embed.add_field(name="Acordată de", value=interaction.user.mention, inline=True)
                embed.add_field(name="Motiv", value=str(self.motiv.value), inline=False)
                embed.set_footer(text=f"DM trimis: {'Da' if dm_sent else 'Nu (DM-uri închise)'}")
                try:
                    await log_ch.send(embed=embed)
                except Exception as e:
                    log.warning(f"Log channel post failed: {e}")

        reply = f"✅ Amenda a fost acordată lui {self.target_user.mention}."
        if not dm_sent:
            reply += "\n⚠️ DM-ul nu a putut fi trimis (user-ul are DM-urile închise)."
        await interaction.response.send_message(reply, ephemeral=True)
        log.info(f"Fine issued by {interaction.user} to {self.target_user}: {amount_text}")


def register_slash_commands(tree: app_commands.CommandTree):
    @tree.command(name="resetcv", description="Resetează CV-ul unui utilizator pentru a-l putea depune din nou (admin only)")
    @app_commands.describe(user="Utilizatorul al cărui CV vrei să-l resetezi")
    async def resetcv(interaction: discord.Interaction, user: discord.Member):
        if not isinstance(interaction.user, discord.Member) or not is_admin_member(interaction.user):
            await interaction.response.send_message(
                "❌ Doar administratorii pot folosi această comandă.", ephemeral=True
            )
            return

        # Delete CV records for that user
        result = await db.cv_submissions.delete_many({"discord_user_id": str(user.id)})

        # Restore roles: remove member_role, add entry_role
        settings = await db.settings.find_one({"_id": "main"}) or {}
        role_actions = []
        try:
            if settings.get("member_role_id"):
                member_role = interaction.guild.get_role(int(settings["member_role_id"]))
                if member_role and member_role in user.roles:
                    await user.remove_roles(member_role, reason=f"CV reset de {interaction.user}")
                    role_actions.append(f"eliminat {member_role.name}")
            if settings.get("entry_role_id"):
                entry_role = interaction.guild.get_role(int(settings["entry_role_id"]))
                if entry_role and entry_role not in user.roles:
                    await user.add_roles(entry_role, reason=f"CV reset de {interaction.user}")
                    role_actions.append(f"adăugat {entry_role.name}")
        except discord.Forbidden:
            role_actions.append("⚠️ bot fără permisiuni pentru roluri")
        except Exception as e:
            log.warning(f"Role change on reset failed: {e}")

        # DM the user
        try:
            await user.send(
                f"🔄 **CV-ul tău a fost resetat** de un administrator. "
                f"Poți depune un CV nou folosind butonul din serverul Discord."
            )
        except Exception:
            pass

        # Log to log channel
        if settings.get("log_channel_id"):
            log_ch = interaction.guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="🔄 CV Resetat",
                    color=0x2563EB,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(name="Utilizator", value=user.mention, inline=True)
                embed.add_field(name="Resetat de", value=interaction.user.mention, inline=True)
                embed.add_field(
                    name="CV-uri șterse", value=str(result.deleted_count), inline=True
                )
                if role_actions:
                    embed.add_field(name="Acțiuni roluri", value=", ".join(role_actions), inline=False)
                try:
                    await log_ch.send(embed=embed)
                except Exception:
                    pass

        msg = (
            f"✅ CV-ul lui {user.mention} a fost resetat. "
            f"Înregistrări șterse: {result.deleted_count}."
        )
        if role_actions:
            msg += f"\nRoluri: {', '.join(role_actions)}."
        await interaction.response.send_message(msg, ephemeral=True)
        log.info(f"CV reset by {interaction.user} for {user}")

    @tree.command(name="amenda", description="Acordă o amendă unui utilizator (admin only)")
    @app_commands.describe(user="Utilizatorul căruia îi acorzi amenda")
    async def amenda(interaction: discord.Interaction, user: discord.Member):
        if not isinstance(interaction.user, discord.Member) or not is_admin_member(interaction.user):
            await interaction.response.send_message(
                "❌ Doar administratorii pot folosi această comandă.", ephemeral=True
            )
            return
        display = user.display_name or str(user)
        await interaction.response.send_modal(FineModal(target_user=user, target_display=display))

    @tree.command(
        name="sterge-amenda",
        description="Șterge o amendă acordată greșit folosind ID-ul ei (admin only)",
    )
    @app_commands.describe(
        fine_id="ID-ul amenzii (poți copia din dashboard sau folosi primele 8 caractere)"
    )
    async def sterge_amenda(interaction: discord.Interaction, fine_id: str):
        if not isinstance(interaction.user, discord.Member) or not is_admin_member(interaction.user):
            await interaction.response.send_message(
                "❌ Doar administratorii pot folosi această comandă.", ephemeral=True
            )
            return

        fine_id = fine_id.strip()
        # Try exact match first, then prefix match
        fine = await db.fines.find_one({"id": fine_id})
        if not fine and len(fine_id) >= 6:
            # Prefix search
            cursor = db.fines.find({"id": {"$regex": f"^{fine_id}"}})
            matches = await cursor.to_list(5)
            if len(matches) == 1:
                fine = matches[0]
            elif len(matches) > 1:
                await interaction.response.send_message(
                    f"❌ Mai multe amenzi corespund prefixului `{fine_id}`. Folosește un ID mai lung "
                    f"sau ID-ul complet din dashboard.",
                    ephemeral=True,
                )
                return

        if not fine:
            await interaction.response.send_message(
                f"❌ Nu am găsit nicio amendă cu ID-ul `{fine_id}`. Verifică ID-ul în dashboard.",
                ephemeral=True,
            )
            return

        await db.fines.delete_one({"id": fine["id"]})

        # DM the target user that the fine was canceled
        try:
            target = await client.fetch_user(int(fine["target_user_id"]))
            await target.send(
                f"✅ **O amendă acordată ție a fost anulată** de un administrator.\n\n"
                f"**Motiv inițial:** {fine.get('motiv', '—')}\n"
                f"**Sumă:** {fine.get('suma', '—')}\n"
                f"**Anulată de:** {interaction.user}"
            )
        except Exception:
            pass

        # Log
        settings = await db.settings.find_one({"_id": "main"}) or {}
        if settings.get("log_channel_id"):
            log_ch = interaction.guild.get_channel(int(settings["log_channel_id"]))
            if log_ch:
                embed = discord.Embed(
                    title="🗑️ Amendă Ștearsă",
                    color=0x6366F1,
                    timestamp=datetime.now(timezone.utc),
                )
                embed.add_field(
                    name="Utilizator", value=f"<@{fine['target_user_id']}>", inline=True
                )
                embed.add_field(name="Suma", value=fine.get("suma", "—"), inline=True)
                embed.add_field(name="Ștearsă de", value=interaction.user.mention, inline=True)
                embed.add_field(name="Motiv inițial", value=fine.get("motiv", "—"), inline=False)
                embed.set_footer(text=f"ID: {fine['id']}")
                try:
                    await log_ch.send(embed=embed)
                except Exception:
                    pass

        await interaction.response.send_message(
            f"✅ Amenda lui **{fine.get('nume_sanctionat', '—')}** "
            f"(`{fine.get('suma', '—')}`) a fost ștearsă cu succes.",
            ephemeral=True,
        )
        log.info(f"Fine {fine['id']} deleted by {interaction.user}")

    @tree.command(name="ajutor", description="Afișează toate comenzile și funcționalitățile botului")
    async def ajutor(interaction: discord.Interaction):
        is_admin = isinstance(interaction.user, discord.Member) and is_admin_member(interaction.user)

        embed = discord.Embed(
            title="🤖 Ghid Bot — Toate comenzile",
            description=(
                "Iată tot ce poate face acest bot. Funcționalitățile sunt împărțite "
                "în **butoane persistente** (vizibile pe canale) și **comenzi slash** (`/`).\n\u200b"
            ),
            color=0x2563EB,
        )

        # Buttons section
        embed.add_field(
            name="🔘 Butoane persistente (pentru toți membrii)",
            value=(
                "📝 **Depune CV** — apasă butonul din canalul de CV-uri și completează formularul "
                "(poză buletin, nume, luni în oraș, telefon). După aprobare admin, primești rolul de membru.\n\n"
                "📅 **Cere învoire** — apasă butonul din canalul de învoiri și completează "
                "(data, motiv, perioadă, mențiuni). Primești DM cu rezultatul după ce admin-ul decide.\n\u200b"
            ),
            inline=False,
        )

        # User commands section
        embed.add_field(
            name="💬 Comenzi pentru toți",
            value=(
                "`/ajutor` — afișează acest mesaj cu toate comenzile disponibile.\n\n"
                "`/amenzi-mele` — vezi amenzile tale și suma totală datorată (privat).\n\u200b"
            ),
            inline=False,
        )

        # Admin commands section (only show if admin)
        if is_admin:
            embed.add_field(
                name="🛡️ Comenzi de administrare (doar admini)",
                value=(
                    "`/resetcv @user` — resetează CV-ul unui utilizator, îi readuce rolul "
                    "de intrare și îi permite să depună din nou.\n\n"
                    "`/amenda @user` — deschide formular pentru a acorda o amendă "
                    "(Rank, Motiv, Sumă). Botul trimite DM utilizatorului automat.\n\n"
                    "`/sterge-amenda <ID>` — șterge o amendă acordată greșit (folosește ID-ul "
                    "din dashboard, copiezi cu un click).\n\u200b"
                ),
                inline=False,
            )
            embed.add_field(
                name="🖥️ Dashboard Web",
                value=(
                    "Accesează panoul de administrare pentru:\n"
                    "• Aprobare/respingere CV-uri & învoiri\n"
                    "• Gestionare amenzi (mark plătită/neplătită)\n"
                    "• Configurare roluri & canale\n"
                    "• Statistici și activitate în timp real\n"
                    "• Acțiuni în lot (bulk approve/reject/delete)\n\u200b"
                ),
                inline=False,
            )
        else:
            embed.add_field(
                name="🛡️ Comenzi de administrare",
                value=(
                    "Există comenzi suplimentare pentru administratori "
                    "(reset CV, amenzi, gestiune). Acestea sunt vizibile doar pentru admini.\n\u200b"
                ),
                inline=False,
            )

        embed.add_field(
            name="❓ Întrebări sau probleme?",
            value="Contactează un administrator pe server.",
            inline=False,
        )
        embed.set_footer(
            text=("Acces complet de administrator" if is_admin else "Membru standard")
            + " · Bot gestionat prin dashboard web"
        )

        await interaction.response.send_message(embed=embed, ephemeral=True)
        log.info(f"/ajutor used by {interaction.user} (admin={is_admin})")

    @tree.command(
        name="amenzi-mele",
        description="Afișează amenzile tale și suma totală datorată",
    )
    async def amenzi_mele(interaction: discord.Interaction):
        user_id = str(interaction.user.id)
        cursor = db.fines.find({"target_user_id": user_id}, {"_id": 0}).sort("data", -1)
        fines = await cursor.to_list(50)

        if not fines:
            embed = discord.Embed(
                title="✅ Nu ai nicio amendă",
                description="Bravo! Cazierul tău e curat. Continuă tot așa! 🎉",
                color=0x10B981,
            )
            await interaction.response.send_message(embed=embed, ephemeral=True)
            return

        total_owed = 0.0
        total_paid = 0.0
        unpaid_count = 0
        paid_count = 0
        for f in fines:
            amount = _parse_amount(f.get("suma", ""))
            if f.get("paid"):
                total_paid += amount
                paid_count += 1
            else:
                total_owed += amount
                unpaid_count += 1

        # Color based on whether user has unpaid fines
        color = 0xEF4444 if unpaid_count > 0 else 0x10B981

        embed = discord.Embed(
            title="📋 Amenzile tale",
            description=(
                f"Ai în total **{len(fines)}** "
                f"{'amendă' if len(fines) == 1 else 'amenzi'} "
                f"pe acest server.\n\u200b"
            ),
            color=color,
        )

        # Summary stats
        summary_lines = []
        if unpaid_count > 0:
            summary_lines.append(
                f"🔴 **Neplătite:** {unpaid_count} · **Total datorat: {_format_amount(total_owed)}**"
            )
        if paid_count > 0:
            summary_lines.append(
                f"🟢 **Plătite:** {paid_count} · Total achitat: {_format_amount(total_paid)}"
            )
        embed.add_field(name="Sumar", value="\n".join(summary_lines), inline=False)

        # List recent fines (up to 10)
        recent = fines[:10]
        lines = []
        for i, f in enumerate(recent, 1):
            status_emoji = "🟢" if f.get("paid") else "🔴"
            try:
                data_dt = datetime.fromisoformat(f.get("data", ""))
                date_str = data_dt.strftime("%d.%m.%Y")
            except Exception:
                date_str = "—"
            motiv = (f.get("motiv") or "")[:60]
            if len(f.get("motiv") or "") > 60:
                motiv += "..."
            lines.append(
                f"{status_emoji} **{f.get('suma', '—')}** · {date_str}\n"
                f"   *Motiv:* {motiv}\n"
                f"   *Rank:* {f.get('rank', '—')} · *Acordată de:* {f.get('acordata_de', '—')}"
            )
        embed.add_field(
            name=f"📜 Detalii ({'cele mai recente 10' if len(fines) > 10 else 'toate'})",
            value="\n\n".join(lines) if lines else "—",
            inline=False,
        )

        if unpaid_count > 0:
            embed.set_footer(
                text=f"💸 Plătește amenzile pentru a-ți curăța cazierul. Total de plătit: {_format_amount(total_owed)}"
            )
        else:
            embed.set_footer(text="✨ Toate amenzile sunt achitate. Felicitări!")

        await interaction.response.send_message(embed=embed, ephemeral=True)
        log.info(f"/amenzi-mele used by {interaction.user} ({unpaid_count} unpaid)")


def main():
    client.run(DISCORD_BOT_TOKEN, log_handler=None)


if __name__ == "__main__":
    main()

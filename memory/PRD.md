# Discord Bot Dashboard — PRD

## Original Problem Statement
"imi poti face un bot pentru discord?" → User wants a Discord bot (in Romanian) that:
1. Auto-assigns a role when a new member joins the server.
2. Has a persistent "Depune CV" button that opens a Discord Modal with 4 fields (poză buletin URL, nume, luni in oraș, telefon). After admin approval, bot swaps the user's entry role with a "member" role.
3. Has a persistent "Cere învoire" button that opens a Modal with 4 fields (data învoirii, motiv, perioada, alte mențiuni).
4. Provides a Web Dashboard for admins to view and approve/reject CV submissions and leave requests.
5. Login on dashboard via Discord OAuth — only server admins (Administrator or Manage Guild permission, or guild owner).
6. All settings (roles, channels) are configurable from the dashboard.
7. UI language: Romanian.

## Architecture
- **Backend**: FastAPI + Motor (MongoDB async) at `/app/backend/server.py`. Port 8001. Routes prefixed with `/api`.
- **Discord Bot**: discord.py at `/app/backend/bot.py` running as separate supervisor process (`/etc/supervisor/conf.d/discord_bot.conf`). Polls `db.bot_commands` every 2 seconds for dashboard-triggered actions.
- **Frontend**: React 19 + React Router 7 + Shadcn UI + Tailwind. Sidebar layout, dark theme (Swiss/Linear-inspired).
- **DB**: MongoDB collections: `settings`, `sessions`, `oauth_states`, `cv_submissions`, `leave_requests`, `bot_commands`.
- **Auth**: Discord OAuth2 (scopes: `identify guilds guilds.members.read`). Session cookies (httponly, secure, samesite=lax), 7-day expiry, stored in MongoDB.

## User Personas
- **Server Administrator**: Logs into dashboard with Discord, configures bot, approves/rejects member CVs and leave requests.
- **Server Member**: Interacts with bot inside Discord (buttons + modals). Submits CV to gain member role. Submits leave requests.

## Core Requirements
- Bot logged-in user: `Gallardo bot#2742` (Client ID 1503422495062233148), targeting guild `1484202009321013389`.
- All credentials in `/app/backend/.env`. Never hardcode.
- Romanian UI throughout.

## What's been implemented (2026-02-11)
- ✅ FastAPI backend with all REST endpoints (`/api/auth/*`, `/api/settings`, `/api/discord/*`, `/api/cvs`, `/api/leaves`, `/api/stats`).
- ✅ Discord OAuth login flow + admin-only session validation (Administrator/Manage Guild perm or guild owner).
- ✅ Discord bot:
  - `on_member_join` event → auto-assigns configured entry role.
  - Persistent `CVButtonView` with "Depune CV" button → opens `CVModal` (4 fields).
  - Persistent `LeaveButtonView` with "Cere învoire" button → opens `LeaveModal` (4 fields).
  - `command_poller` background task processes dashboard actions.
- ✅ Dashboard ↔ bot communication via `bot_commands` queue.
- ✅ DM to user + log channel embed on approve/reject.
- ✅ Role change on CV approval (adds member_role_id, removes entry_role_id).
- ✅ React dashboard: Login page, Sidebar layout, Overview, CV list with detail modal + Approve/Reject, Leave list with detail modal + Approve/Reject, Settings page (4 dropdowns for roles & channels, 2 buttons to post bot embeds).
- ✅ Backend tests passing 28/30 (the 2 failures are external: bot not invited to guild yet — user action required).

## Backlog / Future enhancements
- P1: Add caching layer on `/api/discord/roles` and `/api/discord/channels` (30s TTL) to reduce Discord API rate-limit risk.
- P1: Add pagination on `/api/cvs` and `/api/leaves` for growth beyond 500 items.
- P2: Implement "stuck job" recovery in `command_poller` (jobs stuck in `processing` state).
- P2: Validate role/channel IDs are numeric Snowflakes before save.
- P2: Switch from `@app.on_event` to FastAPI `lifespan` handler (deprecation).
- P2: Audit log of all admin actions (who approved/rejected what, when).
- P2: Filters & search in CV/Leave tables.
- P2: Email/Discord webhook notification to all admins when new CV/leave arrives.
- P3: Multi-guild support (currently locked to single GUILD_ID).
- P3: Built-in editor for the Discord embed messages.
- P3: Statistics charts (approval rate, weekly volume, etc.).

## Operational requirements (user must complete)
1. **Invite bot to server** using this URL (admin permissions needed):
   `https://discord.com/oauth2/authorize?client_id=1503422495062233148&permissions=268435472&scope=bot`
2. **Add OAuth redirect URI** in Discord Developer Portal → OAuth2:
   `https://discord-bot-maker-41.preview.emergentagent.com/api/auth/discord/callback`
3. **Enable Server Members Intent** in Discord Developer Portal → Bot (already done).
4. **Drag the bot role above** all roles it needs to manage (in Server Settings → Roles).

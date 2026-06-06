# Discord Bot Dashboard - PRD

## Problem Statement
Clonare bot Discord + site dashboard de pe https://github.com/dariusmudura/discord-bot-emergent în container nou și migrare date din site-ul vechi (CV-uri, învoiri, membri, amenzi, etc.).

## Architecture
- **Backend**: FastAPI (port 8001) — server.py
- **Bot Discord**: discord.py — bot.py (rulează ca supervisor program separat `discord_bot`)
- **Frontend**: React + Craco + Tailwind (port 3000)
- **DB**: MongoDB local (port 27017, DB: `discord_bot_dashboard`)
- **Auth**: Discord OAuth2

## Implementat (2026-01)
- Clonat repo GitHub și restaurat în /app
- Configurat .env cu credențiale Discord (token, client id/secret, guild id)
- Configurat PUBLIC_BASE_URL și FRONTEND_BASE_URL pentru noul URL
- Adăugat supervisor program `discord_bot` în /etc/supervisor/conf.d/discord_bot.conf
- Instalat dependențe backend (pip) și frontend (yarn)
- Bot Discord conectat ca 𝐋𝐨𝐬 𝐕𝐚𝐫𝐨𝐬 𝐁𝐨𝐭#5519
- Migrate 115 documente din site-ul vechi prin mongodump/mongorestore:
  - cv_submissions: 20
  - leave_requests: 8
  - member_meta: 10
  - bot_commands: 64
  - sessions, settings, bot_status, activity_log, cv_bypass, oauth_states, attendance_reports

## URL nou
https://233693f2-592a-412d-9653-922d229ae9b7.preview.emergentagent.com

## User Action Items
- Adăugat redirect URI `https://233693f2-592a-412d-9653-922d229ae9b7.preview.emergentagent.com/api/auth/discord/callback` în Discord Developer Portal
- Regenerat token Discord (expus în problem statement)

## Next / Backlog
- Modificări specifice (user încă decide)

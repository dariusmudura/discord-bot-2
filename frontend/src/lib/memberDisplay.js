// Helpers to display member nicknames consistently across the dashboard.
// Pass a list of members (from membersApi.list()) and you get a lookup map.

export function buildNicknameMap(members) {
  const map = new Map();
  (members || []).forEach((m) => {
    if (m.discord_user_id && m.nickname) {
      map.set(m.discord_user_id, m.nickname);
    }
  });
  return map;
}

// Returns the display name for a member or any entry that has discord_user_id
// `entry` is any object containing at least one of: discord_user_id, nume, nickname, discord_username
// `map` is a Map<discord_user_id, nickname> from buildNicknameMap
export function memberDisplay(entry, map) {
  if (!entry) return "—";
  const uid = entry.discord_user_id;
  const nick = (uid && map?.get && map.get(uid)) || entry.nickname || null;
  return nick || entry.nume || entry.discord_username || "—";
}

// Returns the real name when there's a nickname (for subtitle display).
export function memberRealNameIfNickname(entry, map) {
  if (!entry) return null;
  const uid = entry.discord_user_id;
  const nick = (uid && map?.get && map.get(uid)) || entry.nickname || null;
  if (!nick) return null;
  return entry.nume || entry.discord_username || null;
}

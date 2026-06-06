/**
 * Group items by relative date buckets: today / yesterday / week / older.
 * Returns an array of { label, items } preserving original order.
 */
const DAY = 24 * 60 * 60 * 1000;

const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};

export const groupByDate = (items, dateField) => {
  const now = startOfDay(new Date());
  const yesterday = now - DAY;
  const weekAgo = now - 6 * DAY;

  const buckets = {
    today: { label: "Astăzi", items: [] },
    yesterday: { label: "Ieri", items: [] },
    week: { label: "Această săptămână", items: [] },
    older: { label: "Mai vechi", items: [] },
  };

  for (const item of items) {
    const raw = item[dateField];
    if (!raw) {
      buckets.older.items.push(item);
      continue;
    }
    const ts = startOfDay(new Date(raw));
    if (ts === now) buckets.today.items.push(item);
    else if (ts === yesterday) buckets.yesterday.items.push(item);
    else if (ts > weekAgo) buckets.week.items.push(item);
    else buckets.older.items.push(item);
  }

  return Object.values(buckets).filter((b) => b.items.length > 0);
};

const COLORS = [
  { bg: "bg-blue-500/20", text: "text-blue-300", border: "border-blue-500/30" },
  { bg: "bg-emerald-500/20", text: "text-emerald-300", border: "border-emerald-500/30" },
  { bg: "bg-amber-500/20", text: "text-amber-300", border: "border-amber-500/30" },
  { bg: "bg-fuchsia-500/20", text: "text-fuchsia-300", border: "border-fuchsia-500/30" },
  { bg: "bg-cyan-500/20", text: "text-cyan-300", border: "border-cyan-500/30" },
  { bg: "bg-rose-500/20", text: "text-rose-300", border: "border-rose-500/30" },
  { bg: "bg-indigo-500/20", text: "text-indigo-300", border: "border-indigo-500/30" },
  { bg: "bg-teal-500/20", text: "text-teal-300", border: "border-teal-500/30" },
];

export const initialsFromName = (name) => {
  if (!name) return "?";
  const cleaned = String(name).replace(/[^a-zA-Z0-9\u00C0-\u017F\s.]/g, " ").trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

export const colorFromString = (str) => {
  if (!str) return COLORS[0];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return COLORS[Math.abs(hash) % COLORS.length];
};

export const relativeTime = (iso) => {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "acum câteva secunde";
    if (diff < 3600) return `acum ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `acum ${Math.floor(diff / 3600)}h`;
    if (diff < 7 * 86400) return `acum ${Math.floor(diff / 86400)} zile`;
    return d.toLocaleDateString("ro-RO", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return iso;
  }
};

export const fullDateTime = (iso) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("ro-RO", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
};

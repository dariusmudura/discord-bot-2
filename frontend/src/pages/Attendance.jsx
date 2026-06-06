import { useEffect, useState, useMemo } from "react";
import { attendanceApi, membersApi, discordApi, leaveApi } from "../lib/api";
import {
  ClipboardCheck,
  Send,
  Search,
  CheckCircle2,
  XCircle,
  CircleDashed,
  Hash,
  Trash2,
  ChevronDown,
  ChevronRight,
  Users,
  CalendarDays,
  Pencil,
  Save,
  X as XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { initialsFromName, colorFromString, fullDateTime } from "../lib/grouping";
import { getLeaveStatus } from "../lib/dateParse";
import { buildNicknameMap, memberDisplay, memberRealNameIfNickname } from "../lib/memberDisplay";

const Avatar = ({ name }) => {
  const color = colorFromString(name || "?");
  const initials = initialsFromName(name || "?");
  return (
    <div
      className={`w-8 h-8 rounded-full border ${color.border} ${color.bg} ${color.text} flex items-center justify-center text-xs font-semibold shrink-0`}
    >
      {initials}
    </div>
  );
};

export default function Attendance() {
  const [members, setMembers] = useState([]);
  const [channels, setChannels] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [channelId, setChannelId] = useState("");
  // status map: discord_user_id -> "present" | "absent" | undefined (not marked)
  const [statusMap, setStatusMap] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [expanded, setExpanded] = useState(new Set());
  const [activeLeaveUserIds, setActiveLeaveUserIds] = useState(new Set());
  const [upcomingLeaveUserIds, setUpcomingLeaveUserIds] = useState(new Set());
  // Edit existing report state
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editStatusMap, setEditStatusMap] = useState({});
  const [editSearch, setEditSearch] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const results = await Promise.allSettled([
        membersApi.list(),
        discordApi.channels(),
        attendanceApi.list(50),
        // Fetch both pending and approved (non-rejected) leaves
        Promise.all([
          leaveApi.list("approved").catch(() => []),
          leaveApi.list("pending").catch(() => []),
        ]).then(([a, b]) => [...a, ...b]),
      ]);
      const [mRes, cRes, hRes, leavesRes] = results;

      if (mRes.status === "fulfilled") setMembers(mRes.value || []);
      else toast.error("Nu am putut încărca membrii");

      if (cRes.status === "fulfilled") setChannels(cRes.value || []);
      else toast.error("Nu am putut încărca canalele Discord (încearcă din nou)");

      if (hRes.status === "fulfilled") setHistory(hRes.value || []);

      const activeIds = new Set();
      const upcomingIds = new Set();
      if (leavesRes.status === "fulfilled") {
        (leavesRes.value || []).forEach((lv) => {
          if (!lv.discord_user_id) return;
          const st = getLeaveStatus(lv);
          if (st === "active") activeIds.add(lv.discord_user_id);
          else if (st === "upcoming") upcomingIds.add(lv.discord_user_id);
        });
      }
      setActiveLeaveUserIds(activeIds);
      setUpcomingLeaveUserIds(upcomingIds);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const nicknameMap = useMemo(() => buildNicknameMap(members), [members]);

  const filteredMembers = useMemo(() => {
    if (!search.trim()) return members;
    const q = search.toLowerCase();
    return members.filter(
      (m) =>
        (m.nume || "").toLowerCase().includes(q) ||
        (m.nickname || "").toLowerCase().includes(q) ||
        (m.discord_username || "").toLowerCase().includes(q),
    );
  }, [members, search]);

  const setStatus = (uid, status) => {
    setStatusMap((prev) => {
      const n = { ...prev };
      if (n[uid] === status) delete n[uid];
      else n[uid] = status;
      return n;
    });
  };

  const markAllVisible = (status) => {
    setStatusMap((prev) => {
      const n = { ...prev };
      filteredMembers.forEach((m) => {
        n[m.discord_user_id] = status;
      });
      return n;
    });
  };

  const markUnmarkedAsAbsent = () => {
    setStatusMap((prev) => {
      const n = { ...prev };
      members.forEach((m) => {
        if (!n[m.discord_user_id]) n[m.discord_user_id] = "absent";
      });
      return n;
    });
  };

  const resetAll = () => {
    setStatusMap({});
  };

  const presentCount = useMemo(
    () => Object.values(statusMap).filter((s) => s === "present").length,
    [statusMap],
  );
  const absentCount = useMemo(
    () => Object.values(statusMap).filter((s) => s === "absent").length,
    [statusMap],
  );
  const totalMarked = presentCount + absentCount;

  const submit = async () => {
    if (totalMarked === 0) {
      toast.error("Marchează cel puțin un membru ca prezent sau absent.");
      return;
    }
    setSubmitting(true);
    try {
      const entries = members
        .filter((m) => statusMap[m.discord_user_id])
        .map((m) => ({
          discord_user_id: m.discord_user_id,
          discord_username: m.discord_username,
          nume: m.nume,
          status: statusMap[m.discord_user_id],
        }));
      const res = await attendanceApi.create({
        title: title.trim() || null,
        note: note.trim() || null,
        channel_id: channelId || null,
        entries,
      });
      if (channelId) {
        if (res.channel_result?.ok) {
          toast.success("Raport trimis în canalul Discord.");
        } else {
          toast.success("Raport salvat (trimitere pe canal a eșuat — verifică permisiunile).");
        }
      } else {
        toast.success("Raport salvat.");
      }
      // Reset form
      setTitle("");
      setNote("");
      setStatusMap({});
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la trimitere");
    } finally {
      setSubmitting(false);
    }
  };

  const doDelete = async (id) => {
    try {
      await attendanceApi.delete(id);
      toast.success("Raport șters.");
      setConfirmDelete(null);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la ștergere");
    }
  };

  const toggleExpand = (id) => {
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const startEdit = (r) => {
    setEditingId(r.id);
    setEditTitle(r.title || "");
    setEditNote(r.note || "");
    setEditSearch("");
    // Map entries: discord_user_id -> "present"|"absent"
    const initial = {};
    (r.entries || []).forEach((e) => {
      if (e.discord_user_id && e.status) initial[e.discord_user_id] = e.status;
    });
    setEditStatusMap(initial);
    // Make sure the report is expanded so user sees the form
    setExpanded((prev) => new Set([...prev, r.id]));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle("");
    setEditNote("");
    setEditStatusMap({});
    setEditSearch("");
  };

  const setEditStatus = (uid, status) => {
    setEditStatusMap((prev) => {
      const n = { ...prev };
      if (n[uid] === status) delete n[uid];
      else n[uid] = status;
      return n;
    });
  };

  const saveEdit = async (reportId) => {
    if (Object.keys(editStatusMap).length === 0) {
      toast.error("Marchează cel puțin un membru.");
      return;
    }
    setEditBusy(true);
    try {
      const entries = members
        .filter((m) => editStatusMap[m.discord_user_id])
        .map((m) => ({
          discord_user_id: m.discord_user_id,
          discord_username: m.discord_username,
          nume: m.nume,
          status: editStatusMap[m.discord_user_id],
        }));
      const updated = await attendanceApi.update(reportId, {
        title: editTitle.trim() || null,
        note: editNote.trim() || null,
        entries,
      });
      if (updated.edit_result?.ok) {
        if (updated.edit_result.mode === "edit") {
          toast.success("Raport editat. Mesajul de pe Discord a fost actualizat.");
        } else if (updated.edit_result.mode === "first_post") {
          toast.success("Raport editat. Mesaj trimis pe Discord (raport vechi fără ID).");
        } else if (updated.edit_result.mode === "repost") {
          toast.success("Raport editat. Mesajul vechi nu a putut fi editat — am trimis unul nou.");
        } else {
          toast.success("Raport editat și trimis pe Discord.");
        }
      } else if (updated.edit_result?.status) {
        toast.success(`Raport salvat (Discord status ${updated.edit_result.status}). Verifică permisiunile botului.`);
      } else {
        toast.success("Raport salvat.");
      }
      setHistory((prev) => prev.map((r) => (r.id === reportId ? updated : r)));
      cancelEdit();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la editare");
    } finally {
      setEditBusy(false);
    }
  };

  const filteredEditMembers = useMemo(() => {
    if (!editSearch.trim()) return members;
    const q = editSearch.toLowerCase();
    return members.filter(
      (m) =>
        (m.nume || "").toLowerCase().includes(q) ||
        (m.nickname || "").toLowerCase().includes(q) ||
        (m.discord_username || "").toLowerCase().includes(q),
    );
  }, [members, editSearch]);

  return (
    <div data-testid="attendance-page" className="p-8 fade-up pb-24 max-w-7xl">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Operațional
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Prezențe</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Selectează fiecare membru ca prezent sau absent, apoi trimite raportul ca embed într-un canal Discord.
        </p>
      </div>

      {loading ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-12 text-center text-neutral-500 mono text-sm">
          Se încarcă...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Form */}
          <div className="lg:col-span-2 space-y-5 border border-[#262626] bg-[#0A0A0A] rounded-lg p-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Titlu raport (opțional)
                </label>
                <Input
                  data-testid="attendance-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Prezență ședință Vineri"
                  maxLength={120}
                  className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Canal trimitere (opțional)
                </label>
                <Select value={channelId || "__none"} onValueChange={(v) => setChannelId(v === "__none" ? "" : v)}>
                  <SelectTrigger
                    data-testid="attendance-channel"
                    className="bg-[#050505] border-[#262626] focus:ring-emerald-500/30"
                  >
                    <SelectValue placeholder="— niciun canal —" />
                  </SelectTrigger>
                  <SelectContent className="bg-[#0A0A0A] border-[#262626]">
                    <SelectItem value="__none">— niciun canal —</SelectItem>
                    {channels.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        <span className="inline-flex items-center gap-1">
                          <Hash className="w-3 h-3" /> {c.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                Notă (opțional)
              </label>
              <Textarea
                data-testid="attendance-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Detalii despre raport (afișate în embed)"
                rows={2}
                maxLength={1000}
                className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30 resize-none"
              />
            </div>

            {/* Counters & bulk */}
            <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-[#262626]">
              <div className="flex items-center gap-3 text-xs mono">
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {presentCount} prezenți
                </span>
                <span className="inline-flex items-center gap-1.5 text-red-400">
                  <XCircle className="w-3.5 h-3.5" /> {absentCount} absenți
                </span>
                <span className="inline-flex items-center gap-1.5 text-neutral-500">
                  <CircleDashed className="w-3.5 h-3.5" /> {members.length - totalMarked} nemarcați
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => markAllVisible("present")}
                  data-testid="attendance-mark-all-present"
                  className="px-2 py-1 text-[10px] mono uppercase tracking-wider bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 rounded hover:bg-emerald-500/20"
                >
                  Toți prezenți
                </button>
                <button
                  onClick={() => markAllVisible("absent")}
                  data-testid="attendance-mark-all-absent"
                  className="px-2 py-1 text-[10px] mono uppercase tracking-wider bg-red-500/10 text-red-300 border border-red-500/30 rounded hover:bg-red-500/20"
                >
                  Toți absenți
                </button>
                <button
                  onClick={markUnmarkedAsAbsent}
                  disabled={members.length - totalMarked === 0}
                  data-testid="attendance-mark-rest-absent"
                  title="Marchează ca absenți toți membrii încă nemarcați"
                  className="px-2 py-1 text-[10px] mono uppercase tracking-wider bg-amber-500/10 text-amber-300 border border-amber-500/30 rounded hover:bg-amber-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Restul absenți
                </button>
                <button
                  onClick={resetAll}
                  data-testid="attendance-reset"
                  className="px-2 py-1 text-[10px] mono uppercase tracking-wider bg-transparent text-neutral-400 border border-[#3A3A3A] rounded hover:bg-white/[0.04]"
                >
                  Resetează
                </button>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
              <Input
                data-testid="attendance-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Caută membru..."
                className="pl-9 h-9 bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
              />
            </div>

            {/* Members list */}
            <div className="max-h-[480px] overflow-y-auto space-y-1.5 border border-[#262626] rounded-md bg-[#050505] p-2">
              {filteredMembers.length === 0 ? (
                <div className="text-center py-6 text-sm text-neutral-500">
                  {members.length === 0 ? "Niciun membru aprobat." : "Niciun rezultat."}
                </div>
              ) : (
                filteredMembers.map((m) => {
                  const s = statusMap[m.discord_user_id];
                  const onLeave = activeLeaveUserIds.has(m.discord_user_id);
                  const upcomingLeave = !onLeave && upcomingLeaveUserIds.has(m.discord_user_id);
                  return (
                    <div
                      key={m.id}
                      data-testid={`attendance-row-${m.discord_user_id}`}
                      className={`flex items-center gap-3 px-3 py-2 rounded-md border transition-all ${
                        s === "present"
                          ? "border-emerald-500/40 bg-emerald-500/[0.06]"
                          : s === "absent"
                            ? "border-red-500/40 bg-red-500/[0.06]"
                            : "border-[#262626] bg-[#0A0A0A] hover:bg-[#0F0F0F]"
                      }`}
                    >
                      <Avatar name={memberDisplay(m, nicknameMap)} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate flex items-center gap-1.5">
                          {memberDisplay(m, nicknameMap)}
                          {onLeave && (
                            <span
                              data-testid={`attendance-on-leave-${m.discord_user_id}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/40 shrink-0"
                              title="Are învoire activă"
                            >
                              <CalendarDays className="w-2.5 h-2.5" strokeWidth={2.5} />
                              Învoit
                            </span>
                          )}
                          {upcomingLeave && (
                            <span
                              data-testid={`attendance-upcoming-leave-${m.discord_user_id}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-blue-500/15 text-blue-300 border border-blue-500/40 shrink-0"
                              title="Are învoire viitoare aprobată"
                            >
                              <CalendarDays className="w-2.5 h-2.5" strokeWidth={2.5} />
                              Învoire viitoare
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-neutral-500 truncate mono">
                          {memberRealNameIfNickname(m, nicknameMap) ? `${memberRealNameIfNickname(m, nicknameMap)} • ` : ""}@{m.discord_username}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setStatus(m.discord_user_id, "present")}
                          data-testid={`attendance-present-${m.discord_user_id}`}
                          className={`flex items-center gap-1 px-2 py-1 text-[10px] mono uppercase tracking-wider rounded-md border transition-all ${
                            s === "present"
                              ? "bg-emerald-500/30 text-emerald-200 border-emerald-500/60"
                              : "bg-transparent text-emerald-400/70 border-emerald-500/20 hover:bg-emerald-500/10 hover:text-emerald-300"
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" strokeWidth={2} />
                          Prezent
                        </button>
                        <button
                          onClick={() => setStatus(m.discord_user_id, "absent")}
                          data-testid={`attendance-absent-${m.discord_user_id}`}
                          className={`flex items-center gap-1 px-2 py-1 text-[10px] mono uppercase tracking-wider rounded-md border transition-all ${
                            s === "absent"
                              ? "bg-red-500/30 text-red-200 border-red-500/60"
                              : "bg-transparent text-red-400/70 border-red-500/20 hover:bg-red-500/10 hover:text-red-300"
                          }`}
                        >
                          <XCircle className="w-3 h-3" strokeWidth={2} />
                          Absent
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <Button
              data-testid="attendance-submit"
              onClick={submit}
              disabled={submitting || totalMarked === 0}
              className="w-full bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
            >
              <Send className="w-4 h-4 mr-2" />
              {submitting
                ? "Se trimite..."
                : `Trimite raport (${presentCount} prezenți, ${absentCount} absenți)`}
            </Button>
          </div>

          {/* Right: History */}
          <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-5">
            <div className="flex items-center gap-2 mb-4">
              <ClipboardCheck className="w-4 h-4 text-neutral-400" strokeWidth={1.75} />
              <div className="text-sm font-semibold">Rapoarte recente</div>
            </div>
            {history.length === 0 ? (
              <div className="text-center py-8 text-xs text-neutral-500">
                Nu există rapoarte încă.
              </div>
            ) : (
              <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                {history.map((r) => {
                  const isExpanded = expanded.has(r.id);
                  const presentEntries = (r.entries || []).filter((e) => e.status === "present");
                  const absentEntries = (r.entries || []).filter((e) => e.status === "absent");
                  return (
                    <div
                      key={r.id}
                      data-testid={`attendance-history-${r.id}`}
                      className="border border-[#262626] bg-[#050505] rounded-md"
                    >
                      <div className="p-3">
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <button
                            onClick={() => toggleExpand(r.id)}
                            data-testid={`attendance-expand-${r.id}`}
                            className="flex items-start gap-1.5 flex-1 min-w-0 text-left"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                            )}
                            <div className="font-medium text-sm truncate">{r.title}</div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {editingId !== r.id && (
                              <button
                                onClick={() => startEdit(r)}
                                data-testid={`attendance-edit-${r.id}`}
                                className="text-neutral-500 hover:text-blue-400"
                                title="Editează raport"
                              >
                                <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </button>
                            )}
                            <button
                              onClick={() => setConfirmDelete(r)}
                              data-testid={`attendance-delete-${r.id}`}
                              className="text-neutral-500 hover:text-red-400"
                              title="Șterge raport"
                            >
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>
                        <div className="text-[11px] text-neutral-500 mono mb-2 pl-5">
                          {fullDateTime(r.created_at)} • {r.created_by}
                          {r.updated_at && r.updated_at !== r.created_at && (
                            <span className="text-blue-400/70"> • editat {fullDateTime(r.updated_at)}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-[10px] mono pl-5 flex-wrap">
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" /> {r.present_count}
                          </span>
                          <span className="inline-flex items-center gap-1 text-red-400">
                            <XCircle className="w-3 h-3" /> {r.absent_count}
                          </span>
                          <span className="inline-flex items-center gap-1 text-neutral-400">
                            <Users className="w-3 h-3" /> {(r.entries || []).length}
                          </span>
                          {r.channel_id && (
                            <span className={`inline-flex items-center gap-1 ${r.channel_result?.ok ? "text-emerald-500" : "text-neutral-500"}`}>
                              <Hash className="w-3 h-3" /> {r.channel_result?.ok ? "trimis" : "canal"}
                            </span>
                          )}
                        </div>
                      </div>
                      {isExpanded && editingId === r.id && (
                        <div className="border-t border-[#262626] p-3 space-y-3 bg-blue-500/[0.03]">
                          <div className="flex items-center gap-2 text-xs text-blue-300">
                            <Pencil className="w-3.5 h-3.5" strokeWidth={2} />
                            <span className="mono uppercase tracking-wider">Editare raport</span>
                          </div>
                          <div>
                            <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1 block">
                              Titlu
                            </label>
                            <Input
                              data-testid={`attendance-edit-title-${r.id}`}
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-blue-500/30"
                              maxLength={120}
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1 block">
                              Notă
                            </label>
                            <Textarea
                              data-testid={`attendance-edit-note-${r.id}`}
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              rows={2}
                              maxLength={1000}
                              className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-blue-500/30 resize-none"
                            />
                          </div>
                          <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
                            <Input
                              value={editSearch}
                              onChange={(e) => setEditSearch(e.target.value)}
                              placeholder="Caută membru..."
                              className="pl-9 h-9 bg-[#0A0A0A] border-[#262626] focus-visible:ring-blue-500/30"
                            />
                          </div>
                          <div className="max-h-56 overflow-y-auto space-y-1 border border-[#262626] rounded-md bg-[#050505] p-2">
                            {filteredEditMembers.length === 0 ? (
                              <div className="text-center py-4 text-xs text-neutral-500">
                                Niciun rezultat.
                              </div>
                            ) : (
                              filteredEditMembers.map((m) => {
                                const s = editStatusMap[m.discord_user_id];
                                return (
                                  <div
                                    key={m.id}
                                    data-testid={`attendance-edit-row-${m.discord_user_id}`}
                                    className={`flex items-center gap-2 px-2 py-1 rounded-md border ${
                                      s === "present"
                                        ? "border-emerald-500/40 bg-emerald-500/[0.06]"
                                        : s === "absent"
                                          ? "border-red-500/40 bg-red-500/[0.06]"
                                          : "border-[#262626]"
                                    }`}
                                  >
                                    <Avatar name={memberDisplay(m, nicknameMap)} />
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs font-medium truncate">{memberDisplay(m, nicknameMap)}</div>
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <button
                                        onClick={() => setEditStatus(m.discord_user_id, "present")}
                                        data-testid={`attendance-edit-present-${m.discord_user_id}`}
                                        className={`px-1.5 py-0.5 text-[9px] mono uppercase tracking-wider rounded border ${
                                          s === "present"
                                            ? "bg-emerald-500/30 text-emerald-200 border-emerald-500/60"
                                            : "bg-transparent text-emerald-400/70 border-emerald-500/20 hover:bg-emerald-500/10"
                                        }`}
                                      >
                                        Prezent
                                      </button>
                                      <button
                                        onClick={() => setEditStatus(m.discord_user_id, "absent")}
                                        data-testid={`attendance-edit-absent-${m.discord_user_id}`}
                                        className={`px-1.5 py-0.5 text-[9px] mono uppercase tracking-wider rounded border ${
                                          s === "absent"
                                            ? "bg-red-500/30 text-red-200 border-red-500/60"
                                            : "bg-transparent text-red-400/70 border-red-500/20 hover:bg-red-500/10"
                                        }`}
                                      >
                                        Absent
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={cancelEdit}
                              className="bg-transparent border-[#3A3A3A] hover:bg-white/[0.04]"
                            >
                              <XIcon className="w-3.5 h-3.5 mr-1" /> Anulează
                            </Button>
                            <Button
                              size="sm"
                              data-testid={`attendance-save-${r.id}`}
                              onClick={() => saveEdit(r.id)}
                              disabled={editBusy}
                              className="bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
                            >
                              <Save className="w-3.5 h-3.5 mr-1" />
                              {editBusy ? "Se salvează..." : "Salvează"}
                            </Button>
                          </div>
                        </div>
                      )}
                      {isExpanded && editingId !== r.id && (
                        <div className="border-t border-[#262626] p-3 space-y-2">
                          {r.note && (
                            <p className="text-xs text-neutral-300 whitespace-pre-wrap mb-2">{r.note}</p>
                          )}
                          {presentEntries.length > 0 && (
                            <div>
                              <div className="text-[10px] uppercase tracking-[0.18em] text-emerald-400 mono mb-1">
                                Prezenți ({presentEntries.length})
                              </div>
                              <ul className="space-y-0.5 text-xs text-neutral-300">
                                {presentEntries.map((e) => (
                                  <li key={`p-${e.discord_user_id}`} className="truncate">
                                    {e.nume || e.discord_username || e.discord_user_id}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {absentEntries.length > 0 && (
                            <div>
                              <div className="text-[10px] uppercase tracking-[0.18em] text-red-400 mono mb-1">
                                Absenți ({absentEntries.length})
                              </div>
                              <ul className="space-y-0.5 text-xs text-neutral-300">
                                {absentEntries.map((e) => (
                                  <li key={`a-${e.discord_user_id}`} className="truncate">
                                    {e.nume || e.discord_username || e.discord_user_id}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent className="bg-[#050505] border-[#262626]">
          <AlertDialogHeader>
            <AlertDialogTitle>Șterge raport?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Mesajul trimis în canalul Discord rămâne; doar înregistrarea de aici se șterge.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]">
              Anulează
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => doDelete(confirmDelete.id)}
              className="bg-red-600 hover:bg-red-500 text-white"
            >
              <Trash2 className="w-4 h-4 mr-2" /> Șterge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

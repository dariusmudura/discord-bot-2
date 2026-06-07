import { useEffect, useState, useMemo } from "react";
import { tasksApi, membersApi, discordApi } from "../lib/api";
import {
  ClipboardList,
  Send,
  Users,
  CheckCircle2,
  XCircle,
  Hash,
  Trash2,
  Search,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronRight,
  Wallet,
  Undo2,
  Pencil,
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../components/ui/dialog";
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
import { buildNicknameMap, memberDisplay, memberRealNameIfNickname } from "../lib/memberDisplay";

const Avatar = ({ name }) => {
  const color = colorFromString(name || "?");
  const initials = initialsFromName(name || "?");
  return (
    <div
      className={`w-7 h-7 rounded-full border ${color.border} ${color.bg} ${color.text} flex items-center justify-center text-[10px] font-semibold shrink-0`}
    >
      {initials}
    </div>
  );
};

export default function Tasks() {
  const [members, setMembers] = useState([]);
  const [channels, setChannels] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [channelId, setChannelId] = useState("");
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [expanded, setExpanded] = useState(new Set());
  const [togglingPaid, setTogglingPaid] = useState(new Set());

  // Edit task state
  const [editing, setEditing] = useState(null); // task being edited
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDeadline, setEditDeadline] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editAddIds, setEditAddIds] = useState(new Set());
  const [editSearch, setEditSearch] = useState("");

  const openEdit = (t) => {
    setEditing(t);
    setEditTitle(t.title || "");
    setEditDescription(t.description || "");
    setEditDeadline(t.deadline || "");
    setEditAddIds(new Set());
    setEditSearch("");
  };

  const closeEdit = () => {
    setEditing(null);
    setEditTitle("");
    setEditDescription("");
    setEditDeadline("");
    setEditAddIds(new Set());
    setEditSearch("");
  };

  const toggleEditAdd = (uid) => {
    setEditAddIds((prev) => {
      const n = new Set(prev);
      if (n.has(uid)) n.delete(uid);
      else n.add(uid);
      return n;
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    if (!editTitle.trim() || !editDescription.trim()) {
      toast.error("Titlu și descriere sunt obligatorii.");
      return;
    }
    setEditSaving(true);
    try {
      const res = await tasksApi.update(editing.id, {
        title: editTitle.trim(),
        description: editDescription.trim(),
        deadline: editDeadline.trim(),
        add_assignee_user_ids: Array.from(editAddIds),
      });
      // Update in state
      setHistory((prev) => prev.map((t) => (t.id === editing.id ? res.task : t)));
      const e = res.edits || {};
      const parts = [];
      if (e.channel_edited === true) parts.push("canal editat");
      else if (e.channel_edited === false) parts.push("canal eșuat");
      if (e.dm_edited) parts.push(`${e.dm_edited} DM editate`);
      if (e.dm_failed) parts.push(`${e.dm_failed} DM eșuate`);
      if (e.dm_skipped) parts.push(`${e.dm_skipped} fără ID stocat`);
      if (e.dm_new_sent) parts.push(`${e.dm_new_sent} DM noi`);
      if (e.dm_new_failed) parts.push(`${e.dm_new_failed} DM noi eșuate`);
      toast.success("Task actualizat" + (parts.length ? ` (${parts.join(", ")}).` : "."));
      closeEdit();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Eroare la editare");
    } finally {
      setEditSaving(false);
    }
  };

  const togglePaid = async (taskId, discordUserId) => {
    const key = `${taskId}:${discordUserId}`;
    if (togglingPaid.has(key)) return;
    setTogglingPaid((prev) => new Set(prev).add(key));
    try {
      const res = await tasksApi.togglePaid(taskId, discordUserId);
      setHistory((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          return {
            ...t,
            assignees: (t.assignees || []).map((a) =>
              a.discord_user_id === discordUserId
                ? { ...a, paid: res.paid, paid_at: res.paid_at, paid_by: res.paid_by }
                : a,
            ),
          };
        }),
      );
      if (res.paid) {
        toast.success(
          res.dm_sent
            ? "Marcat ca plătit. DM trimis membrului."
            : "Marcat ca plătit (DM-ul nu a putut fi livrat).",
        );
      } else {
        toast.success("Marcat ca neplătit.");
      }
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare");
    } finally {
      setTogglingPaid((prev) => {
        const n = new Set(prev);
        n.delete(key);
        return n;
      });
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

  const load = async () => {
    setLoading(true);
    try {
      const results = await Promise.allSettled([
        membersApi.list(),
        discordApi.channels(),
        tasksApi.list(50),
      ]);
      const [m, c, t] = results;
      if (m.status === "fulfilled") setMembers(m.value || []);
      else toast.error("Nu am putut încărca membrii");
      if (c.status === "fulfilled") setChannels(c.value || []);
      else toast.error("Nu am putut încărca canalele Discord (încearcă din nou)");
      if (t.status === "fulfilled") setHistory(t.value || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const nicknameMap = useMemo(() => buildNicknameMap(members), [members]);

  // Exclude Jefe (7) and Subjefe (6) from weekly task assignment
  const assignableMembers = useMemo(
    () => members.filter((m) => (m.rank_priority || 0) < 6),
    [members],
  );

  const filteredMembers = useMemo(() => {
    if (!search.trim()) return assignableMembers;
    const q = search.toLowerCase();
    return assignableMembers.filter(
      (m) =>
        (m.nume || "").toLowerCase().includes(q) ||
        (m.nickname || "").toLowerCase().includes(q) ||
        (m.discord_username || "").toLowerCase().includes(q),
    );
  }, [assignableMembers, search]);

  const toggleMember = (id) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const toggleAllVisible = () => {
    const allVisible = filteredMembers.map((m) => m.discord_user_id);
    const allSelected = allVisible.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (allSelected) allVisible.forEach((id) => n.delete(id));
      else allVisible.forEach((id) => n.add(id));
      return n;
    });
  };

  const submit = async () => {
    if (!title.trim() || !description.trim()) {
      toast.error("Titlu și descriere sunt obligatorii.");
      return;
    }
    if (selectedIds.size === 0) {
      toast.error("Alege cel puțin un membru.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await tasksApi.create({
        title: title.trim(),
        description: description.trim(),
        deadline: deadline.trim() || null,
        assignee_user_ids: Array.from(selectedIds),
        channel_id: channelId || null,
      });
      const okCount = (res.assignees || []).filter((a) => a.dm_sent).length;
      const failCount = (res.assignees || []).length - okCount;
      toast.success(
        `Task trimis. ${okCount} DM-uri reușite${failCount ? `, ${failCount} eșuate` : ""}.`,
      );
      // Reset form
      setTitle("");
      setDescription("");
      setDeadline("");
      setSelectedIds(new Set());
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la trimitere");
    } finally {
      setSubmitting(false);
    }
  };

  const doDelete = async (id) => {
    try {
      await tasksApi.delete(id);
      toast.success("Task șters din istoric.");
      setConfirmDelete(null);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la ștergere");
    }
  };

  const allVisibleSelected =
    filteredMembers.length > 0 &&
    filteredMembers.every((m) => selectedIds.has(m.discord_user_id));

  return (
    <div data-testid="tasks-page" className="p-8 fade-up pb-24 max-w-7xl">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Operațional
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Task săptămânal</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Trimite un task fiecărui membru via DM și/sau anunță într-un canal. Selectează unul, mai mulți sau toți membrii.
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
            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                Titlu task
              </label>
              <Input
                data-testid="task-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Patrulă zona industrială"
                maxLength={200}
                className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
              />
            </div>

            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                Descriere
              </label>
              <Textarea
                data-testid="task-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detalii complete despre task-ul săptămânii..."
                rows={5}
                maxLength={2000}
                className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30 resize-none"
              />
              <div className="text-[10px] text-neutral-600 mono mt-1 text-right">
                {description.length}/2000
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Termen (opțional)
                </label>
                <Input
                  data-testid="task-deadline"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  placeholder="Ex: Duminică 23:59"
                  maxLength={120}
                  className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Canal anunț (opțional)
                </label>
                <Select value={channelId || "__none"} onValueChange={(v) => setChannelId(v === "__none" ? "" : v)}>
                  <SelectTrigger
                    data-testid="task-channel"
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

            {/* Members selection */}
            <div className="border-t border-[#262626] pt-4">
              <div className="flex items-center justify-between mb-3">
                <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
                  Destinatari ({selectedIds.size} / {assignableMembers.length})
                </div>
                <button
                  onClick={toggleAllVisible}
                  data-testid="task-toggle-all-members"
                  className="flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white mono"
                >
                  {allVisibleSelected ? (
                    <CheckSquare className="w-3.5 h-3.5" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  {allVisibleSelected ? "Deselectează tot" : "Selectează tot"}
                </button>
              </div>

              <div className="relative mb-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
                <Input
                  data-testid="task-member-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Caută membru..."
                  className="pl-9 h-9 bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
                />
              </div>

              <div className="max-h-72 overflow-y-auto space-y-1 border border-[#262626] rounded-md bg-[#050505] p-2">
                {filteredMembers.length === 0 ? (
                  <div className="text-center py-6 text-sm text-neutral-500">
                    {assignableMembers.length === 0 ? "Niciun membru eligibil (Jefe și Subjefe sunt excluși)." : "Niciun rezultat."}
                  </div>
                ) : (
                  filteredMembers.map((m) => {
                    const isSel = selectedIds.has(m.discord_user_id);
                    return (
                      <button
                        key={m.id}
                        onClick={() => toggleMember(m.discord_user_id)}
                        data-testid={`task-member-toggle-${m.discord_user_id}`}
                        className={`w-full flex items-center gap-3 px-2 py-1.5 rounded-md text-left transition-all ${
                          isSel
                            ? "bg-emerald-500/10 ring-1 ring-emerald-500/40"
                            : "hover:bg-white/[0.03]"
                        }`}
                      >
                        {isSel ? (
                          <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={2} />
                        ) : (
                          <Square className="w-4 h-4 text-neutral-500 shrink-0" strokeWidth={1.75} />
                        )}
                        <Avatar name={memberDisplay(m, nicknameMap)} />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{memberDisplay(m, nicknameMap)}</div>
                          <div className="text-[10px] text-neutral-500 truncate mono">
                            {memberRealNameIfNickname(m, nicknameMap) ? `${memberRealNameIfNickname(m, nicknameMap)} • ` : ""}@{m.discord_username}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <Button
              data-testid="task-submit"
              onClick={submit}
              disabled={submitting}
              className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Send className="w-4 h-4 mr-2" />
              {submitting ? "Se trimite..." : `Trimite task la ${selectedIds.size} ${selectedIds.size === 1 ? "membru" : "membri"}`}
            </Button>
          </div>

          {/* Right: History */}
          <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-5">
            <div className="flex items-center gap-2 mb-4">
              <ClipboardList className="w-4 h-4 text-neutral-400" strokeWidth={1.75} />
              <div className="text-sm font-semibold">Task-uri trimise</div>
            </div>
            {history.length === 0 ? (
              <div className="text-center py-8 text-xs text-neutral-500">
                Nu există task-uri încă.
              </div>
            ) : (
              <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
                {history.map((t) => {
                  const assignees = t.assignees || [];
                  const okCount = assignees.filter((a) => a.dm_sent).length;
                  const failCount = assignees.length - okCount;
                  const paidCount = assignees.filter((a) => a.paid).length;
                  const isExpanded = expanded.has(t.id);
                  return (
                    <div
                      key={t.id}
                      data-testid={`task-history-${t.id}`}
                      className="border border-[#262626] bg-[#050505] rounded-md"
                    >
                      <div className="p-3">
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <button
                            onClick={() => toggleExpand(t.id)}
                            data-testid={`task-expand-${t.id}`}
                            className="flex items-start gap-1.5 flex-1 min-w-0 text-left"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                            )}
                            <div className="font-medium text-sm truncate">{t.title}</div>
                          </button>
                          <button
                            onClick={() => openEdit(t)}
                            data-testid={`task-edit-${t.id}`}
                            className="text-neutral-500 hover:text-amber-400 shrink-0"
                            title="Editează task (și mesajele Discord)"
                          >
                            <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            onClick={() => setConfirmDelete(t)}
                            data-testid={`task-delete-${t.id}`}
                            className="text-neutral-500 hover:text-red-400 shrink-0"
                            title="Șterge din istoric"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                        <div className="text-[11px] text-neutral-500 mono mb-2 pl-5">
                          {fullDateTime(t.created_at)} • {t.created_by}
                          {t.edited_at && (
                            <span className="ml-1 text-amber-400" title={`Editat ${fullDateTime(t.edited_at)} de ${t.edited_by || ""}`}>
                              • editat
                            </span>
                          )}
                        </div>
                        {!isExpanded && (
                          <p className="text-xs text-neutral-400 line-clamp-2 mb-2 pl-5">
                            {t.description}
                          </p>
                        )}
                        <div className="flex items-center gap-3 text-[10px] mono pl-5 flex-wrap">
                          <span className="inline-flex items-center gap-1 text-neutral-400">
                            <Users className="w-3 h-3" /> {assignees.length}
                          </span>
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" /> {okCount}
                          </span>
                          {failCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-red-400">
                              <XCircle className="w-3 h-3" /> {failCount}
                            </span>
                          )}
                          <span
                            data-testid={`task-paid-count-${t.id}`}
                            className="inline-flex items-center gap-1 text-amber-300"
                          >
                            <Wallet className="w-3 h-3" /> {paidCount}/{assignees.length} plătit
                          </span>
                          {t.channel_id && (
                            <span className="inline-flex items-center gap-1 text-neutral-500">
                              <Hash className="w-3 h-3" /> canal
                            </span>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-[#262626] p-3 space-y-2">
                          {t.description && (
                            <p className="text-xs text-neutral-300 whitespace-pre-wrap mb-3">
                              {t.description}
                            </p>
                          )}
                          {t.deadline && (
                            <div className="text-[10px] mono text-neutral-500 mb-3">
                              Termen: <span className="text-neutral-300">{t.deadline}</span>
                            </div>
                          )}
                          <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">
                            Membri ({assignees.length})
                          </div>
                          {assignees.length === 0 ? (
                            <div className="text-xs text-neutral-500 py-2">Niciun destinatar.</div>
                          ) : (
                            <div className="space-y-1.5">
                              {assignees.map((a) => {
                                const key = `${t.id}:${a.discord_user_id}`;
                                const busy = togglingPaid.has(key);
                                return (
                                  <div
                                    key={a.discord_user_id}
                                    data-testid={`task-assignee-${t.id}-${a.discord_user_id}`}
                                    className={`flex items-center gap-2 p-2 rounded-md border ${
                                      a.paid
                                        ? "border-emerald-500/40 bg-emerald-500/[0.05]"
                                        : "border-[#262626] bg-[#0A0A0A]"
                                    }`}
                                  >
                                    <Avatar name={memberDisplay(a, nicknameMap)} />
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs font-medium truncate">
                                        {memberDisplay(a, nicknameMap)}
                                      </div>
                                      <div className="text-[10px] text-neutral-500 mono truncate">
                                        {memberRealNameIfNickname(a, nicknameMap) ? `${memberRealNameIfNickname(a, nicknameMap)} • ` : ""}@{a.discord_username}
                                        {a.dm_sent === false && (
                                          <span className="text-red-400 ml-1">• DM eșuat</span>
                                        )}
                                      </div>
                                    </div>
                                    {a.paid ? (
                                      <button
                                        onClick={() => togglePaid(t.id, a.discord_user_id)}
                                        disabled={busy}
                                        data-testid={`task-unpaid-${t.id}-${a.discord_user_id}`}
                                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] mono uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-md hover:bg-emerald-500/25 transition-colors disabled:opacity-50"
                                        title="Marchează ca neplătit"
                                      >
                                        <CheckCircle2 className="w-3 h-3" strokeWidth={2} />
                                        Plătit
                                        <Undo2 className="w-2.5 h-2.5 opacity-60" strokeWidth={2} />
                                      </button>
                                    ) : (
                                      <button
                                        onClick={() => togglePaid(t.id, a.discord_user_id)}
                                        disabled={busy}
                                        data-testid={`task-pay-${t.id}-${a.discord_user_id}`}
                                        className="flex items-center gap-1.5 px-2 py-1 text-[10px] mono uppercase tracking-wider bg-amber-500/10 text-amber-300 border border-amber-500/40 rounded-md hover:bg-amber-500/20 transition-colors disabled:opacity-50"
                                        title="Marchează ca plătit (DM membru)"
                                      >
                                        <Wallet className="w-3 h-3" strokeWidth={2} />
                                        Task plătit
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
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

      <Dialog open={!!editing} onOpenChange={(o) => !o && closeEdit()}>
        <DialogContent
          data-testid="task-edit-dialog"
          className="bg-[#050505] border-[#262626] max-w-lg"
        >
          <DialogHeader>
            <DialogTitle className="text-xl tracking-tight">Editează task</DialogTitle>
            <DialogDescription className="text-neutral-500">
              Modificările vor fi aplicate și în mesajele Discord existente (canal + DM-uri). Nu se trimit mesaje noi.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                Titlu
              </label>
              <Input
                data-testid="task-edit-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                maxLength={200}
                className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                Descriere
              </label>
              <Textarea
                data-testid="task-edit-description"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={6}
                maxLength={2000}
                className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30 resize-none"
              />
              <div className="text-[10px] text-neutral-600 mono mt-1 text-right">
                {editDescription.length}/2000
              </div>
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                Termen (gol = șterge termenul)
              </label>
              <Input
                data-testid="task-edit-deadline"
                value={editDeadline}
                onChange={(e) => setEditDeadline(e.target.value)}
                placeholder="Ex: Duminică 23:59"
                maxLength={120}
                className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
              />
            </div>
            {editing && (() => {
              const existingIds = new Set((editing.assignees || []).map((a) => a.discord_user_id));
              const addable = assignableMembers.filter((m) => !existingIds.has(m.discord_user_id));
              const q = editSearch.toLowerCase();
              const visible = q
                ? addable.filter(
                    (m) =>
                      (m.nume || "").toLowerCase().includes(q) ||
                      (m.nickname || "").toLowerCase().includes(q) ||
                      (m.discord_username || "").toLowerCase().includes(q),
                  )
                : addable;
              return (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
                      Adaugă membri ({editAddIds.size} selectați)
                    </label>
                    <div className="text-[10px] text-neutral-600 mono">
                      {addable.length} disponibili
                    </div>
                  </div>
                  {addable.length === 0 ? (
                    <div className="text-xs text-neutral-500 px-3 py-2 bg-[#0A0A0A] border border-[#262626] rounded-md">
                      Toți membrii eligibili sunt deja în task.
                    </div>
                  ) : (
                    <>
                      <div className="relative mb-1.5">
                        <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-600" />
                        <Input
                          data-testid="task-edit-add-search"
                          value={editSearch}
                          onChange={(e) => setEditSearch(e.target.value)}
                          placeholder="Caută…"
                          className="bg-[#0A0A0A] border-[#262626] pl-7 h-8 text-xs focus-visible:ring-amber-500/30"
                        />
                      </div>
                      <div className="max-h-40 overflow-y-auto bg-[#0A0A0A] border border-[#262626] rounded-md p-1 space-y-0.5">
                        {visible.length === 0 ? (
                          <div className="text-center py-2 text-xs text-neutral-500">Niciun rezultat.</div>
                        ) : (
                          visible.map((m) => {
                            const checked = editAddIds.has(m.discord_user_id);
                            return (
                              <button
                                key={m.discord_user_id}
                                onClick={() => toggleEditAdd(m.discord_user_id)}
                                data-testid={`task-edit-add-${m.discord_user_id}`}
                                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-left text-xs transition-colors ${
                                  checked
                                    ? "bg-amber-500/10 text-amber-300"
                                    : "hover:bg-[#1A1A1A] text-neutral-300"
                                }`}
                              >
                                {checked ? (
                                  <CheckSquare className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                                ) : (
                                  <Square className="w-3.5 h-3.5 shrink-0 text-neutral-600" strokeWidth={1.5} />
                                )}
                                <span className="truncate flex-1">
                                  {m.nickname || m.nume}
                                  {m.nickname && (
                                    <span className="text-neutral-600 mono ml-1">({m.nume})</span>
                                  )}
                                </span>
                                <span className="text-[10px] text-neutral-600 mono truncate">
                                  @{m.discord_username}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })()}
          </div>
          <DialogFooter className="mt-4">
            <Button
              variant="outline"
              onClick={closeEdit}
              disabled={editSaving}
              className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]"
            >
              Anulează
            </Button>
            <Button
              onClick={saveEdit}
              disabled={editSaving}
              data-testid="task-edit-save"
              className="bg-amber-600 hover:bg-amber-500 text-white"
            >
              <Pencil className="w-4 h-4 mr-2" />
              {editSaving ? "Se salvează..." : "Salvează și editează pe Discord"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent className="bg-[#050505] border-[#262626]">
          <AlertDialogHeader>
            <AlertDialogTitle>Șterge task din istoric?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Mesajele trimise rămân în DM/canal; doar înregistrarea de aici se șterge.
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
              <Trash2 className="w-4 h-4 mr-2" />
              Șterge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

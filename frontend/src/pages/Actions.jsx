import { useEffect, useState, useMemo, useRef } from "react";
import { actionsApi, membersApi, discordApi } from "../lib/api";
import {
  MapPin,
  Image as ImageIcon,
  Send,
  Search,
  CheckSquare,
  Square,
  Hash,
  Trash2,
  ChevronDown,
  ChevronRight,
  Coins,
  Pencil,
  Save,
  X as XIcon,
  Upload,
  Users,
  Edit,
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

export default function Actions() {
  const [members, setMembers] = useState([]);
  const [channels, setChannels] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Form
  const [locatie, setLocatie] = useState("");
  const [totalCules, setTotalCules] = useState("");
  const [note, setNote] = useState("");
  const [channelId, setChannelId] = useState("");
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef(null);

  const [confirmDelete, setConfirmDelete] = useState(null);
  const [expanded, setExpanded] = useState(new Set());
  // Inline edit state per action
  const [editingId, setEditingId] = useState(null);
  const [editTotal, setEditTotal] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editMemberIds, setEditMemberIds] = useState(new Set());
  const [editMemberSearch, setEditMemberSearch] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const results = await Promise.allSettled([
        membersApi.list(),
        discordApi.channels(),
        actionsApi.list(50),
      ]);
      const [m, c, h] = results;
      if (m.status === "fulfilled") setMembers(m.value || []);
      else toast.error("Nu am putut încărca membrii");
      if (c.status === "fulfilled") setChannels(c.value || []);
      else toast.error("Nu am putut încărca canalele Discord (încearcă din nou)");
      if (h.status === "fulfilled") setHistory(h.value || []);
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

  const toggleMember = (id) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const toggleAllVisible = () => {
    const ids = filteredMembers.map((m) => m.discord_user_id);
    const allSelected = ids.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (allSelected) ids.forEach((id) => n.delete(id));
      else ids.forEach((id) => n.add(id));
      return n;
    });
  };

  const onPhotoChange = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) {
      toast.error("Imaginea e prea mare (max 10 MB).");
      return;
    }
    setPhotoFile(f);
    const reader = new FileReader();
    reader.onload = (ev) => setPhotoPreview(ev.target.result);
    reader.readAsDataURL(f);
  };

  const clearPhoto = () => {
    setPhotoFile(null);
    setPhotoPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const submit = async () => {
    if (!locatie.trim()) {
      toast.error("Locația acțiunii este obligatorie.");
      return;
    }
    if (!photoFile) {
      toast.error("Adaugă o poză cu persoanele prezente.");
      return;
    }
    if (selectedIds.size === 0) {
      toast.error("Selectează cel puțin un membru prezent.");
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("locatie", locatie.trim());
      if (totalCules.trim()) fd.append("total_cules", totalCules.trim());
      if (note.trim()) fd.append("note", note.trim());
      if (channelId) fd.append("channel_id", channelId);
      fd.append("member_ids", Array.from(selectedIds).join(","));
      fd.append("photo", photoFile);
      const res = await actionsApi.create(fd);
      if (channelId) {
        if (res.channel_result?.ok) toast.success("Acțiune trimisă pe canalul Discord.");
        else toast.success("Acțiune salvată (trimitere pe canal a eșuat — verifică permisiunile).");
      } else {
        toast.success("Acțiune salvată.");
      }
      // Reset
      setLocatie("");
      setTotalCules("");
      setNote("");
      setSelectedIds(new Set());
      clearPhoto();
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la trimitere");
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (a) => {
    setEditingId(a.id);
    setEditTotal(a.total_cules || "");
    setEditNote(a.note || "");
    setEditMemberIds(new Set((a.members || []).map((m) => m.discord_user_id)));
    setEditMemberSearch("");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTotal("");
    setEditNote("");
    setEditMemberIds(new Set());
    setEditMemberSearch("");
  };

  const toggleEditMember = (uid) => {
    setEditMemberIds((prev) => {
      const n = new Set(prev);
      if (n.has(uid)) n.delete(uid);
      else n.add(uid);
      return n;
    });
  };

  const saveEdit = async (id) => {
    try {
      const updated = await actionsApi.update(id, {
        total_cules: editTotal,
        note: editNote,
        member_ids: Array.from(editMemberIds),
      });
      setHistory((prev) => prev.map((a) => (a.id === id ? updated : a)));
      toast.success("Acțiune actualizată — mesajul Discord a fost editat.");
      cancelEdit();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la salvare");
    }
  };

  const doDelete = async (id) => {
    try {
      await actionsApi.delete(id);
      toast.success("Acțiune ștearsă.");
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

  const allVisibleSelected =
    filteredMembers.length > 0 &&
    filteredMembers.every((m) => selectedIds.has(m.discord_user_id));

  return (
    <div data-testid="actions-page" className="p-8 fade-up pb-24 max-w-7xl">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Operațional
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Acțiuni</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Înregistrează o acțiune: locație, poză și membri prezenți. Total cules poate fi editat ulterior.
        </p>
      </div>

      {loading ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-12 text-center text-neutral-500 mono text-sm">
          Se încarcă...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Form */}
          <div className="lg:col-span-2 space-y-5 border border-[#262626] bg-[#0A0A0A] rounded-lg p-6">
            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block flex items-center gap-1.5">
                <MapPin className="w-3 h-3" /> Locație acțiune *
              </label>
              <Input
                data-testid="action-locatie"
                value={locatie}
                onChange={(e) => setLocatie(e.target.value)}
                placeholder="Ex: Zona industrială Vest, Strada Mare 12"
                maxLength={200}
                className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block flex items-center gap-1.5">
                  <Coins className="w-3 h-3" /> Total cules (opțional)
                </label>
                <Input
                  data-testid="action-total"
                  value={totalCules}
                  onChange={(e) => setTotalCules(e.target.value)}
                  placeholder="Ex: 1500 lei / 20 kg"
                  maxLength={200}
                  className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
                />
                <div className="text-[10px] text-neutral-600 mono mt-1">
                  Poate fi editat ulterior din istoricul de jos.
                </div>
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block flex items-center gap-1.5">
                  <Hash className="w-3 h-3" /> Canal trimitere (opțional)
                </label>
                <Select value={channelId || "__none"} onValueChange={(v) => setChannelId(v === "__none" ? "" : v)}>
                  <SelectTrigger
                    data-testid="action-channel"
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
                data-testid="action-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Detalii suplimentare despre acțiune"
                rows={2}
                maxLength={2000}
                className="bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30 resize-none"
              />
            </div>

            {/* Photo upload */}
            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block flex items-center gap-1.5">
                <ImageIcon className="w-3 h-3" /> Poză acțiune *
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/gif,image/webp"
                onChange={onPhotoChange}
                className="hidden"
                data-testid="action-photo-input"
              />
              {photoPreview ? (
                <div className="relative border border-[#262626] rounded-lg bg-[#050505] p-2">
                  <img
                    src={photoPreview}
                    alt="preview"
                    className="w-full max-h-72 object-contain rounded"
                    data-testid="action-photo-preview"
                  />
                  <button
                    onClick={clearPhoto}
                    data-testid="action-photo-clear"
                    className="absolute top-3 right-3 bg-red-500/80 hover:bg-red-500 text-white p-1.5 rounded-md"
                    title="Înlătură poza"
                  >
                    <XIcon className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="action-photo-upload"
                  className="w-full border-2 border-dashed border-[#262626] rounded-lg bg-[#050505] hover:bg-[#0A0A0A] hover:border-emerald-500/40 py-10 transition-all flex flex-col items-center gap-2 text-neutral-500"
                >
                  <Upload className="w-8 h-8" strokeWidth={1.5} />
                  <span className="text-sm">Apasă pentru a încărca o poză</span>
                  <span className="text-[10px] mono">PNG, JPG, GIF, WEBP — max 10 MB</span>
                </button>
              )}
            </div>

            {/* Members */}
            <div className="border-t border-[#262626] pt-4">
              <div className="flex items-center justify-between mb-3">
                <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
                  Membri prezenți ({selectedIds.size} / {members.length})
                </div>
                <button
                  onClick={toggleAllVisible}
                  data-testid="action-toggle-all"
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
                  data-testid="action-member-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Caută membru..."
                  className="pl-9 h-9 bg-[#050505] border-[#262626] focus-visible:ring-emerald-500/30"
                />
              </div>

              <div className="max-h-64 overflow-y-auto space-y-1 border border-[#262626] rounded-md bg-[#050505] p-2">
                {filteredMembers.length === 0 ? (
                  <div className="text-center py-6 text-sm text-neutral-500">
                    {members.length === 0 ? "Niciun membru aprobat." : "Niciun rezultat."}
                  </div>
                ) : (
                  filteredMembers.map((m) => {
                    const isSel = selectedIds.has(m.discord_user_id);
                    return (
                      <button
                        key={m.id}
                        onClick={() => toggleMember(m.discord_user_id)}
                        data-testid={`action-member-${m.discord_user_id}`}
                        className={`w-full flex items-center gap-3 px-2 py-1.5 rounded-md text-left transition-all ${
                          isSel ? "bg-emerald-500/10 ring-1 ring-emerald-500/40" : "hover:bg-white/[0.03]"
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
              data-testid="action-submit"
              onClick={submit}
              disabled={submitting}
              className="w-full bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
            >
              <Send className="w-4 h-4 mr-2" />
              {submitting ? "Se trimite..." : `Înregistrează acțiunea (${selectedIds.size} membri)`}
            </Button>
          </div>

          {/* History */}
          <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-5">
            <div className="flex items-center gap-2 mb-4">
              <MapPin className="w-4 h-4 text-neutral-400" strokeWidth={1.75} />
              <div className="text-sm font-semibold">Acțiuni recente</div>
            </div>
            {history.length === 0 ? (
              <div className="text-center py-8 text-xs text-neutral-500">Niciuna încă.</div>
            ) : (
              <div className="space-y-3 max-h-[760px] overflow-y-auto pr-1">
                {history.map((a) => {
                  const isExpanded = expanded.has(a.id);
                  const isEditing = editingId === a.id;
                  const memberCount = (a.members || []).length;
                  return (
                    <div
                      key={a.id}
                      data-testid={`action-history-${a.id}`}
                      className="border border-[#262626] bg-[#050505] rounded-md"
                    >
                      <div className="p-3">
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <button
                            onClick={() => toggleExpand(a.id)}
                            data-testid={`action-expand-${a.id}`}
                            className="flex items-start gap-1.5 flex-1 min-w-0 text-left"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" />
                            )}
                            <div className="font-medium text-sm truncate flex items-center gap-1.5">
                              <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                              {a.locatie}
                            </div>
                          </button>
                          <button
                            onClick={() => setConfirmDelete(a)}
                            data-testid={`action-delete-${a.id}`}
                            className="text-neutral-500 hover:text-red-400 shrink-0"
                            title="Șterge acțiune"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                        <div className="text-[11px] text-neutral-500 mono mb-2 pl-5">
                          {fullDateTime(a.created_at)} • {a.created_by}
                        </div>
                        <div className="flex items-center gap-3 text-[10px] mono pl-5 flex-wrap">
                          <span className="inline-flex items-center gap-1 text-neutral-400">
                            <Users className="w-3 h-3" /> {memberCount}
                          </span>
                          {a.total_cules && (
                            <span className="inline-flex items-center gap-1 text-amber-300">
                              <Coins className="w-3 h-3" /> {a.total_cules}
                            </span>
                          )}
                          {a.channel_id && (
                            <span className={`inline-flex items-center gap-1 ${a.channel_result?.ok ? "text-emerald-500" : "text-neutral-500"}`}>
                              <Hash className="w-3 h-3" /> {a.channel_result?.ok ? "trimis" : "canal"}
                            </span>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-[#262626] p-3 space-y-3">
                          {a.photo_url && (
                            <a
                              href={a.photo_url}
                              target="_blank"
                              rel="noreferrer"
                              className="block"
                            >
                              <img
                                src={a.photo_url}
                                alt="acțiune"
                                className="w-full max-h-48 object-cover rounded-md border border-[#262626]"
                                data-testid={`action-photo-${a.id}`}
                              />
                            </a>
                          )}

                          {/* Inline edit total + note */}
                          {isEditing ? (
                            <div className="space-y-2">
                              <div>
                                <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">Total cules</div>
                                <Input
                                  data-testid={`action-edit-total-${a.id}`}
                                  value={editTotal}
                                  onChange={(e) => setEditTotal(e.target.value)}
                                  placeholder="Ex: 1500 lei"
                                  className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
                                />
                              </div>
                              <div>
                                <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">Notă</div>
                                <Textarea
                                  data-testid={`action-edit-note-${a.id}`}
                                  value={editNote}
                                  onChange={(e) => setEditNote(e.target.value)}
                                  rows={2}
                                  className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30 resize-none"
                                />
                              </div>
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
                                    Persoane prezente ({editMemberIds.size})
                                  </div>
                                </div>
                                <div className="relative mb-1.5">
                                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-neutral-600" />
                                  <Input
                                    data-testid={`action-edit-member-search-${a.id}`}
                                    value={editMemberSearch}
                                    onChange={(e) => setEditMemberSearch(e.target.value)}
                                    placeholder="Caută…"
                                    className="bg-[#0A0A0A] border-[#262626] pl-6 h-7 text-xs focus-visible:ring-amber-500/30"
                                  />
                                </div>
                                <div className="max-h-48 overflow-y-auto bg-[#0A0A0A] border border-[#262626] rounded-md p-1 space-y-0.5">
                                  {(() => {
                                    const q = editMemberSearch.toLowerCase();
                                    const list = q
                                      ? members.filter(
                                          (m) =>
                                            (m.nume || "").toLowerCase().includes(q) ||
                                            (m.nickname || "").toLowerCase().includes(q) ||
                                            (m.discord_username || "").toLowerCase().includes(q),
                                        )
                                      : members;
                                    if (list.length === 0) {
                                      return (
                                        <div className="text-center py-2 text-[10px] text-neutral-500">Niciun rezultat.</div>
                                      );
                                    }
                                    return list.map((m) => {
                                      const checked = editMemberIds.has(m.discord_user_id);
                                      return (
                                        <button
                                          key={m.discord_user_id}
                                          onClick={() => toggleEditMember(m.discord_user_id)}
                                          data-testid={`action-edit-member-${a.id}-${m.discord_user_id}`}
                                          className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left text-xs transition-colors ${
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
                                            {memberDisplay(m, nicknameMap)}
                                          </span>
                                          <span className="text-[9px] text-neutral-600 mono truncate">@{m.discord_username}</span>
                                        </button>
                                      );
                                    });
                                  })()}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <Button
                                  size="sm"
                                  data-testid={`action-save-${a.id}`}
                                  onClick={() => saveEdit(a.id)}
                                  className="bg-emerald-600 hover:bg-emerald-500 text-white"
                                >
                                  <Save className="w-3.5 h-3.5 mr-1.5" /> Salvează
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={cancelEdit}
                                  className="bg-transparent border-[#3A3A3A] hover:bg-white/[0.04]"
                                >
                                  <XIcon className="w-3.5 h-3.5 mr-1.5" /> Anulează
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-xs text-amber-300">
                                  <Coins className="w-3.5 h-3.5" />
                                  <span className="mono">{a.total_cules || "— neînregistrat —"}</span>
                                </div>
                                <button
                                  onClick={() => startEdit(a)}
                                  data-testid={`action-edit-${a.id}`}
                                  className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white mono uppercase tracking-wider"
                                >
                                  <Edit className="w-3 h-3" /> Editează
                                </button>
                              </div>
                              {a.note && (
                                <p className="text-xs text-neutral-300 whitespace-pre-wrap">{a.note}</p>
                              )}
                              {a.updated_at && a.updated_at !== a.created_at && (
                                <div className="text-[10px] text-neutral-600 mono">
                                  Ultima editare: {fullDateTime(a.updated_at)} {a.updated_by ? `• ${a.updated_by}` : ""}
                                </div>
                              )}
                            </div>
                          )}

                          {memberCount > 0 && (
                            <div>
                              <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">
                                Prezenți ({memberCount})
                              </div>
                              <ul className="space-y-0.5 text-xs text-neutral-300">
                                {(a.members || []).map((m) => (
                                  <li key={m.discord_user_id} className="truncate">
                                    {memberDisplay(m, nicknameMap)}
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
            <AlertDialogTitle>Șterge acțiune?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Poza și înregistrarea sunt șterse definitiv. Mesajul de pe Discord (dacă există) rămâne.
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

import { useEffect, useState, useMemo } from "react";
import { membersApi } from "../lib/api";
import {
  Users,
  Search,
  Phone,
  Calendar,
  ShieldOff,
  AlertTriangle,
  X,
  Sparkles,
  Save,
  Trash,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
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
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { initialsFromName, colorFromString, fullDateTime } from "../lib/grouping";

const Avatar = ({ name, size = "md" }) => {
  const color = colorFromString(name || "?");
  const initials = initialsFromName(name || "?");
  const sz =
    size === "lg" ? "w-12 h-12 text-base" : size === "sm" ? "w-8 h-8 text-xs" : "w-10 h-10 text-sm";
  return (
    <div
      className={`${sz} rounded-full border ${color.border} ${color.bg} ${color.text} flex items-center justify-center font-semibold shrink-0`}
    >
      {initials}
    </div>
  );
};

const RankBadge = ({ name, color }) => {
  // color is "#rrggbb" or null/falsy. Fallback to neutral when missing/black.
  const safeColor = color && color !== "#000000" ? color : "#9ca3af";
  return (
    <span
      data-testid={`member-rank-${(name || "").toLowerCase()}`}
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider border"
      style={{
        color: safeColor,
        borderColor: `${safeColor}66`,
        backgroundColor: `${safeColor}1A`,
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full"
        style={{ backgroundColor: safeColor }}
      />
      {name}
    </span>
  );
};

export default function Members() {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [kick, setKick] = useState(false);
  const [nickInput, setNickInput] = useState("");
  const [nickBusy, setNickBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await membersApi.list();
      setMembers(data);
    } catch {
      toast.error("Nu am putut încărca lista de membri");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    if (!search.trim()) return members;
    const q = search.toLowerCase();
    return members.filter((m) => {
      return (
        (m.nume || "").toLowerCase().includes(q) ||
        (m.nickname || "").toLowerCase().includes(q) ||
        (m.discord_username || "").toLowerCase().includes(q) ||
        (m.telefon || "").toLowerCase().includes(q)
      );
    });
  }, [members, search]);

  const openMember = (m) => {
    setSelected(m);
    setReason("");
    setKick(false);
    setNickInput(m.nickname || "");
  };

  const closeMember = () => {
    setSelected(null);
    setReason("");
    setKick(false);
    setNickInput("");
  };

  const saveNickname = async () => {
    if (!selected) return;
    setNickBusy(true);
    try {
      await membersApi.setNickname(selected.discord_user_id, nickInput.trim() || null);
      const newNick = nickInput.trim() || null;
      // Update list in place
      setMembers((prev) => prev.map((m) =>
        m.discord_user_id === selected.discord_user_id ? { ...m, nickname: newNick } : m,
      ));
      setSelected({ ...selected, nickname: newNick });
      toast.success(newNick ? `Porecla a fost salvată.` : "Porecla a fost ștearsă.");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la salvarea poreclei");
    } finally {
      setNickBusy(false);
    }
  };

  const clearNickname = async () => {
    setNickInput("");
    if (!selected?.nickname) return;
    setNickBusy(true);
    try {
      await membersApi.setNickname(selected.discord_user_id, null);
      setMembers((prev) => prev.map((m) =>
        m.discord_user_id === selected.discord_user_id ? { ...m, nickname: null } : m,
      ));
      setSelected({ ...selected, nickname: null });
      toast.success("Porecla a fost ștearsă.");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la ștergere");
    } finally {
      setNickBusy(false);
    }
  };

  const performRemove = async () => {
    if (!selected) return;
    setRemoving(true);
    try {
      const res = await membersApi.remove(selected.discord_user_id, {
        reason: reason.trim() || null,
        kick,
      });
      if (kick && res.kicked) {
        toast.success(`${selected.nume} a fost scos din echipă și de pe server.`);
      } else if (kick && !res.kicked) {
        toast.success(`${selected.nume} a fost scos din echipă (kick eșuat — verifică permisiunile).`);
      } else {
        toast.success(`${selected.nume} a fost scos din echipă.`);
      }
      setConfirmOpen(false);
      closeMember();
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la scoaterea membrului");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div data-testid="members-page" className="p-8 fade-up pb-24 max-w-7xl">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Echipă
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Membrii</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Toți membrii cu CV aprobat, sortați după grad (Jefe → Chico). Apasă pe un membru pentru detalii sau pentru a-l scoate.
        </p>
      </div>

      {/* Search */}
      <div className="mb-6 flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" strokeWidth={1.75} />
          <Input
            data-testid="members-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Caută după nume, Discord, telefon..."
            className="pl-9 bg-[#0A0A0A] border-[#262626] focus-visible:ring-emerald-500/30"
          />
        </div>
        <div className="text-xs text-neutral-500 mono">
          {filtered.length} / {members.length} membri
        </div>
      </div>

      {loading ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-12 text-center text-neutral-500 mono text-sm">
          Se încarcă...
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-16 text-center">
          <Users className="w-10 h-10 text-neutral-700 mx-auto mb-3" strokeWidth={1.5} />
          <p className="text-neutral-500 text-sm">
            {members.length === 0
              ? "Niciun membru aprobat încă."
              : "Niciun rezultat pentru căutare."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((m) => (
            <button
              key={m.id}
              data-testid={`member-card-${m.discord_user_id}`}
              onClick={() => openMember(m)}
              className="text-left border border-[#262626] bg-[#0A0A0A] hover:bg-[#0F0F0F] hover:border-emerald-500/40 rounded-lg p-4 transition-all duration-200 group"
            >
              <div className="flex items-start gap-3">
                <Avatar name={m.nickname || m.nume} size="lg" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-white truncate group-hover:text-emerald-300 transition-colors flex items-center gap-1.5">
                    {m.nickname || m.nume}
                    {m.nickname && (
                      <Sparkles className="w-3 h-3 text-amber-400 shrink-0" strokeWidth={2} title="Poreclă" />
                    )}
                  </div>
                  {m.nickname && (
                    <div className="text-[10px] text-neutral-500 truncate mono">{m.nume}</div>
                  )}
                  <div className="text-xs text-neutral-500 truncate mono">
                    @{m.discord_username}
                  </div>
                  {m.rank_name && (
                    <div className="mt-1.5">
                      <RankBadge name={m.rank_name} color={m.rank_color} />
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-neutral-500 mono">
                    {m.luni_in_oras && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> {m.luni_in_oras} luni
                      </span>
                    )}
                    {m.telefon && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3" /> {m.telefon}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Detail modal */}
      <Dialog open={!!selected} onOpenChange={(o) => !o && closeMember()}>
        <DialogContent
          data-testid="member-detail-modal"
          className="bg-[#050505] border-[#262626] max-w-lg"
        >
          <DialogHeader>
            <DialogTitle className="text-xl tracking-tight">Detalii membru</DialogTitle>
            <DialogDescription className="text-neutral-500">
              @{selected?.discord_username}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 mt-2">
              <div className="flex items-center gap-4">
                <Avatar name={selected.nickname || selected.nume} size="lg" />
                <div>
                  <div className="text-lg font-semibold flex items-center gap-1.5">
                    {selected.nickname || selected.nume}
                    {selected.nickname && (
                      <Sparkles className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={2} />
                    )}
                  </div>
                  {selected.nickname && (
                    <div className="text-xs text-neutral-500 mono">Nume real: {selected.nume}</div>
                  )}
                  <div className="text-xs text-neutral-500 mono">@{selected.discord_username}</div>
                  {selected.rank_name && (
                    <div className="mt-1.5">
                      <RankBadge name={selected.rank_name} color={selected.rank_color} />
                    </div>
                  )}
                </div>
              </div>

              {/* Nickname editor */}
              <div className="border border-amber-500/20 bg-amber-500/[0.04] rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs text-amber-200">
                  <Sparkles className="w-3.5 h-3.5" strokeWidth={2} />
                  <span className="mono uppercase tracking-wider">Poreclă (doar pe site)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    data-testid="member-nickname-input"
                    value={nickInput}
                    onChange={(e) => setNickInput(e.target.value)}
                    placeholder="Lasă gol pentru a folosi numele real"
                    maxLength={60}
                    className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
                  />
                  <Button
                    onClick={saveNickname}
                    disabled={nickBusy || nickInput.trim() === (selected.nickname || "")}
                    data-testid="member-nickname-save"
                    className="bg-amber-600 hover:bg-amber-500 text-white shrink-0"
                  >
                    <Save className="w-4 h-4" />
                  </Button>
                  {selected.nickname && (
                    <Button
                      variant="outline"
                      onClick={clearNickname}
                      disabled={nickBusy}
                      data-testid="member-nickname-clear"
                      className="bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10 shrink-0"
                    >
                      <Trash className="w-4 h-4" />
                    </Button>
                  )}
                </div>
                <div className="text-[10px] text-neutral-500 mono">
                  Porecla apare doar pe site (Membrii, Prezențe, Acțiuni, Amenzi, Task-uri). Nu afectează Discord.
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Luni în oraș" value={selected.luni_in_oras || "—"} />
                <Field label="Telefon" value={selected.telefon || "—"} />
              </div>
              {selected.buletin_url && (
                <div>
                  <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">
                    Buletin
                  </div>
                  <a
                    href={selected.buletin_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-emerald-400 hover:underline mono break-all"
                  >
                    {selected.buletin_url}
                  </a>
                </div>
              )}
              <div className="text-xs text-neutral-500 mono pt-2 border-t border-[#262626]">
                Aprobat {selected.approved_at ? fullDateTime(selected.approved_at) : "—"}
                {selected.processed_by ? ` de ${selected.processed_by}` : ""}
              </div>

              {/* Remove form */}
              <div className="pt-3 border-t border-[#262626] space-y-3">
                <div className="flex items-center gap-2 text-xs text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5" strokeWidth={2} />
                  <span className="mono uppercase tracking-wider">Acțiune membru</span>
                </div>
                <div>
                  <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1 block">
                    Motiv (opțional)
                  </label>
                  <Textarea
                    data-testid="remove-member-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Motivul scoaterii din echipă..."
                    className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-red-500/30 resize-none"
                    rows={2}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="remove-member-kick"
                    checked={kick}
                    onChange={(e) => setKick(e.target.checked)}
                    className="w-4 h-4 accent-red-500"
                  />
                  Dă-l și afară de pe server (kick)
                </label>
                <Button
                  data-testid="remove-member-button"
                  onClick={() => setConfirmOpen(true)}
                  disabled={removing}
                  variant="outline"
                  className="w-full bg-transparent border-red-500/40 text-red-400 hover:bg-red-500/10 hover:border-red-500/60"
                >
                  <ShieldOff className="w-4 h-4 mr-2" strokeWidth={1.75} />
                  {kick ? "Scoate din echipă + Kick" : "Scoate din echipă"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent
          data-testid="confirm-remove-member-dialog"
          className="bg-[#050505] border-[#262626]"
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl tracking-tight">
              Sigur scoți {selected?.nume} din echipă?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              CV-ul lui va fi marcat ca respins, rolul de membru îi va fi scos
              {kick ? " și va fi dat afară de pe server." : "."} Acțiunea poate fi anulată doar manual din Discord.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]">
              <X className="w-4 h-4 mr-2" />
              Anulează
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="confirm-remove-member"
              onClick={performRemove}
              disabled={removing}
              className="bg-red-600 hover:bg-red-500 text-white"
            >
              <ShieldOff className="w-4 h-4 mr-2" />
              Da, scoate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const Field = ({ label, value }) => (
  <div>
    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">
      {label}
    </div>
    <div className="text-sm">{value}</div>
  </div>
);

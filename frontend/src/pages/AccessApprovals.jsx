import { useEffect, useState, useMemo } from "react";
import { accessApprovalsApi } from "../lib/api";
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  KeyRound,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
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

const Avatar = ({ name }) => {
  const color = colorFromString(name || "?");
  const initials = initialsFromName(name || "?");
  return (
    <div
      className={`w-9 h-9 rounded-full border ${color.border} ${color.bg} ${color.text} flex items-center justify-center text-xs font-semibold shrink-0`}
    >
      {initials}
    </div>
  );
};

const StatusBadge = ({ status }) => {
  if (status === "approved") {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
        <CheckCircle2 className="w-2.5 h-2.5" strokeWidth={2.5} /> Aprobat
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-red-500/15 text-red-300 border border-red-500/40">
        <XCircle className="w-2.5 h-2.5" strokeWidth={2.5} /> Respins
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/40">
      <Clock className="w-2.5 h-2.5" strokeWidth={2.5} /> În așteptare
    </span>
  );
};

export default function AccessApprovals() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("pending");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState({});
  const [confirmRevoke, setConfirmRevoke] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await accessApprovalsApi.list();
      setItems(data);
    } catch {
      toast.error("Nu am putut încărca cererile");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    let arr = items;
    if (filter !== "all") arr = arr.filter((x) => x.status === filter);
    if (search.trim()) {
      const q = search.toLowerCase();
      arr = arr.filter(
        (x) =>
          (x.nume || "").toLowerCase().includes(q) ||
          (x.discord_username || "").toLowerCase().includes(q),
      );
    }
    return arr;
  }, [items, filter, search]);

  const counts = useMemo(() => {
    return {
      pending: items.filter((x) => x.status === "pending").length,
      approved: items.filter((x) => x.status === "approved").length,
      rejected: items.filter((x) => x.status === "rejected").length,
      all: items.length,
    };
  }, [items]);

  const act = async (uid, action) => {
    setBusy((p) => ({ ...p, [uid]: true }));
    try {
      if (action === "approve") await accessApprovalsApi.approve(uid);
      else if (action === "reject") await accessApprovalsApi.reject(uid);
      else if (action === "revoke") await accessApprovalsApi.revoke(uid);
      toast.success(
        action === "approve" ? "Aprobat." : action === "reject" ? "Respins." : "Acces revocat.",
      );
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare");
    } finally {
      setBusy((p) => {
        const n = { ...p };
        delete n[uid];
        return n;
      });
    }
  };

  return (
    <div data-testid="approvals-page" className="p-8 fade-up pb-24 max-w-7xl">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Acces panou
        </div>
        <h1 className="text-4xl font-bold tracking-tight flex items-center gap-3">
          <ShieldCheck className="w-9 h-9 text-emerald-400" strokeWidth={1.5} />
          Aprobare persoane conectate
        </h1>
        <p className="text-sm text-neutral-500 mt-2 max-w-2xl">
          Cei care s-au conectat la panou cu parola comună (în loc de Discord OAuth) apar aici.
          Aprobă-i ca să poată folosi panoul, sau respinge-i / revocă-le accesul oricând.
        </p>
      </div>

      {/* Info box */}
      <div className="mb-6 p-3 rounded-lg border border-blue-500/20 bg-blue-500/5 flex items-start gap-3 text-xs text-blue-200">
        <KeyRound className="w-3.5 h-3.5 mt-0.5 shrink-0" strokeWidth={1.75} />
        <div>
          <span className="text-blue-100 font-medium">Cum funcționează login cu parolă:</span> userul intră
          pe pagina de login, alege tab-ul <span className="mono">Cu parolă</span>, selectează cine este
          din listă (orice membru cu CV aprobat) și introduce parola comună <span className="mono">losvaros200</span>.
          La prima încercare apare aici ca <span className="mono text-amber-300">În așteptare</span>.
          Aprobă-l ca să se poată loga.
        </div>
      </div>

      {/* Filter pills */}
      <div className="mb-4 flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex p-1 bg-[#0A0A0A] border border-[#262626] rounded-md">
          {[
            { id: "pending", label: "În așteptare", count: counts.pending, color: "amber" },
            { id: "approved", label: "Aprobate", count: counts.approved, color: "emerald" },
            { id: "rejected", label: "Respinse", count: counts.rejected, color: "red" },
            { id: "all", label: "Toate", count: counts.all, color: "neutral" },
          ].map((opt) => (
            <button
              key={opt.id}
              onClick={() => setFilter(opt.id)}
              data-testid={`approvals-filter-${opt.id}`}
              className={`px-3 py-1.5 text-xs mono uppercase tracking-wider rounded transition-all ${filter === opt.id ? "bg-white text-black" : "text-neutral-400 hover:text-white"}`}
            >
              {opt.label}{" "}
              <span className="text-[10px] opacity-70">({opt.count})</span>
            </button>
          ))}
        </div>
        <Input
          data-testid="approvals-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Caută după nume sau Discord..."
          className="max-w-xs bg-[#0A0A0A] border-[#262626] focus-visible:ring-emerald-500/30"
        />
      </div>

      {loading ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-12 text-center text-neutral-500 mono text-sm">
          Se încarcă...
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-16 text-center">
          <ShieldCheck className="w-10 h-10 text-neutral-700 mx-auto mb-3" strokeWidth={1.5} />
          <p className="text-neutral-500 text-sm">
            {filter === "pending" ? "Nicio cerere în așteptare." : "Niciun rezultat."}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((r) => {
            const isBusy = !!busy[r.discord_user_id];
            return (
              <div
                key={r.discord_user_id}
                data-testid={`approval-row-${r.discord_user_id}`}
                className="border border-[#262626] bg-[#0A0A0A] hover:bg-[#0F0F0F] rounded-lg p-4 flex items-center gap-4 transition-all"
              >
                <Avatar name={r.nume || r.discord_username} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium truncate">{r.nume || r.discord_username || r.discord_user_id}</span>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="text-[11px] text-neutral-500 mono mt-0.5">
                    @{r.discord_username} • cerere: {fullDateTime(r.requested_at)}
                    {r.approved_at && r.approved_by && (
                      <> • {r.status} de {r.approved_by} la {fullDateTime(r.approved_at)}</>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {r.status === "pending" && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => act(r.discord_user_id, "approve")}
                        disabled={isBusy}
                        data-testid={`approve-${r.discord_user_id}`}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white"
                      >
                        <CheckCircle2 className="w-4 h-4 mr-1.5" strokeWidth={1.75} />
                        Aprobă
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => act(r.discord_user_id, "reject")}
                        disabled={isBusy}
                        data-testid={`reject-${r.discord_user_id}`}
                        className="bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10"
                      >
                        <XCircle className="w-4 h-4 mr-1.5" strokeWidth={1.75} />
                        Respinge
                      </Button>
                    </>
                  )}
                  {r.status === "approved" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirmRevoke(r)}
                      disabled={isBusy}
                      data-testid={`revoke-${r.discord_user_id}`}
                      className="bg-transparent border-amber-500/30 text-amber-400 hover:bg-amber-500/10"
                    >
                      <AlertTriangle className="w-4 h-4 mr-1.5" strokeWidth={1.75} />
                      Revocă acces
                    </Button>
                  )}
                  {r.status === "rejected" && (
                    <Button
                      size="sm"
                      onClick={() => act(r.discord_user_id, "approve")}
                      disabled={isBusy}
                      data-testid={`reactivate-${r.discord_user_id}`}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      <CheckCircle2 className="w-4 h-4 mr-1.5" strokeWidth={1.75} />
                      Aprobă acum
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => act(r.discord_user_id, "revoke")}
                    disabled={isBusy}
                    data-testid={`delete-${r.discord_user_id}`}
                    className="bg-transparent border-[#3A3A3A] text-neutral-400 hover:bg-white/[0.04]"
                    title="Șterge înregistrarea"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AlertDialog open={!!confirmRevoke} onOpenChange={(o) => !o && setConfirmRevoke(null)}>
        <AlertDialogContent className="bg-[#050505] border-[#262626]">
          <AlertDialogHeader>
            <AlertDialogTitle>Revocă accesul lui {confirmRevoke?.nume}?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Sesiunile active vor fi închise imediat. Va trebui să retrimită cerere și să fie aprobat din nou.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]">
              Anulează
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                act(confirmRevoke.discord_user_id, "reject");
                setConfirmRevoke(null);
              }}
              className="bg-red-600 hover:bg-red-500 text-white"
            >
              <AlertTriangle className="w-4 h-4 mr-2" /> Revocă
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

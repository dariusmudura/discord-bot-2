import { useEffect, useState } from "react";
import { trashApi } from "../lib/api";
import {
  Trash2,
  FileText,
  CalendarDays,
  CheckCircle2,
  XCircle,
  Clock,
  RotateCcw,
  CheckSquare,
  Square,
  X,
} from "lucide-react";
import { useToast } from "../hooks/use-toast";

const STATUS_LABEL = {
  pending: "În așteptare",
  approved: "Aprobat",
  rejected: "Respins",
  paid: "Plătită",
  unpaid: "Neplătită",
};

const STATUS_ICON = {
  pending: Clock,
  approved: CheckCircle2,
  rejected: XCircle,
};

const relative = (iso) => {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "acum câteva secunde";
    if (diff < 3600) return `acum ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `acum ${Math.floor(diff / 3600)} ore`;
    if (diff < 604800) return `acum ${Math.floor(diff / 86400)} zile`;
    return d.toLocaleDateString("ro-RO");
  } catch {
    return iso;
  }
};

export default function Trash() {
  const [cvs, setCvs] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCvs, setSelectedCvs] = useState(new Set());
  const [selectedLeaves, setSelectedLeaves] = useState(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const { toast } = useToast();

  const fetchAll = async () => {
    try {
      const [cvData, leaveData] = await Promise.all([
        trashApi.listCvs(),
        trashApi.listLeaves(),
      ]);
      setCvs(cvData);
      setLeaves(leaveData);
    } catch (error) {
      console.error("Failed to fetch trash:", error);
      toast({
        title: "Eroare",
        description: "Nu s-au putut încărca elementele șterse.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleCv = (id) => {
    setSelectedCvs((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const toggleLeave = (id) => {
    setSelectedLeaves((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const toggleAllCvs = () => {
    if (selectedCvs.size === cvs.length) setSelectedCvs(new Set());
    else setSelectedCvs(new Set(cvs.map((c) => c.id)));
  };

  const toggleAllLeaves = () => {
    if (selectedLeaves.size === leaves.length) setSelectedLeaves(new Set());
    else setSelectedLeaves(new Set(leaves.map((l) => l.id)));
  };

  const handlePermanentDelete = async (type, id) => {
    if (!window.confirm("Ești sigur că vrei să ștergi definitiv acest element?")) return;
    try {
      if (type === "cv") {
        await trashApi.permanentDeleteCv(id);
        setCvs((prev) => prev.filter((cv) => cv.id !== id));
        setSelectedCvs((prev) => {
          const n = new Set(prev);
          n.delete(id);
          return n;
        });
      } else {
        await trashApi.permanentDeleteLeave(id);
        setLeaves((prev) => prev.filter((lv) => lv.id !== id));
        setSelectedLeaves((prev) => {
          const n = new Set(prev);
          n.delete(id);
          return n;
        });
      }
      toast({ title: "Șters definitiv", description: "Elementul a fost șters definitiv." });
    } catch (error) {
      console.error("Failed to permanently delete:", error);
      toast({ title: "Eroare", description: "Nu s-a putut șterge elementul.", variant: "destructive" });
    }
  };

  const handleRestore = async (type, id) => {
    try {
      if (type === "cv") {
        await trashApi.restoreCv(id);
        setCvs((prev) => prev.filter((cv) => cv.id !== id));
        setSelectedCvs((prev) => {
          const n = new Set(prev);
          n.delete(id);
          return n;
        });
      } else {
        await trashApi.restoreLeave(id);
        setLeaves((prev) => prev.filter((lv) => lv.id !== id));
        setSelectedLeaves((prev) => {
          const n = new Set(prev);
          n.delete(id);
          return n;
        });
      }
      toast({ title: "Recuperat", description: "Elementul a fost recuperat cu succes." });
    } catch (error) {
      console.error("Failed to restore:", error);
      toast({ title: "Eroare", description: "Nu s-a putut recupera elementul.", variant: "destructive" });
    }
  };

  const bulkAction = async (type, action) => {
    const ids = Array.from(type === "cv" ? selectedCvs : selectedLeaves);
    if (ids.length === 0) return;
    if (action === "delete") {
      if (!window.confirm(`Ești sigur că vrei să ștergi definitiv ${ids.length} ${type === "cv" ? "CV-uri" : "învoiri"}? Această acțiune e ireversibilă.`)) {
        return;
      }
    }
    setBulkBusy(true);
    try {
      const res = type === "cv"
        ? await trashApi.batchCvs(action, ids)
        : await trashApi.batchLeaves(action, ids);
      const okCount = res?.succeeded?.length || 0;
      const failCount = res?.failed?.length || 0;
      toast({
        title: action === "delete" ? "Șterse definitiv" : "Recuperate",
        description: `${okCount} reușite${failCount ? `, ${failCount} eșuate` : ""}.`,
        variant: failCount && !okCount ? "destructive" : undefined,
      });
      if (type === "cv") setSelectedCvs(new Set());
      else setSelectedLeaves(new Set());
      await fetchAll();
    } catch (error) {
      console.error("Bulk action failed:", error);
      toast({ title: "Eroare", description: "Acțiunea în lot a eșuat.", variant: "destructive" });
    } finally {
      setBulkBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 fade-up max-w-7xl">
        <div className="text-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white mx-auto"></div>
          <p className="text-neutral-400 mt-4">Se încarcă...</p>
        </div>
      </div>
    );
  }

  const cvAllSelected = cvs.length > 0 && selectedCvs.size === cvs.length;
  const leavesAllSelected = leaves.length > 0 && selectedLeaves.size === leaves.length;

  const BulkBar = ({ count, onRestore, onDelete, onClear, testIdPrefix }) =>
    count > 0 ? (
      <div
        data-testid={`${testIdPrefix}-bulk-bar`}
        className="sticky top-2 z-20 mb-3 flex items-center justify-between gap-3 px-4 py-2.5 bg-[#111] border border-[#3F3F46] rounded-lg shadow-lg shadow-black/60"
      >
        <div className="flex items-center gap-3">
          <button
            onClick={onClear}
            data-testid={`${testIdPrefix}-bulk-clear`}
            className="p-1 rounded hover:bg-white/5 text-neutral-400"
            title="Deselectează tot"
          >
            <X className="w-4 h-4" strokeWidth={2} />
          </button>
          <span className="text-sm">
            <span className="font-semibold text-white">{count}</span>
            <span className="text-neutral-400"> selectate</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onRestore}
            disabled={bulkBusy}
            data-testid={`${testIdPrefix}-bulk-restore`}
            className="flex items-center gap-2 px-3 py-1.5 text-xs bg-blue-500/10 text-blue-300 border border-blue-500/30 rounded-md hover:bg-blue-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            Recuperează tot
          </button>
          <button
            onClick={onDelete}
            disabled={bulkBusy}
            data-testid={`${testIdPrefix}-bulk-delete`}
            className="flex items-center gap-2 px-3 py-1.5 text-xs bg-red-500/10 text-red-300 border border-red-500/30 rounded-md hover:bg-red-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            Șterge definitiv tot
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div data-testid="trash-page" className="p-8 fade-up max-w-7xl">
      {/* Header */}
      <div className="mb-10">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Coș de gunoi
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.05] mb-4">
          Elemente șterse
        </h1>
        <p className="text-sm text-neutral-500 max-w-xl">
          CV-urile și învoirile șterse sunt păstrate aici până când le ștergi definitiv.
          Folosește checkbox-urile pentru a selecta mai multe elemente și a acționa în lot.
        </p>
      </div>

      {/* CVs */}
      <div className="mb-12">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-neutral-500 mono">
            <FileText className="w-3.5 h-3.5" strokeWidth={1.75} /> CV-uri șterse ({cvs.length})
          </div>
          {cvs.length > 0 && (
            <button
              onClick={toggleAllCvs}
              data-testid="trash-cvs-select-all"
              className="flex items-center gap-2 text-xs text-neutral-400 hover:text-white transition-colors mono"
            >
              {cvAllSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
              {cvAllSelected ? "Deselectează tot" : "Selectează tot"}
            </button>
          )}
        </div>

        <BulkBar
          count={selectedCvs.size}
          testIdPrefix="trash-cvs"
          onRestore={() => bulkAction("cv", "restore")}
          onDelete={() => bulkAction("cv", "delete")}
          onClear={() => setSelectedCvs(new Set())}
        />

        {cvs.length === 0 ? (
          <div className="text-center py-8 text-neutral-500">Nu există CV-uri șterse.</div>
        ) : (
          <div className="space-y-3">
            {cvs.map((cv) => {
              const StatusIcon = STATUS_ICON[cv.status] || Clock;
              const isSel = selectedCvs.has(cv.id);
              return (
                <div
                  key={cv.id}
                  data-testid={`trash-cv-${cv.id}`}
                  className={`border bg-[#0A0A0A] rounded-lg p-4 transition-all duration-200 ${
                    isSel ? "border-blue-500/60 ring-1 ring-blue-500/30" : "border-[#262626] hover:border-[#404040]"
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <button
                      onClick={() => toggleCv(cv.id)}
                      data-testid={`trash-cv-checkbox-${cv.id}`}
                      className="mt-1 text-neutral-400 hover:text-white transition-colors"
                    >
                      {isSel ? (
                        <CheckSquare className="w-5 h-5 text-blue-400" strokeWidth={2} />
                      ) : (
                        <Square className="w-5 h-5" strokeWidth={1.75} />
                      )}
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <StatusIcon className="w-4 h-4 text-neutral-400" strokeWidth={1.75} />
                        <span className="text-xs text-neutral-500 uppercase tracking-wider">
                          {STATUS_LABEL[cv.status]}
                        </span>
                      </div>
                      <h3 className="font-medium truncate">{cv.nume}</h3>
                      <p className="text-sm text-neutral-400 truncate">
                        {cv.discord_username} • {cv.luni_in_oras} luni în oraș
                      </p>
                      <p className="text-xs text-neutral-500 mt-1">
                        Șters {relative(cv.deleted_at)}
                      </p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={() => handleRestore("cv", cv.id)}
                        data-testid={`trash-cv-restore-${cv.id}`}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-md hover:bg-blue-500/20 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Recuperează
                      </button>
                      <button
                        onClick={() => handlePermanentDelete("cv", cv.id)}
                        data-testid={`trash-cv-delete-${cv.id}`}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs bg-red-500/10 text-red-400 border border-red-500/20 rounded-md hover:bg-red-500/20 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Șterge definitiv
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Leaves */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-neutral-500 mono">
            <CalendarDays className="w-3.5 h-3.5" strokeWidth={1.75} /> Învoiri șterse ({leaves.length})
          </div>
          {leaves.length > 0 && (
            <button
              onClick={toggleAllLeaves}
              data-testid="trash-leaves-select-all"
              className="flex items-center gap-2 text-xs text-neutral-400 hover:text-white transition-colors mono"
            >
              {leavesAllSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
              {leavesAllSelected ? "Deselectează tot" : "Selectează tot"}
            </button>
          )}
        </div>

        <BulkBar
          count={selectedLeaves.size}
          testIdPrefix="trash-leaves"
          onRestore={() => bulkAction("leave", "restore")}
          onDelete={() => bulkAction("leave", "delete")}
          onClear={() => setSelectedLeaves(new Set())}
        />

        {leaves.length === 0 ? (
          <div className="text-center py-8 text-neutral-500">Nu există învoiri șterse.</div>
        ) : (
          <div className="space-y-3">
            {leaves.map((leave) => {
              const StatusIcon = STATUS_ICON[leave.status] || Clock;
              const isSel = selectedLeaves.has(leave.id);
              return (
                <div
                  key={leave.id}
                  data-testid={`trash-leave-${leave.id}`}
                  className={`border bg-[#0A0A0A] rounded-lg p-4 transition-all duration-200 ${
                    isSel ? "border-emerald-500/60 ring-1 ring-emerald-500/30" : "border-[#262626] hover:border-[#404040]"
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <button
                      onClick={() => toggleLeave(leave.id)}
                      data-testid={`trash-leave-checkbox-${leave.id}`}
                      className="mt-1 text-neutral-400 hover:text-white transition-colors"
                    >
                      {isSel ? (
                        <CheckSquare className="w-5 h-5 text-emerald-400" strokeWidth={2} />
                      ) : (
                        <Square className="w-5 h-5" strokeWidth={1.75} />
                      )}
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <StatusIcon className="w-4 h-4 text-neutral-400" strokeWidth={1.75} />
                        <span className="text-xs text-neutral-500 uppercase tracking-wider">
                          {STATUS_LABEL[leave.status]}
                        </span>
                      </div>
                      <h3 className="font-medium truncate">{leave.data_invoirii}</h3>
                      <p className="text-sm text-neutral-400 truncate">
                        {leave.discord_username} • {leave.perioada}
                      </p>
                      <p className="text-xs text-neutral-500 mt-1">
                        Șters {relative(leave.deleted_at)}
                      </p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={() => handleRestore("leave", leave.id)}
                        data-testid={`trash-leave-restore-${leave.id}`}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-md hover:bg-blue-500/20 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Recuperează
                      </button>
                      <button
                        onClick={() => handlePermanentDelete("leave", leave.id)}
                        data-testid={`trash-leave-delete-${leave.id}`}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs bg-red-500/10 text-red-400 border border-red-500/20 rounded-md hover:bg-red-500/20 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Șterge definitiv
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

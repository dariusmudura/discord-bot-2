import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { trashApi } from "../lib/api";
import {
  Trash2,
  FileText,
  CalendarDays,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import { useToast } from "../hooks/use-toast";

const TYPE_META = {
  cv: { color: "text-blue-400", bg: "bg-blue-500/10", border: "border-blue-500/20", label: "CV", icon: FileText, href: "/dashboard/cvs" },
  leave: { color: "text-emerald-400", bg: "bg-emerald-500/10", border: "border-emerald-500/20", label: "Învoire", icon: CalendarDays, href: "/dashboard/leaves" },
};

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
  const { toast } = useToast();

  useEffect(() => {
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
    fetchAll();
  }, [toast]);

  const handlePermanentDelete = async (type, id) => {
    if (!confirm("Ești sigur că vrei să ștergi definitiv acest element?")) return;

    try {
      if (type === "cv") {
        await trashApi.permanentDeleteCv(id);
        setCvs(cvs.filter(cv => cv.id !== id));
      } else {
        await trashApi.permanentDeleteLeave(id);
        setLeaves(leaves.filter(leave => leave.id !== id));
      }
      toast({
        title: "Șters definitiv",
        description: "Elementul a fost șters definitiv.",
      });
    } catch (error) {
      console.error("Failed to permanently delete:", error);
      toast({
        title: "Eroare",
        description: "Nu s-a putut șterge elementul.",
        variant: "destructive",
      });
    }
  };

  const handleRestore = async (type, id) => {
    try {
      if (type === "cv") {
        await trashApi.restoreCv(id);
        setCvs(cvs.filter(cv => cv.id !== id));
      } else {
        await trashApi.restoreLeave(id);
        setLeaves(leaves.filter(leave => leave.id !== id));
      }
      toast({
        title: "Recuperat",
        description: "Elementul a fost recuperat cu succes.",
      });
    } catch (error) {
      console.error("Failed to restore:", error);
      toast({
        title: "Eroare",
        description: "Nu s-a putut recupera elementul.",
        variant: "destructive",
      });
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
        </p>
      </div>

      {/* CVs */}
      <div className="mb-8">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-neutral-500 mono mb-4">
          <FileText className="w-3.5 h-3.5" strokeWidth={1.75} /> CV-uri șterse ({cvs.length})
        </div>
        {cvs.length === 0 ? (
          <div className="text-center py-8 text-neutral-500">
            Nu există CV-uri șterse.
          </div>
        ) : (
          <div className="space-y-3">
            {cvs.map((cv) => {
              const StatusIcon = STATUS_ICON[cv.status] || Clock;
              return (
                <div
                  key={cv.id}
                  className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-4 hover:border-[#404040] transition-all duration-200"
                >
                  <div className="flex items-start justify-between gap-4">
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
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleRestore("cv", cv.id)}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-md hover:bg-blue-500/20 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Recuperează
                      </button>
                      <button
                        onClick={() => handlePermanentDelete("cv", cv.id)}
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
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-neutral-500 mono mb-4">
          <CalendarDays className="w-3.5 h-3.5" strokeWidth={1.75} /> Învoiri șterse ({leaves.length})
        </div>
        {leaves.length === 0 ? (
          <div className="text-center py-8 text-neutral-500">
            Nu există învoiri șterse.
          </div>
        ) : (
          <div className="space-y-3">
            {leaves.map((leave) => {
              const StatusIcon = STATUS_ICON[leave.status] || Clock;
              return (
                <div
                  key={leave.id}
                  className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-4 hover:border-[#404040] transition-all duration-200"
                >
                  <div className="flex items-start justify-between gap-4">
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
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleRestore("leave", leave.id)}
                        className="flex items-center gap-2 px-3 py-1.5 text-xs bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-md hover:bg-blue-500/20 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Recuperează
                      </button>
                      <button
                        onClick={() => handlePermanentDelete("leave", leave.id)}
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
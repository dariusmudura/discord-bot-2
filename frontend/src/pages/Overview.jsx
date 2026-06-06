import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { statsApi, botApi } from "../lib/api";
import {
  FileText,
  CalendarDays,
  CheckCircle2,
  Clock,
  XCircle,
  Activity,
  AlertTriangle,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

const Stat = ({ label, value, icon: Icon, accent, testId }) => (
  <div
    data-testid={testId}
    className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-5 hover:border-[#404040] transition-all duration-200 hover:-translate-y-0.5"
  >
    <div className="flex items-start justify-between mb-4">
      <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">{label}</div>
      <Icon className={`w-4 h-4 ${accent}`} strokeWidth={1.75} />
    </div>
    <div className="text-3xl font-bold tracking-tight">{value}</div>
  </div>
);

const TYPE_META = {
  cv: { color: "text-blue-400", bg: "bg-blue-500/10", border: "border-blue-500/20", label: "CV", icon: FileText, href: "/dashboard/cvs" },
  leave: { color: "text-emerald-400", bg: "bg-emerald-500/10", border: "border-emerald-500/20", label: "Învoire", icon: CalendarDays, href: "/dashboard/leaves" },
  fine: { color: "text-amber-400", bg: "bg-amber-500/10", border: "border-amber-500/20", label: "Amendă", icon: AlertTriangle, href: "/dashboard/fines" },
};

const STATUS_LABEL = {
  pending: "În așteptare",
  approved: "Aprobat",
  rejected: "Respins",
  paid: "Plătită",
  unpaid: "Neplătită",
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

export default function Overview() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [activity, setActivity] = useState([]);

  useEffect(() => {
    const fetchAll = () => {
      statsApi.get().then(setStats).catch(() => {});
      botApi.activity(8).then(setActivity).catch(() => {});
    };
    fetchAll();
    const t = setInterval(fetchAll, 15000);
    return () => clearInterval(t);
  }, []);

  return (
    <div data-testid="overview-page" className="p-8 fade-up max-w-7xl">
      {/* Hero header */}
      <div className="mb-10 flex items-start justify-between gap-6 flex-wrap">
        <div>
          <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
            Bun venit înapoi
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.05]">
            Salut, <span className="bg-gradient-to-r from-white via-neutral-200 to-neutral-500 bg-clip-text text-transparent">Los Varos</span>!
          </h1>
          <p className="text-sm text-neutral-500 mt-3 max-w-xl">
            Activitate live de pe serverul tău Discord. Datele se reîncarcă automat la fiecare 15 secunde.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Sparkles className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
          <span className="text-neutral-400 mono">Auto-refresh activ</span>
        </div>
      </div>

      {/* CV stats */}
      <div className="mb-6 flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-neutral-500 mono">
        <FileText className="w-3.5 h-3.5" strokeWidth={1.75} /> Depuneri CV
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
        <Stat testId="stat-cv-pending" label="În așteptare" value={stats?.cv?.pending ?? "—"} icon={Clock} accent="text-amber-400" />
        <Stat testId="stat-cv-approved" label="Aprobate" value={stats?.cv?.approved ?? "—"} icon={CheckCircle2} accent="text-emerald-400" />
        <Stat testId="stat-cv-rejected" label="Respinse" value={stats?.cv?.rejected ?? "—"} icon={XCircle} accent="text-red-400" />
      </div>

      {/* Leaves stats */}
      <div className="mb-6 flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-neutral-500 mono">
        <CalendarDays className="w-3.5 h-3.5" strokeWidth={1.75} /> Cereri Învoire
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
        <Stat testId="stat-leave-pending" label="În așteptare" value={stats?.leaves?.pending ?? "—"} icon={Clock} accent="text-amber-400" />
        <Stat testId="stat-leave-approved" label="Aprobate" value={stats?.leaves?.approved ?? "—"} icon={CheckCircle2} accent="text-emerald-400" />
        <Stat testId="stat-leave-rejected" label="Respinse" value={stats?.leaves?.rejected ?? "—"} icon={XCircle} accent="text-red-400" />
      </div>

      {/* Fines stats */}
      <div className="mb-6 flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-neutral-500 mono">
        <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} /> Amenzi
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
        <Stat testId="stat-fines-total" label="Total acordate" value={stats?.fines?.total ?? "—"} icon={AlertTriangle} accent="text-amber-400" />
      </div>

      {/* Activity feed */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 border border-[#262626] bg-[#0A0A0A] rounded-lg">
          <div className="p-5 border-b border-[#262626] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Activity className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
              <h2 className="text-base font-semibold">Activitate recentă</h2>
            </div>
            <span className="text-[10px] mono text-neutral-500">Ultimele {activity.length} evenimente</span>
          </div>

          {activity.length === 0 ? (
            <div className="p-12 text-center">
              <Sparkles className="w-8 h-8 text-neutral-700 mx-auto mb-3" strokeWidth={1.5} />
              <p className="text-sm text-neutral-500">
                Niciun eveniment încă. Vor apărea aici când membrii depun CV-uri, învoiri sau primesc amenzi.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#262626]">
              {activity.map((ev) => {
                const meta = TYPE_META[ev.type];
                const Icon = meta.icon;
                return (
                  <Link
                    key={`${ev.type}-${ev.id}`}
                    to={meta.href}
                    data-testid={`activity-${ev.type}-${ev.id}`}
                    className="flex items-start gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors group"
                  >
                    <div
                      className={`w-9 h-9 rounded-md border ${meta.border} ${meta.bg} flex items-center justify-center shrink-0`}
                    >
                      <Icon className={`w-4 h-4 ${meta.color}`} strokeWidth={1.75} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-0.5">
                        <span className={`text-[10px] uppercase tracking-wider mono ${meta.color}`}>
                          {meta.label}
                        </span>
                        <span className="text-[10px] text-neutral-500 mono">
                          {STATUS_LABEL[ev.status] || ev.status}
                        </span>
                      </div>
                      <div className="text-sm text-white truncate">{ev.summary}</div>
                      <div className="text-[11px] text-neutral-500 mono mt-0.5">
                        {ev.user} · {relative(ev.ts)}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-neutral-700 group-hover:text-white group-hover:translate-x-0.5 transition-all" strokeWidth={1.75} />
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Quick guide */}
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <Sparkles className="w-4 h-4 text-amber-400" strokeWidth={1.75} />
            <h2 className="text-base font-semibold">Comenzi rapide</h2>
          </div>
          <ul className="space-y-3 text-sm">
            <li className="flex flex-col gap-1">
              <code className="mono text-[11px] text-emerald-300 bg-black/40 border border-white/10 px-2 py-1 rounded inline-block w-fit">
                /resetcv @user
              </code>
              <span className="text-neutral-400 text-xs leading-relaxed">
                Resetează CV-ul unui utilizator și-l readuce la rolul de intrare.
              </span>
            </li>
            <li className="flex flex-col gap-1">
              <code className="mono text-[11px] text-amber-300 bg-black/40 border border-white/10 px-2 py-1 rounded inline-block w-fit">
                /amenda @user
              </code>
              <span className="text-neutral-400 text-xs leading-relaxed">
                Acordă amendă (Rank, Motiv, Sumă) → DM automat.
              </span>
            </li>
            <li className="flex flex-col gap-1">
              <code className="mono text-[11px] text-red-300 bg-black/40 border border-white/10 px-2 py-1 rounded inline-block w-fit">
                /sterge-amenda &lt;ID&gt;
              </code>
              <span className="text-neutral-400 text-xs leading-relaxed">
                Șterge o amendă acordată greșit (ID-ul se copiază din tabel).
              </span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}

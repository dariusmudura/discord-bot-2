import { Clock, CheckCircle2, XCircle, LayoutList } from "lucide-react";

const FILTERS = [
  {
    value: "pending",
    label: "În așteptare",
    icon: Clock,
    activeCls: "bg-amber-500/15 border-amber-500/40 text-amber-200",
    inactiveCls: "border-[#262626] text-neutral-400 hover:border-amber-500/30 hover:text-amber-300",
    dot: "bg-amber-400",
  },
  {
    value: "approved",
    label: "Aprobate",
    icon: CheckCircle2,
    activeCls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-200",
    inactiveCls: "border-[#262626] text-neutral-400 hover:border-emerald-500/30 hover:text-emerald-300",
    dot: "bg-emerald-400",
  },
  {
    value: "rejected",
    label: "Respinse",
    icon: XCircle,
    activeCls: "bg-red-500/15 border-red-500/40 text-red-200",
    inactiveCls: "border-[#262626] text-neutral-400 hover:border-red-500/30 hover:text-red-300",
    dot: "bg-red-400",
  },
  {
    value: "all",
    label: "Toate",
    icon: LayoutList,
    activeCls: "bg-white text-black border-white",
    inactiveCls: "border-[#262626] text-neutral-400 hover:border-white/30 hover:text-white",
    dot: "bg-neutral-400",
  },
];

export const StatusFilterChips = ({ value, onChange, counts = {} }) => {
  return (
    <div data-testid="status-filter-chips" className="flex flex-wrap gap-2 mb-6">
      {FILTERS.map((f) => {
        const isActive = value === f.value;
        const count = counts[f.value] ?? 0;
        const Icon = f.icon;
        return (
          <button
            key={f.value}
            data-testid={`filter-chip-${f.value}`}
            onClick={() => onChange(f.value)}
            className={`group flex items-center gap-2 px-3.5 py-2 rounded-full border text-sm transition-all duration-200 ${
              isActive ? f.activeCls : f.inactiveCls
            }`}
          >
            <Icon className="w-3.5 h-3.5" strokeWidth={2} />
            <span className="font-medium">{f.label}</span>
            <span
              className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold mono ${
                isActive
                  ? f.value === "all"
                    ? "bg-black/15 text-black"
                    : "bg-black/40 text-white"
                  : "bg-white/5 text-neutral-300"
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
};

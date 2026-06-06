import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { Button } from "./ui/button";
import { ArrowDownUp, ArrowDown, ArrowUp, Rows3, Rows4, CheckSquare, Square } from "lucide-react";

export const ViewControls = ({
  sortBy,
  sortDir,
  onSortChange,
  sortOptions,
  compact,
  onCompactToggle,
  allSelected,
  onSelectAll,
  showSelectAll = true,
}) => {
  const currentLabel = sortOptions.find((o) => o.value === sortBy)?.label || "Implicit";

  return (
    <div className="flex items-center gap-2 mb-4 flex-wrap">
      {showSelectAll && (
        <Button
          data-testid="select-all-toggle"
          onClick={onSelectAll}
          size="sm"
          variant="outline"
          className="bg-transparent border-[#262626] hover:bg-[#1A1A1A] h-9"
        >
          {allSelected ? (
            <CheckSquare className="w-3.5 h-3.5 mr-1.5 text-emerald-400" strokeWidth={2} />
          ) : (
            <Square className="w-3.5 h-3.5 mr-1.5" strokeWidth={2} />
          )}
          {allSelected ? "Deselectează tot" : "Selectează tot"}
        </Button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            data-testid="sort-dropdown-trigger"
            variant="outline"
            size="sm"
            className="bg-transparent border-[#262626] hover:bg-[#1A1A1A] h-9"
          >
            <ArrowDownUp className="w-3.5 h-3.5 mr-1.5" strokeWidth={2} />
            Sortare: <span className="text-white ml-1">{currentLabel}</span>
            {sortDir === "asc" ? (
              <ArrowUp className="w-3 h-3 ml-1.5 text-neutral-400" strokeWidth={2} />
            ) : (
              <ArrowDown className="w-3 h-3 ml-1.5 text-neutral-400" strokeWidth={2} />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="bg-[#0A0A0A] border-[#262626] min-w-[200px]"
        >
          <DropdownMenuLabel className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
            Sortează după
          </DropdownMenuLabel>
          {sortOptions.map((opt) => (
            <DropdownMenuItem
              key={opt.value}
              data-testid={`sort-by-${opt.value}`}
              onClick={() => onSortChange(opt.value, sortDir)}
              className={`cursor-pointer ${
                sortBy === opt.value ? "bg-white/5 text-white" : ""
              }`}
            >
              {opt.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator className="bg-[#262626]" />
          <DropdownMenuLabel className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
            Direcție
          </DropdownMenuLabel>
          <DropdownMenuItem
            data-testid="sort-dir-desc"
            onClick={() => onSortChange(sortBy, "desc")}
            className={`cursor-pointer ${sortDir === "desc" ? "bg-white/5 text-white" : ""}`}
          >
            <ArrowDown className="w-3.5 h-3.5 mr-2" strokeWidth={2} />
            Descrescător (nou → vechi)
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid="sort-dir-asc"
            onClick={() => onSortChange(sortBy, "asc")}
            className={`cursor-pointer ${sortDir === "asc" ? "bg-white/5 text-white" : ""}`}
          >
            <ArrowUp className="w-3.5 h-3.5 mr-2" strokeWidth={2} />
            Crescător (vechi → nou)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        data-testid="compact-toggle"
        onClick={onCompactToggle}
        variant="outline"
        size="sm"
        className="bg-transparent border-[#262626] hover:bg-[#1A1A1A] h-9"
        title={compact ? "Mod normal" : "Mod compact"}
      >
        {compact ? (
          <Rows3 className="w-3.5 h-3.5 mr-1.5 text-emerald-400" strokeWidth={2} />
        ) : (
          <Rows4 className="w-3.5 h-3.5 mr-1.5" strokeWidth={2} />
        )}
        {compact ? "Compact" : "Normal"}
      </Button>
    </div>
  );
};

export const compareValues = (a, b, dir) => {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const cmp = typeof a === "string" ? a.localeCompare(b, "ro") : a < b ? -1 : a > b ? 1 : 0;
  return dir === "asc" ? cmp : -cmp;
};

export const sortItems = (items, sortBy, sortDir, accessors) => {
  const acc = accessors[sortBy];
  if (!acc) return items;
  return [...items].sort((a, b) => compareValues(acc(a), acc(b), sortDir));
};

// Detect urgent: pending older than thresholdHours hours
export const isUrgent = (item, thresholdHours = 24) => {
  if (item.status !== "pending") return false;
  if (!item.submitted_at) return false;
  const ageHours = (Date.now() - new Date(item.submitted_at).getTime()) / 3_600_000;
  return ageHours >= thresholdHours;
};

export const useCompactMode = () => {
  const key = "discord_bot_compact_mode";
  if (typeof window === "undefined") return [false, () => {}];
  try {
    return JSON.parse(window.localStorage.getItem(key) || "false");
  } catch {
    return false;
  }
};

import { Input } from "./ui/input";
import { Search, X } from "lucide-react";
import { Button } from "./ui/button";

export const TableFilters = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = "Caută...",
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  totalCount,
  filteredCount,
}) => {
  const hasFilter =
    (searchValue && searchValue.trim()) || dateFrom || dateTo;

  const clear = () => {
    onSearchChange("");
    onDateFromChange("");
    onDateToChange("");
  };

  return (
    <div className="mb-4 flex items-end gap-3 flex-wrap">
      <div className="flex-1 min-w-[220px]">
        <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono block mb-1.5">
          Căutare
        </label>
        <div className="relative">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500"
            strokeWidth={1.75}
          />
          <Input
            data-testid="filter-search-input"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="pl-9 bg-[#111111] border-[#262626] h-9"
          />
        </div>
      </div>

      <div>
        <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono block mb-1.5">
          De la
        </label>
        <Input
          data-testid="filter-date-from"
          type="date"
          value={dateFrom}
          onChange={(e) => onDateFromChange(e.target.value)}
          className="bg-[#111111] border-[#262626] h-9 w-[160px]"
        />
      </div>

      <div>
        <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono block mb-1.5">
          Până la
        </label>
        <Input
          data-testid="filter-date-to"
          type="date"
          value={dateTo}
          onChange={(e) => onDateToChange(e.target.value)}
          className="bg-[#111111] border-[#262626] h-9 w-[160px]"
        />
      </div>

      {hasFilter && (
        <Button
          data-testid="filter-clear"
          onClick={clear}
          variant="outline"
          className="bg-transparent border-[#262626] hover:bg-[#1A1A1A] h-9"
        >
          <X className="w-3.5 h-3.5 mr-1.5" strokeWidth={2} />
          Resetează
        </Button>
      )}

      <div className="ml-auto text-[11px] mono text-neutral-500 pb-2">
        {hasFilter ? (
          <>
            <span className="text-white font-semibold">{filteredCount}</span> din {totalCount}
          </>
        ) : (
          <>
            <span className="text-white font-semibold">{totalCount}</span>{" "}
            {totalCount === 1 ? "rezultat" : "rezultate"}
          </>
        )}
      </div>
    </div>
  );
};

export const applyFilters = (items, { search, dateFrom, dateTo, searchFields, dateField }) => {
  const q = (search || "").trim().toLowerCase();
  const from = dateFrom ? new Date(dateFrom + "T00:00:00") : null;
  // Include all of dateTo
  const to = dateTo ? new Date(dateTo + "T23:59:59") : null;

  return items.filter((item) => {
    if (q) {
      const matches = searchFields.some((f) => {
        const v = item[f];
        return v && String(v).toLowerCase().includes(q);
      });
      if (!matches) return false;
    }
    if (from || to) {
      const raw = item[dateField];
      if (!raw) return false;
      const d = new Date(raw);
      if (from && d < from) return false;
      if (to && d > to) return false;
    }
    return true;
  });
};

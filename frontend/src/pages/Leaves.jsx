import { useEffect, useState, useMemo, useCallback } from "react";
import { leaveApi } from "../lib/api";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "../components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { Checkbox } from "../components/ui/checkbox";
import { Button } from "../components/ui/button";
import { StatusBadge } from "../components/StatusBadge";
import { StatusFilterChips } from "../components/StatusFilterChips";
import { TableFilters, applyFilters } from "../components/TableFilters";
import { BulkActionBar } from "../components/BulkActionBar";
import { ViewControls, sortItems, isUrgent } from "../components/ViewControls";
import {
  Check, X, CalendarDays, Trash2, Calendar, Clock3, MessageSquare, AlertOctagon,
  Activity, CalendarX,
} from "lucide-react";
import { toast } from "sonner";
import {
  groupByDate, initialsFromName, colorFromString, relativeTime, fullDateTime,
} from "../lib/grouping";
import { getLeaveStatus } from "../lib/dateParse";

const Avatar = ({ name, compact }) => {
  const color = colorFromString(name);
  const initials = initialsFromName(name);
  const sz = compact ? "w-8 h-8 text-xs" : "w-10 h-10 text-sm";
  return (
    <div className={`${sz} rounded-full border ${color.border} ${color.bg} ${color.text} flex items-center justify-center font-semibold shrink-0`}>
      {initials}
    </div>
  );
};

const SORT_OPTIONS = [
  { value: "submitted_at", label: "Dată depunere" },
  { value: "discord_username", label: "Discord" },
  { value: "data_invoirii", label: "Data învoirii" },
];

const SORT_ACCESSORS = {
  submitted_at: (x) => x.submitted_at || "",
  discord_username: (x) => (x.discord_username || "").toLowerCase(),
  data_invoirii: (x) => (x.data_invoirii || "").toLowerCase(),
};

const COMPACT_KEY = "discord_bot_leaves_compact";
const SORT_KEY = "discord_bot_leaves_sort";

export default function Leaves() {
  const [status, setStatus] = useState("pending");
  const [itemsAll, setItemsAll] = useState({ pending: [], approved: [], rejected: [], all: [] });
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [acting, setActing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmBulk, setConfirmBulk] = useState(null);
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [checked, setChecked] = useState(() => new Set());

  const [compact, setCompact] = useState(() => {
    try { return JSON.parse(localStorage.getItem(COMPACT_KEY) || "false"); } catch { return false; }
  });
  const [{ sortBy, sortDir }, setSort] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(SORT_KEY)) || { sortBy: "submitted_at", sortDir: "desc" };
    } catch { return { sortBy: "submitted_at", sortDir: "desc" }; }
  });
  useEffect(() => { localStorage.setItem(COMPACT_KEY, JSON.stringify(compact)); }, [compact]);
  useEffect(() => { localStorage.setItem(SORT_KEY, JSON.stringify({ sortBy, sortDir })); }, [sortBy, sortDir]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const all = await leaveApi.list();
      setItemsAll({
        all,
        pending: all.filter((c) => c.status === "pending"),
        approved: all.filter((c) => c.status === "approved"),
        rejected: all.filter((c) => c.status === "rejected"),
      });
    } catch { toast.error("Nu am putut încărca cererile de învoire"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setChecked(new Set()); }, [status]);

  const currentList = itemsAll[status] || [];
  const filtered = useMemo(
    () => applyFilters(currentList, {
      search, dateFrom, dateTo,
      searchFields: ["discord_username", "data_invoirii", "motiv", "perioada"],
      dateField: "submitted_at",
    }),
    [currentList, search, dateFrom, dateTo]
  );
  const sorted = useMemo(
    () => sortItems(filtered, sortBy, sortDir, SORT_ACCESSORS),
    [filtered, sortBy, sortDir]
  );
  const grouped = useMemo(
    () => sortBy === "submitted_at" ? groupByDate(sorted, "submitted_at") : [{ label: "Rezultate sortate", items: sorted }],
    [sorted, sortBy]
  );

  const counts = {
    pending: itemsAll.pending.length,
    approved: itemsAll.approved.length,
    rejected: itemsAll.rejected.length,
    all: itemsAll.all.length,
  };

  const allVisibleIds = sorted.map((x) => x.id);
  const allSelected = allVisibleIds.length > 0 && allVisibleIds.every((id) => checked.has(id));
  const toggleAll = () => allSelected ? setChecked(new Set()) : setChecked(new Set(allVisibleIds));
  const toggleOne = (id) => setChecked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const approve = async (id, evt) => {
    evt?.stopPropagation();
    setActing(true);
    try {
      await leaveApi.approve(id);
      toast.success("Învoire aprobată. Userul a primit DM.");
      setSelected(null); load();
    } catch (e) { toast.error(e.response?.data?.detail || "Eroare"); }
    finally { setActing(false); }
  };
  const reject = async (id, evt) => {
    evt?.stopPropagation();
    setActing(true);
    try {
      await leaveApi.reject(id);
      toast.success("Învoire respinsă. Userul a primit DM.");
      setSelected(null); load();
    } catch (e) { toast.error(e.response?.data?.detail || "Eroare"); }
    finally { setActing(false); }
  };
  const performDelete = async (id) => {
    setActing(true);
    try {
      await leaveApi.delete(id);
      toast.success("Cererea de învoire a fost ștearsă.");
      setConfirmDelete(null); setSelected(null); load();
    } catch (e) { toast.error(e.response?.data?.detail || "Eroare la ștergere"); }
    finally { setActing(false); }
  };

  const runBulk = async (action) => {
    const ids = Array.from(checked);
    if (ids.length === 0) return;
    setActing(true);
    try {
      const res = await leaveApi.batch(action, ids);
      const okCount = res.succeeded?.length || 0;
      const failCount = res.failed?.length || 0;
      const label = { approve: "aprobate", reject: "respinse", delete: "șterse" }[action];
      if (okCount > 0) toast.success(`${okCount} cereri ${label}.`);
      if (failCount > 0) toast.error(`${failCount} eșuate (deja procesate?)`);
      setChecked(new Set()); setConfirmBulk(null); load();
    } catch { toast.error("Eroare la operațiunea în lot"); }
    finally { setActing(false); }
  };

  const rowPadding = compact ? "p-2.5" : "p-4";
  const rowGap = compact ? "gap-2" : "gap-4";

  return (
    <div data-testid="leaves-page" className="p-8 fade-up pb-32">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Programare
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Cereri Învoire</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Aprobă rapid cererile. Selectează mai multe pentru acțiuni în lot.
        </p>
      </div>

      <StatusFilterChips value={status} onChange={setStatus} counts={counts} />

      <TableFilters
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Caută după Discord, dată, motiv, perioadă..."
        dateFrom={dateFrom} dateTo={dateTo}
        onDateFromChange={setDateFrom} onDateToChange={setDateTo}
        totalCount={currentList.length} filteredCount={filtered.length}
      />

      <ViewControls
        sortBy={sortBy} sortDir={sortDir}
        onSortChange={(by, dir) => setSort({ sortBy: by, sortDir: dir })}
        sortOptions={SORT_OPTIONS}
        compact={compact} onCompactToggle={() => setCompact((c) => !c)}
        allSelected={allSelected} onSelectAll={toggleAll}
        showSelectAll={sorted.length > 0}
      />

      {loading ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-12 text-center text-neutral-500 mono text-sm">
          Se încarcă...
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-16 text-center">
          <CalendarDays className="w-10 h-10 text-neutral-700 mx-auto mb-3" strokeWidth={1.5} />
          <p className="text-neutral-500 text-sm">
            {currentList.length === 0
              ? `Nicio cerere de învoire ${status === "all" ? "" : "în această categorie"}.`
              : "Niciun rezultat pentru filtrele aplicate."}
          </p>
        </div>
      ) : (
        <div className={compact ? "space-y-5" : "space-y-8"}>
          {grouped.map((group) => (
            <section key={group.label} data-testid={`group-${group.label}`}>
              <div className="flex items-center gap-3 mb-3">
                <h3 className="text-[11px] uppercase tracking-[0.22em] text-neutral-500 mono font-semibold">
                  {group.label}
                </h3>
                <div className="flex-1 h-px bg-[#1f1f1f]" />
                <span className="text-[10px] mono text-neutral-600">
                  {group.items.length} {group.items.length === 1 ? "cerere" : "cereri"}
                </span>
              </div>
              <div className={compact ? "space-y-1" : "space-y-2"}>
                {group.items.map((it) => {
                  const urgent = isUrgent(it);
                  const isChecked = checked.has(it.id);
                  // Time-based status: show on approved AND pending leaves (anything not rejected)
                  const timeStatus = it.status !== "rejected" ? getLeaveStatus(it) : null;
                  const isActive = timeStatus === "active";
                  const isExpired = timeStatus === "expired";
                  const isUpcoming = timeStatus === "upcoming";
                  let rowClass;
                  if (isChecked) {
                    rowClass = "border-emerald-500/50 bg-emerald-500/[0.03]";
                  } else if (isActive) {
                    rowClass = "border-emerald-500/70 bg-emerald-500/[0.06] shadow-[0_0_24px_-12px_rgba(16,185,129,0.6)]";
                  } else if (isExpired) {
                    rowClass = "border-red-500/60 bg-red-500/[0.05] shadow-[0_0_24px_-12px_rgba(239,68,68,0.55)]";
                  } else if (isUpcoming) {
                    rowClass = "border-blue-500/50 bg-blue-500/[0.04] shadow-[0_0_24px_-12px_rgba(59,130,246,0.45)]";
                  } else if (urgent) {
                    rowClass = "border-red-500/40 hover:border-red-500/60 shadow-[0_0_24px_-12px_rgba(239,68,68,0.5)]";
                  } else {
                    rowClass = "border-[#262626] hover:border-[#3A3A3A]";
                  }
                  return (
                    <div
                      key={it.id}
                      data-testid={`leave-row-${it.id}`}
                      onClick={() => setSelected(it)}
                      className={`cursor-pointer border bg-[#0A0A0A] hover:bg-[#0F0F0F] rounded-lg ${rowPadding} transition-all duration-200 flex items-center ${rowGap} ${rowClass}`}
                    >
                      <div onClick={(e) => { e.stopPropagation(); toggleOne(it.id); }} className="shrink-0">
                        <Checkbox
                          data-testid={`checkbox-leave-${it.id}`}
                          checked={isChecked}
                          onCheckedChange={() => toggleOne(it.id)}
                          className="border-[#404040] data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
                        />
                      </div>
                      <Avatar name={it.discord_username} compact={compact} />
                      <div className="flex-1 min-w-0">
                        <div className={`flex items-center gap-2.5 ${compact ? "" : "mb-1"} flex-wrap`}>
                          <span className={`font-semibold text-white truncate ${compact ? "text-xs" : "text-sm"}`}>
                            @{it.discord_username}
                          </span>
                          <StatusBadge status={it.status} />
                          {isActive && (
                            <span
                              data-testid={`leave-active-badge-${it.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
                            >
                              <Activity className="w-2.5 h-2.5" strokeWidth={2.5} />
                              Activă
                            </span>
                          )}
                          {isExpired && (
                            <span
                              data-testid={`leave-expired-badge-${it.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-red-500/15 text-red-300 border border-red-500/40"
                            >
                              <CalendarX className="w-2.5 h-2.5" strokeWidth={2.5} />
                              Expirată
                            </span>
                          )}
                          {isUpcoming && (
                            <span
                              data-testid={`leave-upcoming-badge-${it.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-blue-500/15 text-blue-300 border border-blue-500/40"
                            >
                              <Calendar className="w-2.5 h-2.5" strokeWidth={2.5} />
                              Viitoare
                            </span>
                          )}
                          {urgent && (
                            <span
                              data-testid={`urgent-badge-${it.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-red-500/15 text-red-300 border border-red-500/40 animate-pulse"
                            >
                              <AlertOctagon className="w-2.5 h-2.5" strokeWidth={2.5} />
                              Urgent
                            </span>
                          )}
                        </div>
                        <div className={`flex items-center gap-3 ${compact ? "text-[10px]" : "text-[11px]"} text-neutral-500 mono flex-wrap`}>
                          <span className="flex items-center gap-1 text-neutral-300">
                            <Calendar className="w-3 h-3" /> {it.data_invoirii}
                          </span>
                          <span className="flex items-center gap-1"><Clock3 className="w-3 h-3" /> {it.perioada}</span>
                          {!compact && (
                            <span className="flex items-center gap-1 truncate max-w-xs">
                              <MessageSquare className="w-3 h-3 shrink-0" />
                              <span className="truncate">{it.motiv}</span>
                            </span>
                          )}
                          <span className="flex items-center gap-1 text-neutral-600">
                            {relativeTime(it.submitted_at)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {it.status === "pending" && (
                          <>
                            <Button data-testid={`quick-approve-${it.id}`} onClick={(e) => approve(it.id, e)} disabled={acting}
                              size="sm"
                              className={`bg-emerald-600 hover:bg-emerald-500 text-white ${compact ? "h-7 px-2.5 text-xs" : "h-8 px-3"}`}>
                              <Check className="w-3.5 h-3.5 mr-1" strokeWidth={2.25} />
                              {compact ? "" : "Aprobă"}
                            </Button>
                            <Button data-testid={`quick-reject-${it.id}`} onClick={(e) => reject(it.id, e)} disabled={acting}
                              size="sm" variant="outline"
                              className={`bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10 hover:border-red-500/50 ${compact ? "h-7 px-2.5 text-xs" : "h-8 px-3"}`}>
                              <X className="w-3.5 h-3.5 mr-1" strokeWidth={2.25} />
                              {compact ? "" : "Respinge"}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <BulkActionBar
        selectedCount={checked.size}
        onApprove={() => runBulk("approve")}
        onReject={() => runBulk("reject")}
        onDelete={() => setConfirmBulk("delete")}
        onClear={() => setChecked(new Set())}
        loading={acting}
        canApproveReject={status === "pending"}
      />

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent data-testid="leave-detail-modal" className="bg-[#050505] border-[#262626] max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-xl tracking-tight">Detalii Cerere Învoire</DialogTitle>
            <DialogDescription className="text-neutral-500">
              Depusă de @{selected?.discord_username}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 mt-2">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Data învoirii" value={selected.data_invoirii} />
                <div>
                  <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">Status</div>
                  <StatusBadge status={selected.status} />
                </div>
              </div>
              <Field label="De când până când" value={selected.perioada} />
              <div>
                <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">Motiv</div>
                <div className="text-sm bg-[#0A0A0A] border border-[#262626] rounded-md p-3 whitespace-pre-wrap">{selected.motiv}</div>
              </div>
              {selected.mentiuni && (
                <div>
                  <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">Alte mențiuni</div>
                  <div className="text-sm bg-[#0A0A0A] border border-[#262626] rounded-md p-3 whitespace-pre-wrap">{selected.mentiuni}</div>
                </div>
              )}
              <div className="text-xs text-neutral-500 mono pt-2 border-t border-[#262626]">
                Depusă la {fullDateTime(selected.submitted_at)}
              </div>
              {selected.processed_by && (
                <div className="text-xs text-neutral-500 mono">
                  Procesată de {selected.processed_by} la {fullDateTime(selected.processed_at)}
                </div>
              )}
              {selected.status === "pending" && (
                <div className="flex gap-3 pt-3 border-t border-[#262626]">
                  <Button data-testid="approve-leave-button" onClick={() => approve(selected.id)} disabled={acting}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white">
                    <Check className="w-4 h-4 mr-2" />Aprobă
                  </Button>
                  <Button data-testid="reject-leave-button" onClick={() => reject(selected.id)} disabled={acting} variant="outline"
                    className="flex-1 bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10 hover:border-red-500/50">
                    <X className="w-4 h-4 mr-2" />Respinge
                  </Button>
                </div>
              )}
              <div className="pt-3 border-t border-[#262626]">
                <Button data-testid="delete-leave-button" onClick={() => setConfirmDelete(selected)} disabled={acting} variant="outline"
                  className="w-full bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10 hover:border-red-500/50">
                  <Trash2 className="w-4 h-4 mr-2" />Șterge definitiv
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent data-testid="confirm-delete-leave-dialog" className="bg-[#050505] border-[#262626]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl tracking-tight">Ștergi cererea?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Această acțiune nu poate fi anulată. Cererea pentru data{" "}
              <span className="text-white font-medium">{confirmDelete?.data_invoirii}</span> va fi eliminată permanent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="cancel-delete-leave" className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]">Anulează</AlertDialogCancel>
            <AlertDialogAction data-testid="confirm-delete-leave" onClick={() => performDelete(confirmDelete.id)} className="bg-red-600 hover:bg-red-500 text-white">
              <Trash2 className="w-4 h-4 mr-2" />Da, șterge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmBulk} onOpenChange={(o) => !o && setConfirmBulk(null)}>
        <AlertDialogContent data-testid="confirm-bulk-dialog" className="bg-[#050505] border-[#262626]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl tracking-tight">Șterge {checked.size} cereri?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Această acțiune nu poate fi anulată. Vei șterge permanent <span className="text-white font-medium">{checked.size}</span> cereri de învoire selectate.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]">Anulează</AlertDialogCancel>
            <AlertDialogAction onClick={() => runBulk("delete")} className="bg-red-600 hover:bg-red-500 text-white">
              <Trash2 className="w-4 h-4 mr-2" />Da, șterge {checked.size}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const Field = ({ label, value }) => (
  <div>
    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">{label}</div>
    <div className="text-sm">{value}</div>
  </div>
);

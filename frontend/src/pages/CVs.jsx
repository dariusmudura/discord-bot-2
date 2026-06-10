import { useEffect, useState, useMemo, useCallback } from "react";
import { cvApi } from "../lib/api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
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
import { Checkbox } from "../components/ui/checkbox";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { StatusBadge } from "../components/StatusBadge";
import { StatusFilterChips } from "../components/StatusFilterChips";
import { TableFilters, applyFilters } from "../components/TableFilters";
import { BulkActionBar } from "../components/BulkActionBar";
import { ViewControls, sortItems, isUrgent } from "../components/ViewControls";
import {
  Check, X, Eye, FileText, ExternalLink, Trash2,
  Phone, Calendar, Home, AlertOctagon, Pencil, Save,
} from "lucide-react";
import { toast } from "sonner";
import {
  groupByDate, initialsFromName, colorFromString, relativeTime, fullDateTime,
} from "../lib/grouping";

const Avatar = ({ name, compact }) => {
  const color = colorFromString(name);
  const initials = initialsFromName(name);
  const sz = compact ? "w-8 h-8 text-xs" : "w-10 h-10 text-sm";
  return (
    <div
      className={`${sz} rounded-full border ${color.border} ${color.bg} ${color.text} flex items-center justify-center font-semibold shrink-0`}
    >
      {initials}
    </div>
  );
};

const SORT_OPTIONS = [
  { value: "submitted_at", label: "Dată depunere" },
  { value: "nume", label: "Nume" },
  { value: "telefon", label: "Telefon" },
  { value: "luni_in_oras", label: "Luni în oraș" },
  { value: "discord_username", label: "Discord" },
];

const SORT_ACCESSORS = {
  submitted_at: (x) => x.submitted_at || "",
  nume: (x) => (x.nume || "").toLowerCase(),
  telefon: (x) => x.telefon || "",
  luni_in_oras: (x) => x.luni_in_oras || "",
  discord_username: (x) => (x.discord_username || "").toLowerCase(),
};

const COMPACT_KEY = "discord_bot_cvs_compact";
const SORT_KEY = "discord_bot_cvs_sort";

export default function CVs() {
  const [status, setStatus] = useState("pending");
  const [cvsAll, setCvsAll] = useState({ pending: [], approved: [], rejected: [], all: [] });
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [acting, setActing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmBulk, setConfirmBulk] = useState(null);

  // Edit CV state
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({ nume: "", telefon: "", luni_in_oras: "", poza_buletin: "" });
  const [editSaving, setEditSaving] = useState(false);

  const startEdit = (cv) => {
    setEditForm({
      nume: cv.nume || "",
      telefon: cv.telefon || "",
      luni_in_oras: cv.luni_in_oras || "",
      poza_buletin: cv.poza_buletin || "",
    });
    setEditMode(true);
  };

  const cancelEdit = () => {
    setEditMode(false);
  };

  const saveEdit = async () => {
    if (!selected) return;
    if (!editForm.nume.trim() || !editForm.telefon.trim() || !editForm.luni_in_oras.trim() || !editForm.poza_buletin.trim()) {
      toast.error("Toate câmpurile sunt obligatorii.");
      return;
    }
    setEditSaving(true);
    try {
      const updated = await cvApi.update(selected.id, {
        nume: editForm.nume.trim(),
        telefon: editForm.telefon.trim(),
        luni_in_oras: editForm.luni_in_oras.trim(),
        poza_buletin: editForm.poza_buletin.trim(),
      });
      setSelected(updated);
      setEditMode(false);
      toast.success("CV-ul a fost actualizat.");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la editare.");
    } finally {
      setEditSaving(false);
    }
  };
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [checked, setChecked] = useState(() => new Set());

  // Persisted UI prefs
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
      const all = await cvApi.list();
      setCvsAll({
        all,
        pending: all.filter((c) => c.status === "pending"),
        approved: all.filter((c) => c.status === "approved"),
        rejected: all.filter((c) => c.status === "rejected"),
      });
    } catch {
      toast.error("Nu am putut încărca CV-urile");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  // Reset selection when status tab changes
  useEffect(() => { setChecked(new Set()); }, [status]);

  const currentList = cvsAll[status] || [];
  const filtered = useMemo(
    () => applyFilters(currentList, {
      search, dateFrom, dateTo,
      searchFields: ["discord_username", "nume", "telefon", "luni_in_oras"],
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
    pending: cvsAll.pending.length,
    approved: cvsAll.approved.length,
    rejected: cvsAll.rejected.length,
    all: cvsAll.all.length,
  };

  const allVisibleIds = sorted.map((x) => x.id);
  const allSelected = allVisibleIds.length > 0 && allVisibleIds.every((id) => checked.has(id));
  const toggleAll = () => {
    if (allSelected) setChecked(new Set());
    else setChecked(new Set(allVisibleIds));
  };
  const toggleOne = (id) => {
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const approve = async (id, evt) => {
    evt?.stopPropagation();
    setActing(true);
    try {
      await cvApi.approve(id);
      toast.success("CV aprobat. Botul schimbă rolul și trimite DM.");
      setSelected(null);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare");
    } finally { setActing(false); }
  };
  const reject = async (id, evt) => {
    evt?.stopPropagation();
    setActing(true);
    try {
      await cvApi.reject(id);
      toast.success("CV respins. Userul va fi notificat prin DM.");
      setSelected(null);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare");
    } finally { setActing(false); }
  };
  const performDelete = async (id) => {
    setActing(true);
    try {
      await cvApi.delete(id);
      toast.success("CV-ul a fost șters definitiv.");
      setConfirmDelete(null);
      setSelected(null);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la ștergere");
    } finally { setActing(false); }
  };

  const runBulk = async (action) => {
    const ids = Array.from(checked);
    if (ids.length === 0) return;
    setActing(true);
    try {
      const res = await cvApi.batch(action, ids);
      const okCount = res.succeeded?.length || 0;
      const failCount = res.failed?.length || 0;
      const label = { approve: "aprobate", reject: "respinse", delete: "șterse" }[action];
      if (okCount > 0) toast.success(`${okCount} CV-uri ${label}.`);
      if (failCount > 0) toast.error(`${failCount} eșuate (deja procesate?)`);
      setChecked(new Set());
      setConfirmBulk(null);
      load();
    } catch (e) {
      toast.error("Eroare la operațiunea în lot");
    } finally { setActing(false); }
  };

  const rowPadding = compact ? "p-2.5" : "p-4";
  const rowGap = compact ? "gap-2" : "gap-4";

  return (
    <div data-testid="cvs-page" className="p-8 fade-up pb-32">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Cereri membri
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Depuneri CV</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Aprobă rapid cererile. Selectează mai multe pentru acțiuni în lot.
        </p>
      </div>

      <StatusFilterChips value={status} onChange={setStatus} counts={counts} />

      <TableFilters
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Caută după nume, Discord, telefon..."
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        totalCount={currentList.length}
        filteredCount={filtered.length}
      />

      <ViewControls
        sortBy={sortBy}
        sortDir={sortDir}
        onSortChange={(by, dir) => setSort({ sortBy: by, sortDir: dir })}
        sortOptions={SORT_OPTIONS}
        compact={compact}
        onCompactToggle={() => setCompact((c) => !c)}
        allSelected={allSelected}
        onSelectAll={toggleAll}
        showSelectAll={sorted.length > 0}
      />

      {loading ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-12 text-center text-neutral-500 mono text-sm">
          Se încarcă...
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-16 text-center">
          <FileText className="w-10 h-10 text-neutral-700 mx-auto mb-3" strokeWidth={1.5} />
          <p className="text-neutral-500 text-sm">
            {currentList.length === 0
              ? `Nicio depunere CV ${status === "all" ? "" : "în această categorie"}.`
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
                {group.items.map((cv) => {
                  const urgent = isUrgent(cv);
                  const isChecked = checked.has(cv.id);
                  return (
                    <div
                      key={cv.id}
                      data-testid={`cv-row-${cv.id}`}
                      onClick={() => setSelected(cv)}
                      className={`cursor-pointer border bg-[#0A0A0A] hover:bg-[#0F0F0F] rounded-lg ${rowPadding} transition-all duration-200 flex items-center ${rowGap} ${
                        isChecked
                          ? "border-emerald-500/50 bg-emerald-500/[0.03]"
                          : urgent
                            ? "border-red-500/40 hover:border-red-500/60 shadow-[0_0_24px_-12px_rgba(239,68,68,0.5)]"
                            : "border-[#262626] hover:border-[#3A3A3A]"
                      }`}
                    >
                      <div onClick={(e) => { e.stopPropagation(); toggleOne(cv.id); }} className="shrink-0">
                        <Checkbox
                          data-testid={`checkbox-cv-${cv.id}`}
                          checked={isChecked}
                          onCheckedChange={() => toggleOne(cv.id)}
                          className="border-[#404040] data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
                        />
                      </div>
                      <Avatar name={cv.nume} compact={compact} />
                      <div className="flex-1 min-w-0">
                        <div className={`flex items-center gap-2.5 ${compact ? "" : "mb-1"} flex-wrap`}>
                          <span className={`font-semibold text-white truncate ${compact ? "text-xs" : "text-sm"}`}>
                            {cv.nume}
                          </span>
                          <StatusBadge status={cv.status} />
                          {urgent && (
                            <span
                              data-testid={`urgent-badge-${cv.id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider bg-red-500/15 text-red-300 border border-red-500/40 animate-pulse"
                            >
                              <AlertOctagon className="w-2.5 h-2.5" strokeWidth={2.5} />
                              Urgent
                            </span>
                          )}
                        </div>
                        <div className={`flex items-center gap-3 ${compact ? "text-[10px]" : "text-[11px]"} text-neutral-500 mono flex-wrap`}>
                          <span className="truncate">@{cv.discord_username}</span>
                          <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {cv.telefon}</span>
                          {!compact && (
                            <span className="flex items-center gap-1"><Home className="w-3 h-3" /> {cv.luni_in_oras}</span>
                          )}
                          <span className="flex items-center gap-1 text-neutral-600">
                            <Calendar className="w-3 h-3" /> {relativeTime(cv.submitted_at)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {cv.status === "pending" && (
                          <>
                            <Button
                              data-testid={`quick-approve-${cv.id}`}
                              onClick={(e) => approve(cv.id, e)}
                              disabled={acting}
                              size="sm"
                              className={`bg-emerald-600 hover:bg-emerald-500 text-white ${compact ? "h-7 px-2.5 text-xs" : "h-8 px-3"}`}
                            >
                              <Check className="w-3.5 h-3.5 mr-1" strokeWidth={2.25} />
                              {compact ? "" : "Aprobă"}
                            </Button>
                            <Button
                              data-testid={`quick-reject-${cv.id}`}
                              onClick={(e) => reject(cv.id, e)}
                              disabled={acting}
                              size="sm"
                              variant="outline"
                              className={`bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10 hover:border-red-500/50 ${compact ? "h-7 px-2.5 text-xs" : "h-8 px-3"}`}
                            >
                              <X className="w-3.5 h-3.5 mr-1" strokeWidth={2.25} />
                              {compact ? "" : "Respinge"}
                            </Button>
                          </>
                        )}
                        <div
                          data-testid={`view-cv-${cv.id}`}
                          className={`flex items-center gap-1.5 text-[11px] text-neutral-500 ${compact ? "px-2 py-1" : "px-2.5 py-1.5"} rounded-md border border-[#262626]`}
                        >
                          <Eye className="w-3.5 h-3.5" strokeWidth={2} />
                          {!compact && "Detalii"}
                        </div>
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

      <Dialog open={!!selected} onOpenChange={(o) => { if (!o) { setSelected(null); setEditMode(false); } }}>
        <DialogContent data-testid="cv-detail-modal" className="bg-[#050505] border-[#262626] max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-xl tracking-tight">Detalii Depunere CV</DialogTitle>
            <DialogDescription className="text-neutral-500">
              Depus de @{selected?.discord_username}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 mt-2">
              {!editMode ? (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Nume" value={selected.nume} />
                    <Field label="Telefon" value={selected.telefon} mono />
                    <Field label="Luni în oraș" value={selected.luni_in_oras} />
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">Status</div>
                      <StatusBadge status={selected.status} />
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-2">Poză buletin</div>
                    <a href={selected.poza_buletin} target="_blank" rel="noreferrer"
                      className="block border border-[#262626] rounded-md overflow-hidden hover:border-[#404040] transition-all group">
                      <img src={selected.poza_buletin} alt="Buletin"
                        className="w-full max-h-64 object-contain bg-[#0A0A0A]"
                        onError={(e) => { e.currentTarget.style.display = "none"; }} />
                      <div className="flex items-center justify-between px-3 py-2 bg-[#0A0A0A] border-t border-[#262626] text-xs">
                        <span className="text-neutral-500 mono truncate">{selected.poza_buletin}</span>
                        <ExternalLink className="w-3 h-3 text-neutral-500 group-hover:text-white" />
                      </div>
                    </a>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <EditField
                    label="Nume"
                    value={editForm.nume}
                    onChange={(v) => setEditForm((f) => ({ ...f, nume: v }))}
                    testid="edit-cv-nume"
                    maxLength={120}
                  />
                  <EditField
                    label="Telefon"
                    value={editForm.telefon}
                    onChange={(v) => setEditForm((f) => ({ ...f, telefon: v }))}
                    testid="edit-cv-telefon"
                    maxLength={40}
                    mono
                  />
                  <EditField
                    label="Luni în oraș"
                    value={editForm.luni_in_oras}
                    onChange={(v) => setEditForm((f) => ({ ...f, luni_in_oras: v }))}
                    testid="edit-cv-luni"
                    maxLength={120}
                  />
                  <EditField
                    label="URL Poză buletin"
                    value={editForm.poza_buletin}
                    onChange={(v) => setEditForm((f) => ({ ...f, poza_buletin: v }))}
                    testid="edit-cv-poza"
                    maxLength={1000}
                    mono
                  />
                  {editForm.poza_buletin && (
                    <div className="border border-[#262626] rounded-md overflow-hidden">
                      <img src={editForm.poza_buletin} alt="Previzualizare buletin"
                        className="w-full max-h-48 object-contain bg-[#0A0A0A]"
                        onError={(e) => { e.currentTarget.style.display = "none"; }} />
                    </div>
                  )}
                </div>
              )}
              <div className="text-xs text-neutral-500 mono pt-2 border-t border-[#262626]">
                Depus la {fullDateTime(selected.submitted_at)}
              </div>
              {selected.processed_by && (
                <div className="text-xs text-neutral-500 mono">
                  Procesat de {selected.processed_by} la {fullDateTime(selected.processed_at)}
                </div>
              )}
              {selected.edited_at && (
                <div className="text-xs text-amber-400 mono">
                  Editat de {selected.edited_by} la {fullDateTime(selected.edited_at)}
                </div>
              )}
              {!editMode && (
                <>
                  <div className="pt-3 border-t border-[#262626]">
                    <Button data-testid="edit-cv-button" onClick={() => startEdit(selected)} disabled={acting} variant="outline"
                      className="w-full bg-transparent border-amber-500/30 text-amber-300 hover:bg-amber-500/10 hover:border-amber-500/50">
                      <Pencil className="w-4 h-4 mr-2" />Editează CV
                    </Button>
                  </div>
                  {selected.status === "pending" && (
                    <div className="flex gap-3">
                      <Button data-testid="approve-cv-button" onClick={() => approve(selected.id)} disabled={acting}
                        className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white">
                        <Check className="w-4 h-4 mr-2" />Aprobă
                      </Button>
                      <Button data-testid="reject-cv-button" onClick={() => reject(selected.id)} disabled={acting} variant="outline"
                        className="flex-1 bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10 hover:border-red-500/50">
                        <X className="w-4 h-4 mr-2" />Respinge
                      </Button>
                    </div>
                  )}
                  <div>
                    <Button data-testid="delete-cv-button" onClick={() => setConfirmDelete(selected)} disabled={acting} variant="outline"
                      className="w-full bg-transparent border-red-500/30 text-red-400 hover:bg-red-500/10 hover:border-red-500/50">
                      <Trash2 className="w-4 h-4 mr-2" />Șterge definitiv
                    </Button>
                  </div>
                </>
              )}
              {editMode && (
                <div className="flex gap-3 pt-3 border-t border-[#262626]">
                  <Button data-testid="cancel-edit-cv" onClick={cancelEdit} disabled={editSaving} variant="outline"
                    className="flex-1 bg-transparent border-[#262626] hover:bg-[#1A1A1A]">
                    Anulează
                  </Button>
                  <Button data-testid="save-edit-cv" onClick={saveEdit} disabled={editSaving}
                    className="flex-1 bg-amber-600 hover:bg-amber-500 text-white">
                    <Save className="w-4 h-4 mr-2" />
                    {editSaving ? "Se salvează..." : "Salvează"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent data-testid="confirm-delete-cv-dialog" className="bg-[#050505] border-[#262626]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl tracking-tight">Ștergi CV-ul definitiv?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Această acțiune nu poate fi anulată. CV-ul depus de{" "}
              <span className="text-white font-medium">{confirmDelete?.nume}</span> va fi eliminat permanent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="cancel-delete-cv" className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]">Anulează</AlertDialogCancel>
            <AlertDialogAction data-testid="confirm-delete-cv" onClick={() => performDelete(confirmDelete.id)} className="bg-red-600 hover:bg-red-500 text-white">
              <Trash2 className="w-4 h-4 mr-2" />Da, șterge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmBulk} onOpenChange={(o) => !o && setConfirmBulk(null)}>
        <AlertDialogContent data-testid="confirm-bulk-dialog" className="bg-[#050505] border-[#262626]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl tracking-tight">Șterge {checked.size} CV-uri?</AlertDialogTitle>
            <AlertDialogDescription className="text-neutral-400">
              Această acțiune nu poate fi anulată. Vei șterge permanent <span className="text-white font-medium">{checked.size}</span> CV-uri selectate.
              <br /><br />
              <span className="text-amber-400 text-xs mono">⚠️ Notă: rolurile utilizatorilor NU se modifică.</span>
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

const Field = ({ label, value, mono }) => (
  <div>
    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">{label}</div>
    <div className={`text-sm ${mono ? "mono" : ""}`}>{value}</div>
  </div>
);

const EditField = ({ label, value, onChange, testid, maxLength, mono }) => (
  <div>
    <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1 block">{label}</label>
    <Input
      data-testid={testid}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      maxLength={maxLength}
      className={`bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30 ${mono ? "font-mono text-xs" : ""}`}
    />
  </div>
);

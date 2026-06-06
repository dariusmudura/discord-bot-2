import { useEffect, useState, useMemo } from "react";
import { finesApi } from "../lib/api";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "../components/ui/tabs";
import { Button } from "../components/ui/button";
import {
  AlertTriangle,
  Eye,
  MailCheck,
  MailX,
  Terminal,
  Check,
  Undo2,
  Copy,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";

const formatDate = (iso) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("ro-RO", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
};

const formatAmount = (n) => {
  if (typeof n !== "number") return "—";
  return new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 2 }).format(n);
};

const PaidBadge = ({ paid }) => (
  <span
    data-testid={`paid-badge-${paid ? "yes" : "no"}`}
    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border ${
      paid
        ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
        : "text-red-400 bg-red-500/10 border-red-500/20"
    }`}
  >
    {paid ? "Plătită" : "Neplătită"}
  </span>
);

export default function Fines() {
  const [tab, setTab] = useState("unpaid");
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [acting, setActing] = useState(false);

  const filter = useMemo(() => {
    if (tab === "unpaid") return false;
    if (tab === "paid") return true;
    return undefined;
  }, [tab]);

  const load = async () => {
    setLoading(true);
    try {
      const [list, sum] = await Promise.all([finesApi.list(filter), finesApi.summary()]);
      setItems(list);
      setSummary(sum);
    } catch {
      toast.error("Nu am putut încărca amenzile");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const markPaid = async (id) => {
    setActing(true);
    try {
      await finesApi.markPaid(id);
      toast.success("Amenda marcată ca plătită");
      setSelected(null);
      load();
    } catch {
      toast.error("Eroare la marcare");
    } finally {
      setActing(false);
    }
  };

  const markUnpaid = async (id) => {
    setActing(true);
    try {
      await finesApi.markUnpaid(id);
      toast.success("Amenda marcată ca neplătită");
      setSelected(null);
      load();
    } catch {
      toast.error("Eroare la marcare");
    } finally {
      setActing(false);
    }
  };

  const copyId = (id) => {
    navigator.clipboard.writeText(id);
    toast.success(`ID copiat: ${id.slice(0, 8)}...`);
  };

  const topDebtors = summary.filter((s) => s.unpaid_count > 0).slice(0, 5);

  return (
    <div data-testid="fines-page" className="p-8 fade-up">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Sancțiuni
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Amenzi</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Gestionează amenzile acordate prin botul Discord.
        </p>
      </div>

      <div className="mb-6 p-4 rounded-lg border border-amber-500/20 bg-amber-500/5 flex items-start gap-3">
        <Terminal className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" strokeWidth={1.75} />
        <div className="text-sm text-amber-100/90 leading-relaxed space-y-1">
          <div>
            <span className="font-medium">Acordare amendă:</span>{" "}
            <code className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 mono text-xs">
              /amenda @user
            </code>{" "}
            în Discord.
          </div>
          <div>
            <span className="font-medium">Anulare amendă greșită:</span>{" "}
            <code className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 mono text-xs">
              /sterge-amenda &lt;ID&gt;
            </code>{" "}
            în Discord (copiază ID-ul din tabelul de mai jos cu pictograma{" "}
            <Copy className="w-3 h-3 inline-block" />).
          </div>
        </div>
      </div>

      {/* Top debtors summary */}
      {topDebtors.length > 0 && (
        <div className="mb-8 border border-[#262626] bg-[#0A0A0A] rounded-lg p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <TrendingUp className="w-4 h-4 text-red-400" strokeWidth={1.75} />
            <h2 className="text-base font-semibold">Top utilizatori cu amenzi neplătite</h2>
          </div>
          <div className="space-y-2">
            {topDebtors.map((d, i) => (
              <div
                key={d.target_user_id}
                data-testid={`debtor-row-${i}`}
                className="flex items-center justify-between py-2 border-b border-[#262626] last:border-b-0"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xs text-neutral-500 mono w-5">#{i + 1}</span>
                  <span className="text-sm font-medium">{d.target_username}</span>
                  <span className="text-[10px] text-neutral-500 mono">
                    {d.unpaid_count} {d.unpaid_count === 1 ? "amendă" : "amenzi"}
                  </span>
                </div>
                <div className="text-sm mono font-semibold text-red-400">
                  {formatAmount(d.total_owed)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab} className="mb-6">
        <TabsList data-testid="fine-tabs" className="bg-[#0A0A0A] border border-[#262626]">
          <TabsTrigger value="unpaid" data-testid="tab-unpaid">Neplătite</TabsTrigger>
          <TabsTrigger value="paid" data-testid="tab-paid">Plătite</TabsTrigger>
          <TabsTrigger value="all" data-testid="tab-all">Toate</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-neutral-500 mono text-sm">Se încarcă...</div>
        ) : items.length === 0 ? (
          <div className="p-16 text-center">
            <AlertTriangle className="w-10 h-10 text-neutral-700 mx-auto mb-3" strokeWidth={1.5} />
            <p className="text-neutral-500 text-sm">Nicio amendă în această categorie.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-[#262626] hover:bg-transparent">
                <TableHead>Sancționat</TableHead>
                <TableHead>Rank</TableHead>
                <TableHead>Suma</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>DM</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>ID</TableHead>
                <TableHead className="text-right">Acțiuni</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((f) => (
                <TableRow
                  key={f.id}
                  data-testid={`fine-row-${f.id}`}
                  className="border-[#262626] hover:bg-white/[0.025]"
                >
                  <TableCell className="font-medium">{f.nume_sanctionat}</TableCell>
                  <TableCell className="text-neutral-400">{f.rank}</TableCell>
                  <TableCell className="mono text-sm">{f.suma}</TableCell>
                  <TableCell><PaidBadge paid={f.paid} /></TableCell>
                  <TableCell>
                    {f.dm_sent ? (
                      <MailCheck className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
                    ) : (
                      <MailX className="w-4 h-4 text-red-400" strokeWidth={1.75} />
                    )}
                  </TableCell>
                  <TableCell className="text-neutral-400 text-xs">{formatDate(f.data)}</TableCell>
                  <TableCell>
                    <button
                      data-testid={`copy-id-${f.id}`}
                      onClick={() => copyId(f.id)}
                      className="inline-flex items-center gap-1 text-[10px] mono text-neutral-500 hover:text-white transition-colors"
                      title="Click pentru a copia ID-ul"
                    >
                      {f.id.slice(0, 8)}…
                      <Copy className="w-3 h-3" />
                    </button>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      {!f.paid ? (
                        <Button
                          data-testid={`mark-paid-${f.id}`}
                          onClick={() => markPaid(f.id)}
                          disabled={acting}
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-500 text-white h-7 px-2.5"
                        >
                          <Check className="w-3.5 h-3.5 mr-1" strokeWidth={2.25} />
                          Plătită
                        </Button>
                      ) : (
                        <Button
                          data-testid={`mark-unpaid-${f.id}`}
                          onClick={() => markUnpaid(f.id)}
                          disabled={acting}
                          size="sm"
                          variant="outline"
                          className="bg-transparent border-[#262626] hover:bg-[#1A1A1A] h-7 px-2.5"
                        >
                          <Undo2 className="w-3.5 h-3.5 mr-1" strokeWidth={2} />
                          Anulează plata
                        </Button>
                      )}
                      <Button
                        data-testid={`view-fine-${f.id}`}
                        onClick={() => setSelected(f)}
                        size="sm"
                        variant="outline"
                        className="bg-transparent border-[#262626] hover:bg-[#1A1A1A] hover:border-[#404040] h-7 px-2.5"
                      >
                        <Eye className="w-3.5 h-3.5" strokeWidth={2} />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent
          data-testid="fine-detail-modal"
          className="bg-[#050505] border-[#262626] max-w-lg"
        >
          <DialogHeader>
            <DialogTitle className="text-xl tracking-tight flex items-center gap-3">
              Detalii Amendă
              {selected && <PaidBadge paid={selected.paid} />}
            </DialogTitle>
            <DialogDescription className="text-neutral-500">
              Sancționat: {selected?.nume_sanctionat}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-4 mt-2">
              <div className="grid grid-cols-2 gap-4">
                <Detail label="Nume sancționat" value={selected.nume_sanctionat} />
                <Detail label="Rank" value={selected.rank} />
                <Detail label="Suma" value={selected.suma} mono />
                <Detail label="Data" value={formatDate(selected.data)} />
                <Detail label="Acordată de" value={selected.acordata_de} mono />
                <Detail
                  label="DM trimis"
                  value={selected.dm_sent ? "Da" : "Nu (DM-uri închise)"}
                />
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">
                  Motiv
                </div>
                <div className="text-sm bg-[#0A0A0A] border border-[#262626] rounded-md p-3 whitespace-pre-wrap">
                  {selected.motiv}
                </div>
              </div>

              {selected.paid && (
                <div className="text-xs text-neutral-500 mono pt-2 border-t border-[#262626]">
                  Plătită · marcată de {selected.paid_by} la {formatDate(selected.paid_at)}
                </div>
              )}

              <div className="flex items-center gap-3 pt-3 border-t border-[#262626]">
                {!selected.paid ? (
                  <Button
                    data-testid="modal-mark-paid"
                    onClick={() => markPaid(selected.id)}
                    disabled={acting}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <Check className="w-4 h-4 mr-2" />
                    Marchează plătită
                  </Button>
                ) : (
                  <Button
                    data-testid="modal-mark-unpaid"
                    onClick={() => markUnpaid(selected.id)}
                    disabled={acting}
                    variant="outline"
                    className="flex-1 bg-transparent border-[#262626] hover:bg-[#1A1A1A]"
                  >
                    <Undo2 className="w-4 h-4 mr-2" />
                    Anulează plata
                  </Button>
                )}
                <Button
                  data-testid="modal-copy-id"
                  onClick={() => copyId(selected.id)}
                  variant="outline"
                  className="bg-transparent border-[#262626] hover:bg-[#1A1A1A]"
                >
                  <Copy className="w-4 h-4 mr-2" />
                  Copiază ID
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const Detail = ({ label, value, mono }) => (
  <div>
    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1">
      {label}
    </div>
    <div className={`text-sm ${mono ? "mono" : ""}`}>{value}</div>
  </div>
);

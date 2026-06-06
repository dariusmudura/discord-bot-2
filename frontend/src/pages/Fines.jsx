import { useEffect, useState, useMemo } from "react";
import { finesApi, membersApi, discordApi } from "../lib/api";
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
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import {
  AlertTriangle,
  Eye,
  MailCheck,
  MailX,
  Check,
  Undo2,
  Copy,
  TrendingUp,
  Plus,
  Search,
  Hash,
  Send,
  X as XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { initialsFromName, colorFromString } from "../lib/grouping";
import { buildNicknameMap, memberDisplay, memberRealNameIfNickname } from "../lib/memberDisplay";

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
  // Create-fine modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [members, setMembers] = useState([]);
  const [channels, setChannels] = useState([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [pickedMember, setPickedMember] = useState(null);
  const [motiv, setMotiv] = useState("");
  const [suma, setSuma] = useState("");
  const [rank, setRank] = useState("");
  const [termen, setTermen] = useState("");
  const [channelId, setChannelId] = useState("");
  const [creating, setCreating] = useState(false);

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
    // Load members once for nickname mapping (also reused by create-fine dialog)
    membersApi.list().then((d) => setMembers(d || [])).catch(() => {});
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

  const openCreate = async () => {
    setPickedMember(null);
    setMotiv("");
    setSuma("");
    setRank("");
    setTermen("");
    setChannelId("");
    setMemberSearch("");
    setCreateOpen(true);
    if (members.length === 0 || channels.length === 0) {
      try {
        const results = await Promise.allSettled([membersApi.list(), discordApi.channels()]);
        if (results[0].status === "fulfilled") setMembers(results[0].value || []);
        if (results[1].status === "fulfilled") setChannels(results[1].value || []);
      } catch {
        toast.error("Nu am putut încărca membri/canale");
      }
    }
  };

  const filteredMembers = useMemo(() => {
    if (!memberSearch.trim()) return members;
    const q = memberSearch.toLowerCase();
    return members.filter(
      (m) =>
        (m.nume || "").toLowerCase().includes(q) ||
        (m.nickname || "").toLowerCase().includes(q) ||
        (m.discord_username || "").toLowerCase().includes(q),
    );
  }, [members, memberSearch]);

  const nicknameMap = useMemo(() => buildNicknameMap(members), [members]);

  const submitCreate = async () => {
    if (!pickedMember) {
      toast.error("Alege un membru.");
      return;
    }
    if (!motiv.trim()) {
      toast.error("Motivul este obligatoriu.");
      return;
    }
    if (!suma.trim()) {
      toast.error("Suma este obligatorie.");
      return;
    }
    setCreating(true);
    try {
      await finesApi.create({
        target_user_id: pickedMember.discord_user_id,
        motiv: motiv.trim(),
        suma: suma.trim(),
        rank: rank.trim() || null,
        termen: termen.trim() || null,
        channel_id: channelId || null,
      });
      toast.success(`Amendă acordată lui ${pickedMember.nume}.`);
      setCreateOpen(false);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare la acordare amendă");
    } finally {
      setCreating(false);
    }
  };

  const topDebtors = summary.filter((s) => s.unpaid_count > 0).slice(0, 5);

  return (
    <div data-testid="fines-page" className="p-8 fade-up">
      <div className="mb-8">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Sancțiuni
        </div>
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-4xl font-bold tracking-tight">Amenzi</h1>
            <p className="text-sm text-neutral-500 mt-2">
              Acordă, gestionează și urmărește amenzile membrilor.
            </p>
          </div>
          <Button
            data-testid="open-create-fine"
            onClick={openCreate}
            className="bg-amber-600 hover:bg-amber-500 text-white"
          >
            <Plus className="w-4 h-4 mr-2" strokeWidth={2} />
            Acordă amendă
          </Button>
        </div>
      </div>

      <div className="mb-6 p-3 rounded-lg border border-[#262626] bg-[#0A0A0A] flex items-start gap-3 text-xs text-neutral-400">
        <Copy className="w-3.5 h-3.5 text-neutral-500 mt-0.5 shrink-0" strokeWidth={1.75} />
        <div>
          <span className="text-neutral-300">Anulare amendă greșită:</span>{" "}
          folosește{" "}
          <code className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 mono">
            /sterge-amenda &lt;ID&gt;
          </code>{" "}
          pe Discord. Copiază ID-ul din rândul respectiv.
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
                  <span className="text-sm font-medium">{memberDisplay({ discord_user_id: d.target_user_id, nume: d.target_username }, nicknameMap)}</span>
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
                  <TableCell className="font-medium">{memberDisplay({ discord_user_id: f.target_user_id, nume: f.nume_sanctionat }, nicknameMap)}</TableCell>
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
              Sancționat: {memberDisplay({ discord_user_id: selected?.target_user_id, nume: selected?.nume_sanctionat }, nicknameMap)}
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

      {/* Create fine dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          data-testid="create-fine-dialog"
          className="bg-[#050505] border-[#262626] max-w-2xl max-h-[90vh] overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle className="text-xl tracking-tight flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" strokeWidth={1.75} />
              Acordă amendă
            </DialogTitle>
            <DialogDescription className="text-neutral-500">
              Selectează membrul, completează detaliile, alege canalul și trimite.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            {/* Member picker */}
            {!pickedMember ? (
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Membru sancționat *
                </label>
                <div className="relative mb-2">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
                  <Input
                    data-testid="create-fine-member-search"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Caută membru după nume..."
                    className="pl-9 h-9 bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto space-y-1 border border-[#262626] rounded-md bg-[#0A0A0A] p-2">
                  {filteredMembers.length === 0 ? (
                    <div className="text-center py-6 text-sm text-neutral-500">
                      {members.length === 0 ? "Niciun membru aprobat." : "Niciun rezultat."}
                    </div>
                  ) : (
                    filteredMembers.map((m) => {
                      const dispName = m.nickname || m.nume || "?";
                      const c = colorFromString(dispName);
                      return (
                        <button
                          key={m.id}
                          onClick={() => setPickedMember(m)}
                          data-testid={`create-fine-pick-${m.discord_user_id}`}
                          className="w-full flex items-center gap-3 px-2 py-1.5 rounded-md text-left hover:bg-amber-500/5 transition-colors"
                        >
                          <div
                            className={`w-7 h-7 rounded-full border ${c.border} ${c.bg} ${c.text} flex items-center justify-center text-[10px] font-semibold shrink-0`}
                          >
                            {initialsFromName(dispName)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">{dispName}</div>
                            <div className="text-[10px] text-neutral-500 truncate mono">
                              {m.nickname && m.nume ? `${m.nume} • ` : ""}@{m.discord_username}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 p-3 rounded-md border border-amber-500/40 bg-amber-500/5">
                <div
                  className={`w-9 h-9 rounded-full border ${colorFromString(pickedMember.nickname || pickedMember.nume).border} ${colorFromString(pickedMember.nickname || pickedMember.nume).bg} ${colorFromString(pickedMember.nickname || pickedMember.nume).text} flex items-center justify-center text-xs font-semibold shrink-0`}
                >
                  {initialsFromName(pickedMember.nickname || pickedMember.nume)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate">{pickedMember.nickname || pickedMember.nume}</div>
                  <div className="text-[10px] text-neutral-500 truncate mono">
                    {pickedMember.nickname ? `${pickedMember.nume} • ` : ""}@{pickedMember.discord_username}
                  </div>
                </div>
                <button
                  onClick={() => setPickedMember(null)}
                  data-testid="create-fine-change-member"
                  className="text-xs text-neutral-400 hover:text-white px-2 py-1 mono uppercase tracking-wider"
                >
                  schimbă
                </button>
              </div>
            )}

            <div>
              <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                Motivul amenzii *
              </label>
              <Textarea
                data-testid="create-fine-motiv"
                value={motiv}
                onChange={(e) => setMotiv(e.target.value)}
                placeholder="Scrie motivul amenzii..."
                rows={3}
                maxLength={500}
                className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Suma *
                </label>
                <Input
                  data-testid="create-fine-suma"
                  value={suma}
                  onChange={(e) => setSuma(e.target.value)}
                  placeholder="Ex: 5000 RON, 500k"
                  maxLength={50}
                  className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Termen (opțional)
                </label>
                <Input
                  data-testid="create-fine-termen"
                  value={termen}
                  onChange={(e) => setTermen(e.target.value)}
                  placeholder="Ex: până duminică, 7 zile"
                  maxLength={120}
                  className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Rank (opțional)
                </label>
                <Input
                  data-testid="create-fine-rank"
                  value={rank}
                  onChange={(e) => setRank(e.target.value)}
                  placeholder="Ex: Civilian / Polițist"
                  maxLength={100}
                  className="bg-[#0A0A0A] border-[#262626] focus-visible:ring-amber-500/30"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-1.5 block">
                  Canal anunț amendă *
                </label>
                <Select value={channelId || "__none"} onValueChange={(v) => setChannelId(v === "__none" ? "" : v)}>
                  <SelectTrigger
                    data-testid="create-fine-channel"
                    className="bg-[#0A0A0A] border-[#262626] focus:ring-amber-500/30"
                  >
                    <SelectValue placeholder="— alege canal —" />
                  </SelectTrigger>
                  <SelectContent className="bg-[#0A0A0A] border-[#262626]">
                    <SelectItem value="__none">— niciun canal —</SelectItem>
                    {channels.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        <span className="inline-flex items-center gap-1">
                          <Hash className="w-3 h-3" /> {c.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#262626]">
              <Button
                variant="outline"
                onClick={() => setCreateOpen(false)}
                className="bg-transparent border-[#262626] hover:bg-white/[0.04]"
              >
                <XIcon className="w-4 h-4 mr-2" /> Anulează
              </Button>
              <Button
                data-testid="create-fine-submit"
                onClick={submitCreate}
                disabled={creating || !pickedMember}
                className="bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50"
              >
                <Send className="w-4 h-4 mr-2" />
                {creating ? "Se trimite..." : "Acordă amenda"}
              </Button>
            </div>
          </div>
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

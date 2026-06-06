import { useEffect, useState } from "react";
import { settingsApi, discordApi } from "../lib/api";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Button } from "../components/ui/button";
import { Save, Send, Loader2, Hash, Shield } from "lucide-react";
import { toast } from "sonner";

const Field = ({ label, hint, children }) => (
  <div className="space-y-2">
    <label className="text-sm font-medium">{label}</label>
    {hint && <p className="text-xs text-neutral-500 leading-relaxed">{hint}</p>}
    {children}
  </div>
);

export default function Settings() {
  const [settings, setSettings] = useState({});
  const [roles, setRoles] = useState([]);
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [postingCv, setPostingCv] = useState(false);
  const [postingLv, setPostingLv] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [s, r, c] = await Promise.all([
          settingsApi.get(),
          discordApi.roles(),
          discordApi.channels(),
        ]);
        setSettings(s || {});
        setRoles(r);
        setChannels(c);
      } catch (e) {
        toast.error("Nu am putut încărca datele de la Discord");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const update = (k, v) => setSettings((p) => ({ ...p, [k]: v }));

  const save = async () => {
    setSaving(true);
    try {
      await settingsApi.update(settings);
      toast.success("Setări salvate cu succes");
    } catch (e) {
      toast.error("Eroare la salvare");
    } finally {
      setSaving(false);
    }
  };

  const postCv = async () => {
    setPostingCv(true);
    try {
      await discordApi.setupCvButton();
      toast.success("Comandă trimisă către bot. Verifică Discord în câteva secunde.");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare");
    } finally {
      setPostingCv(false);
    }
  };

  const postLv = async () => {
    setPostingLv(true);
    try {
      await discordApi.setupLeaveButton();
      toast.success("Comandă trimisă către bot. Verifică Discord în câteva secunde.");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Eroare");
    } finally {
      setPostingLv(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-neutral-500 mono text-sm">Se încarcă setările...</div>
    );
  }

  return (
    <div data-testid="settings-page" className="p-8 max-w-4xl fade-up">
      <div className="mb-10">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Configurare
        </div>
        <h1 className="text-4xl font-bold tracking-tight">Setări Bot</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Configurează rolurile și canalele pe care botul le va folosi.
        </p>
      </div>

      <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-7 mb-6">
        <div className="flex items-center gap-2.5 mb-6">
          <Shield className="w-4 h-4 text-blue-400" strokeWidth={1.75} />
          <h2 className="text-base font-semibold">Roluri</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Field
            label="Rol la intrare"
            hint="Rolul atribuit automat când un membru intră pe server."
          >
            <Select
              value={settings.entry_role_id || ""}
              onValueChange={(v) => update("entry_role_id", v)}
            >
              <SelectTrigger data-testid="entry-role-select" className="bg-[#111111] border-[#262626]">
                <SelectValue placeholder="Selectează un rol" />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.id} value={r.id} disabled={r.managed}>
                    {r.name} {r.managed && "(gestionat)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field
            label="Rol după aprobare CV"
            hint="Rolul atribuit după ce admin aprobă CV-ul (rolul de intrare este eliminat)."
          >
            <Select
              value={settings.member_role_id || ""}
              onValueChange={(v) => update("member_role_id", v)}
            >
              <SelectTrigger data-testid="member-role-select" className="bg-[#111111] border-[#262626]">
                <SelectValue placeholder="Selectează un rol" />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.id} value={r.id} disabled={r.managed}>
                    {r.name} {r.managed && "(gestionat)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>

      <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-7 mb-6">
        <div className="flex items-center gap-2.5 mb-6">
          <Hash className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
          <h2 className="text-base font-semibold">Canale</h2>
        </div>

        <div className="space-y-6">
          <Field
            label="Canal pentru butonul de CV"
            hint="Canalul în care va fi postat butonul 'Depune CV'."
          >
            <Select
              value={settings.cv_channel_id || ""}
              onValueChange={(v) => update("cv_channel_id", v)}
            >
              <SelectTrigger data-testid="cv-channel-select" className="bg-[#111111] border-[#262626]">
                <SelectValue placeholder="Selectează un canal" />
              </SelectTrigger>
              <SelectContent>
                {channels.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    # {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field
            label="Canal pentru butonul de învoire"
            hint="Canalul în care va fi postat butonul 'Cere învoire'."
          >
            <Select
              value={settings.leave_channel_id || ""}
              onValueChange={(v) => update("leave_channel_id", v)}
            >
              <SelectTrigger data-testid="leave-channel-select" className="bg-[#111111] border-[#262626]">
                <SelectValue placeholder="Selectează un canal" />
              </SelectTrigger>
              <SelectContent>
                {channels.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    # {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field
            label="Canal pentru log-uri"
            hint="Canalul în care botul va loga toate cererile noi și acțiunile admin."
          >
            <Select
              value={settings.log_channel_id || ""}
              onValueChange={(v) => update("log_channel_id", v)}
            >
              <SelectTrigger data-testid="log-channel-select" className="bg-[#111111] border-[#262626]">
                <SelectValue placeholder="Selectează un canal" />
              </SelectTrigger>
              <SelectContent>
                {channels.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    # {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-10">
        <Button
          data-testid="save-settings-button"
          onClick={save}
          disabled={saving}
          className="bg-white text-black hover:bg-neutral-200 transition-all duration-200 hover:-translate-y-0.5"
        >
          {saving ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Save className="w-4 h-4 mr-2" strokeWidth={2} />
          )}
          Salvează setările
        </Button>
      </div>

      <div className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-7">
        <h2 className="text-base font-semibold mb-2">Postează butoanele în Discord</h2>
        <p className="text-sm text-neutral-500 mb-6 leading-relaxed">
          După ce ai salvat setările, apasă butoanele de mai jos pentru ca botul să posteze
          embed-urile cu butoane în canalele configurate.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            data-testid="post-cv-button"
            onClick={postCv}
            disabled={postingCv || !settings.cv_channel_id}
            variant="outline"
            className="bg-[#111111] border-[#262626] hover:bg-[#1A1A1A] hover:border-[#404040] transition-all"
          >
            {postingCv ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Send className="w-4 h-4 mr-2" strokeWidth={2} />
            )}
            Postează butonul CV
          </Button>
          <Button
            data-testid="post-leave-button"
            onClick={postLv}
            disabled={postingLv || !settings.leave_channel_id}
            variant="outline"
            className="bg-[#111111] border-[#262626] hover:bg-[#1A1A1A] hover:border-[#404040] transition-all"
          >
            {postingLv ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Send className="w-4 h-4 mr-2" strokeWidth={2} />
            )}
            Postează butonul Învoire
          </Button>
        </div>
      </div>
    </div>
  );
}

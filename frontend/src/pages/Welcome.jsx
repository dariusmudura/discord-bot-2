import { Link } from "react-router-dom";
import { Bot, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

const Feature = ({ icon: Icon, label }) => (
  <div className="flex items-center gap-2 text-sm text-neutral-400">
    <Icon className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
    {label}
  </div>
);

export default function Welcome() {
  const { user, loading } = useAuth();

  return (
    <div className="min-h-screen w-full relative flex items-center justify-center overflow-hidden bg-[#050505] px-6 py-12">
      <div
        className="absolute inset-0 bg-cover bg-center scale-105"
        style={{
          backgroundImage:
            'url("https://images.pexels.com/photos/12627677/pexels-photo-12627677.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=900&w=1600")',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-br from-black/85 via-black/75 to-black/95" />
      <div className="absolute inset-0 bg-grid opacity-25" />

      <div className="relative z-10 w-full max-w-5xl mx-auto">
        <div className="glass-panel rounded-[2rem] p-10 sm:p-14 grid gap-10 lg:grid-cols-[1.2fr_0.8fr] items-center">
          <div>
            <div className="inline-flex items-center gap-3 mb-6 px-4 py-2 rounded-full bg-white/10 text-xs uppercase tracking-[0.3em] text-neutral-300">
              <Bot className="w-4 h-4 text-emerald-400" strokeWidth={2} />
              Panoul tău Discord
            </div>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.05] text-white mb-5">
              Bine ai venit la gestionarea serverului.
            </h1>
            <p className="text-base sm:text-lg text-neutral-300 max-w-2xl leading-8 mb-8">
              Accesează un dashboard clar și rapid pentru a administra membri, CV-uri, învoiri și amenzi.
              Conectează-te cu Discord și pornește controlul complet al serverului.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch gap-4 sm:items-center">
              <Link
                to={user && !loading ? "/dashboard" : "/login"}
                className="inline-flex items-center justify-center rounded-xl bg-white text-black px-6 py-3 text-sm font-semibold transition hover:bg-neutral-200"
              >
                {loading ? "Verificare..." : user ? "Mergi la dashboard" : "Autentificare Discord"}
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center justify-center rounded-xl border border-white/15 text-sm text-neutral-200 px-6 py-3 transition hover:border-white/25"
              >
                Conectare manuală
              </Link>
            </div>
          </div>

          <div className="rounded-[1.75rem] bg-white/5 border border-white/10 p-7 shadow-[0_40px_120px_rgba(0,0,0,0.35)]">
            <div className="mb-6">
              <p className="text-sm uppercase tracking-[0.24em] text-emerald-400 mb-2">
                Ce obții
              </p>
              <h2 className="text-2xl font-semibold text-white">Instrumente construite pentru administrare</h2>
            </div>
            <div className="space-y-4">
              <Feature icon={Sparkles} label="Interfață modernă și rapidă" />
              <Feature icon={ShieldCheck} label="Acces securizat doar pentru administratori" />
              <Feature icon={Zap} label="Sincronizare instantă cu Discord" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

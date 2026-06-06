import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { authApi } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import { Bot, AlertCircle, Sparkles, ShieldCheck, Zap } from "lucide-react";

const ERROR_MESSAGES = {
  invalid_state: "Stare OAuth invalidă. Încearcă din nou.",
  token_exchange_failed: "Schimbul de token Discord a eșuat.",
  user_fetch_failed: "Nu am putut obține datele utilizatorului.",
  not_admin: "Nu ai permisiuni de administrator pe acest server.",
};

const Feature = ({ icon: Icon, label }) => (
  <div className="flex items-center gap-2 text-[11px] text-neutral-400">
    <Icon className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
    {label}
  </div>
);

export default function Login() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const [loggingIn, setLoggingIn] = useState(false);

  useEffect(() => {
    if (!loading && user?.is_admin) {
      navigate("/dashboard");
    }
  }, [user, loading, navigate]);

  const error = params.get("error");

  const handleLogin = async () => {
    setLoggingIn(true);
    try {
      const { url } = await authApi.getLoginUrl();
      window.location.href = url;
    } catch (e) {
      setLoggingIn(false);
    }
  };

  return (
    <div
      data-testid="login-page"
      className="min-h-screen w-full relative flex items-center justify-center overflow-hidden bg-[#050505]"
    >
      {/* Background image with overlay */}
      <div
        className="absolute inset-0 bg-cover bg-center scale-105"
        style={{
          backgroundImage:
            'url("https://images.pexels.com/photos/12627677/pexels-photo-12627677.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=900&w=1600")',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-br from-black/85 via-black/75 to-black/90" />
      <div className="absolute inset-0 bg-grid opacity-30" />

      {/* Card */}
      <div className="relative z-10 w-full max-w-md mx-4">
        <div className="glass-panel rounded-2xl p-10 fade-up text-center">
          {/* Logo */}
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl bg-white flex items-center justify-center shadow-[0_0_40px_rgba(255,255,255,0.15)]">
                <Bot className="w-8 h-8 text-black" strokeWidth={1.75} />
              </div>
              <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-black flex items-center justify-center">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              </div>
            </div>
          </div>

          <div className="text-[10px] uppercase tracking-[0.28em] text-neutral-400 mono mb-2">
            Discord Bot · Panou
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-[1.1] mb-3">
            Gestionează serverul,
            <br />
            <span className="text-neutral-400">simplu și automat.</span>
          </h1>
          <p className="text-sm text-neutral-400 mb-7 leading-relaxed max-w-sm mx-auto">
            Autentifică-te cu Discord pentru a accesa panoul. Acces permis doar administratorilor
            serverului.
          </p>

          {error && (
            <div
              data-testid="login-error"
              className="mb-6 flex items-start gap-2.5 p-3.5 rounded-md border border-red-500/20 bg-red-500/10 text-sm text-left"
            >
              <AlertCircle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" strokeWidth={2} />
              <span className="text-red-300">
                {ERROR_MESSAGES[error] || "A apărut o eroare. Încearcă din nou."}
              </span>
            </div>
          )}

          <button
            data-testid="discord-login-button"
            onClick={handleLogin}
            disabled={loggingIn}
            className="w-full px-5 py-3.5 rounded-md bg-white text-black font-medium text-sm hover:bg-neutral-200 transition-all duration-200 hover:-translate-y-0.5 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.4)]"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
            </svg>
            {loggingIn ? "Se redirecționează..." : "Autentificare cu Discord"}
          </button>

          <div className="mt-8 pt-6 border-t border-white/5 flex justify-center gap-5 flex-wrap">
            <Feature icon={ShieldCheck} label="Acces protejat" />
            <Feature icon={Sparkles} label="Comenzi slash" />
            <Feature icon={Zap} label="Sincronizare instant" />
          </div>
        </div>

        <p className="text-center text-[11px] mono text-neutral-600 mt-6">
          Gestionare automată membri · CV-uri · Învoiri · Amenzi
        </p>
      </div>
    </div>
  );
}

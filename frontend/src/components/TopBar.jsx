import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { botApi } from "../lib/api";
import { Circle, ShieldCheck } from "lucide-react";

const PAGE_TITLES = {
  "/dashboard": "Prezentare generală",
  "/dashboard/cvs": "Depuneri CV",
  "/dashboard/leaves": "Cereri Învoire",
  "/dashboard/fines": "Amenzi",
  "/dashboard/settings": "Setări",
};

export const TopBar = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [bot, setBot] = useState(null);

  useEffect(() => {
    let active = true;
    const fetchStatus = () => {
      botApi
        .status()
        .then((s) => active && setBot(s))
        .catch(() => active && setBot({ online: false }));
    };
    fetchStatus();
    const t = setInterval(fetchStatus, 15000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  const pageTitle = PAGE_TITLES[location.pathname] || "Dashboard";

  return (
    <header
      data-testid="topbar"
      className="sticky top-0 z-30 h-14 border-b border-[#262626] bg-[#050505]/85 backdrop-blur-xl flex items-center justify-between px-6"
    >
      <div className="flex items-center gap-3">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono">
          Dashboard
        </div>
        <span className="text-neutral-700">/</span>
        <div className="text-sm font-medium text-white">{pageTitle}</div>
      </div>

      <div className="flex items-center gap-5">
        {/* Bot status */}
        <div
          data-testid="bot-status-indicator"
          className="flex items-center gap-2 px-2.5 py-1 rounded-md border border-[#262626] bg-[#0A0A0A]"
          title={bot?.last_seen ? `Ultima activitate: ${bot.last_seen}` : "Verificare..."}
        >
          <span className="relative flex h-2 w-2">
            {bot?.online ? (
              <>
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </>
            ) : (
              <Circle className="w-2 h-2 fill-red-400 text-red-400" />
            )}
          </span>
          <span className="text-[11px] mono text-neutral-300">
            Bot {bot?.online ? "online" : bot === null ? "..." : "offline"}
          </span>
        </div>

        {/* Logged-in indicator */}
        <div
          data-testid="logged-in-indicator"
          className="flex items-center gap-2.5 pl-3 border-l border-[#262626]"
        >
          {user?.avatar_url ? (
            <img
              src={user.avatar_url}
              alt={user.username}
              className="w-7 h-7 rounded-full border border-[#262626]"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-white to-neutral-400 flex items-center justify-center text-black text-xs font-semibold">
              {(user?.username || "?").charAt(0).toUpperCase()}
            </div>
          )}
          <div className="flex flex-col leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.18em] text-emerald-500 mono">
                ● Logat
              </span>
              <ShieldCheck className="w-3 h-3 text-emerald-400" strokeWidth={2} />
            </div>
            <span data-testid="logged-in-username" className="text-sm font-medium text-white">
              {user?.username || "—"}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { statsApi } from "../lib/api";
import { useAuth } from "./AuthContext";

const NotificationsContext = createContext({ pending: { cv: 0, leaves: 0 } });

const STORAGE_KEY = "discord_bot_dashboard_last_pending";

export const NotificationsProvider = ({ children }) => {
  const { user } = useAuth();
  const [pending, setPending] = useState({ cv: 0, leaves: 0 });
  const previous = useRef(null);
  const firstLoad = useRef(true);

  useEffect(() => {
    if (!user?.is_admin) {
      previous.current = null;
      firstLoad.current = true;
      return undefined;
    }

    // Load last known pending counts from localStorage
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) previous.current = JSON.parse(raw);
    } catch {
      // ignore
    }

    let active = true;
    const tick = async () => {
      try {
        const s = await statsApi.get();
        if (!active) return;
        const current = {
          cv: s?.cv?.pending ?? 0,
          leaves: s?.leaves?.pending ?? 0,
        };
        setPending(current);

        const prev = previous.current;
        if (prev && !firstLoad.current) {
          const cvDelta = current.cv - prev.cv;
          const lvDelta = current.leaves - prev.leaves;
          if (cvDelta > 0) {
            toast(
              cvDelta === 1
                ? "📝 Cerere nouă de CV"
                : `📝 ${cvDelta} cereri noi de CV`,
              {
                description: "Verifică secțiunea Depuneri CV.",
                duration: 6000,
              }
            );
          }
          if (lvDelta > 0) {
            toast(
              lvDelta === 1
                ? "📅 Cerere nouă de învoire"
                : `📅 ${lvDelta} cereri noi de învoire`,
              {
                description: "Verifică secțiunea Cereri Învoire.",
                duration: 6000,
              }
            );
          }
        }
        previous.current = current;
        firstLoad.current = false;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
        } catch {
          // ignore
        }
      } catch {
        // ignore
      }
    };

    tick();
    const interval = setInterval(tick, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [user?.is_admin]);

  return (
    <NotificationsContext.Provider value={{ pending }}>
      {children}
    </NotificationsContext.Provider>
  );
};

export const useNotifications = () => useContext(NotificationsContext);

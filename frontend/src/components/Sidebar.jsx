import { NavLink } from "react-router-dom";
import { Settings, FileText, CalendarDays, LayoutDashboard, LogOut, Bot, AlertTriangle, Trash2, Users, UserCheck, ClipboardList, ClipboardCheck, MapPin, ShieldCheck } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useNotifications } from "../contexts/NotificationsContext";

const links = [
  { to: "/dashboard", label: "Prezentare generală", icon: LayoutDashboard, testId: "nav-overview", badgeKey: null },
  { to: "/dashboard/cvs", label: "Depuneri CV", icon: FileText, testId: "nav-cvs", badgeKey: "cv" },
  { to: "/dashboard/leaves", label: "Cereri Învoire", icon: CalendarDays, testId: "nav-leaves", badgeKey: "leaves" },
  { to: "/dashboard/fines", label: "Amenzi", icon: AlertTriangle, testId: "nav-fines", badgeKey: null },
  { to: "/dashboard/members", label: "Membrii", icon: UserCheck, testId: "nav-members", badgeKey: null },
  { to: "/dashboard/tasks", label: "Task săptămânal", icon: ClipboardList, testId: "nav-tasks", badgeKey: null },
  { to: "/dashboard/attendance", label: "Prezențe", icon: ClipboardCheck, testId: "nav-attendance", badgeKey: null },
  { to: "/dashboard/actions", label: "Acțiuni", icon: MapPin, testId: "nav-actions", badgeKey: null },
  { to: "/dashboard/settings", label: "Setări", icon: Settings, testId: "nav-settings", badgeKey: null },
  { to: "/dashboard/trash", label: "Coș de gunoi", icon: Trash2, testId: "nav-trash", badgeKey: null },
  { to: "/dashboard/users", label: "Persoane conectate", icon: Users, testId: "nav-users", badgeKey: null },
  { to: "/dashboard/access-approvals", label: "Aprobare persoane conectate", icon: ShieldCheck, testId: "nav-approvals", badgeKey: null },
];

export const Sidebar = () => {
  const { user, logout } = useAuth();
  const { pending } = useNotifications();

  return (
    <aside
      data-testid="sidebar"
      className="w-64 shrink-0 border-r border-[#262626] bg-[#080808] flex flex-col h-screen sticky top-0"
    >
      <div className="p-6 border-b border-[#262626]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-md bg-white flex items-center justify-center">
            <Bot className="w-5 h-5 text-black" strokeWidth={1.75} />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">Bot Dashboard</div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
              Control Panel
            </div>
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-0.5">
        {links.map(({ to, label, icon: Icon, testId, badgeKey }) => {
          const count = badgeKey ? pending?.[badgeKey] ?? 0 : 0;
          return (
            <NavLink
              key={to}
              to={to}
              end={to === "/dashboard"}
              data-testid={testId}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-all duration-200 ${
                  isActive
                    ? "bg-white text-black font-medium"
                    : "text-neutral-400 hover:text-white hover:bg-white/[0.04]"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="w-4 h-4" strokeWidth={1.75} />
                  <span className="flex-1">{label}</span>
                  {count > 0 && (
                    <span
                      data-testid={`badge-${testId}`}
                      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold mono ${
                        isActive
                          ? "bg-black text-white"
                          : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#262626]">
        <div className="flex items-center gap-3 px-3 py-2.5 rounded-md">
          {user?.avatar_url ? (
            <img
              src={user.avatar_url}
              alt="avatar"
              className="w-8 h-8 rounded-full border border-[#262626]"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-[#1A1A1A] border border-[#262626]" />
          )}
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium truncate">{user?.username || "Admin"}</div>
            <div className="text-[10px] uppercase tracking-wider text-emerald-500 mono">
              Administrator
            </div>
          </div>
        </div>
        <button
          data-testid="logout-button"
          onClick={logout}
          className="mt-2 w-full flex items-center gap-2 px-3 py-2 text-sm text-neutral-400 hover:text-white hover:bg-white/[0.04] rounded-md transition-all"
        >
          <LogOut className="w-4 h-4" strokeWidth={1.75} />
          Deconectare
        </button>
      </div>
    </aside>
  );
};

import { Outlet, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { Sidebar } from "../components/Sidebar";
import { TopBar } from "../components/TopBar";
import { Toaster } from "../components/ui/sonner";
import { NotificationsProvider } from "../contexts/NotificationsContext";

export default function DashboardLayout() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#050505]">
        <div className="text-neutral-500 mono text-sm">Se încarcă...</div>
      </div>
    );
  }

  if (!user || !user.is_admin) {
    return <Navigate to="/login" replace />;
  }

  return (
    <NotificationsProvider>
      <div className="min-h-screen bg-[#050505] text-white flex">
        <Sidebar />
        <div className="flex-1 min-w-0 flex flex-col">
          <TopBar />
          <main className="flex-1 min-w-0 page-transition" key={location.pathname}>
            <Outlet />
          </main>
        </div>
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            style: {
              background: "#111111",
              border: "1px solid #262626",
              color: "#ffffff",
            },
          }}
        />
      </div>
    </NotificationsProvider>
  );
}

import { useEffect, useState } from "react";
import { usersApi } from "../lib/api";
import {
  CheckCircle2,
  XCircle,
  CreditCard,
  Gavel,
} from "lucide-react";
import { useToast } from "../hooks/use-toast";

export default function ConnectedUsers() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();

  useEffect(() => {
    const fetchUsers = async () => {
      try {
        const data = await usersApi.list();
        setUsers(data);
      } catch (error) {
        console.error("Failed to fetch users:", error);
        toast({
          title: "Eroare",
          description: "Nu s-au putut încărca persoanele conectate.",
          variant: "destructive",
        });
      } finally {
        setLoading(false);
      }
    };
    fetchUsers();
  }, [toast]);

  if (loading) {
    return (
      <div className="p-8 fade-up max-w-7xl">
        <div className="text-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white mx-auto"></div>
          <p className="text-neutral-400 mt-4">Se încarcă...</p>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="connected-users-page" className="p-8 fade-up max-w-7xl">
      {/* Header */}
      <div className="mb-10">
        <div className="text-[10px] uppercase tracking-[0.22em] text-neutral-500 mono mb-2">
          Comunitate
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.05] mb-4">
          Persoane conectate
        </h1>
        <p className="text-sm text-neutral-500 max-w-xl">
          Utilizatori conectați în acest moment și statisticile acțiunilor lor.
        </p>
      </div>

      {/* Users Grid */}
      {users.length === 0 ? (
        <div className="text-center py-12 text-neutral-500">
          Nu există persoane conectate.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {users.map((user) => (
            <div
              key={user.discord_user_id}
              className="border border-[#262626] bg-[#0A0A0A] rounded-lg p-6 hover:border-[#404040] transition-all duration-200"
            >
              {/* User Header */}
              <div className="flex items-start gap-3 mb-6">
                {user.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.username}
                    className="w-12 h-12 rounded-full border border-[#262626]"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#1A1A1A] border border-[#262626]" />
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="font-medium text-white truncate">{user.username}</h3>
                  <p className="text-xs text-neutral-500">Discord User</p>
                </div>
              </div>

              {/* Stats */}
              <div className="space-y-3">
                {/* CVs */}
                <div className="bg-white/5 rounded-md p-3 border border-[#262626]">
                  <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-2">
                    CV-uri procesate
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
                      <span className="text-sm font-medium">{user.cvs_approved}</span>
                      <span className="text-xs text-neutral-500">aprobate</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <XCircle className="w-4 h-4 text-red-400" strokeWidth={1.75} />
                      <span className="text-sm font-medium">{user.cvs_rejected}</span>
                      <span className="text-xs text-neutral-500">respinse</span>
                    </div>
                  </div>
                </div>

                {/* Leaves */}
                <div className="bg-white/5 rounded-md p-3 border border-[#262626]">
                  <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono mb-2">
                    Învoiri procesate
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
                      <span className="text-sm font-medium">{user.leaves_approved}</span>
                      <span className="text-xs text-neutral-500">aprobate</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <XCircle className="w-4 h-4 text-red-400" strokeWidth={1.75} />
                      <span className="text-sm font-medium">{user.leaves_rejected}</span>
                      <span className="text-xs text-neutral-500">respinse</span>
                    </div>
                  </div>
                </div>

                {/* Fines */}
                <div className="bg-white/5 rounded-md p-3 border border-[#262626]">
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-[10px] uppercase tracking-[0.18em] text-neutral-500 mono">
                      Amenzi acordate
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Gavel className="w-3 h-3 text-amber-400" strokeWidth={2} />
                      <span
                        data-testid={`fines-issued-total-${user.discord_user_id}`}
                        className="text-sm font-semibold text-amber-300"
                      >
                        {user.fines_issued_total ?? (user.fines_paid + user.fines_unpaid)}
                      </span>
                      <span className="text-[10px] text-neutral-500 mono">total</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
                      <span className="text-sm font-medium">{user.fines_paid}</span>
                      <span className="text-xs text-neutral-500">plătite</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-amber-400" strokeWidth={1.75} />
                      <span className="text-sm font-medium">{user.fines_unpaid}</span>
                      <span className="text-xs text-neutral-500">neplătite</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

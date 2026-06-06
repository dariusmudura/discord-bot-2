export const StatusBadge = ({ status }) => {
  const config = {
    pending: { label: "În așteptare", cls: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
    approved: { label: "Aprobat", cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
    rejected: { label: "Respins", cls: "text-red-400 bg-red-500/10 border-red-500/20" },
  };
  const c = config[status] || config.pending;
  return (
    <span
      data-testid={`status-badge-${status}`}
      className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium border ${c.cls}`}
    >
      {c.label}
    </span>
  );
};

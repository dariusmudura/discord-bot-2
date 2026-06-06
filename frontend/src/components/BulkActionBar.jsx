import { Button } from "./ui/button";
import { Check, X, Trash2, XCircle } from "lucide-react";

export const BulkActionBar = ({
  selectedCount,
  onApprove,
  onReject,
  onDelete,
  onClear,
  loading,
  canApproveReject = true,
}) => {
  if (selectedCount === 0) return null;
  return (
    <div
      data-testid="bulk-action-bar"
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 glass-panel rounded-full pl-5 pr-2 py-2 flex items-center gap-3 shadow-[0_8px_32px_rgba(0,0,0,0.6)] fade-up"
    >
      <span data-testid="bulk-count" className="text-sm font-medium">
        <span className="mono text-emerald-400">{selectedCount}</span>{" "}
        {selectedCount === 1 ? "selectat" : "selectate"}
      </span>
      <div className="h-5 w-px bg-white/10" />
      {canApproveReject && (
        <>
          <Button
            data-testid="bulk-approve"
            onClick={onApprove}
            disabled={loading}
            size="sm"
            className="bg-emerald-600 hover:bg-emerald-500 text-white h-8 rounded-full px-3"
          >
            <Check className="w-3.5 h-3.5 mr-1.5" strokeWidth={2.25} />
            Aprobă
          </Button>
          <Button
            data-testid="bulk-reject"
            onClick={onReject}
            disabled={loading}
            size="sm"
            variant="outline"
            className="bg-transparent border-red-500/30 text-red-300 hover:bg-red-500/10 hover:border-red-500/50 h-8 rounded-full px-3"
          >
            <X className="w-3.5 h-3.5 mr-1.5" strokeWidth={2.25} />
            Respinge
          </Button>
        </>
      )}
      <Button
        data-testid="bulk-delete"
        onClick={onDelete}
        disabled={loading}
        size="sm"
        variant="outline"
        className="bg-transparent border-red-600/40 text-red-400 hover:bg-red-600/15 h-8 rounded-full px-3"
      >
        <Trash2 className="w-3.5 h-3.5 mr-1.5" strokeWidth={2.25} />
        Șterge
      </Button>
      <button
        data-testid="bulk-clear"
        onClick={onClear}
        className="ml-1 w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-neutral-400 hover:text-white transition-colors"
        title="Deselectează"
      >
        <XCircle className="w-4 h-4" strokeWidth={1.75} />
      </button>
    </div>
  );
};

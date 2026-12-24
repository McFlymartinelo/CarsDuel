import Link from "next/link";
import { closeReport } from "@/app/(game)/admin/actions";
import { ActionForm } from "@/components/ActionForm";
import type { LogRow, ReportRow } from "@/lib/admin";
import { formatDateTime } from "@/lib/format";
import { REPORT_REASONS, type ReportReason } from "@/lib/moderation";

const LINK = "font-semibold text-amber-300 hover:underline";
const STATUS: Record<string, string> = { open: "À traiter", handled: "Traité", dismissed: "Sans suite" };

export function ReportList({ reports }: { reports: ReportRow[] }) {
  if (reports.length === 0) return <p className="text-sm text-zinc-400">Aucun signalement.</p>;
  return (
    <ul className="space-y-2">
      {reports.map((r) => (
        <li key={r.id} className="space-y-2 rounded-xl border border-line bg-panel p-3 text-sm">
          <p>
            <Link href={`/admin/joueurs/${r.target_id}`} className={LINK}>{r.current_username}</Link>
            {r.current_username !== r.target_username && <span className="text-zinc-400"> (alors « {r.target_username} »)</span>}
            {" · "}
            {REPORT_REASONS[r.reason as ReportReason] ?? r.reason}
          </p>
          {r.details && <p className="whitespace-pre-wrap break-words text-zinc-300">{r.details}</p>}
          <p className="text-xs text-zinc-500">
            {formatDateTime(r.created_at)} · par{" "}
            {r.reporter_id ? (
              <Link href={`/admin/joueurs/${r.reporter_id}`} className="hover:text-amber-300">{r.reporter}</Link>
            ) : (
              "un compte supprimé"
            )}{" "}
            · {STATUS[r.status] ?? r.status}
          </p>
          {r.status === "open" && (
            <div className="flex flex-wrap gap-2">
              <ActionForm action={closeReport} submitLabel="Traité" variant="outline" feedback="toast" toastKey={`report-${r.id}`}>
                <input type="hidden" name="report_id" value={r.id} />
                <input type="hidden" name="status" value="handled" />
              </ActionForm>
              <ActionForm action={closeReport} submitLabel="Sans suite" variant="ghost" feedback="toast" toastKey={`report-${r.id}`}>
                <input type="hidden" name="report_id" value={r.id} />
                <input type="hidden" name="status" value="dismissed" />
              </ActionForm>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function describe({ action, details: d }: LogRow): string {
  switch (action) {
    case "suspend":
      return `suspendu ${d.until ? `jusqu'au ${formatDateTime(d.until)}` : "sans limite"} — ${d.reason}`;
    case "unsuspend":
      return "suspension levée";
    case "rename":
      return `pseudo « ${d.from} » → « ${d.to} » — ${d.reason}`;
    case "coins":
      return `${(d.amount ?? 0) > 0 ? "+" : ""}${d.amount} pièces (solde ${d.balance}) — ${d.reason}`;
    case "report":
      return `signalement classé : ${(STATUS[d.status ?? ""] ?? d.status ?? "").toLowerCase()}`;
    case "admin_grant":
      return "nommé administrateur";
    case "admin_revoke":
      return "n'est plus administrateur";
    default:
      return action;
  }
}

export function LogList({ log }: { log: LogRow[] }) {
  if (log.length === 0) return <p className="text-sm text-zinc-400">Aucune action enregistrée.</p>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-panel text-sm">
      {log.map((row) => (
        <li key={row.id} className="p-3">
          <p className="break-words">
            {row.target_id ? (
              <Link href={`/admin/joueurs/${row.target_id}`} className={LINK}>{row.target_name}</Link>
            ) : (
              <span className="font-semibold">{row.target_name}</span>
            )}{" "}
            : {describe(row)}
          </p>
          <p className="text-xs text-zinc-500">{formatDateTime(row.created_at)} · par {row.admin_name}</p>
        </li>
      ))}
    </ul>
  );
}

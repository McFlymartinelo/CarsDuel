import Link from "next/link";
import { LogList, ReportList } from "@/components/admin/AdminLists";
import { PageHeader } from "@/components/PageHeader";
import { getAdminHome, requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Administration — CarsDuel", robots: { index: false } };

const H2 = "font-display text-2xl font-bold uppercase";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  await requireAdmin();
  const { q } = await searchParams;
  const search = (typeof q === "string" ? q : "").trim().slice(0, 100);
  const { players, reports, openReports, suspended, log } = await getAdminHome(search);

  return (
    <div className="space-y-8">
      <PageHeader title="Administration" description="Chaque action est enregistrée dans le journal." />

      <section className="space-y-3">
        <h2 className={H2}>Rechercher un joueur</h2>
        <form action="/admin" className="flex max-w-xl gap-2">
          <input
            type="search"
            name="q"
            defaultValue={search}
            aria-label="Pseudo ou e-mail"
            placeholder="Pseudo ou e-mail"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-zinc-600 bg-panel-deep px-3 text-base"
          />
          <button className="min-h-11 rounded-lg bg-amber-500 px-4 font-semibold text-black hover:bg-amber-400">Rechercher</button>
        </form>
        {search && players.length === 0 && <p className="text-sm text-zinc-400">Aucun joueur trouvé.</p>}
        {players.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
            {players.map((p) => (
              <li key={p.id}>
                <Link href={`/admin/joueurs/${p.id}`} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 px-3 py-2 text-sm hover:bg-white/5">
                  <span className="min-w-0 break-all"><b>{p.username}</b> <span className="text-zinc-400">{p.email}</span></span>
                  <span className="text-xs text-zinc-400">
                    {p.suspended && <span className="text-red-300">Suspendu · </span>}
                    {p.open_reports > 0 && <span className="text-amber-300">{p.open_reports} à traiter · </span>}
                    {p.coins.toLocaleString("fr-FR")} pièces
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={H2}>Signalements à traiter ({openReports})</h2>
        <ReportList reports={reports} />
      </section>

      <section className="space-y-3">
        <h2 className={H2}>Joueurs suspendus</h2>
        {suspended.length === 0 ? (
          <p className="text-sm text-zinc-400">Aucune suspension en cours.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-panel text-sm">
            {suspended.map((s) => (
              <li key={s.id} className="break-words p-3">
                <Link href={`/admin/joueurs/${s.id}`} className="font-semibold text-amber-300 hover:underline">{s.username}</Link>{" "}
                — {s.until ? `jusqu'au ${formatDateTime(s.until)}` : "sans limite"} — {s.reason}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={H2}>Journal</h2>
        <LogList log={log} />
      </section>
    </div>
  );
}

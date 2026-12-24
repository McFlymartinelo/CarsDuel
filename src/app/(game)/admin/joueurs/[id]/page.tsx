import Link from "next/link";
import { notFound } from "next/navigation";
import { adjustPlayerCoins, renamePlayer, suspendPlayer, unsuspendPlayer } from "@/app/(game)/admin/actions";
import { ActionForm } from "@/components/ActionForm";
import { LogList, ReportList } from "@/components/admin/AdminLists";
import { PageHeader } from "@/components/PageHeader";
import { getAdminPlayer, requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/format";
import { COIN_REASONS, SUSPENSION_LABELS } from "@/lib/moderation";

export const metadata = { title: "Joueur — Administration CarsDuel", robots: { index: false } };

const H2 = "font-display text-xl font-bold uppercase";
const PANEL = "space-y-3 rounded-xl border border-line bg-panel p-4";
const INPUT = "min-h-11 w-full rounded-lg border border-zinc-600 bg-panel-deep px-3 text-base";
const FORM = "flex flex-col gap-3";
const SUBMIT = "min-h-11 rounded-lg px-4 font-semibold";

function Reason() {
  return (
    <label className="block space-y-1 text-sm">
      <span className="text-zinc-400">Motif</span>
      <input name="reason" required minLength={3} maxLength={300} className={INPUT} />
    </label>
  );
}

export default async function AdminPlayerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const data = await getAdminPlayer(id);
  if (!data) notFound();
  const { player, coins, reports, log } = data;
  const hidden = <input type="hidden" name="player_id" value={player.id} />;

  const facts = [
    ["E-mail", `${player.email}${player.email_verified ? "" : " (non confirmé)"}`],
    ["Inscription", formatDateTime(player.created_at)],
    ["Dernière connexion", player.last_login ? formatDateTime(player.last_login) : "Aucune session ouverte"],
    ["Pièces", player.coins.toLocaleString("fr-FR")],
    ["XP total", player.xp_total.toLocaleString("fr-FR")],
  ];

  return (
    <div className="space-y-6">
      <Link href="/admin" className="inline-flex min-h-11 items-center text-sm text-zinc-400 hover:text-amber-300">← Administration</Link>
      <PageHeader title={player.username} eyebrow={player.is_admin ? "Administrateur" : "Joueur"} />

      {player.suspension && (
        <div className="space-y-3 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm">
          <p className="break-words text-red-200">
            Suspendu {player.suspension.until ? `jusqu'au ${formatDateTime(player.suspension.until)}` : "sans limite"} — {player.suspension.reason}
          </p>
          <ActionForm action={unsuspendPlayer} submitLabel="Lever la suspension" variant="ghost" feedback="toast" toastKey="admin" submitClassName={SUBMIT}>
            {hidden}
          </ActionForm>
        </div>
      )}

      <dl className="grid gap-3 rounded-xl border border-line bg-panel p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt className="text-zinc-400">{term}</dt>
            <dd className="break-all font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        {!player.is_admin && (
          <section className={PANEL}>
            <h2 className={H2}>{player.suspension ? "Modifier la suspension" : "Suspendre"}</h2>
            <p className="text-xs text-zinc-400">Déconnecte le joueur, retire ses annonces et annule ses demandes en attente. Il verra le motif.</p>
            <ActionForm
              action={suspendPlayer}
              submitLabel="Suspendre"
              variant="danger"
              className={FORM}
              submitClassName={SUBMIT}
              confirmText={`Suspendre ${player.username} ? Durée : {duration}. Motif : {reason}`}
              toastKey="admin"
            >
              {hidden}
              <label className="block space-y-1 text-sm">
                <span className="text-zinc-400">Durée</span>
                <select name="duration" defaultValue="7" className={INPUT}>
                  {(["1", "7", "30", "illimitee"] as const).map((d) => (
                    <option key={d} value={d}>{SUSPENSION_LABELS[d]}</option>
                  ))}
                </select>
              </label>
              <Reason />
            </ActionForm>
          </section>
        )}
        <section className={PANEL}>
          <h2 className={H2}>Changer le pseudo</h2>
          <p className="text-xs text-zinc-400">Le joueur ne pourra pas le modifier pendant 30 jours.</p>
          <ActionForm
            action={renamePlayer}
            submitLabel="Renommer"
            className={FORM}
            submitClassName={SUBMIT}
            confirmText={`Renommer ${player.username} en {username} ?`}
          >
            {hidden}
            <label className="block space-y-1 text-sm">
              <span className="text-zinc-400">Nouveau pseudo</span>
              <input name="username" required minLength={3} maxLength={24} autoComplete="off" className={INPUT} />
            </label>
            <Reason />
          </ActionForm>
        </section>
        <section className={PANEL}>
          <h2 className={H2}>Corriger les pièces</h2>
          <p className="text-xs text-zinc-400">Un montant négatif retire des pièces. Le solde ne peut pas passer sous zéro.</p>
          <ActionForm
            action={adjustPlayerCoins}
            submitLabel="Appliquer"
            className={FORM}
            submitClassName={SUBMIT}
            confirmText={`Appliquer {amount} pièces à ${player.username} ?`}
          >
            {hidden}
            <label className="block space-y-1 text-sm">
              <span className="text-zinc-400">Montant</span>
              <input name="amount" type="number" step={1} min={-1000000} max={1000000} required placeholder="Ex. 500 ou -500" className={INPUT} />
            </label>
            <Reason />
          </ActionForm>
        </section>
      </div>

      <section className="space-y-3">
        <h2 className={H2}>Signalements reçus</h2>
        <ReportList reports={reports} />
      </section>
      <section className="space-y-3">
        <h2 className={H2}>Derniers mouvements de pièces</h2>
        {coins.length === 0 ? (
          <p className="text-sm text-zinc-400">Aucun mouvement.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-panel text-sm">
            {coins.map((t) => (
              <li key={t.id} className="flex flex-wrap justify-between gap-x-4 px-3 py-2">
                <span className={t.amount > 0 ? "text-emerald-300" : "text-red-300"}>{t.amount > 0 ? "+" : ""}{t.amount.toLocaleString("fr-FR")}</span>
                <span className="text-zinc-400">{COIN_REASONS[t.reason] ?? t.reason}</span>
                <span className="text-zinc-500">{formatDateTime(t.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className={H2}>Journal du joueur</h2>
        <LogList log={log} />
      </section>
    </div>
  );
}

"use client";

import { useState } from "react";
import { Flag, X } from "lucide-react";
import { blockPlayer, reportPlayer, unblockPlayer } from "@/app/player-actions";
import { ActionForm } from "@/components/ActionForm";
import { Modal } from "@/components/Modal";
import { REPORT_REASONS } from "@/lib/moderation";

const INPUT = "min-h-11 w-full rounded-lg border border-zinc-600 bg-panel-deep px-3 text-base";
const SUBMIT = "min-h-11 rounded-lg px-4 font-semibold";

/** Bouton « Signaler ou bloquer ». Sans `username`, le pseudo est saisi dans la fenêtre. */
export function PlayerSafety({ username, label = "Signaler ou bloquer", onBlocked }: {
  username?: string;
  label?: string;
  onBlocked?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(username ?? "");
  const hidden = <input type="hidden" name="username" value={name} />;

  return (
    <>
      <button
        type="button"
        onClick={() => { setName(username ?? ""); setOpen(true); }}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-zinc-600 px-3 text-sm text-zinc-300 hover:bg-zinc-800"
      >
        <Flag size={15} aria-hidden /> {label}
      </button>
      {open && (
        <Modal labelledBy="safety-title" onClose={() => setOpen(false)}>
          <div className="flex items-start justify-between gap-4">
            <h3 id="safety-title" className="min-w-0 break-words font-display text-2xl font-bold uppercase">
              {username ?? "Signaler ou bloquer"}
            </h3>
            <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded-lg border border-line-strong p-2 text-zinc-400 hover:text-white">
              <X size={18} aria-hidden />
            </button>
          </div>
          {!username && (
            <label className="mt-4 block space-y-1 text-sm">
              <span className="text-zinc-400">Pseudo du joueur</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="off" autoFocus className={INPUT} />
            </label>
          )}

          <section className="mt-5 space-y-3 border-t border-line pt-4">
            <h4 className="font-display text-lg font-bold uppercase">Signaler</h4>
            <ActionForm action={reportPlayer} submitLabel="Envoyer le signalement" className="flex flex-col gap-3" submitClassName={SUBMIT}>
              {hidden}
              <label className="block space-y-1 text-sm">
                <span className="text-zinc-400">Raison</span>
                <select name="reason" className={INPUT}>
                  {Object.entries(REPORT_REASONS).map(([value, text]) => (
                    <option key={value} value={value}>{text}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-sm">
                <span className="text-zinc-400">Précisions (facultatif)</span>
                <textarea name="details" rows={3} maxLength={500} className={`${INPUT} py-2`} />
              </label>
            </ActionForm>
          </section>

          <section className="mt-5 space-y-3 border-t border-line pt-4">
            <h4 className="font-display text-lg font-bold uppercase">Bloquer</h4>
            <p className="text-sm text-zinc-400">
              Vous ne pourrez plus vous envoyer de demandes de duel ni d&apos;échanges. Le joueur n&apos;est pas prévenu.
            </p>
            <ActionForm
              action={blockPlayer}
              submitLabel="Bloquer ce joueur"
              variant="outlineDanger"
              submitClassName={SUBMIT}
              feedback="toast"
              toastKey="player-block"
              onSuccess={() => { setOpen(false); onBlocked?.(); }}
            >
              {hidden}
            </ActionForm>
          </section>
        </Modal>
      )}
    </>
  );
}

export function BlockedPlayers({ players }: { players: { id: string; username: string }[] }) {
  return (
    <section className="max-w-xl space-y-3 rounded-xl border border-line bg-panel p-4">
      <h2 className="font-display text-xl font-bold uppercase">Joueurs bloqués</h2>
      {players.length === 0 ? (
        <p className="text-sm text-zinc-400">Vous n&apos;avez bloqué personne.</p>
      ) : (
        <ul className="divide-y divide-line">
          {players.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate font-semibold">{p.username}</span>
              <ActionForm action={unblockPlayer} submitLabel="Débloquer" variant="ghost" feedback="toast" toastKey="player-block">
                <input type="hidden" name="player_id" value={p.id} />
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
      <PlayerSafety label="Signaler ou bloquer un joueur" />
    </section>
  );
}

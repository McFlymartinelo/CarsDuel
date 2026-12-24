"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { withAdmin } from "@/lib/db";
import { rpcErrorMessage } from "@/lib/errors";
import { suspensionDays } from "@/lib/moderation";
import { str } from "@/lib/rpc";
import type { ActionState } from "@/lib/types";
import { validateUsername } from "@/lib/validation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La fonction SQL revérifie l'administrateur et écrit le journal dans la même transaction. */
async function run(sql: string, args: unknown[], message: string): Promise<ActionState> {
  const { user } = await requireAdmin();
  try {
    await withAdmin((c) => c.query(sql, [user.id, ...args]));
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    if (err.code === "23505" && err.constraint?.includes("username")) {
      return { ok: false, message: "Ce pseudo est déjà pris." };
    }
    return { ok: false, message: rpcErrorMessage(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message };
}

const INVALID: ActionState = { ok: false, message: "Demande invalide." };

export async function suspendPlayer(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const target = str(fd, "player_id");
  const days = suspensionDays(str(fd, "duration"));
  if (!UUID_RE.test(target) || days === undefined) return INVALID;
  return run(
    "select private.admin_suspend($1::uuid, $2::uuid, $3::int, $4::text)",
    [target, days, str(fd, "reason")],
    "Joueur suspendu et déconnecté.",
  );
}

export async function unsuspendPlayer(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const target = str(fd, "player_id");
  if (!UUID_RE.test(target)) return INVALID;
  return run("select private.admin_unsuspend($1::uuid, $2::uuid)", [target], "Suspension levée.");
}

export async function renamePlayer(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const target = str(fd, "player_id");
  const username = str(fd, "username");
  if (!UUID_RE.test(target)) return INVALID;
  const error = validateUsername(username);
  if (error) return { ok: false, message: error };
  return run(
    "select private.admin_rename($1::uuid, $2::uuid, $3::text, $4::text)",
    [target, username, str(fd, "reason")],
    "Pseudo modifié.",
  );
}

export async function adjustPlayerCoins(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const target = str(fd, "player_id");
  const raw = str(fd, "amount");
  if (!UUID_RE.test(target)) return INVALID;
  if (!/^[+-]?\d{1,7}$/.test(raw)) return { ok: false, message: "Montant : un nombre entier, négatif pour retirer." };
  return run(
    "select private.admin_adjust_coins($1::uuid, $2::uuid, $3::int, $4::text)",
    [target, Number(raw), str(fd, "reason")],
    "Solde corrigé.",
  );
}

export async function closeReport(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const report = str(fd, "report_id");
  if (!UUID_RE.test(report)) return INVALID;
  return run(
    "select private.admin_close_report($1::uuid, $2::uuid, $3::text)",
    [report, str(fd, "status")],
    "Signalement classé.",
  );
}

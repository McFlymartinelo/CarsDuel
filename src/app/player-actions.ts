"use server";

import { callRpc, str } from "@/lib/rpc";
import type { ActionState } from "@/lib/types";

const PATHS = ["/compte", "/duel", "/duel/organises", "/marketplace"];

export async function blockPlayer(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const res = await callRpc<string>(
    "select public.block_player($1::uuid, $2::text) as r",
    (id) => [id, str(fd, "username")],
    PATHS,
  );
  return res?.ok ? { ok: true, message: `${res.data} est bloqué.` } : res;
}

export async function unblockPlayer(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const res = await callRpc(
    "select public.unblock_player($1::uuid, $2::uuid) as r",
    (id) => [id, str(fd, "player_id")],
    PATHS,
  );
  return res?.ok ? { ok: true, message: "Joueur débloqué." } : res;
}

export async function reportPlayer(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const res = await callRpc<string>(
    "select public.report_player($1::uuid, $2::text, $3::text, $4::text) as r",
    (id) => [id, str(fd, "username"), str(fd, "reason"), str(fd, "details").replace(/\r\n/g, "\n")],
    null,
  );
  return res?.ok ? { ok: true, message: `Merci, le signalement de ${res.data} est envoyé.` } : res;
}

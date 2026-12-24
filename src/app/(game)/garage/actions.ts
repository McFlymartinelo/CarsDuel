"use server";

import type { PoolClient } from "pg";
import { requireUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { allowAction } from "@/lib/action-throttle";
import { TOO_FAST, callRpc, invalidate, optStr, str } from "@/lib/rpc";
import { rpcErrorMessage } from "@/lib/errors";
import { toDrawn } from "@/lib/reveal";
import {
  RECYCLE_EXCHANGE_TIERS,
  type RecycleExchangeCategory,
  type RecycleExchangeResult,
  type RecycleExchangeTier,
} from "@/lib/recycle";
import type { ActionState, CardTemplate, DrawnCard, Rarity } from "@/lib/types";

async function drawnFromIds(ids: string[]): Promise<DrawnCard[]> {
  if (ids.length === 0) return [];
  const { user } = await requireUser();
  const { rows } = await withUser(user.id, (c) =>
    c.query<{ id: string; card_templates: CardTemplate }>(
      `select uc.id, to_jsonb(t) as card_templates
         from user_cards uc join card_templates t on t.id = uc.template_id
        where uc.owner_id = $1 and uc.id = any($2::uuid[])
        order by array_position($2::uuid[], uc.id)`,
      [user.id, ids],
    ),
  );
  return rows.map((r) => toDrawn(r.id, r.card_templates));
}

export async function claimDailyPull(_prev: ActionState<{ cards: DrawnCard[] }>, _fd: FormData): Promise<ActionState<{ cards: DrawnCard[] }>> {
  const res = await callRpc<{ card_ids: string[] }>(
    "select public.claim_daily_pull($1::uuid) as r",
    (id) => [id],
    ["/", "/garage", "/garage/tirages"],
  );
  if (!res?.ok) return { ok: false, message: res?.message };
  return { ok: true, data: { cards: await drawnFromIds(res.data?.card_ids ?? []) } };
}

export async function claimWeeklyPull(_prev: ActionState<{ cards: DrawnCard[] }>, fd: FormData): Promise<ActionState<{ cards: DrawnCard[] }>> {
  const category = str(fd, "category");
  if (category !== "moteur" && category !== "boite") return { ok: false, message: "Choisissez un moteur ou une boîte." };
  const res = await callRpc<{ card_ids: string[] }>(
    "select public.claim_weekly_pull($1::uuid, $2::text) as r",
    (id) => [id, category],
    ["/", "/garage", "/garage/tirages"],
  );
  if (!res?.ok) return { ok: false, message: res?.message };
  return { ok: true, data: { cards: await drawnFromIds(res.data?.card_ids ?? []) } };
}

const RECYCLE_CENTER_PATHS = [
  "/garage",
  "/garage/recyclage",
  "/garage/inventaire",
  "/duel",
  "/duel/organises",
];

/** Une carte regroupée sous un badge ×N envoie plusieurs champs `card_id`. */
function formCardIds(fd: FormData): string[] {
  return [...new Set(fd.getAll("card_id").map((value) => String(value).trim()).filter(Boolean))];
}

export async function addToRecycleBin(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const cardIds = formCardIds(fd);
  if (cardIds.length === 0) return { ok: false, message: "Aucune carte sélectionnée." };

  const res = await callRpc<{ card_id: string; weight_kg: number }>(
    "select public.recycle_bin_add($1::uuid, c.id) as r from unnest($2::uuid[]) as c(id)",
    (id) => [id, cardIds],
    RECYCLE_CENTER_PATHS,
  );
  if (res?.ok) {
    return {
      ok: true,
      message: cardIds.length > 1 ? `${cardIds.length} cartes placées dans la benne.` : undefined,
    };
  }
  return res;
}

export async function removeFromRecycleBin(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const cardIds = formCardIds(fd);
  if (cardIds.length === 0) return { ok: false, message: "Aucune carte sélectionnée." };

  const res = await callRpc<{ card_id: string }>(
    "select public.recycle_bin_remove($1::uuid, c.id) as r from unnest($2::uuid[]) as c(id)",
    (id) => [id, cardIds],
    RECYCLE_CENTER_PATHS,
  );
  if (res?.ok) {
    return {
      ok: true,
      message: cardIds.length > 1 ? `${cardIds.length} cartes retirées de la benne.` : "Carte retirée de la benne.",
    };
  }
  return res;
}

export async function processRecycleBin(_prev: ActionState, _fd: FormData): Promise<ActionState> {
  const res = await callRpc<{ cards: number; weight_kg: number; cubes: number }>(
    "select public.recycle_bin_process($1::uuid) as r",
    (id) => [id],
    ["/", ...RECYCLE_CENTER_PATHS],
  );
  if (res?.ok) {
    const cards = res.data?.cards ?? 0;
    const cubes = res.data?.cubes ?? 0;
    return {
      ok: true,
      message: `Recyclage effectué : ${cards} carte${cards === 1 ? "" : "s"} détruite${cards === 1 ? "" : "s"}, +${cubes} cube${cubes === 1 ? "" : "s"} de ferraille.`,
    };
  }
  return res;
}

export async function exchangeRecycledCard(
  _prev: ActionState<RecycleExchangeResult>,
  fd: FormData,
): Promise<ActionState<RecycleExchangeResult>> {
  const tier = str(fd, "tier") as RecycleExchangeTier;
  if (!Object.hasOwn(RECYCLE_EXCHANGE_TIERS, tier)) return { ok: false, message: "Palier de tirage invalide." };

  const category = str(fd, "category") as RecycleExchangeCategory;
  if (category !== "moteur" && category !== "boite") return { ok: false, message: "Choisissez un moteur ou une boîte." };

  const res = await callRpc<{
    card_id: string;
    category: RecycleExchangeCategory;
    tier: RecycleExchangeTier;
    rarity: Rarity | null;
    cost: number;
    cubes_left: number;
  }>(
    "select public.recycle_exchange_tiered($1::uuid, $2::text, $3::text) as r",
    (id) => [id, tier, category],
    ["/", ...RECYCLE_CENTER_PATHS],
  );
  if (!res?.ok) return { ok: false, message: res?.message };

  const cardId = res.data?.card_id;
  const cards = cardId ? await drawnFromIds([cardId]) : [];
  const cost = Number(res.data?.cost ?? RECYCLE_EXCHANGE_TIERS[tier].cost);
  return {
    ok: true,
    message: `Échange ${RECYCLE_EXCHANGE_TIERS[tier].shortLabel} effectué : -${cost} cubes de ferraille.`,
    data: {
      cards,
      cubesLeft: Number(res.data?.cubes_left ?? 0),
      cost,
      tier,
      category,
      rarity: res.data?.rarity ?? null,
    },
  };
}

export async function repairCard(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const res = await callRpc(
    "select public.repair_card($1::uuid, $2::uuid) as r",
    (id) => [id, str(fd, "card_id")],
    ["/garage", "/garage/inventaire", "/duel", "/duel/organises", "/marketplace"],
  );
  if (res?.ok) return { ok: true, message: "Réparation effectuée sous garantie constructeur." };
  return res;
}

export async function extendWarranty(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const res = await callRpc<{ warranty_duels: number }>(
    "select public.extend_warranty($1::uuid, $2::uuid) as r",
    (id) => [id, str(fd, "card_id")],
    ["/", "/garage", "/garage/inventaire", "/duel", "/duel/organises", "/marketplace"],
  );
  if (res?.ok) return { ok: true, message: `Garantie prolongée : ${res.data?.warranty_duels ?? 0} duels couverts.` };
  return res;
}

// Les decks sont écrits directement (RLS « propriétaire » + trigger validate_deck) : aucune logique de jeu ici.
async function deckWrite(fn: (c: PoolClient, userId: string) => Promise<void>, okMessage?: string, paths: string[] = ["/garage"]): Promise<ActionState> {
  const { user } = await requireUser();
  if (!allowAction(user.id)) return { ok: false, message: TOO_FAST };
  try {
    await withUser(user.id, (c) => fn(c, user.id));
  } catch (e) {
    return { ok: false, message: rpcErrorMessage(e) };
  }
  invalidate(paths);
  return { ok: true, message: okMessage };
}

// Colonne du deck selon la catégorie (valeurs fixes : jamais issues du formulaire).
const SLOT_COLUMN = { moteur: "engine_card_id", boite: "gearbox_card_id", pneus: "tire_card_id" } as const;
type Slot = keyof typeof SLOT_COLUMN;

/**
 * Équipe une carte dans le deck indiqué (remplace uniquement l'emplacement de sa catégorie).
 * Sans deck : en crée un avec uniquement cette carte, les deux autres emplacements restent vides.
 */
export async function equipCard(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const cardId = str(fd, "card_id");
  const deckId = optStr(fd, "deck_id");

  return deckWrite(async (c, uid) => {
    const { rows } = await c.query<{ category: string }>(
      `select t.category from user_cards uc join card_templates t on t.id = uc.template_id
        where uc.id = $1::uuid and uc.owner_id = $2`,
      [cardId, uid],
    );
    const category = rows[0]?.category as Slot | undefined;
    if (!category || !(category in SLOT_COLUMN)) throw new Error("invalid_deck_card");

    const column = SLOT_COLUMN[category];
    if (deckId) {
      const r = await c.query(`update user_decks set ${column} = $3::uuid where owner_id = $1 and id = $2::uuid`, [uid, deckId, cardId]);
      if (r.rowCount === 0) throw new Error("deck_not_found");
      return;
    }

    const existing = await c.query<{ id: string }>(
      "select id from user_decks where owner_id = $1 order by created_at limit 1",
      [uid],
    );
    if (existing.rows[0]) {
      await c.query(`update user_decks set ${column} = $3::uuid where owner_id = $1 and id = $2::uuid`, [uid, existing.rows[0].id, cardId]);
      return;
    }

    await c.query(
      `insert into user_decks (owner_id, name, ${column}) values ($1, 'Deck principal', $2::uuid)`,
      [uid, cardId],
    );
  }, "Carte équipée.", ["/garage", "/garage/inventaire", "/duel", "/duel/organises"]);
}

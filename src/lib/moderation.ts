/** Libellés et formats de modération, partagés entre serveur et écrans. */
export const REPORT_REASONS = {
  pseudo: "Pseudo choquant ou usurpé",
  triche: "Triche ou comptes multiples",
  harcelement: "Harcèlement",
  autre: "Autre",
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

/** Motifs des mouvements de pièces écrits par les fonctions SQL. */
export const COIN_REASONS: Record<string, string> = {
  admin: "Correction d'un administrateur",
  clm_medal: "Contre-la-montre : médaille",
  clm_participation: "Contre-la-montre : participation",
  collector_challenge: "Défi du collectionneur",
  config_pair: "Bonus de configuration",
  daily_quest: "Défi quotidien",
  duel_attack: "Duel : attaque",
  duel_defense: "Duel : défense",
  dyno_medal: "Banc d'essai : médaille",
  dyno_participation: "Banc d'essai : participation",
  leaderboard_monthly: "Prime de classement mensuel",
  leaderboard_weekly: "Prime de classement hebdomadaire",
  market_purchase: "Marketplace : achat",
  market_sale: "Marketplace : vente",
  offer_escrow: "Offre : mise en attente",
  offer_refund: "Offre : remboursement",
  recycle: "Recyclage",
  shop_purchase: "Boutique : achat",
  trade_offer: "Échange : pièces",
  trade_tax: "Échange : taxe",
  warranty_extension: "Extension de garantie",
};

/** Durées proposées ; « illimitee » n'a pas de date de fin. */
export const SUSPENSION_DAYS = { "1": 1, "7": 7, "30": 30, illimitee: null } as const;
export const SUSPENSION_LABELS: Record<keyof typeof SUSPENSION_DAYS, string> = {
  "1": "1 jour",
  "7": "7 jours",
  "30": "30 jours",
  illimitee: "Sans limite",
};

/** `undefined` si la valeur du formulaire n'est pas une durée proposée. */
export function suspensionDays(value: string): number | null | undefined {
  return Object.hasOwn(SUSPENSION_DAYS, value) ? SUSPENSION_DAYS[value as keyof typeof SUSPENSION_DAYS] : undefined;
}

const dateFmt = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });

export function suspensionMessage(s: { until: string | null; reason: string }, contact?: string | null): string {
  const end = s.until ? `jusqu'au ${dateFmt.format(new Date(s.until))}` : "sans limite de durée";
  const reason = s.reason.replace(/[.\s]+$/, "");
  return `Compte suspendu ${end}. Motif : ${reason}.${contact ? ` Pour contester : ${contact}.` : ""}`;
}

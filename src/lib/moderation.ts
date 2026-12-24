/** Libellés et formats de modération, partagés entre serveur et écrans. */
export const REPORT_REASONS = {
  pseudo: "Pseudo choquant ou usurpé",
  triche: "Triche ou comptes multiples",
  harcelement: "Harcèlement",
  autre: "Autre",
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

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

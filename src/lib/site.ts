import "server-only";

const clean = (value: string | undefined) => value?.trim() || null;

/** Adresse publique du site, sans barre finale (APP_URL). */
export function siteUrl(): string {
  const value = clean(process.env.APP_URL)?.replace(/\/+$/, "");
  return value && URL.canParse(value) ? value : "http://localhost:3000";
}

/** Informations légales, lues à l'exécution : rien de personnel dans le dépôt public. */
export function legalInfo() {
  return {
    editor: clean(process.env.LEGAL_EDITOR),
    address: clean(process.env.LEGAL_ADDRESS),
    contact: clean(process.env.LEGAL_CONTACT_EMAIL),
    host: clean(process.env.LEGAL_HOST),
  };
}

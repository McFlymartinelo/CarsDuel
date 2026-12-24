/**
 * L'adresse d'envoi est fournie par le navigateur, donc par le joueur. Seuls les
 * services push des navigateurs sont acceptés : le serveur n'appelle ainsi jamais
 * une adresse interne ni un serveur choisi par un tiers.
 */
const PUSH_HOSTS = [
  "fcm.googleapis.com", // Chrome, Edge Android, Opera, Brave
  "push.services.mozilla.com", // Firefox
  "notify.windows.com", // Edge Windows
  "push.apple.com", // Safari et iPhone
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return PUSH_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

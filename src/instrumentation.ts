import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.NEXT_RUNTIME === "nodejs") {
    (await import("@/lib/startup-checks")).enforceProductionConfig();
  }
}

/** Une ligne JSON par erreur serveur, facile à filtrer chez l'hébergeur. Ni cookie, ni paramètre d'URL. */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const e = error as Error & { digest?: string };
  console.error(
    JSON.stringify({
      level: "error",
      at: new Date().toISOString(),
      digest: e?.digest,
      message: e?.message,
      method: request.method,
      path: request.path.split("?")[0],
      route: context.routePath,
      type: context.routeType,
    }),
  );
};

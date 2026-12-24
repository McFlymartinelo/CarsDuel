"use client";

import { useEffect, useState } from "react";

function label(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${h} h ${pad(m)} min ${pad(s)} s`;
}

/** Décompte jusqu'à la prochaine disponibilité d'un tirage. */
export function PullCountdown({ until }: { until: string }) {
  const [text, setText] = useState<string | null>("…");

  useEffect(() => {
    const tick = () => {
      const left = new Date(until).getTime() - Date.now();
      setText(left > 0 ? label(left) : null);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [until]);

  if (text === null) {
    return <p className="mt-2 text-sm text-emerald-300">Nouveau tirage disponible : rechargez la page.</p>;
  }

  return (
    <p className="mt-2 text-sm text-zinc-300">
      Prochain tirage dans <span className="font-display text-lg font-bold text-amber-300 tabular-nums">{text}</span>
    </p>
  );
}

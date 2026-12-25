"use client";

import { useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { isSoundEnabled, playSound, setSoundEnabled, subscribeSound } from "@/lib/sound";

/** Interrupteur des sons du jeu, mémorisé sur l'appareil. */
export function SoundToggle() {
  // Le serveur ne connaît pas la préférence : il rend l'état par défaut (activé).
  const on = useSyncExternalStore(subscribeSound, isSoundEnabled, () => true);
  const Icon = on ? Volume2 : VolumeX;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        setSoundEnabled(!on);
        // Aperçu immédiat : confirme que le son fonctionne sur l'appareil.
        if (!on) playSound("coins");
      }}
      className="flex min-h-10 w-full items-center gap-2 rounded px-2 py-1 text-left text-zinc-300 hover:bg-zinc-800"
    >
      <Icon size={16} aria-hidden className={on ? "text-amber-300" : "text-zinc-500"} />
      <span className="flex-1">Sons du jeu</span>
      <span aria-hidden className={`text-xs font-semibold ${on ? "text-amber-300" : "text-zinc-500"}`}>{on ? "Activés" : "Coupés"}</span>
    </button>
  );
}

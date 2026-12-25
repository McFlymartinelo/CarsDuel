/**
 * Sons du jeu, entièrement synthétisés avec Web Audio : aucun fichier à charger.
 * À n'appeler que depuis le navigateur (gestionnaires d'événements ou effets).
 * `playSound` ne lève jamais d'erreur et renvoie une fonction qui coupe le son.
 */

const STORAGE_KEY = "carsduel.sound";
const MASTER_LEVEL = 0.55;
/** Au-delà de ce délai, un son resté bloqué par le navigateur n'a plus de sens : on l'abandonne. */
const LATE_MS = 400;

export type SoundRarity = "commune" | "rare" | "tres_rare" | "epique" | "legendaire";

export type SoundName =
  | "light"
  | "go"
  | "race"
  | "breakdown"
  | "win"
  | "lose"
  | "draw"
  | "flip"
  | "reveal"
  | "rumble"
  | "lap"
  | "dyno"
  | "lock"
  | "success"
  | "miss"
  | "coins";

export interface SoundOptions {
  /** Retard avant le début du son, en millisecondes. */
  delay?: number;
  /** Durée de l'accélération (`race`, `dyno`), en millisecondes. */
  duration?: number;
  /** Volume relatif, 1 par défaut. */
  volume?: number;
  /** Hauteur relative, 1 par défaut (distingue les deux moteurs d'un duel). */
  pitch?: number;
  rarity?: SoundRarity;
  /** Ajoute les projections d'eau d'une piste mouillée (`race`). */
  wet?: boolean;
}

type StopSound = () => void;
const noop: StopSound = () => {};

/* ------------------------------ Préférence ------------------------------ */

const listeners = new Set<() => void>();
let enabled: boolean | null = null;

function readPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    // Stockage indisponible : sons activés par défaut.
    return true;
  }
}

export function isSoundEnabled(): boolean {
  if (enabled === null) enabled = readPreference();
  return enabled;
}

function applyPreference(next: boolean) {
  enabled = next;
  // Couper le son agit aussi sur ce qui est en train de jouer.
  if (context && master) master.gain.setTargetAtTime(next ? MASTER_LEVEL : 0, context.currentTime, 0.015);
  listeners.forEach((notify) => notify());
}

export function setSoundEnabled(next: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
  } catch {
    // Stockage indisponible : la préférence ne survivra pas au rechargement.
  }
  applyPreference(next);
}

function onStorage(event: StorageEvent) {
  if (event.key === STORAGE_KEY || event.key === null) applyPreference(readPreference());
}

/** Abonnement compatible avec `useSyncExternalStore` ; suit aussi les autres onglets. */
export function subscribeSound(notify: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/* --------------------------- Contexte audio ----------------------------- */

let context: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getContext(): AudioContext | null {
  if (context) return context;
  if (typeof AudioContext === "undefined") return null;
  // Sans interaction préalable, le navigateur refuserait de démarrer le contexte.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
  try {
    // Safari : ne pas interrompre la musique que le joueur écoute déjà.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "ambient";

    const ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    const output = ctx.createGain();
    output.gain.value = MASTER_LEVEL;
    output.connect(limiter).connect(ctx.destination);

    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;

    // Application mise en arrière-plan : silence immédiat, reprise au retour.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void ctx.suspend().catch(noop);
      else void ctx.resume().catch(noop);
    });

    context = ctx;
    master = output;
    noiseBuffer = buffer;
    return ctx;
  } catch {
    return null;
  }
}

/* ------------------------------- Synthèse ------------------------------- */

/** Un son en cours : ses sources partagent une sortie, ce qui permet de tout couper d'un coup. */
interface Voice {
  ctx: AudioContext;
  out: GainNode;
  /** Instant de départ, dans l'horloge du contexte audio. */
  t: number;
  sources: AudioScheduledSourceNode[];
}

interface ToneOptions {
  freq: number;
  /** Fréquence atteinte en fin de note (glissando). */
  to?: number;
  at?: number;
  dur: number;
  gain: number;
  type?: OscillatorType;
  attack?: number;
}

function envelope(v: Voice, start: number, dur: number, gain: number, attack: number) {
  const node = v.ctx.createGain();
  node.gain.setValueAtTime(0.0001, start);
  node.gain.exponentialRampToValueAtTime(gain, start + attack);
  node.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  node.connect(v.out);
  return node;
}

function tone(v: Voice, { freq, to, at = 0, dur, gain, type = "sine", attack = 0.006 }: ToneOptions) {
  const start = v.t + at;
  const osc = v.ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + dur);
  osc.connect(envelope(v, start, dur, gain, attack));
  osc.start(start);
  osc.stop(start + dur + 0.02);
  v.sources.push(osc);
}

interface NoiseOptions {
  freq: number;
  to?: number;
  at?: number;
  dur: number;
  gain: number;
  filter?: BiquadFilterType;
  q?: number;
  attack?: number;
}

function noise(v: Voice, { freq, to, at = 0, dur, gain, filter = "bandpass", q = 1, attack = 0.005 }: NoiseOptions) {
  const start = v.t + at;
  const source = v.ctx.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  const biquad = v.ctx.createBiquadFilter();
  biquad.type = filter;
  biquad.Q.value = q;
  biquad.frequency.setValueAtTime(freq, start);
  if (to) biquad.frequency.exponentialRampToValueAtTime(to, start + dur);
  source.connect(biquad).connect(envelope(v, start, dur, gain, attack));
  source.start(start);
  source.stop(start + dur + 0.02);
  v.sources.push(source);
}

const CURVE_POINTS = 96;

/** Moteur : harmoniques graves filtrées dont la hauteur suit `rev` (0 → 1) pendant `dur` secondes. */
function engine(v: Voice, dur: number, gain: number, pitch: number, rev: (progress: number) => number) {
  const level = v.ctx.createGain();
  level.gain.setValueAtTime(0.0001, v.t);
  level.gain.exponentialRampToValueAtTime(gain, v.t + 0.08);
  level.gain.setValueAtTime(gain, v.t + Math.max(0.09, dur - 0.05));
  level.gain.exponentialRampToValueAtTime(0.0001, v.t + dur + 0.25);
  level.connect(v.out);

  const curve = (map: (r: number) => number) =>
    Float32Array.from({ length: CURVE_POINTS }, (_, i) => map(Math.max(0, rev(i / (CURVE_POINTS - 1)))));

  const filter = v.ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 2;
  filter.frequency.setValueCurveAtTime(curve((r) => 320 + r * 1500), v.t, dur);
  filter.connect(level);

  const partials: [OscillatorType, number, number][] = [
    ["sawtooth", 1, 0.5],
    ["sawtooth", 1.012, 0.35],
    ["square", 0.5, 0.4],
  ];
  for (const [type, ratio, amount] of partials) {
    const osc = v.ctx.createOscillator();
    const mix = v.ctx.createGain();
    osc.type = type;
    mix.gain.value = amount;
    osc.frequency.setValueCurveAtTime(curve((r) => (58 + r * 175) * ratio * pitch), v.t, dur);
    osc.connect(mix).connect(filter);
    osc.start(v.t);
    osc.stop(v.t + dur + 0.3);
    v.sources.push(osc);
  }
}

/** Régime en dents de scie : il grimpe dans chaque rapport et retombe au passage du suivant. */
const gears = (count: number) => (progress: number) => {
  const position = Math.min(0.9999, progress) * count;
  const gear = Math.floor(position);
  return 0.15 + (gear / count) * 0.45 + (position - gear) * 0.4;
};

/** Même courbe que l'aiguille du banc d'essai (voir DynoGauge). */
const dynoNeedle = (progress: number) =>
  1 - (1 - progress) ** 3 + Math.sin(progress * Math.PI * 4) * (1 - progress) * 0.055;

/** Tour chronométré : l'arrivée dépend du serveur, le moteur tourne donc jusqu'à ce qu'on le coupe. */
const LAP_MAX_S = 20;
const LAP_CYCLE_S = 1.85;
const lapRev = (progress: number) => {
  const cycle = ((progress * LAP_MAX_S) % LAP_CYCLE_S) / LAP_CYCLE_S;
  return cycle < 0.8 ? 0.25 + cycle * 0.8 : 0.89 - (cycle - 0.8) * 3.2;
};

const REVEAL_NOTES: Record<SoundRarity, number[]> = {
  commune: [523],
  rare: [523, 784],
  tres_rare: [523, 659, 988],
  epique: [523, 659, 784, 1047],
  legendaire: [523, 659, 784, 1047, 1319, 1568],
};

const SOUNDS: Record<SoundName, (v: Voice, o: SoundOptions) => void> = {
  light: (v) => tone(v, { freq: 440, dur: 0.16, gain: 0.22, type: "triangle" }),
  go: (v) => tone(v, { freq: 880, dur: 0.45, gain: 0.26, type: "triangle" }),
  race: (v, { duration = 1200, pitch = 1, wet }) => {
    const dur = duration / 1000;
    engine(v, dur, 0.24, pitch, gears(3));
    noise(v, { freq: 900, to: 500, dur: 0.35, gain: 0.07 });
    if (wet) noise(v, { freq: 2600, dur: dur + 0.2, gain: 0.07, filter: "highpass", attack: 0.12 });
  },
  breakdown: (v) => {
    noise(v, { freq: 1800, to: 300, dur: 0.22, gain: 0.5, q: 0.8 });
    for (const [freq, at] of [[311, 0], [467, 0.012], [733, 0.02], [247, 0.13]]) {
      tone(v, { freq, to: freq * 0.86, at, dur: 0.38, gain: 0.13, type: "square", attack: 0.002 });
    }
    noise(v, { freq: 4200, to: 2400, at: 0.18, dur: 1.3, gain: 0.1, filter: "highpass", attack: 0.2 });
  },
  win: (v) => {
    [523, 659, 784, 1047].forEach((freq, i) => {
      const last = i === 3;
      tone(v, { freq, at: i * 0.11, dur: last ? 0.7 : 0.2, gain: 0.2, type: "triangle" });
      tone(v, { freq: freq / 2, at: i * 0.11, dur: last ? 0.6 : 0.18, gain: 0.08, type: "square" });
    });
  },
  lose: (v) => {
    tone(v, { freq: 233, to: 220, dur: 0.3, gain: 0.24, type: "triangle" });
    tone(v, { freq: 175, to: 131, at: 0.26, dur: 0.65, gain: 0.26, type: "triangle" });
  },
  draw: (v) => {
    tone(v, { freq: 440, dur: 0.22, gain: 0.2, type: "triangle" });
    tone(v, { freq: 440, at: 0.2, dur: 0.4, gain: 0.18, type: "triangle" });
  },
  flip: (v) => {
    noise(v, { freq: 700, to: 3200, dur: 0.17, gain: 0.26, q: 1.2, attack: 0.05 });
    noise(v, { freq: 1600, at: 0.18, dur: 0.05, gain: 0.2 });
  },
  reveal: (v, { rarity = "commune" }) => {
    const notes = REVEAL_NOTES[rarity];
    notes.forEach((freq, i) => {
      const tail = 0.35 + notes.length * 0.12;
      tone(v, { freq, at: i * 0.075, dur: tail, gain: 0.15, type: "triangle" });
      if (notes.length > 2) tone(v, { freq: freq * 2, at: i * 0.075, dur: tail * 0.7, gain: 0.04 });
    });
    if (rarity === "epique" || rarity === "legendaire") {
      noise(v, { freq: 5500, to: 9000, at: 0.15, dur: 0.9, gain: 0.05, filter: "highpass", attack: 0.2 });
    }
    if (rarity === "legendaire") {
      tone(v, { freq: 98, to: 49, dur: 0.9, gain: 0.34 });
      for (const freq of [523, 659, 784]) tone(v, { freq, at: 0.5, dur: 1.4, gain: 0.08, type: "triangle", attack: 0.08 });
    }
  },
  rumble: (v) => {
    noise(v, { freq: 90, to: 210, dur: 2.6, gain: 0.5, filter: "lowpass", attack: 0.3 });
    tone(v, { freq: 46, to: 74, dur: 2.6, gain: 0.24, attack: 0.3 });
  },
  lap: (v) => engine(v, LAP_MAX_S, 0.17, 1.1, lapRev),
  dyno: (v, { duration = 1750 }) => engine(v, duration / 1000, 0.22, 1, dynoNeedle),
  lock: (v) => {
    noise(v, { freq: 2400, dur: 0.05, gain: 0.45, attack: 0.001 });
    tone(v, { freq: 1200, to: 700, dur: 0.09, gain: 0.18, type: "square", attack: 0.001 });
  },
  success: (v) => {
    tone(v, { freq: 659, dur: 0.16, gain: 0.18, type: "triangle" });
    tone(v, { freq: 988, at: 0.1, dur: 0.34, gain: 0.2, type: "triangle" });
  },
  miss: (v) => tone(v, { freq: 196, to: 139, dur: 0.2, gain: 0.2, type: "triangle" }),
  coins: (v) => {
    tone(v, { freq: 1319, dur: 0.14, gain: 0.13, type: "triangle" });
    tone(v, { freq: 1760, at: 0.075, dur: 0.45, gain: 0.15, type: "triangle" });
    tone(v, { freq: 3520, at: 0.075, dur: 0.25, gain: 0.03 });
  },
};

/** Certains mini-jeux signalent des erreurs en rafale : on ne les répète pas. */
const MISS_GAP_MS = 180;
let lastMiss = -Infinity;

/** Joue un son si le joueur ne les a pas coupés. La fonction renvoyée l'interrompt sans claquement. */
export function playSound(name: SoundName, options: SoundOptions = {}): StopSound {
  if (typeof window === "undefined" || !isSoundEnabled() || document.hidden) return noop;
  const ctx = getContext();
  if (!ctx || !master) return noop;

  const asked = performance.now();
  if (name === "miss") {
    if (asked - lastMiss < MISS_GAP_MS) return noop;
    lastMiss = asked;
  }

  const destination = master;
  let voice: Voice | null = null;
  let cancelled = false;

  const begin = () => {
    const out = ctx.createGain();
    out.gain.value = options.volume ?? 1;
    out.connect(destination);
    const current: Voice = { ctx, out, t: ctx.currentTime + 0.01 + (options.delay ?? 0) / 1000, sources: [] };
    voice = current;
    SOUNDS[name](current, options);
    let remaining = current.sources.length;
    for (const source of current.sources) {
      source.onended = () => {
        remaining -= 1;
        if (remaining === 0) out.disconnect();
      };
    }
  };

  const start = () => {
    try {
      begin();
    } catch {
      // Un son qui échoue ne doit jamais bloquer le jeu.
    }
  };

  if (ctx.state === "running") {
    start();
  } else {
    // Contexte en veille : un son démarré trop tard serait décalé de l'image, on l'ignore.
    ctx
      .resume()
      .then(() => {
        if (!cancelled && performance.now() - asked < LATE_MS) start();
      })
      .catch(noop);
  }

  return () => {
    if (cancelled) return;
    cancelled = true;
    if (!voice) return;
    const now = ctx.currentTime;
    voice.out.gain.setTargetAtTime(0, now, 0.025);
    for (const source of voice.sources) {
      try {
        source.stop(now + 0.15);
      } catch {
        // Source déjà terminée (anciens Safari).
      }
    }
  };
}

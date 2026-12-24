import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Gift, Layers, Swords, Tag } from "lucide-react";
import { AuthScene } from "@/components/auth/AuthScene";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const FEATURES = [
  { icon: Swords, title: "Duels fantômes", text: "Affronte les voitures des autres pilotes, même quand ils sont hors ligne." },
  { icon: Layers, title: "Près de 300 pièces", text: "Moteurs, boîtes et pneus : trouve l’assemblage qui gagne, sous le soleil ou la pluie." },
  { icon: Tag, title: "Marché entre joueurs", text: "Achète, vends et échange tes cartes pour compléter ta collection." },
  { icon: Gift, title: "Gratuit", text: "Un kit de départ à l’inscription, puis des tirages offerts chaque jour." },
] as const;

/** Accueil public. Un joueur déjà connecté va droit au garage. */
export default async function Home() {
  if (await getCurrentUser()) redirect("/garage");

  return (
    <AuthScene>
      <section className="relative z-[2] m-auto w-full max-w-4xl py-10 text-center">
        <h1 className="font-display text-5xl font-bold uppercase leading-[0.95] text-white sm:text-7xl">
          Monte ta voiture.
          <br />
          <span className="text-amber-400">Gagne tes duels.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-zinc-300">
          CarsDuel est un jeu de cartes automobile : tu collectionnes des pièces, tu composes ta configuration et tu
          défies les autres pilotes.
        </p>
        <div className="mx-auto mt-7 flex max-w-md flex-col gap-3 sm:flex-row">
          <Link href="/auth/inscription" className="auth-cta flex-1">
            Créer mon garage <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link
            href="/auth/login"
            className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl border border-zinc-500 bg-black/40 px-5 font-display text-base font-bold uppercase text-zinc-100 transition hover:border-zinc-300"
          >
            Se connecter
          </Link>
        </div>
        <ul className="mt-12 grid gap-3 text-left sm:grid-cols-2">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3 rounded-xl border border-line bg-panel/90 p-4">
              <Icon size={22} className="mt-0.5 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-bold uppercase leading-tight text-white">{title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-zinc-300">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </AuthScene>
  );
}

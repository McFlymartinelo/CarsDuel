import Link from "next/link";
import { LegalLinks } from "@/components/LegalLinks";
import { Logo } from "@/components/Logo";

/** Coordonnées lues dans l'environnement du serveur, donc jamais figées au build. */
export const dynamic = "force-dynamic";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-4 py-6 sm:px-6">
      <header className="mb-8">
        <Link href="/" className="inline-flex items-center gap-3 font-display text-xl font-bold uppercase">
          <Logo size={36} /> CarsDuel
        </Link>
      </header>
      <main id="contenu" tabIndex={-1} className="legal flex-1 outline-none">
        {children}
      </main>
      <footer className="mt-10 border-t border-line pt-5">
        <LegalLinks />
      </footer>
    </div>
  );
}

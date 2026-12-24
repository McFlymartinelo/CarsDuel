import Link from "next/link";

const LINKS = [
  { href: "/mentions-legales", label: "Mentions légales" },
  { href: "/confidentialite", label: "Confidentialité" },
  { href: "/conditions", label: "Conditions d’utilisation" },
];

export function LegalLinks() {
  return (
    <nav aria-label="Informations légales" className="flex flex-wrap justify-center gap-x-5 text-xs text-zinc-400">
      {LINKS.map(({ href, label }) => (
        <Link key={href} href={href} className="inline-flex min-h-11 items-center hover:text-amber-300">
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Valeur légale, ou rappel bien visible tant qu'elle n'est pas renseignée. */
export function LegalValue({ value }: { value: string | null }) {
  return value ? <>{value}</> : <mark className="rounded bg-amber-500/20 px-1 text-amber-200">à compléter</mark>;
}

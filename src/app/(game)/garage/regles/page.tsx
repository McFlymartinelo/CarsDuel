import type { ReactNode } from "react";
import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Règles du jeu — CarsDuel" };

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4 space-y-3 rounded-xl border border-line bg-panel p-4 sm:p-5">
      <h2 className="font-display text-xl font-bold uppercase tracking-wide text-amber-400">{title}</h2>
      {children}
    </section>
  );
}

const H3 = ({ children }: { children: ReactNode }) => (
  <h3 className="pt-1 font-display text-base font-semibold uppercase tracking-wider text-zinc-200">{children}</h3>
);

const P = ({ children }: { children: ReactNode }) => <p className="text-sm leading-relaxed text-zinc-300">{children}</p>;

const Formula = ({ children }: { children: ReactNode }) => (
  <p className="overflow-x-auto rounded-lg border border-line bg-ink px-3 py-2 font-mono text-sm text-amber-200">{children}</p>
);

const List = ({ items }: { items: ReactNode[] }) => (
  <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-zinc-300 marker:text-zinc-600">
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ul>
);

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <thead className="bg-zinc-900/80 font-display text-xs uppercase tracking-wider text-zinc-400">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line text-zinc-300">
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className={`px-3 py-2 align-top ${j === 0 ? "font-semibold text-white" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const b = (t: string) => <b className="text-white">{t}</b>;

const SUMMARY = [
  ["principe", "Principe général"],
  ["deck", "Deck et raretés"],
  ["duel", "Déroulement du duel"],
  ["pneus", "Pneus et météo"],
  ["bonus", "Cartes bonus"],
  ["economie", "Récompenses et économie"],
  ["rangs", "Classements et rangs"],
  ["clm", "Contre-La-Montre solo"],
  ["banc", "Banc d'essai"],
  ["quotidiens", "Défis quotidiens"],
  ["configs", "Configs Constructeur"],
  ["atelier", "Atelier de reconditionnement"],
];

export default function RulesPage() {
  return (
    <section className="space-y-4">
      <PageHeader
        back
        title="Règles officielles de Cars Duel"
        description="Tout ce qu'il faut savoir pour composer son deck, courir et grimper au classement."
      />

      <nav aria-label="Sommaire" className="flex flex-wrap gap-2">
        {SUMMARY.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-lg border border-line bg-panel px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-white">
            {label}
          </a>
        ))}
      </nav>

      <Section id="principe" title="1. Principe général du jeu">
        <P>
          Cars Duel est un jeu de cartes et de stratégie automobile fondé sur le deck-building mécanique. Chaque mode mobilise les pièces du garage :
        </P>
        <Table
          head={["Mode", "En bref"]}
          rows={[
            ["Affronter au hasard", <>Duel asynchrone contre le fantôme d&apos;un pilote tiré au sort ; l&apos;attaquant subit l&apos;usure et la casse.</>],
            ["Organiser un duel", <>Défi direct entre deux pilotes, tous deux actifs, avec usure et casse.</>],
            ["Contre-La-Montre solo", <>Chrono quotidien sur un circuit tiré au sort, avec trois médailles à viser.</>],
            ["Banc d'essai", <>Test quotidien de configuration, sans usure ni risque de casse.</>],
            ["Défis quotidiens", <>Objectifs du jour à remplir pour gagner des pièces.</>],
            ["Configs Constructeur", <>Défi hebdomadaire : valider des paires moteur + boîte d&apos;un même constructeur.</>],
          ]}
        />
      </Section>

      <Section id="deck" title="2. Composition du deck et raretés">
        <P>Chaque deck valide est obligatoirement composé de {b("trois pièces mécaniques")} :</P>
        <List
          items={[
            <>
              {b("Le Moteur :")} défini par son architecture, sa puissance brute en chevaux (ch), son poids en kilogrammes (kg), son risque initial de casse R0 (%) et sa sensibilité à l&apos;usure delta_R (% par run). Il ne comporte aucune statistique de couple.
            </>,
            <>
              {b("La Boîte de vitesses :")} définie par sa technologie (manuelle, séquentielle, double embrayage ou robotisée), son temps de passage de rapport (ms), son poids (kg), son risque initial de casse R0 (%) et sa sensibilité à l&apos;usure delta_R (% par run).
            </>,
            <>
              {b("Le Train de pneus :")} défini par sa typologie de gomme, son taux d&apos;usure de base par run et sa jauge de gomme restante (de 100 % à 0 %).
            </>,
            <>
              {b("La Carte Bonus (optionnelle en mode Actif et en Contre-La-Montre solo) :")} consommable à usage unique, activé avant le départ et détruit lors du lancement. Les cartes bonus n&apos;ont aucun niveau de rareté. Elles peuvent être vendues sur la Marketplace, mais ne peuvent pas être déposées dans la benne du centre de recyclage.
            </>,
          ]}
        />
        <H3>Échelle de rareté (moteurs et boîtes uniquement)</H3>
        <Table
          head={["Rareté", "Probabilité d'obtention"]}
          rows={[
            ["Commune", "70,0 %"],
            ["Rare", "20,0 %"],
            ["Très rare", "7,0 %"],
            ["Épique", "2,5 %"],
            ["Légendaire", "0,5 %"],
          ]}
        />
      </Section>

      <Section id="duel" title="3. Déroulement du duel et formules">
        <P>Chaque confrontation se déroule en deux phases successives pour tout joueur engagé en statut Actif.</P>

        <H3>Phase 1 : test de fiabilité mécanique (statut Actif)</H3>
        <P>Le moteur puis la boîte de vitesses subissent un contrôle de résistance. La probabilité de rupture (P_casse) est calculée ainsi :</P>
        <Formula>P_casse = max(0 ; (R0 + (runs × delta_R) + Mod_meteo_casse) × Mod_bonus_casse)</Formula>
        <List
          items={[
            <>{b("R0 :")} risque intrinsèque de la pièce (en %).</>,
            <>{b("runs :")} nombre de duels courus par le composant.</>,
            <>{b("delta_R :")} sensibilité à l&apos;usure par duel (en %).</>,
            <>{b("Mod_meteo_casse :")} impact thermique des conditions de piste.</>,
            <>{b("Mod_bonus_casse :")} multiplicateur réducteur (vaut 0,5 si une huile de compétition est active, sinon 1,0).</>,
          ]}
        />
        <P>
          {b("Conséquences d'une casse.")} Un tirage aléatoire uniforme est effectué entre 0 et 100. Si le résultat est inférieur ou égal à P_casse, la pièce casse immédiatement :
        </P>
        <List
          items={[
            <>Le duel se termine sur une {b("défaite instantanée")}.</>,
            <>
              La pièce endommagée reste dans votre {b("inventaire classique")}. Elle ne peut plus être équipée, mais peut être {b("vendue sur la marketplace")} ou déposée au {b("centre de recyclage")} pour produire des cubes de ferraille.
            </>,
            <>
              {b("Garantie constructeur :")} chaque moteur et chaque boîte est garanti pendant un nombre de runs affiché sur sa carte. Tant que la pièce cassée n&apos;a pas dépassé cette garantie, elle peut être {b("réparée gratuitement")} depuis l&apos;inventaire : elle redevient utilisable et son risque de casse repart de R0. La garantie, elle, ne repart pas et continue de se consommer.
            </>,
            <>
              {b("Prolonger la garantie :")} depuis l&apos;inventaire, une seule fois par carte et tant que la garantie n&apos;a pas expiré, il est possible de la prolonger de {b("2 runs")} en échange d&apos;une carte bonus {b("« Révision complète »")} et de {b("5 pièces")}. Une pièce cassée ne peut pas être prolongée.
            </>,
            <>Si la carte bonus {b("« Assistance plateau »")} était engagée, le duel est perdu mais la pièce réintègre directement l&apos;inventaire actif.</>,
          ]}
        />
        <P>
          <i>En mode « Affronter au hasard », le joueur Passif est exempté de la Phase 1.</i>
        </P>

        <H3>Phase 2 : calcul du Score de Performance (SP)</H3>
        <P>Si aucun composant actif ne casse, la confrontation est arbitrée par le calcul du SP de chaque véhicule :</P>
        <ol className="list-decimal space-y-3 pl-5 text-sm text-zinc-300 marker:text-zinc-500">
          <li className="space-y-1.5">
            <span className="text-white">Poids total</span>
            <Formula>Poids_total = Poids_moteur + Poids_boite</Formula>
          </li>
          <li className="space-y-1.5">
            <span className="text-white">Score mécanique</span>
            <Formula>Score_Meca = max(10 ; 100 + (Puissance × 0,55) − (Poids_total × 0,25) − (Temps_passage × 0,05))</Formula>
          </li>
          <li className="space-y-1.5">
            <span className="text-white">Dégradation du grip sous le seuil critique</span>
            <p>
              Tant que la jauge de gomme est supérieure ou égale à 70 %, aucun malus ne s&apos;applique. Dès qu&apos;elle descend sous les 70 %, une pénalité de −1 % est appliquée par tranche complète de 3 % manquante :
            </p>
            <Formula>Malus_usure = floor((70 − Gomme) / 3)</Formula>
          </li>
          <li className="space-y-1.5">
            <span className="text-white">Multiplicateur pneumatique final</span>
            <Formula>Mod_pneus = max(0,10 ; 1,0 + ((Bonus_meteo − Malus_usure) / 100))</Formula>
          </li>
          <li className="space-y-1.5">
            <span className="text-white">Score de Performance final</span>
            <Formula>SP = Score_Meca × Mod_pneus</Formula>
          </li>
        </ol>
        <List
          items={[
            <>{b("Attribution de la victoire :")} le joueur avec le plus haut SP remporte le duel.</>,
            <>
              {b("Égalité parfaite :")} en mode « Affronter au hasard », l&apos;avantage revient au joueur Passif. En mode « Organiser un duel », l&apos;égalité débouche sur un match nul : chaque pilote reçoit {b("5 pièces et 5 XP")}.
            </>,
          ]}
        />
      </Section>

      <Section id="pneus" title="4. Pneumatiques et conditions météo">
        <P>La météo du tracé est tirée au sort au départ parmi quatre situations équiprobables (25 % de chance chacune).</P>

        <H3>Types de gommes et durabilité nominale</H3>
        <Table
          head={["Type de pneu", "Usure par run", "Durée de vie estimée", "Particularité"]}
          rows={[
            ["Route", "−3 %", "33 - 34 duels", "Polyvalent sous toutes conditions météo"],
            ["Sport", "−5 %", "20 duels", "Équilibre adhérence et longévité"],
            ["Pluie", "−7 %", "14 duels", "Profil sculpté spécifique à l'évacuation d'eau"],
            ["Semi-slicks", "−8 %", "12 - 13 duels", "Très haute performance sur piste sèche"],
            ["Slicks", "−10 %", "10 duels", "Adhérence piste absolue sur sol sec"],
          ]}
        />
        <P>
          <i>Dès qu&apos;un train de pneus atteint 0 % de gomme, il est détruit et inutilisable. Le deck est verrouillé tant qu&apos;un nouveau pneu n&apos;est pas monté.</i>
        </P>

        <H3>Impact de la météo sur les composants</H3>
        <Table
          head={["Météo", "Moteur", "Boîte", "Pneus (perf / usure par run)"]}
          rows={[
            [
              "Piste sèche et chaude",
              "+1,0 % casse (surchauffe)",
              "+0,5 % casse",
              "Slicks +20 % / −10 % · Semi-slicks +12 % / −8 % · Sport +5 % / −5 % · Route 0 % / −3 % · Pluie −30 % / −14 % (usure doublée)",
            ],
            [
              "Piste sèche et froide",
              "0,0 % casse",
              "0,0 % casse",
              "Slicks +10 % / −10 % · Semi-slicks +7 % / −8 % · Sport +3 % / −5 % · Route 0 % / −3 % · Pluie −20 % / −10,5 % (usure ×1,5)",
            ],
            [
              "Piste humide et chaude",
              "0,0 % casse",
              "0,0 % casse",
              "Usure divisée par 2 hors pluie : Pluie +25 % / −7 % · Route 0 % / −1,5 % · Sport −15 % / −2,5 % · Semi-slicks −35 % / −4,0 % · Slicks −60 % / −5,0 %",
            ],
            [
              "Piste humide et froide",
              "−1,0 % casse (refroidissement)",
              "0,0 % casse",
              "Usure divisée par 2 hors pluie : Pluie +20 % / −7 % · Route 0 % / −1,5 % · Sport −20 % / −2,5 % · Semi-slicks −45 % / −4,0 % · Slicks −70 % / −5,0 %",
            ],
          ]}
        />
      </Section>

      <Section id="bonus" title="5. Les cartes bonus">
        <P>Consommables d&apos;appui utilisables par un joueur en statut Actif en duel, ainsi qu&apos;au lancement d&apos;un tour de Contre-La-Montre solo (mêmes effets) :</P>
        <List
          items={[
            <>{b("« Révision express » :")} gèle l&apos;usure du moteur pour la course (le compteur de runs ne s&apos;incrémente pas).</>,
            <>{b("« Vidange de boîte » :")} gèle l&apos;usure de la boîte pour la course (le compteur de runs ne s&apos;incrémente pas).</>,
            <>{b("« Révision complète » :")} gèle simultanément l&apos;usure du moteur et de la boîte de vitesses.</>,
            <>{b("« Huile moteur de compétition » :")} multiplie par 0,5 le risque de casse calculé du moteur sur ce run.</>,
            <>{b("« Huile de boîte compétition » :")} multiplie par 0,5 le risque de casse calculé de la boîte sur ce run.</>,
            <>{b("« Assistance plateau » :")} en cas d&apos;échec au test de casse, le duel est perdu (ou le tour du Contre-La-Montre n&apos;est pas bouclé) mais le composant cassé réintègre directement l&apos;inventaire au lieu d&apos;être détruit.</>,
          ]}
        />
      </Section>

      <Section id="economie" title="6. Récompenses, tirages et recyclage">
        <H3>Barème de gains par duel</H3>
        <P>
          Les gains en pièces et les points d&apos;expérience (XP) accordés suivent le même barème de base, mais seul le montant en
          pièces est ensuite multiplié par le coefficient de rang (voir section 7). L&apos;XP n&apos;est jamais multipliée.
        </P>
        <Table
          head={["Statut", "Issue", "Pièces", "XP", "Modalités"]}
          rows={[
            ["Actif", "Victoire", "+10", "+10", "Décompte complet de l'usure"],
            ["Actif", "Défaite", "+2", "+2", "Décompte complet de l'usure"],
            ["Passif (hasard)", "Victoire", "+4", "+4", "Plafonné aux 5 premiers duels subis par jour"],
            ["Passif (hasard)", "Défaite", "+1", "+1", "Plafonné aux 5 premiers duels subis par jour"],
          ]}
        />
        <P>
          <i>Au-delà des 5 premiers duels subis par jour en mode passif, les courses s&apos;inscrivent dans l&apos;historique sans attribuer de pièces ni d&apos;XP.</i>
        </P>
        <P>
          {b("Duels organisés :")} les gains sont limités à {b("5 duels par jour avec un même pilote")} et {b("20 au total")}
          {" "}(réinitialisation à minuit, heure de Paris). Au-delà, le duel se court avec usure et casse, mais sans pièces ni XP.
          Si la configuration du demandeur est incomplète au moment d&apos;accepter, le duel est annulé et ne rapporte rien.
        </P>

        <H3>Les tirages gratuits</H3>
        <List
          items={[
            <>{b("Tirage quotidien :")} offre 3 cartes Bonus chaque jour (réinitialisation à minuit, heure de Paris).</>,
            <>{b("Tirage hebdomadaire :")} offre 1 pièce mécanique (un Moteur ou une Boîte, selon la grille de rareté) chaque semaine.</>,
          ]}
        />

        <H3>La Marketplace joueurs</H3>
        <List
          items={[
            <>Marché d&apos;occasion libre entre pilotes : vente de moteurs, boîtes et pneus (neufs ou usagés). Les cartes bonus ne peuvent pas y être proposées.</>,
            <>{b("Prix minimum :")} une annonce comme une offre doit être d&apos;au moins 10 pièces.</>,
            <>{b("Séquestre automatique :")} la pièce mise en vente est immobilisée et ne peut pas être engagée en duel tant qu&apos;elle est en vente.</>,
            <>
              {b("Frais de vente de 10 % :")} une retenue de 10 % est prélevée sur le montant encaissé par le vendeur (gain net = floor(Prix × 0,90)). Cette commission freine la spéculation artificielle et l&apos;achat/revente immédiat.
            </>,
          ]}
        />

        <H3>Le centre de recyclage</H3>
        <P>
          Depuis le garage, le centre de recyclage transforme les moteurs, boîtes et pneus inutilisés en{" "}
          {b("cubes de ferraille")}. Les cartes bonus ne peuvent jamais entrer dans la benne.
        </P>
        <Table
          head={["Catégorie", "Poids pris en compte"]}
          rows={[
            ["Moteur", "Poids réel (kg)"],
            ["Boîte de vitesses", "Poids réel (kg)"],
            ["Pneus", "4 kg par carte"],
            ["Moteur ou boîte reconditionnés à l'atelier", "0 kg"],
          ]}
        />
        <P>Le poids total de la benne détermine le nombre de cubes produits :</P>
        <Formula>Cubes = floor(Poids_total_kg / 10)</Formula>
        <List
          items={[
            <>Moins de 10 kg : {b("0 cube")} ; de 10 à 19 kg : {b("1 cube")} ; de 20 à 29 kg : {b("2 cubes")}, etc.</>,
            <>L&apos;état d&apos;usure ou de casse ne change pas le poids : 1 kg de métal reste 1 kg de métal.</>,
            <>Le bouton de recyclage reste désactivé tant que la benne pèse moins de 10 kg.</>,
            <>Confirmer le recyclage détruit définitivement toutes les cartes de la benne et crédite les cubes sur le profil.</>,
            <>{b("Échanges :")} trois paliers de tirage contre des cubes de ferraille — Standard (25 cubes), Amélioré (50 cubes) et Prestige (100 cubes). Chaque palier affiche sa table de rareté ; la pièce obtenue est neuve (100 % garantie, 0 run), de la catégorie choisie (moteur ou boîte) et rejoint directement l&apos;inventaire.</>,
          ]}
        />
      </Section>

      <Section id="rangs" title="7. Classements et rangs">
        <P>Les compteurs de rang sont réinitialisés le premier jour de chaque mois à 00:00:00 (heure de Paris).</P>
        <Table
          head={["Rang", "XP mensuel requis", "Multiplicateur de pièces"]}
          rows={[
            ["Niveau 1 · Rookie", "0 - 119 XP", "×1"],
            ["Niveau 2 · Amateur de Paddock", "120 - 299 XP", "×1,5"],
            ["Niveau 3 · Pro de la Config", "300 - 599 XP", "×2"],
            ["Niveau 4 · Pilote d'Élite", "600 - 889 XP", "×2,5"],
            ["Niveau 5 · Légende de la Piste", "890 XP et +", "×3"],
          ]}
        />
        <P>
          Le {b("multiplicateur de pièces")} du rang atteint sur l&apos;XP du mois s&apos;applique aux {b("récompenses en pièces")}{" "}
          obtenues après l&apos;obtention du rang : duels (attaque comme défense), Contre-La-Montre, Banc d&apos;essai, Configs
          Constructeur, ainsi que les primes de classement hebdomadaires et mensuelles. Le montant est arrondi à la pièce.
          Il ne multiplie jamais l&apos;XP et n&apos;a aucun effet rétroactif sur les gains déjà versés. Il est figé sur l&apos;XP du mois
          au moment du versement.
        </P>
        <H3>Classements calendaires (fuseau Europe/Paris)</H3>
        <List
          items={[
            <>{b("Classement hebdomadaire :")} cumul de l&apos;XP du lundi 00:00:00 au dimanche 23:59:59.</>,
            <>{b("Classement mensuel :")} cumul de l&apos;XP du premier jour du mois à 00:00:00 au dernier jour à 23:59:59.</>,
          ]}
        />
      </Section>

      <Section id="clm" title="8. Contre-La-Montre solo">
        <P>
          Un circuit et une météo sont tirés au sort pour chaque jour calendaire (heure de Paris). Le tirage change à minuit.
          Les participations sont illimitées, mais chaque tentative consomme réellement la gomme des pneus, fait avancer la
          garantie et expose le moteur et la boîte aux mêmes tests de casse que les duels.
        </P>
        <H3>Calcul du chrono</H3>
        <Formula>Temps_sec = T_base − ((SP_final / 10) × K_circuit) + Aléa</Formula>
        <List
          items={[
            <>{b("T_base :")} temps de référence du circuit, affiché dans le défi du jour.</>,
            <>{b("K_circuit :")} coefficient de sensibilité du tracé au Score de Performance.</>,
            <>{b("Aléa :")} bruit de pilotage uniforme entre −0,750 s et +0,750 s.</>,
            <>Le chrono ne peut jamais descendre sous {b("15 secondes")}, et il est affiché au format course MM&apos;SS.mmm&quot;.</>,
          ]}
        />
        <H3>Médailles et récompenses</H3>
        <Table
          head={["Médaille", "Condition", "Pièces"]}
          rows={[
            ["Or", "SP final ≥ 290", "+100"],
            ["Argent", "SP final ≥ 200", "+50"],
            ["Bronze", "SP final ≥ 110", "+20"],
          ]}
        />
        <List
          items={[
            <>Chaque médaille ne peut être remportée qu&apos;une fois par jour sur le circuit actif.</>,
            <>{b("Cascade :")} décrocher l&apos;Or verse automatiquement l&apos;Or, l&apos;Argent et le Bronze encore disponibles. Décrocher l&apos;Argent verse l&apos;Argent et le Bronze.</>,
            <>Le premier tour bouclé du jour rapporte une {b("prime de participation de 10 pièces")}, quel que soit le chrono.</>,
            <>Le classement du circuit ne conserve que le {b("meilleur temps personnel (Personal Best)")} du pilote.</>,
            <>
              {b("Carte bonus :")} optionnelle, à choisir avant le lancement du tour. Elle est consommée au départ et produit les mêmes effets qu&apos;en duel (voir section 5).
            </>,
          ]}
        />
      </Section>

      <Section id="banc" title="9. Banc d'essai">
        <P>
          Le banc d&apos;essai propose un défi technique renouvelé chaque jour à minuit (UTC). Il se joue dans un {b("environnement de test certifié")} : aucun risque,
          aucune contrepartie.
        </P>
        <H3>Contraintes du défi</H3>
        <P>
          Le défi impose des contraintes sur le deck (type de pneus, puissance maximale, poids total ou poids d&apos;une pièce maximum, temps de passage minimum).
          Une configuration qui ne les respecte pas ne peut pas être lancée : les contraintes non satisfaites sont signalées en rouge dans la fenêtre du défi.
        </P>
        <H3>Calcul du passage</H3>
        <P>
          Le passage produit un Score de Performance (SP) calculé selon la même logique que la phase 2 des duels : puissance, poids, temps de passage,
          type de pneus de la météo du jour et gomme restante du train monté.
        </P>
        <List
          items={[
            <>{b("0 % d'usure")} de pneus et {b("0 % de risque de casse")} mécanique.</>,
            <>Aucune garantie consommée et {b("relances illimitées")} : votre garage ne subit aucune contrepartie.</>,
            <>Aucune carte bonus n&apos;est utilisable au banc d&apos;essai.</>,
            <>Le meilleur SP de la journée est conservé comme record personnel.</>,
          ]}
        />
        <H3>Médailles et récompenses</H3>
        <P>
          Les seuils de SP à atteindre sont affichés dans le défi du jour. Chaque médaille ne peut être remportée qu&apos;une fois par jour, avec la même cascade
          que le Contre-La-Montre : décrocher l&apos;Or verse aussi l&apos;Argent et le Bronze encore disponibles.
        </P>
        <Table
          head={["Médaille", "Pièces (et XP)"]}
          rows={[
            ["Or", "+100"],
            ["Argent", "+50"],
            ["Bronze", "+20"],
          ]}
        />
        <List
          items={[
            <>Le premier passage du jour rapporte une {b("prime de participation de 10 pièces")}, quel que soit le SP obtenu.</>,
          ]}
        />
      </Section>

      <Section id="quotidiens" title="10. Défis quotidiens">
        <P>
          Trois défis sont proposés chaque jour, renouvelés à minuit (heure de Paris). Le défi {b("« Pointage au paddock »")} est toujours présent ;
          les deux autres sont tirés au sort parmi la liste ci-dessous. Chaque défi terminé se récupère manuellement et rapporte {b("5 pièces")}.
        </P>
        <Table
          head={["Défi", "Objectif"]}
          rows={[
            ["Pointage au paddock", "Se connecter."],
            ["Vérification des niveaux", "Ouvrir son inventaire."],
            ["Coup d'œil sur l'étal", "Visiter la boutique."],
            ["Seconde vie", "Placer une carte dans la benne du centre de recyclage."],
            ["Échauffement", "Terminer un duel."],
            ["La routine", "Participer à 2 duels."],
            ["En mode turbo", "Participer à 3 duels."],
            ["Viser le sommet", "Tenter une attaque sur un adversaire."],
            ["Tenir la position", "Subir un duel en défense."],
            ["Consommation interne", "Utiliser une carte bonus pendant un duel."],
            ["Coup de boost", "Faire 2 duels avec une carte bonus."],
            ["Préventif", "Faire un duel avec des pneus à 90 % de gomme restante minimum."],
            ["Regarder le sommet", "Consulter le leaderboard."],
            ["Regarder la vitrine", "Consulter la Marketplace."],
            ["Pilote matinal", "Lancer un duel avant midi."],
            ["Pilote nocturne", "Lancer un duel entre 20 h et 23 h 59."],
            ["Le rebond", "Lancer un duel juste après une défaite."],
            ["La passe de deux", "Gagner un duel en attaque."],
            ["Résistance", "Gagner un duel en défense."],
            ["Séance d'essais", "Faire un passage au banc d'essai."],
          ]}
        />
      </Section>

      <Section id="configs" title="11. Configs Constructeur">
        <P>
          Chaque semaine, une énigme désigne un constructeur sans jamais citer son nom (« La marque au lion », « Les quatre anneaux »…).
          Pour la résoudre, équipez dans {b("Ma config")} un {b("moteur")} et une {b("boîte")} appartenant tous deux à ce constructeur, puis lancez l&apos;analyse.
        </P>
        <List
          items={[
            <>{b("Récompense :")} +20 pièces et +20 XP par paire inédite validée.</>,
            <>{b("Unicité :")} une même paire (moteur + boîte) ne rapporte qu&apos;une fois par semaine. Plusieurs paires différentes peuvent être validées.</>,
            <>{b("Aucun risque :")} l&apos;analyse ne consomme ni usure, ni garantie, ni risque de casse.</>,
            <>{b("Rotation :")} le défi change chaque lundi à 00:00 UTC, le compteur repart de zéro et toutes les paires redeviennent valables. Un constructeur peut revenir plusieurs fois.</>,
            <>{b("Teaser :")} la popup affiche l&apos;énigme de la semaine suivante pour anticiper ses pièces.</>,
          ]}
        />
      </Section>

      <Section id="atelier" title="12. Atelier de reconditionnement">
        <P>
          Depuis la page {b("Jouer")}, l&apos;atelier de reconditionnement propose des parcours de mini-jeux pour
          dépanner un garage à court de pièces. Aucune pièce, aucun cube ni aucune garantie n&apos;est consommé : les
          parcours sont {b("gratuits et illimités")}, et une pièce de secours peut être gagnée {b("une fois par jour et par catégorie")}.
        </P>
        <Table
          head={["Parcours", "Étapes tirées au sort", "Récompense de secours"]}
          rows={[
            ["Moteur commun", "6 mini-jeux parmi 16", "1 moteur commun aléatoire"],
            ["Boîte commune", "5 mini-jeux parmi 15", "1 boîte commune aléatoire"],
            ["Pneu Route", "4 mini-jeux parmi 14", "1 pneu Route neuf (100 % de gomme)"],
          ]}
        />
        <P>
          <i>
            Les moteurs et boîtes reconditionnés arrivent neufs (0 run) mais sans garantie constructeur : une fois
            cassés, ils ne peuvent pas être réparés gratuitement.
          </i>
        </P>

        <H3>Déroulement d&apos;un parcours</H3>
        <List
          items={[
            <>Les étapes et leur ordre sont {b("tirés au sort à chaque parcours")} : deux tentatives ne se ressemblent pas.</>,
            <>Chaque étape affiche sa consigne ; le mini-jeu se valide dès que l&apos;objectif est atteint.</>,
            <>
              Une erreur ne bloque pas la progression : elle coûte {b("6 % de qualité")}. La qualité part de 100 % et
              ne descend pas sous 0 %.
            </>,
            <>
              La qualité finale donne {b("1 à 3 étoiles")} : 3 à partir de 90 %, 2 à partir de 70 %, 1 en dessous.
              Elle n&apos;influence ni la récompense ni la rareté de la pièce : c&apos;est un score personnel.
            </>,
            <>Fermer la fenêtre ou abandonner en cours de route annule le parcours et ne verse rien.</>,
          ]}
        />

        <H3>Attribution de la récompense</H3>
        <List
          items={[
            <>
              La récompense se demande avec le bouton {b("« Valider le parcours »")}, une fois la dernière étape
              terminée. C&apos;est à cet instant que le serveur contrôle l&apos;éligibilité.
            </>,
            <>
              Elle n&apos;est versée que si votre inventaire ne contient {b("aucune carte de cette catégorie")} (hors
              cartes détruites) ; pour les pneus, un train compte tant qu&apos;il lui reste au moins 1 % de gomme.
            </>,
            <>
              Une seule récompense par catégorie et {b("par jour")} (réinitialisation à minuit, heure de Paris).
            </>,
            <>
              Sinon le parcours se termine sans récompense : la vignette passe en {b("« Jeu libre »")} et reste jouable
              pour le plaisir.
            </>,
            <>
              Le moteur ou la boîte reçu est de {b("rareté commune")}, tiré au hasard dans le catalogue ; le pneu est
              toujours un {b("pneu Route neuf")}.
            </>,
            <>
              Une pièce reconditionnée s&apos;équipe, s&apos;use et casse comme les autres, puis peut être vendue sur la
              Marketplace ou déposée au centre de recyclage. Un moteur ou une boîte reconditionnés y pèsent {b("0 kg")} : ils ne donnent aucun cube.
            </>,
          ]}
        />
      </Section>
    </section>
  );
}

// ŽRAVÉ KOULE – sdílené konstanty a vlastnosti (traity). Stejný soubor používá server (Node) i prohlížeč.
export const TPS = 30;
export const WORLD = 5000;
export const MAXC = 16;                 // nejvíc buněk jednoho hráče
export const START_M = 14;
export const SPLIT_MIN = 36, EJECT_MIN = 32, EJECT_COST = 16, EJECT_GAIN = 12;
export const PEL_N = 2600, VIR_N = 16, VIR_M = 100, VIR_MAX = 26;
export const EAT_RATIO = 1.25;
export const MAX_HUMANS = 12, TARGET_POP = 14;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const radius = (m) => 6.5 * Math.sqrt(m);
export const speedOf = (m) => 660 * Math.pow(m, -0.3);
/** Přiblížení kamery podle celkové hmoty (jako v agar.io: čím větší, tím víc vidíš). */
export const scaleOf = (totalMass) => Math.pow(Math.min(70 / radius(Math.max(totalMass, 1)), 1), 0.45);
export const mergeTicks = (m, fast) => Math.round(TPS * clamp(10 + 0.02 * m, 10, 28) * (fast ? 0.5 : 1));

/** Speciální vlastnosti: pasivka je pořád zapnutá, schopnost se spouští klávesou Q / tlačítkem. cd = čekání v sekundách. */
export const TRAITS = [
  { id: 'dash', n: 'Šipka', p: 'O 8 % rychlejší.', a: 'Výpad: na chvilku obrovský sprint ke kurzoru (stojí 4 % hmoty).', cd: 9, c: '#ffd24a' },
  { id: 'tank', n: 'Obr', p: 'Začíná větší. Sníst tě jde až když je soupeř 1,45× těžší. Je o 8 % pomalejší.', a: 'Pancíř: 3,5 s tě nikdo nesní, ale jsi pomalejší.', cd: 20, c: '#9aa7b4' },
  { id: 'toxic', n: 'Jedovatka', p: 'Kdo tě sní, přijde o 30 % toho, co získal.', a: 'Jedové spory: vystřelí 6 jedovatých kuliček (stojí 8 % hmoty).', cd: 14, c: '#b45cff' },
  { id: 'magnet', n: 'Magnet', p: 'Slabě přitahuje jídlo kolem sebe.', a: 'Pulz: na 1,5 s stáhne jídlo z velké dálky.', cd: 15, c: '#ff5a5a' },
  { id: 'ghost', n: 'Přízrak', p: 'Hmota ti ubývá o 40 % pomaleji.', a: 'Neviditelnost: 4 s tě nikdo nevidí (jen zblízka), ale nemůžeš žrát hráče.', cd: 18, c: '#cfd8ff' },
  { id: 'frost', n: 'Mráz', p: 'Soupeři těsně u tebe jsou o 10 % pomalejší.', a: 'Mrazivý pulz: na 2,5 s zpomalí soupeře kolem tebe na 45 %.', cd: 14, c: '#6ad7ff' },
  { id: 'vamp', n: 'Upír', p: 'Za sežraného hráče dostaneš o 25 % víc, ale hmota ti ubývá o 25 % rychleji.', a: 'Vysátí: soupeřům kolem ubere 8 % hmoty, polovinu dostaneš ty.', cd: 15, c: '#e0364f' },
  { id: 'burst', n: 'Bouchač', p: 'Buňky se spojují 2× rychleji.', a: 'Výbuch: každá velká buňka se rozletí na 4 kusy.', cd: 13, c: '#ff9a3a' },
];
export const traitIdx = (id) => TRAITS.findIndex((t) => t.id === id);
export const TR = Object.fromEntries(TRAITS.map((t, i) => [t.id, i]));
export const HUES = [0, 28, 48, 90, 140, 170, 195, 220, 255, 285, 315, 340];
export const BOT_NAMES = ['Kulička', 'Žrout', 'Bublina', 'Pecka', 'Špuntík', 'Mlsoun', 'Kapka', 'Obluda', 'Cvrnk', 'Hroch', 'Brouk', 'Švanda', 'Knedlík', 'Míček', 'Kopeček', 'Čmelák', 'Rosnička', 'Bonbón', 'Kulišák', 'Šneček'];
export const BOT_LEVELS = ['Nováček', 'Lovec', 'Stín'];

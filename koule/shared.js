// ŽRAVÉ KOULE – společná data pro server i klienta (konstanty, traity, vylepšení, skiny).
// Tenhle soubor musí být na serveru (koule/shared.js) i na webu (koule/shared.js) stejný.

export const WORLD = 6000;
export const TAU = Math.PI * 2;
export const MAX_CELLS = 16;
export const START_MASS = 20;
export const PELLETS = 1400;
export const VIRUSES = 22;
export const TICK = 0.05;                       // krok simulace na serveru (20× za sekundu)
export const MAX_HUMANS = 4;                    // nejvíc lidí v jedné místnosti, zbytek doplní boti
export const LEVELS = [150, 320, 600, 1000, 1600, 2500, 3800, 5800, 8500];

// boti: kolik hráčů je v aréně celkem (lidé + boti) a jak jsou šikovní
export const DIFF = {
  easy:   { pop: 19, skill: 0.55, name: 'Lehká' },
  normal: { pop: 25, skill: 0.78, name: 'Střední' },
  hard:   { pop: 31, skill: 0.97, name: 'Těžká' },
};

export const rad = (m) => 7 * Math.sqrt(m);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// bitová maska účinků (posílá se v každém snímku)
export const FX_KEYS = ['dash', 'shield', 'phase', 'magnet', 'hunger', 'drain', 'poison', 'slow'];

// traity: pasivní bonus (p) + aktivní schopnost na E (cd = nabíjení v sekundách). Kód schopností je v sim.js.
export const TRAITS = {
  sprint: { name: 'Šprinter', icon: '⚡', cd: 10, p: { speed: 1.15 },
    pas: '+15 % rychlosti.', act: 'Šup – na 1,6 s skoro dvojnásobná rychlost.' },
  tank: { name: 'Obr', icon: '🛡️', cd: 25, p: { speed: 0.92, decay: 0.4, start: 1.5 },
    pas: 'Start s 1,5× hmotností, hmotnost ubývá o 60 % pomaleji, ale jsi o 8 % pomalejší.', act: 'Hradba – 3,5 s tě nikdo nesní.' },
  magnet: { name: 'Magnet', icon: '🧲', cd: 18, p: { magnet: 140 },
    pas: 'Kuličky v okolí tě samy přitahují.', act: 'Vír – 5 s obrovský dosah magnetu.' },
  toxic: { name: 'Jedovatý', icon: '☣️', cd: 20, p: { poison: true },
    pas: 'Kdo tě sní, je otrávený (zpomalený) a dostane o 20 % méně hmoty.', act: 'Toxický oblak – 7 s oblak, který cizím koulím ubírá hmotnost a zpomaluje je.' },
  ghost: { name: 'Duch', icon: '👻', cd: 22, p: { virusImmune: true, speed: 1.05 },
    pas: 'Viry ti neublíží, +5 % rychlosti.', act: 'Fáze – 3 s procházíš ostatními (nikdo tě nesní, ty také nikoho).' },
  hunter: { name: 'Lovec', icon: '🎯', cd: 9, p: { eat: 1.15, showPrey: true },
    pas: 'Sníš i koule jen 1,15× menší (jinak 1,25×). Kořist svítí zeleně, hrozby červeně.', act: 'Výpad – prudký skok směrem ke kurzoru.' },
  glutton: { name: 'Žrout', icon: '🍔', cd: 20, p: { pellet: 1.4 },
    pas: 'Kuličky ti dávají o 40 % víc hmoty.', act: 'Hlad – 6 s větší dosah jedení a dvojnásobná výživa z kuliček.' },
  vamp: { name: 'Upír', icon: '🧛', cd: 22, p: { vamp: 0.15, decay: 1.4 },
    pas: 'Z každé sežrané koule máš +15 % navíc, ale hmotnost ti ubývá o 40 % rychleji.', act: 'Kousnutí – 5 s vysáváš hmotnost každé cizí kouli, které se dotkneš.' },
};
export const TRAIT_KEYS = Object.keys(TRAITS);

// vylepšení, která se vybírají při nové úrovni
export const PERKS = [
  { id: 'speed', name: 'Rychlé nohy', icon: '🏃', desc: '+8 % rychlosti', max: 5 },
  { id: 'slowdecay', name: 'Hustý tuk', icon: '🧈', desc: 'Hmotnost ubývá o 30 % pomaleji', max: 3 },
  { id: 'greed', name: 'Chamtivost', icon: '🍬', desc: '+25 % hmoty z kuliček', max: 4 },
  { id: 'stomach', name: 'Silný žaludek', icon: '🦖', desc: 'Sníš o 4 % menší koule', max: 3 },
  { id: 'merge', name: 'Rychlé spojení', icon: '🔗', desc: 'Rozdělené části se spojí o 30 % dřív', max: 3 },
  { id: 'cd', name: 'Rychlé nabíjení', icon: '🔋', desc: 'Schopnost se nabíjí o 20 % rychleji', max: 3 },
  { id: 'magnet', name: 'Magnetismus', icon: '🧲', desc: 'Přitahuješ kuličky z dálky', max: 3 },
  { id: 'splitpow', name: 'Silný odraz', icon: '💥', desc: 'Rozdělení tě vystřelí o 20 % dál', max: 3 },
  { id: 'revive', name: 'Druhá šance', icon: '❤️', desc: 'Jednou za život přežiješ sežrání (40 % hmoty + štít)', max: 1 },
];
export const PERK_BY = Object.fromEntries(PERKS.map((p) => [p.id, p]));

// skiny (kreslí je klient; tady jen id, jméno a cena)
export const SKINS = [
  { id: 'plain', name: 'Hladká', price: 0 },
  { id: 'shine', name: 'Lesklá', price: 0 },
  { id: 'stripes', name: 'Pruhy', price: 150 },
  { id: 'dots', name: 'Puntíky', price: 150 },
  { id: 'camo', name: 'Maskáč', price: 300 },
  { id: 'rainbow', name: 'Duha', price: 400 },
  { id: 'galaxy', name: 'Galaxie', price: 500 },
  { id: 'smile', name: 'Úsměv', price: 250 },
  { id: 'devil', name: 'Čertík', price: 250 },
  { id: 'frog', name: 'Žába', price: 250 },
  { id: 'cat', name: 'Kočka', price: 250 },
  { id: 'alien', name: 'Vetřelec', price: 350 },
  { id: 'skull', name: 'Lebka', price: 350 },
  { id: 'fire', name: 'Oheň', price: 500 },
  { id: 'crown', name: 'Král', price: 800 },
];
export const SKIN_IDS = SKINS.map((s) => s.id);
export const SKIN_BY = Object.fromEntries(SKINS.map((s) => [s.id, s]));
export const FREE_SKINS = ['plain', 'shine'];
export const HUES = [0, 22, 45, 80, 150, 175, 200, 230, 275, 320];

export const BOT_NAMES = ['Žravoun', 'Kulička', 'Bublinka', 'Mrkvák', 'Dort', 'Hladovec', 'Pepa', 'Koblih', 'Slimák', 'Ňam', 'Blob',
  'Špenát', 'Knedlík', 'Cuketa', 'Rampouch', 'Lupík', 'Šnek', 'Brambor', 'Gulášek', 'Vlk', 'Mamut', 'Pirát', 'Šmoula', 'Dráček',
  'Pidi', 'Obr Dobr', 'Kapka', 'Raketa', 'Mlsoun', 'Žížala', 'Rohlík', 'Bobík', 'Čokoláda', 'Tornádo', 'Medvěd', 'Kočkodan',
  'Ninja', 'Velryba', 'Hroch', 'Zmrzka'];

/** Odměna v coinech za jeden život (největší hmotnost / 10 + 5 za každého sežraného). */
export const rewardFor = (peak, kills) => Math.floor(peak / 10) + kills * 5;

/** Úpravy hráče podle traitu a vylepšení (rychlost, úbytek hmoty, dosah magnetu…). */
export function modFor(trait, perks) {
  const t = (TRAITS[trait] || TRAITS.sprint).p, L = (k) => (perks && perks[k]) || 0;
  return {
    speed: (t.speed || 1) * Math.pow(1.08, L('speed')),
    decay: (t.decay || 1) * Math.pow(0.7, L('slowdecay')),
    pellet: (t.pellet || 1) * (1 + 0.25 * L('greed')),
    eat: Math.max(1.08, (t.eat || 1.25) - 0.04 * L('stomach')),
    merge: Math.pow(0.7, L('merge')),
    cd: Math.pow(0.8, L('cd')),
    magnet: (t.magnet || 0) + 70 * L('magnet'),
    split: 1 + 0.2 * L('splitpow'),
    start: t.start || 1,
    virusImmune: !!t.virusImmune, poison: !!t.poison, vamp: t.vamp || 0, showPrey: !!t.showPrey,
  };
}

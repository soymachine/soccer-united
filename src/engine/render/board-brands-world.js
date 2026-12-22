// board-brands-world.js — U67 (D-U67-4): the advertisers of five countries, from the corner bar to the big companies, and
// the exclusive set of the European nights. Every name is invented; each country advertises in its own language, Europe
// only in English. The look grows with the money: hand-painted boards → a small mark → colour and pattern → big type.
//
//   LADDER[country][tier 0..3] = [names]   tier: 0 LOCAL · 1 REGIONAL · 2 NATIONAL · 3 TOP
//   EURO = [[name, prestige needed 0..100]]
//   WORLD_BRANDS[name] = { g, t, a, c, logo, face, pat }   (board-brands.js BRANDS)

// name | ground | text | accent | logo | face | pattern | third colour
const RAW = {
  ENG: [`TUBBLES CHIP SHOP|white|blue|red||plain|
GORSLEY GARAGE|yellow|black|red||bold|
THE OLD PLOVER INN|green|white|yellow||plain|
PENWICK BUTCHERS|white|red|red||bold|
DOTTIE MAYBLE CAKES|white|wine|orange||plain|
HOBDEN PLUMBING|grey|black|blue||plain|`,
  `THRAXTON BUSES|red|white|yellow|taxi|bold||grey
WELDRAKE BAKERIES|brown|white|yellow|wheat|bold|
MIDDLEMARSH TIMBER|green|yellow|orange|leaf|tall|
CROMBLE CARPETS|wine|white|orange|diamond|bold|
STOKEWELL CEMENT|grey|black|white|house|tall|
PLUNKET REMOVALS|white|blue|red|taxi|bold||yellow`,
  `BRAMBLOW BISCUITS|yellow|red|brown|wheel|drop|bars|white
TILLERBY CRISPS|red|white|yellow|sun|slant|ends
HARKLE DIY|orange|black|white|spanner|bold|checks
GROVELY INSURANCE|white|green|teal|leaf|tall|block
RAILBRIDGE PAINTS|white|red|blue|brush|bold|dots
PICKLOW PIES`,
  `ALBRONIX|black|white|red|hex|big|
MERCASTLE TELECOM|white|blue|red|waves|bold|block
VANTERBURY MOTORS|blue|white|yellow|wheel|slant|ends|grey
OSTERLEIGH OIL|yellow|red|red|flame|big||white
BRITANNOVA AIR|white|blue|red|plane|big|
CROWNFELD BANK|wine|white|yellow|crown|bold|bars`],
  ESP: [`BAR MANOLIYO|white|red|red||bold|
TALLERES PACORRO|yellow|black|red||plain|
PANADERIA LA ESPIGUILLA|white|brown|orange||plain|
FERRETERIA TORNIQUE|grey|black|red||bold|
PELUQUERIA MARI FLOR|white|wine|red||plain|
CHURRERIA EL RIZO|orange|white|yellow||bold|`,
  `ACEITES VALDEROLA|green|yellow|white|leaf|bold|
CERAMICAS MONTALVEZ|white|blue|sky|diamond|tall|
AUTOCARES LA ZAGALA|blue|white|yellow|taxi|bold||red
MUEBLES ROBLEDAL|brown|white|orange|house|tall|
QUESOS PICOBLANCO|yellow|wine|orange|pie|bold||white
GASEOSAS BURBUJITA|sky|white|blue|bubble|slant|`,
  `TURRONES ALMENDRAL|wine|yellow|orange|diamond|drop|bars
GALLETAS TROMPITO|yellow|red|brown|wheel|bold|dots|white
ELECTRO RIVALDIS|blue|white|yellow|bolt|slant|ends
CHORIZOS DON CEFERO|red|white|yellow|flame|bold|bars|orange
SEGUROS AMPARIA|white|teal|green|leaf|tall|block
CAFE TURMAL`,
  `BANCO ZAFIRAL|blue|white|sky|gem|big|
TELEFONIA CELTIBRA|white|green|yellow|waves|bold|block
PETROLUNA|yellow|blue|red|flame|big||white
AUTOMOVILES TARIVO|black|white|red|wheel|slant|ends|grey
AEROLINEAS SOLANIA|white|red|orange|plane|bold|stripes
GALERIAS LUMBRERA|green|white|yellow|star|bold|ends`],
  ITA: [`BAR DA GINETTO|white|green|red||bold|
OFFICINA BRUGLIO|yellow|black|red||plain|
PANIFICIO SPIGHETTA|white|brown|orange||plain|
PIZZERIA DA TONNO|red|white|yellow||bold|
BARBIERE ZAZZERA|white|blue|red||plain|
FERRAMENTA CHIODINI|grey|black|red||plain|`,
  `SALUMI VALBORGA|wine|white|orange|pie|bold||yellow
CERAMICHE TERRAVELLA|white|orange|brown|diamond|tall|
MOBILI CASTAGNOLI|brown|yellow|white|house|tall|
GELATI BRINELLA|sky|white|red|flake|bold|
AUTOLINEE COLLEVERDE|green|white|yellow|taxi|bold||red
OLIO MASSERINO|yellow|green|green|leaf|bold|`,
  `PASTIFICIO TORTIGLIA|blue|white|yellow|wheat|drop|bars
CAFFE MORABELLO|red|white|black|cup|slant|ends
BISCOTTI NONNELLA|yellow|brown|red|wheel|bold|dots|white
PANETTONE CUPOLARI|wine|yellow|orange|pie|drop|bars|orange
FRIGO POLARETTO|white|blue|sky|flake|bold|block
ASSICURA TRANQUILLA|white|green|teal|leaf|tall|ends`,
  `BANCA SERENOVA|green|white|yellow|bank|big|
AEROVIE TIRRENIDE|white|blue|teal|plane|bold|stripes
MOTORI FALCHERO|red|white|yellow|chevrons|slant|ends
TELELUMINA|black|sky|white|waves|big|
PETROLI ADRIOLI|yellow|black|red|flame|bold|checks|white
MODA VESTIGLIO|black|white|grey|ring|tall|`],
  GER: [`BAECKEREI KRUMELIG|white|brown|orange||plain|
METZGEREI WURZLE|white|red|red||bold|
GASTHAUS ZUM DACHS|green|white|yellow||plain|
KFZ SCHRAUBLE|yellow|black|blue||bold|
FRISEUR LOCKLE|white|wine|red||plain|
IMBISS KNACKO|orange|black|white||bold|`,
  `MOEBEL EICHGRUND|brown|white|yellow|house|tall|
SAFTKELTEREI APFLER|green|white|red|leaf|bold|
FLIESEN HARTUNGEN|white|teal|blue|diamond|tall|
BAUSTOFFE STEINACKER|grey|black|orange|spanner|bold|
BUSREISEN WANDERLIN|blue|white|yellow|taxi|bold||red
FENSTERBAU KLARBLICK|sky|blue|white|house|tall|`,
  `KEKSE KNUSPERO|yellow|red|brown|wheel|drop|dots|white
SENF SCHARFENAU|yellow|green|red|flame|bold|bars|orange
SCHIRMHOLD VERSICHERT|blue|white|sky|star|tall|ends
WERKZEUG HAMMERICH|red|white|black|spanner|bold|checks
KAFFEE ROSTBERG|brown|white|orange|cup|drop|bars
SCHOKO ZARTHEIM|wine|white|yellow|diamond|slant|ends`,
  `BANKHAUS GOLDENAU|black|yellow|yellow|bank|bold|bars
AUTOWERKE STERNFELS|grey|black|white|star|slant|ends
VOLTHAUS|white|blue|yellow|bolt|big|
LUFTLINIE ADLERWIND|yellow|blue|blue|plane|bold|stripes
RHENOVAR|teal|white|yellow|hex|big|
HALLERAU FUNK|black|white|red|waves|big|`],
  FRA: [`CAFE CHEZ GASTONNET|white|red|red||plain|
BOULANGERIE MIETTE|yellow|brown|brown||bold|
GARAGE PISTONNET|blue|white|yellow||plain|
BOUCHERIE LARDONNE|white|wine|red||bold|
COIFFURE MIREILLA|white|blue|red||plain|
FLEURISTE PETALINE|green|white|yellow||plain|`,
  `MEUBLES CHENERAIE|brown|white|orange|house|tall|
FROMAGES VALCRESSE|yellow|blue|orange|pie|bold||white
CARRELAGES MOSAVIN|white|teal|blue|diamond|tall|
AUTOCARS BELLEROUTE|red|white|yellow|taxi|bold||blue
HUILES TOURNELOUP|green|yellow|yellow|leaf|bold|
SIROPS GRENADELLE|wine|white|red|bubble|slant|`,
  `BISCUITS CROQUEMONT|blue|white|yellow|wheel|drop|bars|white
MOUTARDE FORTELIN|yellow|red|wine|flame|bold|ends|orange
ASSURANCES PREVOYANE|white|blue|sky|leaf|tall|block
CAFES MATINELLE|red|white|yellow|cup|slant|bars
YAOURTS LACTINELLE|sky|white|blue|flake|bold|dots
BRICOLAGE MARTELOU|orange|black|white|spanner|bold|checks`,
  `BANQUE SAPHIRANE|blue|white|sky|gem|bold|bars
VALMIRAL|black|white|yellow|wheel|big||grey
CIELAVIE|white|blue|red|plane|big|
PARFUMS ELOISANE|wine|white|yellow|diamond|tall|ends
TELECOM GALVORIS|white|orange|black|waves|bold|block
GARONVAL PETROLE|red|white|yellow|flame|bold|stripes|orange`],
};
const EUR = `NORTHGLASS TELECOM|56|white|blue|sky|waves|tall|gold
WYNDLOWE HOTELS|59|green|yellow|yellow|key|tall|gold
CRESTOVAR|62|black|white|sky|hex|big|gold
STERLINGTIDE CRUISES|66|blue|white|yellow|ship|tall|gold
HARGROVANE TAILORS|70|wine|white|yellow|crown|tall|gold
CELANDRE AIRWAYS|74|blue|yellow|white|plane|tall|gold
THORNWICK MOTORS|78|black|grey|white|ring|tall|gold
ROOKMERE PRIVATE BANK|82|green|white|yellow|bank|tall|gold
BLACKMERE YACHTS|86|black|yellow|white|ship|tall|gold
HALVERSTONE WATCHES|90|black|yellow|yellow|watch|tall|gold`;
export const WORLD_BRANDS = {}, LADDER = {}, EURO = [];
const style = ([g, t, a, logo, face, pat, c]) => Object.freeze({ g, t, a, c: c || t, logo: logo || null, face, pat: pat || null });
for (const [land, tiers] of Object.entries(RAW)) LADDER[land] = tiers.map((s) => s.split('\n').map((l) => { const [n, ...r] = l.split('|'); if (r.length) WORLD_BRANDS[n] = style(r); return n; }));
for (const l of EUR.split('\n')) { const [n, min, ...r] = l.split('|'); WORLD_BRANDS[n] = style(r); EURO.push(Object.freeze([n, +min])); }
Object.freeze(WORLD_BRANDS); Object.freeze(LADDER); Object.freeze(EURO);

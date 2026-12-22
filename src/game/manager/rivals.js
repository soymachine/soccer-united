// manager/rivals.js — U77 (D-U77-1): the rivalries. A fixed table of pairs of clubs with a generic name (neighbours
// and old rivals of each country); no names of real competitions or trophies. Pure data + lookups.
//
//   derbyOf(a, b)   → 'MERSEYSIDE DERBY' | null          rivalsOf(club) → [clubId…], the fiercest first

const T = {
  eng: `london tottenham NORTH LONDON|liverpool everton MERSEYSIDE|moss-side manchester MANCHESTER|sheffield owlerton STEEL CITY|nottingham trentside NOTTINGHAM
    nottingham derby EAST MIDLANDS|newcastle sunderland NORTH EAST|sunderland middlesbrough NORTH EAST|southampton portsmouth SOUTH COAST|birmingham wolverhampton WEST MIDLANDS
    wolverhampton west-bromwich BLACK COUNTRY|birmingham coventry MIDLANDS|norwich ipswich EAST ANGLIAN|bristol eastville BRISTOL|chelsea white-city WEST LONDON
    upton-park bermondsey DOCKLANDS|greenwich bermondsey SOUTH LONDON|croydon brighton SOUTHERN|croydon wimbledon SOUTH LONDON|luton watford M1|oxford swindon THAMES
    leicester coventry MIDLANDS|liverpool manchester NORTH WEST|leeds manchester ROSES|oldham moss-side MANCHESTER|leeds hull YORKSHIRE|barnsley sheffield YORKSHIRE`,
  esp: `barcelona madrid GRAND|madrid arganzuela MADRID|barcelona sarria BARCELONA|sevilla heliopolis SEVILLE|bilbao san-sebastian BASQUE|valencia orriols VALENCIA
    gijon oviedo ASTURIAN|a-coruna vigo GALICIAN|tenerife las-palmas CANARY|madrid vallecas MADRID|cadiz jerez CADIZ|valladolid salamanca CASTILE|logrono pamplona EBRO|burgos valladolid CASTILE
    valencia castellon EASTERN|figueres palamos COSTA BRAVA|elche orihuela VEGA BAJA|murcia elche SOUTH EAST|eibar sestao BASQUE|bilbao lezama BASQUE|pamplona zaragoza NORTHERN|sabadell lleida CATALAN|aviles oviedo ASTURIAN`,
  ita: `milano milano-nerazzurra MILAN|torino torino-granata TURIN|roma roma-biancoceleste ROME|genova genova-rossoblu GENOA|milano-nerazzurra torino GRAND|firenze torino OLD RIVALS
    napoli roma SUNSHINE|bologna firenze APENNINE|bari lecce APULIAN|cesena bologna ROMAGNA|parma reggio-emilia EMILIA|modena bologna EMILIA|modena reggio-emilia EMILIA|verona padova VENETO
    udine trieste FRIULI|messina reggio-calabria STRAIT|avellino salerno CAMPANIA|bergamo brescia LOMBARDY|ascoli ancona MARCHE|cosenza reggio-calabria CALABRIA|taranto bari APULIAN|barletta foggia APULIAN|pisa lucca TUSCAN|cremona brescia LOMBARDY`,
  ger: `dortmund gelsenkirchen RUHR|munchen nurnberg BAVARIAN|hamburg bremen NORTH|hamburg st-pauli HAMBURG|koln monchengladbach RHINE|koln leverkusen RHINE|koln koln-sudstadt COLOGNE|dusseldorf duisburg RHINE
    stuttgart karlsruhe SWABIAN|stuttgart degerloch STUTTGART|berlin mariendorf BERLIN|hannover braunschweig LOWER SAXONY|bochum wattenscheid BOCHUM|frankfurt darmstadt HESSIAN|kaiserslautern mannheim PALATINATE
    homburg saarbrucken SAARLAND|duisburg krefeld LOWER RHINE|osnabruck munster WESTPHALIAN|essen gelsenkirchen RUHR|bochum dortmund RUHR|hannover garbsen HANOVER|oldenburg osnabruck NORTH WEST|mainz frankfurt RHINE-MAIN|meppen osnabruck EMSLAND|munchen bremen GRAND`,
  fra: `marseille paris GRAND|lyon saint-etienne RHONE|lille lens NORTH|nice monaco RIVIERA|cannes nice RIVIERA|bordeaux toulouse GARONNE|nantes rennes ATLANTIC|brest guingamp BRITTANY|metz nancy LORRAINE
    marseille toulon PROVENCE|caen le-havre NORMANDY|montpellier nimes LANGUEDOC|ajaccio bastia CORSICAN|strasbourg mulhouse ALSACE|strasbourg metz EASTERN|sochaux mulhouse EASTERN|angers le-mans WESTERN|angers laval WESTERN|amiens beauvais PICARDY
    dunkerque lens NORTH|tours bourges CENTRAL|grenoble annecy ALPINE|limoges bordeaux SOUTH WEST|reims lens NORTH EAST|auxerre bourges BURGUNDY`,
};
const PAIR = new Map(), OF = new Map();
for (const [cc, s] of Object.entries(T)) for (const e of s.split(/[|\n]/)) {
  const [x, y, ...n] = e.trim().split(' ');
  if (!y) continue;
  const a = `${cc}-${x}`, b = `${cc}-${y}`, name = `${n.join(' ')} DERBY`;
  PAIR.set(a < b ? `${a}|${b}` : `${b}|${a}`, name);
  for (const [p, q] of [[a, b], [b, a]]) { if (!OF.has(p)) OF.set(p, []); OF.get(p).push(q); }
}
export const derbyOf = (a, b) => PAIR.get(a < b ? `${a}|${b}` : `${b}|${a}`) || null;
export const rivalsOf = (club) => (OF.get(club) || []).slice();
export const PAIRS = PAIR;

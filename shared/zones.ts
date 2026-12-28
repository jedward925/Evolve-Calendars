export interface Place { name: string; region: string; tz: string }

const clocks = new Map<string, Intl.DateTimeFormat>();
const clock = (tz: string) => {
  let f = clocks.get(tz);
  if (!f) clocks.set(tz, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })));
  return f;
};
const MIN = 60000;
export function offsetAt(ms: number, tz: string): number {
  const p = Object.fromEntries(clock(tz).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / MIN);
}
export function instantOf(wall: string, tz: string): number {
  const local = Date.parse(wall + ':00Z');
  const now = offsetAt(Date.now(), tz);
  const guess = local - now * MIN;
  const there = offsetAt(guess, tz);
  if (there === now) return guess;
  const again = offsetAt(local - there * MIN, tz);
  return local - (again === there ? there : Math.min(there, again)) * MIN;
}
export function convert(wall: string, from: string, to: string): string {
  if (from === to) return wall;
  const ms = instantOf(wall, from);
  return new Date(ms + offsetAt(ms, to) * MIN).toISOString().slice(0, 16);
}

const named = (ms: number, tz: string, timeZoneName: 'short' | 'longGeneric') => new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName }).formatToParts(ms).find((x) => x.type === 'timeZoneName')?.value ?? tz;
export const zoneShort = (wall: string, tz: string) => named(instantOf(wall, tz), tz, 'short').replace(/^GMT\+0$/, 'GMT');
export function zoneName(wall: string, tz: string): string {
  if (/^(UTC|Etc\/(UTC|GMT))$/.test(tz)) return 'Universal Time (UTC)';
  const name = named(instantOf(wall, tz), tz, 'longGeneric');
  const short = zoneShort(wall, tz);
  return /^GMT/.test(name) ? `${tz.split('/').at(-1)!.replace(/_/g, ' ')} (${short})` : `${name} (${short})`;
}

const BROAD: [string, string, string][] = [
  ['Eastern Time', 'America/New_York', 'EST EDT ET'],
  ['Central Time', 'America/Chicago', 'CST CDT CT'],
  ['Mountain Time', 'America/Denver', 'MST MDT MT'],
  ['Pacific Time', 'America/Los_Angeles', 'PST PDT PT'],
  ['Alaska Time', 'America/Anchorage', 'AKST AKDT'],
  ['Hawaii Time', 'Pacific/Honolulu', 'HST'],
  ['Atlantic Time', 'America/Halifax', 'AST ADT'],
  ['British Time', 'Europe/London', 'BST'],
  ['Central European Time', 'Europe/Paris', 'CET CEST'],
  ['Eastern European Time', 'Europe/Athens', 'EET EEST'],
  ['India Time', 'Asia/Kolkata', 'IST'],
  ['Japan Time', 'Asia/Tokyo', 'JST'],
  ['Australian Eastern Time', 'Australia/Sydney', 'AEST AEDT'],
  ['Universal Time', 'UTC', 'UTC GMT'],
];

const CITIES = `
America/New_York|New York:New York,Buffalo,Rochester,Albany,Brooklyn,Long Island;New Jersey:Newark,Jersey City,Atlantic City;Massachusetts:Boston;Connecticut:Hartford,New Haven;Rhode Island:Providence;Vermont:Burlington;New Hampshire:Manchester;Maine:Portland;Pennsylvania:Philadelphia,Pittsburgh;Maryland:Baltimore;D.C.:Washington;Virginia:Richmond,Norfolk;West Virginia:Charleston;North Carolina:Charlotte,Raleigh;South Carolina:Charleston,Myrtle Beach;Georgia:Atlanta,Savannah;Florida:Miami,Orlando,Tampa,Jacksonville,Fort Lauderdale,West Palm Beach,Key West;Ohio:Cleveland,Columbus,Cincinnati;Tennessee:Knoxville;Delaware:Wilmington
America/Detroit|Michigan:Detroit,Grand Rapids
America/Kentucky/Louisville|Kentucky:Louisville
America/Indiana/Indianapolis|Indiana:Indianapolis
America/Chicago|Illinois:Chicago;Wisconsin:Milwaukee,Madison;Minnesota:Minneapolis,Saint Paul;Iowa:Des Moines;Missouri:St. Louis,Kansas City;Kansas:Wichita;Nebraska:Omaha;Oklahoma:Oklahoma City,Tulsa;Texas:Houston,Dallas,Austin,San Antonio,Fort Worth;Louisiana:New Orleans,Baton Rouge;Tennessee:Nashville,Memphis;Alabama:Birmingham;Mississippi:Jackson;Arkansas:Little Rock;Florida:Pensacola;North Dakota:Fargo;South Dakota:Sioux Falls
America/Denver|Colorado:Denver,Colorado Springs,Aspen;Utah:Salt Lake City,Park City;New Mexico:Albuquerque,Santa Fe;Wyoming:Cheyenne,Jackson Hole;Montana:Billings,Bozeman;Texas:El Paso
America/Boise|Idaho:Boise
America/Phoenix|Arizona:Phoenix,Scottsdale,Tucson,Sedona
America/Los_Angeles|California:Los Angeles,San Francisco,San Diego,San Jose,Sacramento,Oakland,Palm Springs,Santa Barbara;Nevada:Las Vegas,Reno;Oregon:Portland;Washington:Seattle,Spokane
America/Anchorage|Alaska:Anchorage,Fairbanks
Pacific/Honolulu|Hawaii:Honolulu,Maui,Kona
America/Puerto_Rico|Puerto Rico:San Juan
America/Toronto|Ontario:Toronto,Ottawa;Quebec:Montreal,Quebec City
America/Winnipeg|Manitoba:Winnipeg
America/Regina|Saskatchewan:Regina,Saskatoon
America/Edmonton|Alberta:Calgary,Edmonton,Banff
America/Vancouver|British Columbia:Vancouver,Victoria,Whistler
America/Halifax|Nova Scotia:Halifax
America/St_Johns|Newfoundland:St. John's
America/Mexico_City|Mexico:Mexico City,Guadalajara,Puebla
America/Monterrey|Mexico:Monterrey
America/Cancun|Mexico:Cancun,Tulum,Playa del Carmen
America/Mazatlan|Mexico:Cabo San Lucas,Mazatlan
America/Bahia_Banderas|Mexico:Puerto Vallarta
America/Tijuana|Mexico:Tijuana
America/Bogota|Colombia:Bogota,Medellin,Cartagena
America/Lima|Peru:Lima,Cusco
America/Guayaquil|Ecuador:Quito,Guayaquil
America/Caracas|Venezuela:Caracas
America/Santiago|Chile:Santiago
America/Argentina/Buenos_Aires|Argentina:Buenos Aires
America/Montevideo|Uruguay:Montevideo
America/Asuncion|Paraguay:Asuncion
America/La_Paz|Bolivia:La Paz
America/Sao_Paulo|Brazil:Sao Paulo,Rio de Janeiro,Brasilia
America/Costa_Rica|Costa Rica:San Jose
America/Panama|Panama:Panama City
America/Guatemala|Guatemala:Guatemala City
America/El_Salvador|El Salvador:San Salvador
America/Havana|Cuba:Havana
America/Jamaica|Jamaica:Kingston,Montego Bay
America/Santo_Domingo|Dominican Republic:Santo Domingo,Punta Cana
America/Nassau|Bahamas:Nassau
America/Cayman|Cayman Islands:George Town
America/Barbados|Barbados:Bridgetown
Atlantic/Bermuda|Bermuda:Hamilton
Atlantic/Reykjavik|Iceland:Reykjavik
Europe/London|England:London,Manchester,Birmingham,Liverpool;Scotland:Edinburgh,Glasgow;Wales:Cardiff;Northern Ireland:Belfast
Europe/Dublin|Ireland:Dublin,Cork,Galway
Europe/Lisbon|Portugal:Lisbon,Porto
Europe/Madrid|Spain:Madrid,Barcelona,Seville,Valencia,Ibiza
Europe/Paris|France:Paris,Nice,Lyon,Marseille,Cannes,Bordeaux
Europe/Monaco|Monaco:Monaco
Europe/Brussels|Belgium:Brussels,Antwerp
Europe/Amsterdam|Netherlands:Amsterdam,Rotterdam,The Hague
Europe/Berlin|Germany:Berlin,Munich,Frankfurt,Hamburg,Cologne,Dusseldorf
Europe/Zurich|Switzerland:Zurich,Geneva,Basel
Europe/Vienna|Austria:Vienna,Salzburg
Europe/Rome|Italy:Rome,Milan,Florence,Venice,Naples
Europe/Copenhagen|Denmark:Copenhagen
Europe/Stockholm|Sweden:Stockholm
Europe/Oslo|Norway:Oslo,Bergen
Europe/Helsinki|Finland:Helsinki
Europe/Warsaw|Poland:Warsaw,Krakow
Europe/Prague|Czechia:Prague
Europe/Budapest|Hungary:Budapest
Europe/Athens|Greece:Athens,Mykonos,Santorini
Europe/Istanbul|Turkey:Istanbul,Ankara
Europe/Kiev|Ukraine:Kyiv
Europe/Moscow|Russia:Moscow,Saint Petersburg
Asia/Jerusalem|Israel:Jerusalem,Tel Aviv
Asia/Beirut|Lebanon:Beirut
Asia/Amman|Jordan:Amman
Africa/Cairo|Egypt:Cairo
Africa/Casablanca|Morocco:Casablanca,Marrakesh
Africa/Lagos|Nigeria:Lagos,Abuja
Africa/Accra|Ghana:Accra
Africa/Nairobi|Kenya:Nairobi
Africa/Addis_Ababa|Ethiopia:Addis Ababa
Africa/Johannesburg|South Africa:Johannesburg,Cape Town
Asia/Dubai|United Arab Emirates:Dubai,Abu Dhabi
Asia/Qatar|Qatar:Doha
Asia/Riyadh|Saudi Arabia:Riyadh,Jeddah
Asia/Kuwait|Kuwait:Kuwait City
Asia/Tehran|Iran:Tehran
Asia/Karachi|Pakistan:Karachi,Lahore,Islamabad
Asia/Kolkata|India:Mumbai,Delhi,New Delhi,Bangalore,Kolkata,Chennai,Hyderabad
Asia/Colombo|Sri Lanka:Colombo
Asia/Kathmandu|Nepal:Kathmandu
Asia/Dhaka|Bangladesh:Dhaka
Asia/Yangon|Myanmar:Yangon
Asia/Bangkok|Thailand:Bangkok,Phuket
Asia/Ho_Chi_Minh|Vietnam:Ho Chi Minh City,Hanoi
Asia/Jakarta|Indonesia:Jakarta
Asia/Makassar|Indonesia:Bali
Asia/Kuala_Lumpur|Malaysia:Kuala Lumpur
Asia/Singapore|Singapore:Singapore
Asia/Manila|Philippines:Manila
Asia/Hong_Kong|China:Hong Kong
Asia/Shanghai|China:Beijing,Shanghai,Shenzhen,Guangzhou
Asia/Taipei|Taiwan:Taipei
Asia/Seoul|South Korea:Seoul,Busan
Asia/Tokyo|Japan:Tokyo,Osaka,Kyoto,Sapporo
Australia/Sydney|New South Wales:Sydney;Australia:Canberra
Australia/Melbourne|Victoria:Melbourne
Australia/Brisbane|Queensland:Brisbane,Gold Coast
Australia/Adelaide|South Australia:Adelaide
Australia/Darwin|Northern Territory:Darwin
Australia/Perth|Western Australia:Perth
Pacific/Auckland|New Zealand:Auckland,Wellington,Queenstown
Pacific/Fiji|Fiji:Suva
Pacific/Tahiti|French Polynesia:Tahiti,Bora Bora
Pacific/Guam|Guam:Hagatna`;
const NICKNAMES: Record<string, string> = { ny: 'New York', nyc: 'New York', 'new york city': 'New York', la: 'Los Angeles', sf: 'San Francisco', dc: 'Washington', 'washington dc': 'Washington', vegas: 'Las Vegas', philly: 'Philadelphia', nola: 'New Orleans', uk: 'London', bengaluru: 'Bangalore', bombay: 'Mumbai' };
const OLD_NAMES = /\/(Calcutta|Katmandu|Rangoon|Saigon|Kiev|Asmera|Godthab|Faeroe|Truk|Ponape|Coral_Harbour)$/;

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f.']/g, '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
export const BROAD_PLACES: Place[] = BROAD.map(([name, tz]) => ({ name, region: '', tz }));
const listed: Place[] = CITIES.trim().split('\n').flatMap((line) => {
  const [tz, rest] = line.split('|') as [string, string];
  return rest.split(';').flatMap((group) => {
    const [region, names] = group.split(':') as [string, string];
    return names.split(',').map((name) => ({ name, region, tz }));
  });
});
let all: { place: Place; name: string; words: string; codes: string[] }[] | undefined;
function places() {
  if (all) return all;
  const known = new Set(listed.flatMap((p) => [p.name, p.tz.split('/').at(-1)!.replace(/_/g, ' ')]).map(plain));
  const others = Intl.supportedValuesOf('timeZone')
    .filter((tz) => tz.includes('/') && !tz.startsWith('Etc/') && !OLD_NAMES.test(tz))
    .map((tz) => ({ name: tz.split('/').at(-1)!.replace(/_/g, ' '), region: tz.split('/').slice(0, -1).at(-1)!.replace(/_/g, ' '), tz }))
    .filter((p) => !known.has(plain(p.name)));
  all = [
    ...BROAD.map(([name, , codes], i) => ({ place: BROAD_PLACES[i]!, name: plain(name), words: '', codes: [...codes.toLowerCase().split(' '), plain(name).replace(/ time$/, '')] })),
    ...[...listed, ...others].map((place) => ({ place, name: plain(place.name), words: plain(`${place.name} ${place.region}`), codes: Object.keys(NICKNAMES).filter((k) => NICKNAMES[k] === place.name) })),
  ];
  return all;
}

export function findPlaces(q: string, limit = 30): Place[] {
  const want = plain(q);
  if (!want) return [];
  const terms = want.split(' ');
  return places()
    .map((p) => {
      const words = `${p.words || p.name} ${p.codes.join(' ')}`.split(' ');
      const rank = p.codes.includes(want) ? 0 : p.name === want ? 1 : p.name.startsWith(want) ? 2 : terms.every((t) => words.some((w) => w.startsWith(t))) ? 3 : 9;
      return { p, rank };
    })
    .filter((x) => x.rank < 9)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((x) => x.p.place);
}
export function namedPlace(q: string): Place | null {
  const want = plain(q).replace(/ time$/, '');
  return (places().find((p) => p.codes.includes(want)) ?? places().find((p) => p.name === want))?.place ?? null;
}

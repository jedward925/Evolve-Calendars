import { DATES, FIRST_YEAR, SEASONS } from './holiday-dates.ts';
import { fromDay, toDay, weekdayOf } from './repeat.ts';

export const KINDS = {
  us: 'US federal holidays', days: 'Popular US days', christian: 'Christian', jewish: 'Jewish', muslim: 'Muslim',
  hindu: 'Hindu, Sikh and Buddhist', asian: 'Lunar New Year and East Asian', world: 'Around the world',
} as const;
export type Kind = keyof typeof KINDS;
export interface Holiday { title: string; start: string; end: string; kinds: Kind[]; note?: string }

const at = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const plus = (d: string, n: number) => fromDay(toDay(d) + n);
const weekday = (d: string) => weekdayOf(toDay(d));
const nth = (y: number, m: number, day: number, n: number) => plus(at(y, m, 1), ((day - weekday(at(y, m, 1)) + 7) % 7) + 7 * (n - 1));
const last = (y: number, m: number, day: number) => {
  const end = plus(at(m === 12 ? y + 1 : y, (m % 12) + 1, 1), -1);
  return plus(end, -((weekday(end) - day + 7) % 7));
};

export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return at(y, Math.floor(n / 31), (n % 31) + 1);
}
export function orthodoxEaster(y: number): string {
  const d = (19 * (y % 19) + 15) % 30;
  const n = d + ((2 * (y % 4) + 4 * (y % 7) - d + 34) % 7) + 114;
  return plus(at(y, Math.floor(n / 31), (n % 31) + 1), Math.floor(y / 100) - Math.floor(y / 400) - 2);
}

function hebrewDays(y: number): number {
  const months = Math.floor((235 * y - 234) / 19);
  const day = months * 29 + Math.floor((12084 + 13753 * months) / 25920);
  return (3 * (day + 1)) % 7 < 3 ? day + 1 : day;
}
function roshHashanah(y: number): number {
  const [a, b, c] = [hebrewDays(y - 1), hebrewDays(y), hebrewDays(y + 1)];
  return b + (c - b === 356 ? 2 : b - a === 382 ? 1 : 0) - 2092590;
}
export function hebrew(y: number, month: 'Tishri' | 'Kislev' | 'Tevet' | 'Shevat' | 'Adar' | 'Nisan' | 'Iyar' | 'Sivan' | 'Tammuz' | 'Av', day: number): string {
  const start = roshHashanah(y);
  const next = roshHashanah(y + 1);
  const length = next - start;
  const kislev = 30 + (length % 10 === 5 ? 30 : 29);
  const tevet = kislev + (length % 10 === 3 ? 29 : 30);
  const back = { Adar: 206, Nisan: 177, Iyar: 147, Sivan: 118, Tammuz: 88, Av: 59 };
  const from = month === 'Tishri' ? start : month === 'Kislev' ? start + kislev : month === 'Tevet' ? start + tevet : month === 'Shevat' ? start + tevet + 29 : next - back[month];
  return fromDay(from + day - 1);
}

const EVE = 'Begins at sundown the evening before.';
const MOON = 'The day can shift by one with the sighting of the moon.';
const NEARBY = 'Some communities celebrate a day earlier or later.';

function build(y: number, tz: string): Holiday[] {
  const out: Holiday[] = [];
  const add = (kinds: Kind | Kind[], title: string, start: string, note?: string, days = 1) => out.push({ title, start, end: plus(start, days - 1), kinds: [kinds].flat(), note });
  const table = (kind: Kind, title: string, key: keyof typeof DATES, note?: string) => {
    for (const d of (DATES[key].split(' ')[y - FIRST_YEAR] ?? '-').split('+')) if (d !== '-') add(kind, title, at(y, Number(d.slice(0, 2)), Number(d.slice(2))), note);
  };
  const federal = (title: string, day: string, kinds: Kind[] = ['us']) => {
    add(kinds, title, day);
    const w = weekday(day);
    if (w === 6 || w === 0) add('us', `${title} (observed)`, plus(day, w === 6 ? -1 : 1));
  };

  federal("New Year's Day", at(y, 1, 1), ['us', 'world']);
  if (weekday(at(y + 1, 1, 1)) === 6) add('us', "New Year's Day (observed)", at(y, 12, 31));
  add('us', 'Martin Luther King Jr. Day', nth(y, 1, 1, 3));
  add('us', "Presidents' Day", nth(y, 2, 1, 3));
  add('us', 'Memorial Day', last(y, 5, 1));
  federal('Juneteenth', at(y, 6, 19));
  federal('Independence Day', at(y, 7, 4));
  add('us', 'Labor Day', nth(y, 9, 1, 1));
  add('us', "Columbus Day / Indigenous Peoples' Day", nth(y, 10, 1, 2));
  federal('Veterans Day', at(y, 11, 11));
  const thanks = nth(y, 11, 4, 4);
  add('us', 'Thanksgiving', thanks);
  federal('Christmas', at(y, 12, 25), ['us', 'christian']);

  if (y % 4 === 1) add('days', 'Inauguration Day', weekday(at(y, 1, 20)) === 0 ? at(y, 1, 21) : at(y, 1, 20));
  add('days', 'Groundhog Day', at(y, 2, 2));
  add('days', "Lincoln's Birthday", at(y, 2, 12));
  add('days', "Valentine's Day", at(y, 2, 14));
  if ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) add('days', 'Leap Day', at(y, 2, 29));
  add('days', 'Pi Day', at(y, 3, 14));
  add('days', 'Daylight saving time begins', nth(y, 3, 0, 2), 'Clocks go forward one hour at 2:00am.');
  add('days', "St. Patrick's Day", at(y, 3, 17));
  add('days', 'César Chávez Day', at(y, 3, 31));
  add('days', "April Fools' Day", at(y, 4, 1));
  let emancipation = at(y, 4, 16);
  if (weekday(emancipation) === 6) emancipation = plus(emancipation, -1);
  else if (weekday(emancipation) === 0) emancipation = plus(emancipation, 1);
  let tax = at(y, 4, 15);
  while (weekday(tax) === 0 || weekday(tax) === 6 || tax === emancipation) tax = plus(tax, 1);
  add('days', 'Tax Day', tax);
  add('days', 'Earth Day', at(y, 4, 22));
  add('days', "Administrative Professionals' Day", plus(last(y, 4, 6), -3));
  add('days', 'Arbor Day', last(y, 4, 5));
  add('days', 'Cinco de Mayo', at(y, 5, 5));
  add('days', 'Teacher Appreciation Day', nth(y, 5, 2, 1));
  add('days', 'Nurses Day', at(y, 5, 6));
  add('days', "Mother's Day", nth(y, 5, 0, 2));
  add('days', 'Armed Forces Day', nth(y, 5, 6, 3));
  add('days', 'Flag Day', at(y, 6, 14));
  add('days', "Father's Day", nth(y, 6, 0, 3));
  add('days', "Parents' Day", nth(y, 7, 0, 4));
  add('days', 'National Night Out', nth(y, 8, 2, 1));
  add('days', "Women's Equality Day", at(y, 8, 26));
  add('days', 'Patriot Day', at(y, 9, 11), 'Remembers September 11, 2001.');
  add('days', 'Grandparents Day', plus(nth(y, 9, 1, 1), 6));
  add('days', 'Constitution Day', at(y, 9, 17));
  add('days', "Boss's Day", at(y, 10, 16));
  add('days', 'Sweetest Day', nth(y, 10, 6, 3));
  add('days', 'Halloween', at(y, 10, 31));
  add('days', 'Daylight saving time ends', nth(y, 11, 0, 1), 'Clocks go back one hour at 2:00am.');
  add('days', 'Election Day', plus(nth(y, 11, 1, 1), 1));
  add('days', 'Black Friday', plus(thanks, 1));
  add('days', 'Small Business Saturday', plus(thanks, 2));
  add('days', 'Cyber Monday', plus(thanks, 4));
  add('days', 'Giving Tuesday', plus(thanks, 5));
  add('days', 'Rosa Parks Day', at(y, 12, 1));
  add('days', 'Pearl Harbor Remembrance Day', at(y, 12, 7));
  add('days', 'Kwanzaa', at(y, 12, 26), undefined, 7);
  add(['days', 'world'], "New Year's Eve", at(y, 12, 31));
  ['First day of spring', 'First day of summer', 'First day of fall', 'First day of winter'].forEach((title, i) => {
    const s = SEASONS[i]!.split(' ')[y - FIRST_YEAR];
    if (!s) return;
    const t = new Date(`${y}-${s.slice(0, 2)}-${s.slice(2, 4)}T${s.slice(5, 7)}:${s.slice(7)}:00Z`);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(t).map((x) => [x.type, Number(x.value)]));
    add('days', title, at(p.year!, p.month!, p.day!), 'In the northern half of the world.');
  });

  const e = easter(y);
  add('christian', 'Epiphany / Three Kings Day', at(y, 1, 6));
  add('christian', 'Orthodox Christmas', at(y, 1, 7));
  add('christian', 'Mardi Gras', plus(e, -47));
  add('christian', 'Ash Wednesday', plus(e, -46));
  add('christian', 'Palm Sunday', plus(e, -7));
  add('christian', 'Holy Thursday', plus(e, -3));
  add('christian', 'Good Friday', plus(e, -2));
  add('christian', 'Holy Saturday', plus(e, -1));
  add('christian', 'Easter', e);
  add('christian', 'Easter Monday', plus(e, 1));
  const o = orthodoxEaster(y);
  if (o !== e) {
    add('christian', 'Orthodox Good Friday', plus(o, -2));
    add('christian', 'Orthodox Easter', o);
  }
  add('christian', 'Ascension Day', plus(e, 39));
  add('christian', 'Pentecost', plus(e, 49));
  add('christian', 'Trinity Sunday', plus(e, 56));
  add('christian', 'Corpus Christi', plus(e, 60));
  add('christian', 'Assumption of Mary', at(y, 8, 15));
  add('christian', "All Saints' Day", at(y, 11, 1));
  add('christian', "All Souls' Day", at(y, 11, 2));
  add('christian', 'First Sunday of Advent', plus(at(y, 12, 24), -weekday(at(y, 12, 24)) - 21));
  add('christian', 'St. Nicholas Day', at(y, 12, 6));
  add('christian', 'Immaculate Conception', at(y, 12, 8));
  add('christian', 'Our Lady of Guadalupe', at(y, 12, 12));
  add('christian', 'Christmas Eve', at(y, 12, 24));

  for (const h of [y + 3760, y + 3761]) {
    const fast = (d: string) => (weekday(d) === 6 ? plus(d, 1) : d);
    add('jewish', 'Rosh Hashanah', hebrew(h, 'Tishri', 1), EVE, 2);
    add('jewish', 'Fast of Gedaliah', fast(hebrew(h, 'Tishri', 3)));
    add('jewish', 'Yom Kippur', hebrew(h, 'Tishri', 10), EVE);
    add('jewish', 'Sukkot', hebrew(h, 'Tishri', 15), EVE, 7);
    add('jewish', 'Shemini Atzeret', hebrew(h, 'Tishri', 22), EVE);
    add('jewish', 'Simchat Torah', hebrew(h, 'Tishri', 23), EVE);
    add('jewish', 'Hanukkah', hebrew(h, 'Kislev', 25), EVE, 8);
    add('jewish', 'Fast of the 10th of Tevet', hebrew(h, 'Tevet', 10));
    add('jewish', 'Tu BiShvat', hebrew(h, 'Shevat', 15), EVE);
    add('jewish', 'Purim', hebrew(h, 'Adar', 14), EVE);
    add('jewish', 'Passover', hebrew(h, 'Nisan', 15), EVE, 8);
    const shoah = hebrew(h, 'Nisan', 27);
    add('jewish', 'Yom HaShoah', plus(shoah, weekday(shoah) === 5 ? -1 : weekday(shoah) === 0 ? 1 : 0), EVE);
    const free = hebrew(h, 'Iyar', 5);
    const independence = plus(free, { 5: -1, 6: -2, 1: 1 }[weekday(free) as number] ?? 0);
    add('jewish', 'Yom HaZikaron', plus(independence, -1), EVE);
    add('jewish', "Yom HaAtzma'ut", independence, EVE);
    add('jewish', 'Lag BaOmer', hebrew(h, 'Iyar', 18), EVE);
    add('jewish', 'Shavuot', hebrew(h, 'Sivan', 6), EVE, 2);
    add('jewish', 'Fast of the 17th of Tammuz', fast(hebrew(h, 'Tammuz', 17)));
    add('jewish', "Tisha B'Av", fast(hebrew(h, 'Av', 9)), EVE);
  }

  table('muslim', "Isra and Mi'raj", 'ISRA_AND_MIRAJ', `${EVE} ${MOON}`);
  table('muslim', 'Ramadan begins', 'RAMADAN_BEGINNING', `${EVE} ${MOON}`);
  table('muslim', 'Laylat al-Qadr', 'LAYLAT_AL_QADR', `${EVE} ${MOON}`);
  table('muslim', 'Eid al-Fitr', 'EID_AL_FITR', `${EVE} ${MOON}`);
  table('muslim', 'Eid al-Adha', 'EID_AL_ADHA', `${EVE} ${MOON}`);
  table('muslim', 'Islamic New Year', 'HIJRI_NEW_YEAR', `${EVE} ${MOON}`);
  table('muslim', 'Ashura', 'ASHURA', `${EVE} ${MOON}`);
  table('muslim', "Mawlid, the Prophet's Birthday", 'MAWLID', `${EVE} ${MOON}`);

  table('hindu', 'Makar Sankranti / Pongal', 'MAKAR_SANKRANTI', NEARBY);
  table('hindu', 'Maha Shivaratri', 'MAHA_SHIVARATRI', NEARBY);
  table('hindu', 'Holi', 'HOLI', NEARBY);
  table('hindu', 'Ram Navami', 'RAM_NAVAMI', NEARBY);
  table('hindu', 'Vaisakhi', 'VAISAKHI', NEARBY);
  table('hindu', "Vesak, the Buddha's Birthday", 'VESAK', NEARBY);
  table('hindu', 'Raksha Bandhan', 'RAKSHA_BANDHAN', NEARBY);
  table('hindu', 'Janmashtami', 'JANMASHTAMI', NEARBY);
  table('hindu', 'Ganesh Chaturthi', 'GANESH_CHATURTHI', NEARBY);
  table('hindu', 'Navaratri begins', 'SHARAD_NAVRATRI', NEARBY);
  table('hindu', 'Dussehra', 'DUSSEHRA', NEARBY);
  table('hindu', 'Diwali', 'DIWALI', NEARBY);
  table('hindu', "Guru Nanak's Birthday", 'GURU_NANAK_JAYANTI', NEARBY);
  add('hindu', 'Bodhi Day', at(y, 12, 8));

  table('asian', 'Lunar New Year', 'LUNAR_NEW_YEAR');
  table('asian', 'Dragon Boat Festival', 'DRAGON_BOAT');
  table('asian', 'Mid-Autumn Festival', 'MID_AUTUMN');
  table('asian', 'Double Ninth Festival', 'DOUBLE_NINTH');

  add('world', 'Australia Day', at(y, 1, 26));
  add('world', 'Holocaust Remembrance Day', at(y, 1, 27));
  add('world', "International Women's Day", at(y, 3, 8));
  add('world', 'Nowruz, Persian New Year', at(y, 3, 20), NEARBY);
  add('world', 'Anzac Day', at(y, 4, 25), 'Australia and New Zealand.');
  add('world', "May Day / International Workers' Day", at(y, 5, 1));
  add('world', 'Victoria Day', plus(at(y, 5, 24), -((weekday(at(y, 5, 24)) + 6) % 7)), 'Canada.');
  add('world', 'Pride Month begins', at(y, 6, 1));
  add('world', 'Canada Day', at(y, 7, 1));
  add('world', 'Bastille Day', at(y, 7, 14), 'France.');
  add('world', 'Mexican Independence Day', at(y, 9, 16));
  add('world', 'International Day of Peace', at(y, 9, 21));
  add('world', 'German Unity Day', at(y, 10, 3));
  add('world', 'Canadian Thanksgiving', nth(y, 10, 1, 2));
  add('world', 'Día de los Muertos', at(y, 11, 1), undefined, 2);
  add('world', 'Guy Fawkes Night', at(y, 11, 5), 'United Kingdom.');
  add('world', 'Remembrance Day', at(y, 11, 11), 'Canada, the United Kingdom and others.');
  add('world', 'World AIDS Day', at(y, 12, 1));
  add('world', 'Human Rights Day', at(y, 12, 10));
  add('world', 'Boxing Day', at(y, 12, 26), 'Canada, the United Kingdom and others.');

  return out.filter((h) => Number(h.start.slice(0, 4)) === y).sort((a, b) => a.start.localeCompare(b.start));
}

const made = new Map<string, Holiday[]>();
export function holidays(year: number, tz: string): Holiday[] {
  const key = `${year}${tz}`;
  if (!made.has(key)) made.set(key, build(year, tz));
  return made.get(key)!;
}

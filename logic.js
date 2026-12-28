/** Чиста логіка сайту «Хто доєднався»: групування стрічки, дати, підписи. Без DOM — є тести (tests/panel). */
const TZ = 'Europe/Kyiv';
const HOUR = 3_600_000;
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('uk-UA', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const MONTH_NAMES = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];

/** «2026-12-24» за київським часом */
export const dayKey = (ms) => dayFmt.format(ms);
export const clock = (ms) => timeFmt.format(ms);

/** Сьогодні / Вчора / 22 грудня / 22 грудня 2025 */
export function dayLabel(key, now) {
  if (key === dayKey(now)) return 'Сьогодні';
  const [y, m, d] = key.split('-').map(Number);
  // Полудень наступного дня за UTC: без сюрпризів із переведенням годинника
  if (dayKey(Date.UTC(y, m - 1, d + 1, 12)) === dayKey(now)) return 'Вчора';
  const year = Number(dayKey(now).slice(0, 4));
  return `${d} ${MONTHS[m - 1]}${y === year ? '' : ` ${y}`}`;
}

export function kidsWord(n) {
  const a = n % 100;
  const b = n % 10;
  return `${n} ${a > 10 && a < 20 ? 'дітей' : b === 1 ? 'дитина' : b > 1 && b < 5 ? 'дитини' : 'дітей'}`;
}

/** Номер для входу — як у додатку (phoneForLogin) */
export function normalizePhone(input) {
  const d = String(input).replace(/\D/g, '');
  const n = d.length === 12 && d.startsWith('380') ? d.slice(3) : d.length === 10 && d.startsWith('0') ? d.slice(1) : d.length === 9 ? d : '';
  return /^[3-9]\d{8}$/.test(n) ? `+380${n}` : null;
}

const join = (...parts) => parts.filter(Boolean).join(' · ');

/** Дітей, яких одна людина внесла в одну групу поспіль (перерва до години, той самий день), — в один запис */
function batches(kids) {
  const open = new Map();
  const out = [];
  for (const k of [...kids].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const at = Date.parse(k.at);
    const key = [k.by_id, k.group, k.hall, k.city, dayKey(at)].join('|');
    let b = open.get(key);
    if (!b || at - b.at > HOUR) {
      b = { type: 'kid', key: `kid-${k.id}`, who: k.by ?? 'Хтось із клубу', names: [], place: join(k.group ?? 'Без групи', k.hall, k.city) };
      open.set(key, b);
      out.push(b);
    }
    b.names.push(k.name);
    b.at = at;
  }
  return out;
}

const PHONES = [['ios', 'iPhone'], ['android', 'Android'], ['unknown', 'Невідомо']];

/** Підсумок телефонів: порядок сталий, відсоток — від усіх батьків. Стара відповідь сервера без телефонів — null */
export function phoneShares(phones) {
  if (!phones) return null;
  const total = PHONES.reduce((sum, [kind]) => sum + phones[kind], 0);
  return { total, rows: PHONES.map(([kind, label]) => ({ kind, label, n: phones[kind], pct: total ? Math.round((phones[kind] / total) * 100) : 0 })) };
}

const CHART_DAYS = 14;
const dateText = (key) => `${Number(key.slice(8))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;

/**
 * Скачування по днях: графік — останні 14 днів, список — усі дні за місяцями, найновіші вгорі.
 * Дні йдуть підряд; звіту за день ще немає — n: null, а не нуль. Стара відповідь сервера без днів — null
 */
export function downloadDays(days, now) {
  if (!days?.length) return null;
  const got = new Map(days.map((d) => [d.day, d.first]));
  const all = [];
  for (let at = Date.parse(days.at(-1).day); at >= Date.parse(days[0].day); at -= 24 * HOUR) {
    const key = new Date(at).toISOString().slice(0, 10);
    all.push({ key, date: dateText(key), n: got.get(key) ?? null });
  }
  const chart = all.slice(0, CHART_DAYS).reverse();
  const top = Math.max(1, ...chart.map((d) => d.n ?? 0));
  const [from, to] = [chart[0], chart.at(-1)];
  const months = [];
  for (const d of all) {
    const id = d.key.slice(0, 7);
    if (months.at(-1)?.id !== id) {
      const year = id.slice(0, 4);
      months.push({ id, name: MONTH_NAMES[Number(id.slice(5)) - 1] + (year === dayKey(now).slice(0, 4) ? '' : ` ${year}`), total: 0, days: [] });
    }
    months.at(-1).total += d.n ?? 0;
    months.at(-1).days.push(d);
  }
  return {
    range: from.key === to.key ? to.date : from.key.slice(0, 7) === to.key.slice(0, 7) ? `${Number(from.key.slice(8))}–${to.date}` : `${from.date} – ${to.date}`,
    chart: chart.map((d) => ({ ...d, num: Number(d.key.slice(8)), share: (d.n ?? 0) / top })),
    months,
  };
}

/** Блок «Скачування»: null — звітів Apple ще немає. День Apple закінчується о 10:00 за Києвом, звіт — ще за 8 годин */
export function downloadsView(d, now) {
  if (!d?.last_day) return null;
  const late = now - Date.parse(d.last_day) > 4 * 24 * HOUR;
  const day = dayLabel(d.last_day, now);
  const known = d.entered <= d.total;
  return {
    total: d.total,
    note: late ? `Apple не віддає нових звітів. Останній — за ${day}` : 'iPhone, за звітами App Store',
    late,
    days: downloadDays(d.days, now),
    rows: [[day, d.last], ['За 7 днів', d.week], ['Скачали повторно', d.again]],
    // Увійшли з іншого джерела, ніж скачування: може бути й більше — тоді без частки
    entered: { n: d.entered, of: known ? d.total : 0, text: known ? `${d.entered} з ${d.total}` : String(d.entered) },
  };
}

function parentItem(p) {
  const text = p.self
    ? p.first ? 'тепер у додатку, дитину додано самостійно' : 'ще одна дитина, додано самостійно'
    : !p.first ? 'ще одна дитина в додатку'
      : p.second ? 'тепер у додатку, другий із батьків' : 'тепер у додатку';
  return {
    type: 'parent',
    key: `parent-${p.id}`,
    at: Date.parse(p.at),
    who: p.name ?? 'Без імені',
    text,
    first: p.first,
    self: p.self,
    phone: p.phone === 'ios' ? 'iPhone' : p.phone === 'android' ? 'Android' : null,
    place: join(`Дитина: ${p.kid}`, p.group, p.coach && `тренер ${p.coach}`, p.city),
  };
}

/** Відповідь сервера → записи стрічки, найновіші вгорі */
export function buildItems(data) {
  const coaches = data.coaches.map((c) => ({
    type: 'coach', key: `coach-${c.id}`, at: Date.parse(c.at), who: c.name, text: '— новий тренер', place: join(c.halls ?? 'Зал ще не вибрано', c.city),
  }));
  return [...batches(data.kids), ...data.parents.map(parentItem), ...coaches].sort((a, b) => b.at - a.at || a.key.localeCompare(b.key));
}

/** Записану батьками дитину видно і в «Нові діти», і в «Батьки» */
export const matches = (item, filter) => filter === 'all' || item.type === filter || (filter === 'kid' && item.self === true);

export function byDay(items, now) {
  const days = [];
  for (const it of items) {
    const key = dayKey(it.at);
    const last = days.at(-1);
    if (last?.key === key) last.items.push(it);
    else days.push({ key, label: dayLabel(key, now), items: [it] });
  }
  return days;
}

export function todayCounts(items, now) {
  const today = items.filter((i) => dayKey(i.at) === dayKey(now));
  return {
    kids: today.reduce((n, i) => n + (i.type === 'kid' ? i.names.length : i.self ? 1 : 0), 0),
    parents: today.filter((i) => i.type === 'parent' && i.first).length,
  };
}

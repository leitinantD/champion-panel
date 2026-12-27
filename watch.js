/** Чиста логіка вкладки «Безпека»: місце в базі, прогноз, стан, стрічка. Без DOM — тести в tests/panel. */
import { clock, dayKey, dayLabel } from './logic.js';

const DAY = 86_400_000;
export const DB_LIMIT = 500_000_000;
export const FILES_LIMIT = 1_000_000_000;
export const MARKS = [70, 85];
const STALE = 20 * 60_000;

export const mb = (b) => (b >= 1e9 ? `${+(b / 1e9).toFixed(1)} ГБ`.replace('.', ',') : `${Math.round(b / 1e6)} МБ`);
export function percent(bytes, limit) {
  const p = (bytes / limit) * 100;
  return p > 0 && p < 1 ? 'менше 1%' : `${Math.floor(p)}%`;
}
export function plural(n, one, few, many) {
  const a = n % 100;
  const b = n % 10;
  return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many}`;
}

/** Ті самі правила, що й у сповіщеннях (watchdog/rules.ts → forecast): не менше тижня історії, останній місяць */
export function forecast(sizes, limit = DB_LIMIT) {
  const h = sizes.slice(-31);
  if (h.length < 2) return null;
  const [first, last] = [h[0], h.at(-1)];
  const days = (Date.parse(last.day) - Date.parse(first.day)) / DAY;
  if (days < 7) return null;
  const perDay = (last.db - first.db) / days;
  return perDay > 0 ? { perDay, daysLeft: Math.max(0, Math.floor((limit - last.db) / perDay)) } : { perDay: 0, daysLeft: Infinity };
}

export function lasts(days) {
  if (days >= 730) return 'більше ніж на 2 роки';
  if (days >= 60) return `приблизно на ${plural(Math.round(days / 30), 'місяць', 'місяці', 'місяців')}`;
  return `приблизно на ${plural(days, 'день', 'дні', 'днів')}`;
}

/** Блок «Місце в базі»: null — перевірок ще не було */
export function space(data) {
  const last = data.sizes.at(-1);
  if (!last) return null;
  const pct = (last.db / DB_LIMIT) * 100;
  const f = forecast(data.sizes);
  const level = data.checks.find((c) => c.key === 'db')?.level ?? 'ok';
  return {
    level, pct: Math.min(100, pct), shown: percent(last.db, DB_LIMIT), size: `${mb(last.db)} з ${mb(DB_LIMIT)}`,
    grows: !f ? 'Прогноз з’явиться через тиждень перевірок.'
      : !f.perDay ? 'За останній місяць база не виросла.'
        : `Росте приблизно на ${mb(f.perDay * 30)} за місяць. Вистачить ${lasts(f.daysLeft)}.`,
    act: level === 'bad' ? 'Переходьте на платну версію: сайт supabase.com, розділ Billing.'
      : level === 'warn' ? 'Час планувати платну версію: сайт supabase.com, розділ Billing.' : null,
    note: 'Сповіщення прийде на 70%, 85% і 95%.',
    files: `${percent(last.files, FILES_LIMIT)} · ${mb(last.files)} з ${mb(FILES_LIMIT)}`,
  };
}

/** Головне: працює / є проблема / перевірки зупинились */
export function status(data, now) {
  const at = data.last_tick ? Date.parse(data.last_tick) : null;
  if (!at) return { level: 'warn', text: 'Ще не запущено', note: 'Перша перевірка — за кілька хвилин' };
  if (now - at > STALE) return { level: 'bad', text: 'Перевірки зупинились', note: 'Стан додатка зараз невідомий. Напишіть мені' };
  const broken = data.checks.filter((c) => c.level === 'bad');
  const soft = data.checks.filter((c) => c.level === 'warn');
  if (broken.length) return { level: 'bad', text: 'Є проблема', note: broken.map((c) => c.label).join(', ') };
  if (soft.length) return { level: 'warn', text: 'Зверніть увагу', note: soft.map((c) => c.label).join(', ') };
  return { level: 'ok', text: 'Усе працює', note: 'Проблем немає' };
}

export function weekCounts(events, now) {
  const week = events.filter((e) => now - Date.parse(e.at) < 7 * DAY);
  const breaks = week.filter((e) => e.kind === 'break');
  // Звичайний вхід — не спроба зламу
  const attacks = week.filter((e) => e.kind === 'security' && e.level === 'bad');
  return { breaks: breaks.length, open: breaks.filter((e) => !e.fixed_at).length, attacks: attacks.length };
}

export function eventDays(events, now, label) {
  const days = [];
  for (const e of events) {
    const key = dayKey(Date.parse(e.at));
    if (days.at(-1)?.key !== key) days.push({ key, label: label(key, now), items: [] });
    days.at(-1).items.push(e);
  }
  return days;
}

/** Позначка праворуч: полагоджено / триває; у разових подій — нічого */
export const mark = (e) => (e.once ? null : e.fixed_at ? { done: true, text: 'Полагоджено' } : { done: false, text: 'Триває' });

/** Плитка «Копія бази»: коли зроблено останню */
export function backup(at, now) {
  if (!at) return ['ще немає', 'робить Claude на вашому Mac'];
  const ms = Date.parse(at);
  return [dayLabel(dayKey(ms), now).toLowerCase(), `о ${clock(ms)}`];
}

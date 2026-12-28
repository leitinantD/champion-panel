import { PUBLIC_KEY, URL_BASE } from './config.js';
import { backup, eventDays, MARKS, mark, space, status, weekCounts } from './watch.js';
import { buildItems, byDay, clock, dayLabel, downloadsView, kidsWord, matches, normalizePhone, phoneShares, todayCounts } from './logic.js';

const $ = (id) => document.getElementById(id);
const SESSION = 'champion.panel.session';
const SEEN = 'champion.panel.seen';
const EVERY = 20_000;
const DOWNLOADS_EVERY = 5 * 60_000; // звіт Apple — раз на добу, частіше питати ні до чого

// ---------- Елементи: тексти з бази йдуть лише через textContent ----------
function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
  return n;
}
const SVG = 'http://www.w3.org/2000/svg';
function icon(...paths) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
const ICONS = {
  kid: [circle(10, 8, 3.6), 'M3.5 19.5c.6-3.6 3.2-5.6 6.500-5.6s5.900 2 6.500 5.600M19 7.500v5M16.500 10h5'],
  parent: [circle(8.5, 8, 3.2), circle(17, 10.5, 2.3), 'M2.500 19c.5-3.400 2.900-5.200 6-5.200s5.500 1.800 6 5.200M16.800 15.300c2.500 0 4.200 1.300 4.700 3.700'],
  coach: ['M12 3.500l7 2.700v5.300c0 4.300-2.900 7.400-7 9-4.100-1.600-7-4.700-7-9V6.200z', 'M9 12l2.200 2.200L15.200 10'],
  break: ['M12 4l9 16H3z', 'M12 10v4.500', 'M12 17.300v.1'],
  security: ['M12 3.500l7 2.700v5.300c0 4.300-2.900 7.400-7 9-4.100-1.600-7-4.700-7-9V6.200z', 'M12 8.500v4', 'M12 15.500v.1'],
  limit: ['M4 7c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3z', 'M4 7v10c0 1.700 3.600 3 8 3s8-1.300 8-3V7', 'M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3'],
  people: [circle(10, 8, 3.6), 'M3.5 19.5c.6-3.600 3.200-5.600 6.500-5.600s5.900 2 6.500 5.600', 'M19.500 8v4', 'M19.500 15v.1'],
};

// ---------- Вхід ----------
const read = (k) => {
  try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
};
const saveSession = (s) =>
  localStorage.setItem(SESSION, JSON.stringify({ access: s.access_token, refresh: s.refresh_token, until: Date.now() + s.expires_in * 1000 }));

class ApiError extends Error {
  constructor(status, body) {
    super(body?.msg ?? body?.message ?? body?.error_description ?? `HTTP ${status}`);
    this.status = status;
    this.code = body?.error_code ?? body?.hint ?? body?.code;
  }
}
async function post(path, body, token) {
  const r = await fetch(URL_BASE + path, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* не JSON */ }
  if (!r.ok) throw new ApiError(r.status, data);
  return data;
}

/** Чинний токен. Оновлює одна вкладка за раз — інакше сервер вважатиме старий токен викраденим */
async function token(force = false) {
  const before = read(SESSION);
  if (!before) throw new ApiError(401, { message: 'no session' });
  if (!force && before.until - Date.now() > 60_000) return before.access;
  const renew = async () => {
    const s = read(SESSION);
    if (!s) throw new ApiError(401, { message: 'no session' });
    if (s.refresh !== before.refresh) return s.access; // уже оновила інша вкладка
    const fresh = await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh }).catch((e) => {
      // Сервер відмовив (не обрив зв’язку й не перевантаження) — цим входом уже не скористатись
      if (e.status >= 400 && e.status < 500 && e.status !== 429) throw new ApiError(401, { message: e.message });
      throw e;
    });
    saveSession(fresh);
    return fresh.access_token;
  };
  return navigator.locks ? navigator.locks.request('champion.panel', renew) : renew();
}

function errorText(e) {
  if (!(e instanceof ApiError)) return 'Немає зв’язку. Перевірте інтернет і спробуйте ще раз.';
  if (e.code === 'NO_ACCESS' || e.code === 'otp_disabled' || e.code === 'user_not_found') return 'Для цього номера доступ не відкрито.';
  if (e.code === 'otp_expired') return 'Невірний або застарілий код. Спробуйте ще раз.';
  if (e.status === 429) return 'Забагато спроб. Зачекайте хвилину й спробуйте ще раз.';
  if (e.status >= 500) return 'Сервер зараз не відповідає. Спробуйте трохи пізніше.';
  return 'Не вийшло. Спробуйте ще раз.';
}

let phone = '';
let againTimer;
const say = (text) => { $('msg').textContent = text; };

function showLogin(text = '') {
  stop();
  state.data = null;
  state.items = [];
  state.watch = null;
  state.downloads = null;
  state.downloadsAt = 0;
  for (const id of ['tiles', 'feed', 'coaches', 'downloads', 'phones-list', 'w-tiles', 'w-space', 'w-feed', 'w-checks']) $(id).replaceChildren(); // імена не лишаються на сторінці
  $('app').hidden = true;
  $('login').hidden = false;
  $('phone-form').hidden = false;
  $('code-form').hidden = true;
  $('code').value = '';
  clearInterval(againTimer);
  say(text);
}

async function busy(form, fn) {
  const b = form.querySelector('.go');
  if (b.disabled) return;
  b.disabled = true;
  say('');
  try { await fn(); } catch (e) { say(errorText(e)); } finally { b.disabled = false; }
}

async function sendCode() {
  // create_user: false — новий номер з сайту зареєструвати не можна, SMS йому не піде
  await post('/auth/v1/otp', { phone, create_user: false });
  let left = 60;
  const b = $('again');
  const tick = () => {
    b.disabled = left > 0;
    b.textContent = left > 0 ? `Надіслати ще раз через ${left} с` : 'Надіслати ще раз';
    if (left-- <= 0) clearInterval(againTimer);
  };
  clearInterval(againTimer);
  againTimer = setInterval(tick, 1000);
  tick();
}

$('phone-form').onsubmit = (e) => {
  e.preventDefault();
  busy(e.currentTarget, async () => {
    const ph = normalizePhone($('phone').value);
    if (!ph) return say('Введіть номер повністю, наприклад +380 67 123 45 67.');
    phone = ph;
    await sendCode();
    $('phone-form').hidden = true;
    $('code-form').hidden = false;
    $('code').focus();
  });
};
$('code-form').onsubmit = (e) => {
  e.preventDefault();
  busy(e.currentTarget, async () => {
    const code = $('code').value.replace(/\D/g, '');
    if (code.length !== 6) return say('Введіть 6 цифр із SMS.');
    saveSession(await post('/auth/v1/verify', { type: 'sms', phone, token: code }));
    await start();
  });
};
$('again').onclick = () => busy($('code-form'), sendCode);
$('other').onclick = () => { showLogin(); $('phone').focus(); };

async function signOut(text) {
  const s = read(SESSION);
  localStorage.removeItem(SESSION);
  if (!text) localStorage.removeItem(SEEN);
  showLogin(text);
  if (s) await post('/auth/v1/logout?scope=local', {}, s.access).catch(() => {});
}
$('exit').onclick = () => signOut();

// ---------- Дані ----------
const state = { tab: 'people', watch: null, downloads: null, downloadsAt: 0, days: 14, data: null, items: [], filter: 'all', open: new Set(), seen: 0, error: false, at: 0 };
let timer;
let loading = null;

function stop() {
  clearTimeout(timer);
  timer = undefined;
}

async function rpc(name, body) {
  try {
    return await post(`/rest/v1/rpc/${name}`, body, await token());
  } catch (e) {
    if (e.status !== 401 || !read(SESSION)) throw e;
    return post(`/rest/v1/rpc/${name}`, body, await token(true)); // токен відхилено — оновлюємо один раз
  }
}

/** Одне завантаження за раз; true — дані на екрані свіжі */
function load() {
  loading ??= (async () => {
    try {
      const [d, w, dl] = await Promise.all([
        rpc('club_activity', { p_days: state.days, p_known: state.data?.mark ?? null }),
        // Вкладка «Безпека» не відповіла — «Хто доєднався» працює далі
        rpc('watch_panel', {}).catch((e) => { if (e.status === 401) throw e; return null; }),
        Date.now() - state.downloadsAt < DOWNLOADS_EVERY ? null : rpc('store_downloads_panel', {}).catch((e) => { if (e.status === 401) throw e; return null; }),
      ]);
      if (w) state.watch = w;
      if (dl) {
        state.downloads = dl;
        state.downloadsAt = Date.now();
      }
      state.watchError = !w;
      if (!d.same) {
        const known = state.data && new Set(state.items.map((i) => i.key));
        state.data = d;
        state.items = buildItems(d);
        const fresh = known ? state.items.filter((i) => !known.has(i.key)).length : 0;
        if (fresh && !state.silent) $('say').textContent = `Нових записів: ${fresh}`;
      }
      state.silent = false;
      state.error = false;
      state.at = Date.now();
      const newest = Math.max(0, ...state.items.map((i) => i.at));
      if (state.seen === Infinity) state.seen = newest;
      if (document.visibilityState === 'visible') localStorage.setItem(SEEN, JSON.stringify(newest));
      return true;
    } catch (e) {
      const auth = e instanceof ApiError && (e.status === 401 || e.code === 'NO_ACCESS');
      if (auth) {
        await signOut(e.code === 'NO_ACCESS' ? errorText(e) : 'Увійдіть ще раз.');
        return false;
      }
      state.error = true;
      return false;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

async function tick() {
  stop();
  await load();
  if (!read(SESSION)) return;
  draw();
  if (document.visibilityState === 'visible') timer = setTimeout(tick, EVERY);
}

async function start() {
  // Позначка «Нове» — те, що з’явилось після минулого відвідування; на першому — нічого
  const seen = read(SEEN);
  state.seen = typeof seen === 'number' ? seen : Infinity;
  await tick();
  if (!read(SESSION)) return;
  $('login').hidden = true;
  $('app').hidden = false;
  draw();
}

document.addEventListener('visibilitychange', () => {
  if ($('app').hidden) return;
  if (document.visibilityState === 'visible') tick();
  else stop();
});
window.addEventListener('online', () => { if (!$('app').hidden) tick(); });
// Вийшли в іншій вкладці — виходимо й тут
window.addEventListener('storage', (e) => { if (e.key === SESSION && !e.newValue) showLogin(); });

// ---------- Екран ----------
function meter(value, of) {
  const b = el('b');
  b.style.width = `${of ? (value / of) * 100 : 0}%`;
  const m = el('div', 'meter', b);
  m.setAttribute('role', 'img');
  m.setAttribute('aria-label', `${value} з ${of}`);
  return m;
}

function drawTiles(now) {
  const t = state.data.totals;
  const today = todayCounts(state.items, now);
  const tile = (cls, label, value, ...rest) => el('div', `tile ${cls}`, el('div', 'l', label), el('div', 'v', ...value), ...rest);
  const share = t.kids ? Math.round((t.joined / t.kids) * 100) : 0;
  $('tiles').replaceChildren(
    tile('', 'Нові діти сьогодні', [String(today.kids)]),
    tile('', 'Батьки доєднались сьогодні', [String(today.parents)]),
    tile('wide', 'Діти, чиї батьки вже в додатку', [String(t.joined), el('small', '', `з ${t.kids} · ${share}%`)], meter(t.joined, t.kids)),
    tile('', 'Запрошення чекають', [String(t.invites)], el('div', 'd', t.expired ? `ще ${t.expired} прострочено` : 'ними ще не скористались')),
  );
}

function row(it, now) {
  const single = it.type === 'kid' && it.names.length === 1;
  const text = it.type === 'kid' ? `+${kidsWord(it.names.length)}` : it.text;
  const isNew = it.at > state.seen;
  const list = it.type === 'kid' && !single;
  const opened = list && state.open.has(it.key);
  const right = el('span', 'r', it.phone && el('span', 'ph', it.phone), isNew && el('span', 'new', 'Нове'), list && el('span', 'nm', 'Імена'), list && icon('M6 9.500l6 6 6-6'));
  const inner = [
    el('span', 't', now - it.at < 3 * 60_000 ? 'щойно' : clock(it.at)),
    el('span', 'ic', icon(...ICONS[it.type])),
    el('span', 'x', el('span', 'm', it.who, ' ', el('span', '', text)), el('span', 's', single ? `${it.names[0]} · ${it.place}` : it.place)),
    right,
  ];
  if (!list) return el('div', `ev ${it.type}`, el('div', 'row', ...inner));
  const b = el('button', 'row', ...inner);
  b.dataset.key = it.key;
  b.setAttribute('aria-expanded', String(opened));
  const names = el('div', 'names', ...it.names.map((n) => el('span', '', n)));
  names.hidden = !opened;
  return el('div', `ev ${it.type}`, b, names);
}

function drawFeed(now) {
  const focus = document.activeElement?.dataset?.key;
  const days = byDay(state.items.filter((i) => matches(i, state.filter)), now);
  $('feed').replaceChildren(
    ...(days.length
      ? days.flatMap((d) => [el('div', 'day', d.label), el('div', 'list', ...d.items.map((i) => row(i, now)))])
      : [el('div', 'list empty', 'За цей час нічого такого не було.')]),
  );
  if (focus) $('feed').querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  $('more').hidden = !state.data.more;
}

/** Числа підписано над кожним стовпчиком: на телефоні навести нема чим */
function dayBars(days) {
  return el('ol', 'bars', ...days.map((d) => {
    const bar = el('i');
    bar.style.height = `${Math.round(d.share * 72)}px`;
    const li = el('li', d.n ? '' : 'zero', el('b', '', d.n === null ? '–' : String(d.n)), d.n ? bar : null, el('span', '', String(d.num)));
    li.title = d.n === null ? `${d.date}: звіту ще немає` : `${d.date}: ${d.n}`;
    return li;
  }));
}

function dayList(months) {
  const line = (cls, label, n) => el('div', cls, el('span', '', label), el('b', '', n === null ? 'звіту ще немає' : String(n)));
  const box = el('div', 'dlist', ...months.flatMap((m) => [line('dl mo', m.name, m.total), ...m.days.map((d) => line(d.n ? 'dl' : 'dl zero', d.date, d.n))]));
  box.id = 'dl-days';
  box.hidden = !state.open.has('dl-days');
  return box;
}

function daysToggle(range) {
  const b = el('button', 'dt', el('span', '', range), el('span', 'r', 'Усі дні', icon('M6 9.500l6 6 6-6')));
  b.dataset.key = 'dl-days';
  b.setAttribute('aria-expanded', String(state.open.has('dl-days')));
  b.setAttribute('aria-controls', 'dl-days');
  return b;
}

function drawDownloads(now) {
  const v = downloadsView(state.downloads, now);
  $('downloads').hidden = !v;
  if (!v) return;
  const focus = document.activeElement?.dataset?.key === 'dl-days';
  $('downloads').replaceChildren(
    el('h2', '', 'Скачування'),
    el('p', v.late ? 'act' : '', v.note),
    el('div', 'big', String(v.total), el('small', '', 'скачали вперше')),
    ...(v.days ? [dayBars(v.days.chart), daysToggle(v.days.range), dayList(v.days.months)] : []),
    ...v.rows.map(([label, n]) => el('div', 'dl', el('span', '', label), el('b', '', String(n)))),
    el('div', 'co', el('div', '', el('span', '', 'Зараз увійшли з iPhone'), el('em', '', v.entered.text)), v.entered.of ? meter(v.entered.n, v.entered.of) : null),
  );
  if (focus) $('downloads').querySelector('.dt')?.focus({ preventScroll: true });
}

function drawPhones() {
  const s = phoneShares(state.data.phones);
  $('phones').hidden = !s?.total;
  if (!s) return;
  const bar = el('div', 'split', ...s.rows.filter((r) => r.n).map((r) => {
    const part = el('b', r.kind);
    part.style.flexGrow = r.n;
    return part;
  }));
  bar.setAttribute('aria-hidden', 'true'); // ті самі числа — у рядках нижче
  $('phones-list').replaceChildren(
    bar,
    ...s.rows.map((r) => el('div', 'pr', el('i', r.kind), el('span', '', r.label), el('b', '', String(r.n)), el('em', '', `${r.pct}%`))),
  );
}

function drawCoaches() {
  $('coaches').replaceChildren(
    ...state.data.by_coach.map((c) => {
      const name = el('span', '', c.city ? `${c.name} · ${c.city}` : c.name);
      return c.kids
        ? el('div', 'co', el('div', '', name, el('em', '', `${c.joined} з ${c.kids}`)), meter(c.joined, c.kids))
        : el('div', 'co none', el('div', '', name, el('em', '', 'дітей ще немає')));
    }),
  );
}

function drawWatch(now) {
  const w = state.watch;
  const st = w ? status(w, now) : { level: 'warn', text: 'Немає даних', note: 'Сервер не відповідає, пробую ще' };
  $('alarm').hidden = st.level === 'ok';
  if (!w) {
    $('w-tiles').replaceChildren(el('div', 'tile', el('div', 'l', 'Зараз'), el('div', `v ${st.level}`, st.text), el('div', 'd', st.note)));
    return;
  }
  const n = weekCounts(w.events, now);
  const db = space(w);
  const tile = (label, value, note, cls = '') => el('div', 'tile', el('div', 'l', label), el('div', `v ${cls}`, value), el('div', 'd', note));
  $('w-tiles').replaceChildren(
    tile('Зараз', st.text, st.note, st.level),
    tile('Поломки за 7 днів', String(n.breaks), n.open ? `зараз триває: ${n.open}` : n.breaks ? 'усе полагоджено' : 'не було'),
    tile('Загрози за 7 днів', String(n.attacks), n.attacks ? 'подробиці у стрічці' : 'не помічено'),
    tile('Копія бази', ...backup(w.last_backup, now)),
  );

  $('w-space').hidden = !db;
  if (db) {
    const g = el('div', `gauge ${db.level}`, meter(db.pct, 100), ...MARKS.map((m) => {
      const s = el('s', '', el('span', '', `${m}%`));
      s.style.left = `${m}%`;
      return s;
    }));
    g.firstElementChild.setAttribute('aria-label', `Зайнято ${db.shown}`);
    $('w-space').replaceChildren(
      el('h2', '', 'Місце в базі'),
      el('div', 'big', db.shown, el('small', '', db.size)), g,
      ...(db.act ? [el('p', 'act', db.act)] : []), el('p', '', db.grows), el('p', '', db.note),
      el('div', 'files', el('span', '', 'Фото'), el('em', '', db.files)),
    );
  }

  $('w-checks').replaceChildren(...w.checks.filter((c) => c.key !== 'db' && c.key !== 'files').map((c) => el('div', 'ck', el('i', c.level), el('span', '', c.label), el('em', '', c.value))));

  const days = eventDays(w.events, now, dayLabel);
  $('w-feed').replaceChildren(...(days.length
    ? days.flatMap((d) => [el('div', 'day', d.label), el('div', 'list', ...d.items.map((e) => {
      const m = mark(e);
      const cls = m?.done ? 'done' : e.level === 'warn' ? 'soft' : '';
      return el('div', `ev ${e.kind} ${cls}`, el('div', 'row',
        el('span', 't', clock(Date.parse(e.at))), el('span', 'ic', icon(...ICONS[e.kind])),
        el('span', 'x', el('span', 'm', e.title), el('span', 's', e.body)),
        el('span', 'r', m && el('span', `tag ${m.done ? 'done' : ''}`, m.text))));
    }))])
    : [el('div', 'list empty', 'Поки нічого не сталося.')]));
}

function draw() {
  const live = $('live');
  live.classList.toggle('bad', state.error);
  live.lastElementChild.textContent = state.error
    ? 'Немає зв’язку, пробую ще'
    : `Оновлено о ${clock(state.at)}`;
  if (!state.data) return;
  const now = Date.now();
  drawTiles(now);
  drawDownloads(now);
  drawPhones();
  drawFeed(now);
  drawCoaches();
  drawWatch(now);
}

$('tabs').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.tab = b.dataset.t;
  for (const x of $('tabs').children) x.setAttribute('aria-pressed', String(x === b));
  $('people').hidden = state.tab !== 'people';
  $('watch').hidden = state.tab !== 'watch';
  $('where').textContent = state.tab === 'watch' ? 'Стан додатка' : 'Хто доєднався';
};

$('seg').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || !state.data) return;
  state.filter = b.dataset.f;
  for (const x of $('seg').children) x.setAttribute('aria-pressed', String(x === b));
  drawFeed(Date.now());
};
/** Розгорнути чи згорнути: пам’ятаємо, бо кожне оновлення малює блок наново */
function toggle(b) {
  if (!b) return;
  const open = !state.open.has(b.dataset.key);
  if (open) state.open.add(b.dataset.key);
  else state.open.delete(b.dataset.key);
  b.setAttribute('aria-expanded', String(open));
  b.nextElementSibling.hidden = !open;
}
$('feed').onclick = (e) => toggle(e.target.closest('button.row'));
$('downloads').onclick = (e) => toggle(e.target.closest('button.dt'));
$('more').onclick = async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  await loading;
  state.days = state.days < 30 ? 30 : state.days < 90 ? 90 : 400;
  state.silent = true;
  await tick();
  b.disabled = false;
};

// Сторінку не можна вставити в чужий сайт
if (window.top !== window.self) document.body.replaceChildren();
else if (read(SESSION)) start();
else showLogin();

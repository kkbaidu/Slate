/* Slate mock-up. Sample data only: no server, no messages, no money. */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view'), layer = $('#layer'), root = document.documentElement;
const params = new URLSearchParams(location.search);
if (params.get('dark') === '1') root.dataset.theme = 'dark';
if (params.get('accent')) root.dataset.accent = params.get('accent');
if (params.get('type')) root.dataset.type = params.get('type');

const pic = (id, w = 400, h = 400) => {
  const [photo, focus] = id.split(/&(.*)/);
  return `https://images.unsplash.com/photo-${photo}?w=${w}&h=${h}&fit=crop&crop=${focus ? 'focalpoint&' + focus : 'faces'}&auto=format&q=70`;
};
const PHOTO = {
  cover: '1686671805337-7d8aa64b965f', chair: '1626383126210-15c15e62d9ba', braidsWide: '1613099084406-4b9140fc780a',
};
const SERVICES = [
  { id: 'fade', name: 'Haircut and fade', cat: 'Barber', mins: 45, price: 60, deposit: 0, color: '#ff6b35', img: '1567894340315-735d7c361db0' },
  { id: 'beard', name: 'Beard trim and shape', cat: 'Barber', mins: 20, price: 30, deposit: 0, color: '#f2a900', img: '1653758265969-b048bb0b328a' },
  { id: 'knotless', name: 'Knotless braids', cat: 'Braids', mins: 240, price: 350, deposit: 100, color: '#d6336c', img: '1572955304332-bf714bd49add' },
  { id: 'cornrows', name: 'Cornrows', cat: 'Braids', mins: 90, price: 120, deposit: 0, color: '#7048e8', img: '1673470907547-1c0c6a996095' },
  { id: 'wash', name: 'Wash, treatment and style', cat: 'Hair care', mins: 75, price: 150, deposit: 50, color: '#0ca678', img: '1709675154074-d33d811cd553' },
  { id: 'colour', name: 'Hair colour', cat: 'Hair care', mins: 120, price: 220, deposit: 80, color: '#1c7ed6', img: '1612459284970-e8f027596582', gap: [40, 45] },
];
const STAFF = [
  { id: 'kojo', name: 'Kojo', role: 'Barber', can: ['fade', 'beard'], img: '1684860078704-5b07ac577c2e' },
  { id: 'yaw', name: 'Yaw', role: 'Barber', can: ['fade', 'beard'], img: '1653758265969-b048bb0b328a&fp-x=.5&fp-y=.26&fp-z=1.9' },
  { id: 'ama', name: 'Ama', role: 'Braids and care', can: ['knotless', 'cornrows', 'wash'], img: '1764265150663-e58dcfc03252' },
  { id: 'efua', name: 'Efua', role: 'Braids and colour', can: ['knotless', 'cornrows', 'wash', 'colour'], img: '1697383904932-94304530a3dd' },
];
const svc = id => SERVICES.find(s => s.id === id);
const staff = id => STAFF.find(s => s.id === id);

const OPEN = 480, CLOSE = 1140, NOW = 680, STEP = 15; // 08:00, 19:00, 11:20
const TODAY = new Date(Date.UTC(2026, 11, 30));
const dayDate = d => new Date(TODAY.getTime() + d * 864e5);
const fmtDay = (d, o) => dayDate(d).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
const longDay = d => fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' });
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dur = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`;
const cedi = n => 'GH₵' + n.toLocaleString('en-GB');
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- state ---------- */
const bk = (id, day, who, service, start, client, status = 'confirmed', mins) =>
  ({ id, day, who, items: [service], start, mins: mins || svc(service).mins, client, status });
function seed() {
  const list = [
    bk(1, 0, 'kojo', 'fade', 495, 'Nii A.', 'completed'), bk(2, 0, 'kojo', 'beard', 555, 'Selorm', 'completed'),
    bk(3, 0, 'kojo', 'fade', 660, 'Kwame B.', 'in_service'), bk(4, 0, 'kojo', 'fade', 735, 'Fiifi'), bk(5, 0, 'kojo', 'fade', 900, 'Mr. Tetteh'),
    bk(6, 0, 'yaw', 'fade', 480, 'Ebo', 'completed'), bk(7, 0, 'yaw', 'fade', 570, 'Jojo', 'noshow'), bk(8, 0, 'yaw', 'beard', 670, 'Kofi M.', 'in_service', 30),
    bk(9, 0, 'yaw', 'fade', 780, 'Sena'), bk(10, 0, 'yaw', 'beard', 990, 'Paa K.'),
    bk(11, 0, 'ama', 'cornrows', 480, 'Abena', 'completed'), bk(12, 0, 'ama', 'knotless', 600, 'Akosua D.', 'in_service'), bk(13, 0, 'ama', 'wash', 900, 'Mansa'),
    bk(14, 0, 'efua', 'wash', 510, 'Dzifa', 'completed'), bk(15, 0, 'efua', 'colour', 630, 'Naa', 'in_service'), bk(16, 0, 'efua', 'cornrows', 840, 'Yaaba', 'arrived'),
  ];
  // A few of today's bookings came in online, some with a deposit.
  for (const [id, paid] of [[4, 0], [9, 0], [12, 100], [13, 50]]) Object.assign(list.find(b => b.id === id), { online: true, paid });
  const who = ['kojo', 'yaw', 'ama', 'efua'], names = ['Adwoa', 'Kweku', 'Esi', 'Mawuli', 'Araba', 'Nana Y.', 'Delali', 'Kobby'];
  let id = 100;
  for (let d = 1; d < 14; d++) who.forEach((w, i) => {
    for (let k = 0, t = OPEN + ((d * 3 + i) % 5) * (i < 2 ? 30 : 75); k < (i < 2 ? 4 : (d + i) % 3) && t < 1000; k++) {
      const can = staff(w).can, s = can[(d + i + k) % can.length];
      list.push(bk(id++, d, w, s, t, names[(id + d) % names.length]));
      t += svc(s).mins + ((d + k + i) % 3) * 45 + (d === 2 ? 0 : 15);
    }
  });
  return { bookings: list, next: 1000 };
}
const KEY = 'slate-mock-v4';
let db; try { db = JSON.parse(sessionStorage.getItem(KEY)); } catch {}
db ||= seed();
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(db)); } catch {} };
const ui = { cat: 'All', cart: new Set(), who: 'any', day: 0, time: null, step: 'time', focus: 'kojo', fresh: null, dd: 0, name: '', phone: '' };
let last = null;

/* ---------- availability ---------- */
const busy = (b, from, to) => {
  if (['noshow', 'cancelled'].includes(b.status)) return false;
  const s = svc(b.items[0]);
  // While colour develops the stylist is free for someone else.
  const parts = s.gap && b.items.length === 1 ? [[b.start, b.start + s.gap[0]], [b.start + s.gap[0] + s.gap[1], b.start + b.mins]] : [[b.start, b.start + b.mins]];
  return parts.some(([a, z]) => from < z && to > a);
};
const free = (who, day, start, mins, skip) => start >= OPEN && start + mins <= CLOSE &&
  !db.bookings.some(b => b.id !== skip && b.day === day && b.who === who && busy(b, start, start + mins));
const chosen = () => SERVICES.filter(s => ui.cart.has(s.id));
const totalMins = () => sum(chosen(), s => s.mins);
const totalPrice = () => sum(chosen(), s => s.price);
const totalDeposit = () => sum(chosen(), s => s.deposit);
const able = () => STAFF.filter(p => [...ui.cart].every(id => p.can.includes(id)));
const sunday = d => dayDate(d).getUTCDay() === 0;
function slots(day) {
  if (sunday(day) || !ui.cart.size) return [];
  const people = ui.who === 'any' ? able() : [staff(ui.who)], out = [];
  for (let t = OPEN; t + totalMins() <= CLOSE; t += STEP) {
    if (day === 0 && t < NOW + 30) continue;
    const ok = people.filter(p => free(p.id, day, t, totalMins()));
    if (!ok.length) continue;
    const load = p => sum(db.bookings.filter(b => b.day === day && b.who === p.id), b => b.mins);
    out.push({ t, who: ok.sort((a, b) => load(a) - load(b))[0].id });
  }
  return out;
}

/* ---------- motion and feedback ---------- */
const calm = () => !window.gsap || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
const finishSoon = t => (setTimeout(() => t.progress(1), 1200), t);
function enter(sel, o = {}) {
  if (calm()) return;
  const els = $$(sel); if (!els.length) return;
  finishSoon(gsap.from(els, { y: 18, opacity: 0, duration: .5, ease: 'power3.out', stagger: .035, clearProps: 'transform,opacity', ...o }));
}
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  t.classList.add('on'); clearTimeout(toastTimer);
  if (undo) t.querySelector('button').onclick = () => { t.classList.remove('on'); undo(); };
  toastTimer = setTimeout(() => t.classList.remove('on'), undo ? 6000 : 3000);
}
const go = h => { if (location.hash === '#' + h) render(); else location.hash = h; };

/* ---------- shop page ---------- */
function shop() {
  const cats = ['All', ...new Set(SERVICES.map(s => s.cat))];
  view.innerHTML = `
  <div class="shop">
    <div class="topbar"><button class="icon" type="button" data-share aria-label="Share this page"><i class="ph-bold ph-share-network"></i></button>
      <a class="icon" href="#diary" aria-label="Staff view"><i class="ph-bold ph-user-circle"></i></a></div>
    <div class="hero">
      <img class="main" src="${pic(PHOTO.cover, 1000, 800)}" alt="A barber finishing a cut in the shop">
      <img class="side" src="${pic(PHOTO.braidsWide, 700, 300)}" alt="Braided hairstyle">
      <img class="side" src="${pic(SERVICES[0].img, 360, 300)}" alt="Fade haircut">
      <img class="side" src="${pic(PHOTO.chair, 360, 300)}" alt="Styling chair">
    </div>
    <header class="shop-head card">
      <h1>Crown &amp; Comb</h1>
      <p class="muted">Barbering, braids and hair care in Osu, Accra.</p>
      <div class="meta"><span class="chip open"><i class="ph-fill ph-circle"></i>Open until 19:00</span>
        <span class="chip"><i class="ph-bold ph-map-pin"></i>Oxford Street, Osu</span></div>
    </header>
    <div class="cols">
      <section class="section"><h2>Services</h2>
        <div class="filters">${cats.map(c => `<button type="button" data-cat="${c}" aria-pressed="${c === ui.cat}">${c}</button>`).join('')}</div>
        <div class="services">${SERVICES.filter(s => ui.cat === 'All' || s.cat === ui.cat).map(s => `
          <button type="button" class="service card" data-svc="${s.id}" aria-pressed="${ui.cart.has(s.id)}">
            <img src="${pic(s.img, 200, 200)}" alt="" loading="lazy">
            <span><h3>${s.name}</h3><span class="muted">${dur(s.mins)}${s.deposit ? ` · ${cedi(s.deposit)} deposit` : ''}</span>
              <div class="price num">${cedi(s.price)}</div></span>
            <span class="add"><i class="ph-bold ph-${ui.cart.has(s.id) ? 'check' : 'plus'}"></i></span>
          </button>`).join('')}</div>
      </section>
      <aside style="display:grid;gap:28px;align-content:start">
        <section class="section"><h2>The team</h2><div class="team">${STAFF.map(p => `
          <figure><img src="${pic(p.img, 300, 375)}" alt="" loading="lazy"><figcaption>${p.name}<span>${p.role}</span></figcaption></figure>`).join('')}</div></section>
        <section class="card hours"><h2>Opening hours</h2><dl><dt>Monday to Friday</dt><dd class="num">08:00 – 19:00</dd><dt>Saturday</dt><dd class="num">08:00 – 19:00</dd><dt>Sunday</dt><dd>Closed</dd></dl>
          <p class="note">Free to move or cancel up to 6 hours before.</p></section>
      </aside>
    </div>
    <p class="sample">Sample shop for this mock-up. The names, prices and bookings are made up, and the photos are stock photos.</p>
    <div class="bookbar"></div>
  </div>`;
  bookbar();
  $$('[data-cat]').forEach(b => b.onclick = () => { ui.cat = b.dataset.cat; const y = scrollY; shop(); scrollTo(0, y); $(`[data-cat="${ui.cat}"]`).focus(); });
  $$('[data-svc]').forEach(b => b.onclick = () => {
    const id = b.dataset.svc, adding = !ui.cart.has(id);
    ui.cart[adding ? 'add' : 'delete'](id);
    if (adding && !able().length) { ui.cart.delete(id); return toast('No one does both of those. Book them separately.'); }
    ui.time = null; if (ui.who !== 'any' && !able().some(p => p.id === ui.who)) ui.who = 'any';
    b.setAttribute('aria-pressed', adding);
    $('.add i', b).className = `ph-bold ph-${adding ? 'check' : 'plus'}`;
    if (adding) fly($('img', b));
    bookbar();
  });
  $('[data-share]').onclick = () => toast('In the real app this shares the shop link.');
}
function bookbar() {
  const bar = $('.bookbar'), n = ui.cart.size;
  bar.innerHTML = `<div class="sum"><b class="num">${n ? cedi(totalPrice()) : 'Pick a service'}</b>
    <span>${n ? `${dur(totalMins())} · ${chosen().map(s => s.name).join(', ')}` : 'Tap the ones you want'}</span></div>
    <button type="button" class="btn primary" ${n ? '' : 'disabled'}>Choose a time<i class="ph-bold ph-arrow-right"></i></button>`;
  $('button', bar).onclick = () => { ui.step = 'time'; go('book'); };
}
function fly(img) {
  if (calm()) return;
  const a = img.getBoundingClientRect(), z = $('.bookbar').getBoundingClientRect();
  const c = img.cloneNode(); c.className = 'fly';
  Object.assign(c.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
  document.body.append(c);
  finishSoon(gsap.to(c, { x: z.left + 40 - a.left, y: z.top - a.top, scale: .2, opacity: .3, duration: .6, ease: 'power3.in', onComplete: () => c.remove() }));
}

/* ---------- booking flow ---------- */
function summary(cta) {
  const who = ui.time ? staff(ui.time.who).name : ui.who === 'any' ? 'Anyone' : staff(ui.who).name;
  return `<aside class="card summary"><h2>Your booking</h2>
    ${chosen().map(s => `<div class="line"><img src="${pic(s.img, 120, 120)}" alt=""><div><b>${s.name}</b><small>${dur(s.mins)}</small></div><b class="num">${cedi(s.price)}</b></div>`).join('')}
    <div class="line"><div><small>With</small><b>${who}</b></div><div><small>When</small><b class="num">${ui.time ? `${fmtDay(ui.day, { weekday: 'short', day: 'numeric', month: 'short' })}, ${hm(ui.time.t)}` : 'Pick a time'}</b></div></div>
    <div class="total"><span>Total</span><span class="num">${cedi(totalPrice())}</span></div>
    ${totalDeposit() ? `<p class="note">Pay ${cedi(totalDeposit())} now to hold your time. The rest at the shop.</p>` : '<p class="note">Nothing to pay now. Pay at the shop.</p>'}
    ${cta}</aside>`;
}
function book() {
  if (!ui.cart.size) ui.cart.add('fade');
  if (ui.step === 'details' && ui.time) return details();
  const days = Array.from({ length: 14 }, (_, d) => ({ d, n: slots(d).length }));
  if (!days[ui.day].n) ui.day = (days.find(x => x.n) || days[0]).d;
  const list = slots(ui.day);
  const groups = [['Morning', 'sun-horizon', 0, 720], ['Afternoon', 'sun', 720, 1020], ['Evening', 'moon', 1020, 1440]];
  view.innerHTML = `<div class="flow">
    <div class="flow-head"><a class="icon" href="#shop" aria-label="Back to the shop"><i class="ph-bold ph-arrow-left"></i></a><h1>Pick your time</h1></div>
    <div class="flow-grid"><div>
      <h2>Who with?</h2>
      <div class="people">
        <button type="button" class="person" data-who="any" aria-pressed="${ui.who === 'any'}"><span class="av"><i class="ph-bold ph-users-three"></i></span>Anyone</button>
        ${able().map(p => `<button type="button" class="person" data-who="${p.id}" aria-pressed="${ui.who === p.id}"><img class="av" src="${pic(p.img, 160, 160)}" alt="">${p.name}</button>`).join('')}
      </div>
      <h2 style="margin-top:18px">${fmtDay(ui.day, { month: 'long', year: 'numeric' })}</h2>
      <div class="days">${days.map(({ d, n }) => `<button type="button" class="day ${n && n < 6 ? 'busy' : ''}" data-day="${d}" aria-pressed="${d === ui.day}" ${n ? '' : 'disabled'} aria-label="${longDay(d)}${n ? '' : ', no times'}">
        <span>${d === 0 ? 'Today' : fmtDay(d, { weekday: 'short' })}</span><b>${dayDate(d).getUTCDate()}</b><i></i></button>`).join('')}</div>
      ${list.length ? `<button type="button" class="next" data-t="${list[0].t}"><i class="ph-fill ph-lightning"></i><span>First free: ${hm(list[0].t)} with ${staff(list[0].who).name}</span></button>` : '<p class="muted">No times in the next two weeks. Try another person or fewer services.</p>'}
      ${groups.map(([label, icon, a, z]) => { const g = list.filter(s => s.t >= a && s.t < z); return g.length ? `<div class="period"><i class="ph-bold ph-${icon}"></i>${label}</div><div class="slots">${g.map(s => `<button type="button" class="slot" data-t="${s.t}" aria-pressed="${ui.time?.t === s.t}">${hm(s.t)}</button>`).join('')}</div>` : ''; }).join('')}
    </div>
    ${summary(`<button type="button" class="btn primary block" data-continue style="margin-top:14px" ${ui.time ? '' : 'disabled'}>Continue</button>`)}
    </div></div>`;
  const redraw = focus => { const y = scrollY, x = $('.days').scrollLeft; book(); $('.days').scrollLeft = x; scrollTo(0, y); $(focus)?.focus({ preventScroll: true }); };
  $$('[data-who]').forEach(b => b.onclick = () => { ui.who = b.dataset.who; ui.time = null; redraw(`[data-who="${ui.who}"]`); enter('.slot', { stagger: .012, y: 10 }); });
  $$('[data-day]').forEach(b => b.onclick = () => { ui.day = +b.dataset.day; ui.time = null; redraw(`[data-day="${ui.day}"]`); enter('.slot', { stagger: .012, y: 10 }); });
  $$('[data-t]').forEach(b => b.onclick = () => {
    ui.time = list.find(s => s.t === +b.dataset.t);
    redraw(`.slot[data-t="${ui.time.t}"]`);
    if (innerWidth < 860) $('[data-continue]').scrollIntoView({ block: 'end', behavior: calm() ? 'auto' : 'smooth' });
  });
  $('[data-continue]').onclick = () => { ui.step = 'details'; details(); scrollTo(0, 0); };
}
function details() {
  const dep = totalDeposit();
  view.innerHTML = `<div class="flow">
    <div class="flow-head"><button type="button" class="icon" data-back aria-label="Back to times"><i class="ph-bold ph-arrow-left"></i></button><h1>Nearly yours</h1></div>
    <div class="flow-grid"><form novalidate>
      <p class="chip" style="margin-bottom:18px"><i class="ph-bold ph-timer"></i>We are holding ${hm(ui.time.t)} for&nbsp;<b class="num" id="hold">10:00</b></p>
      <label class="field">Your name<input name="name" autocomplete="name" value="${esc(ui.name)}"></label>
      <label class="field">Phone number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(ui.phone)}" placeholder="024 000 0000"></label>
      <p class="error" id="err" role="alert"></p>
      <button class="btn primary block">${dep ? `Pay ${cedi(dep)} with mobile money` : 'Confirm booking'}</button>
      <p class="note">${dep ? 'You approve the payment on your phone. ' : ''}This is a mock-up: nothing is sent or charged.</p>
    </form>
    ${summary('')}</div></div>`;
  let left = 600; clearInterval(details.t);
  details.t = setInterval(() => { const el = $('#hold'); if (!el || --left < 0) return clearInterval(details.t); el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; }, 1000);
  $('[data-back]').onclick = () => { ui.step = 'time'; book(); };
  const form = $('form');
  form.oninput = () => { ui.name = form.name.value; ui.phone = form.phone.value; };
  form.onsubmit = e => {
    e.preventDefault();
    const name = form.name.value.trim(), digits = form.phone.value.replace(/\D/g, '');
    const bad = !name ? [form.name, 'Enter your name.'] : digits.length < 10 ? [form.phone, 'Enter a 10-digit phone number.'] : null;
    $$('input', form).forEach(i => i.removeAttribute('aria-invalid'));
    if (bad) { $('#err').textContent = bad[1]; bad[0].setAttribute('aria-invalid', 'true'); return bad[0].focus(); }
    if (!free(ui.time.who, ui.day, ui.time.t, totalMins())) { toast('That time was just taken. Pick another.'); ui.time = null; ui.step = 'time'; return book(); }
    if (!dep) return confirmBooking(name, 0);
    view.innerHTML = `<div class="wait"><span class="pulse"><i class="ph-fill ph-device-mobile"></i></span><h1>Check your phone</h1><p class="muted">Approve ${cedi(dep)} to hold your time.</p></div>`;
    setTimeout(() => { if (location.hash === '#book') confirmBooking(name, dep); }, 2200);
  };
}
function confirmBooking(name, paid) {
  const id = db.next++;
  db.bookings.push({ id, day: ui.day, who: ui.time.who, items: [...ui.cart], start: ui.time.t, mins: totalMins(), client: name, status: 'confirmed', paid, online: true });
  save(); last = id; ui.fresh = id; ui.cart.clear(); ui.time = null; ui.step = 'time';
  go('ticket');
}

/* ---------- ticket ---------- */
function ticket() {
  const b = db.bookings.find(x => x.id === last) || db.bookings.filter(x => x.online).pop()
    || { day: 1, who: 'kojo', items: ['fade'], start: 600, mins: 45, client: 'Kingsley', paid: 0 };
  const items = b.items.map(svc), price = sum(items, s => s.price);
  view.innerHTML = `<div class="ticket-page">
    <h1>You’re booked</h1>
    <div class="ticket">
      <div class="stub"><img src="${pic(items[0].img, 760, 300)}" alt=""><div class="in"><h2>${items.map(s => s.name).join(' + ')}</h2><p class="muted">Crown &amp; Comb, Oxford Street, Osu</p></div></div>
      <div class="tear"></div>
      <div class="rest">
        <div class="big"><small>${fmtDay(b.day, { weekday: 'long' })}</small><b>${fmtDay(b.day, { day: 'numeric', month: 'short' })}</b></div>
        <div class="big"><small>Time</small><b class="num">${hm(b.start)}</b></div>
        <div><small>With</small><b>${staff(b.who).name}</b></div>
        <div><small>For</small><b>${esc(b.client)}</b></div>
        <div><small>Paid now</small><b class="num">${cedi(b.paid || 0)}</b></div>
        <div><small>Pay at the shop</small><b class="num">${cedi(price - (b.paid || 0))}</b></div>
      </div>
    </div>
    <div class="actions"><button type="button" class="btn dark" data-ics><i class="ph-bold ph-calendar-plus"></i>Add to calendar</button>
      <button type="button" class="btn" data-move>Move or cancel</button><a class="btn" href="#diary">See it in the diary<i class="ph-bold ph-arrow-right"></i></a></div>
  </div>`;
  if (!calm()) {
    finishSoon(gsap.timeline()
      .from('.ticket-page h1', { y: 20, opacity: 0, duration: .4 })
      .from('.stub', { y: -40, opacity: 0, duration: .5, ease: 'power3.out' }, .1)
      .from('.rest', { y: 40, opacity: 0, duration: .5, ease: 'power3.out' }, .1)
      .from('.tear', { scaleX: 0, duration: .35 }, .45)
      .from('.actions > *', { y: 14, opacity: 0, stagger: .06, duration: .35 }, .5));
  }
  $('[data-ics]').onclick = () => {
    const at = m => fmtDay(b.day, { year: 'numeric' }) + String(dayDate(b.day).getUTCMonth() + 1).padStart(2, '0') + String(dayDate(b.day).getUTCDate()).padStart(2, '0') + 'T' + hm(m).replace(':', '') + '00Z';
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Slate//Mockup//EN', 'BEGIN:VEVENT', `UID:${b.id || 0}@slate.invalid`, `DTSTAMP:${at(NOW)}`, `DTSTART:${at(b.start)}`, `DTEND:${at(b.start + b.mins)}`, `SUMMARY:${items.map(s => s.name).join(' + ')} at Crown & Comb`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'booking.ics'; a.click(); URL.revokeObjectURL(a.href);
  };
  $('[data-move]').onclick = () => toast('In the real app this opens your private booking link.');
}

/* ---------- business shell ---------- */
const shell = (page, body) => `<div class="biz"><nav class="rail" aria-label="Staff"><span class="logo">Slate</span>
  ${[['diary', 'calendar-dots', 'Diary'], ['queue', 'users-three', 'Queue'], ['owner', 'chart-line-up', 'Owner'], ['shop', 'storefront', 'Shop page']].map(([h, i, t]) =>
  `<a href="#${h}" ${h === page ? 'aria-current="page"' : ''} aria-label="${t}"><i class="ph-bold ph-${i}"></i><span>${t}</span></a>`).join('')}</nav>
  <div class="work">${body}</div></div>`;

/* ---------- diary ---------- */
const PX = 1.5; // pixels per minute
const onDay = d => db.bookings.filter(b => b.day === d && b.status !== 'cancelled');
const today = () => onDay(0);
const price = b => sum(b.items.map(svc), s => s.price);
function diary() {
  const target0 = ui.fresh && db.bookings.find(b => b.id === ui.fresh);
  if (target0) { ui.dd = target0.day; ui.focus = target0.who; }
  const narrow = innerWidth < 700, cols = narrow ? [staff(ui.focus)] : STAFF, list = onDay(ui.dd);
  view.innerHTML = shell('diary', `
    <div class="work-head"><h1>${longDay(ui.dd)}</h1>
      <span class="steps"><button type="button" class="icon" data-day-step="-1" aria-label="Previous day" ${ui.dd === 0 ? 'disabled style="opacity:.35"' : ''}><i class="ph-bold ph-caret-left"></i></button>
      <button type="button" class="icon" data-day-step="1" aria-label="Next day" ${ui.dd === 13 ? 'disabled style="opacity:.35"' : ''}><i class="ph-bold ph-caret-right"></i></button></span>
      <button type="button" class="btn primary" data-walkin><i class="ph-bold ph-plus"></i>Walk-in</button></div>
    <div class="stats">
      <span class="chip"><b class="num">${list.length}</b>bookings</span>
      <span class="chip"><b class="num">${list.filter(b => b.status === 'in_service').length}</b>in the chair</span>
      <span class="chip"><b class="num">${list.filter(b => b.status === 'arrived').length}</b>waiting</span>
      <span class="chip"><b class="num">${cedi(sum(list.filter(b => b.status === 'completed'), price))}</b>finished</span></div>
    ${narrow ? `<div class="who">${STAFF.map(p => `<button type="button" data-focus="${p.id}" aria-pressed="${p.id === ui.focus}"><img src="${pic(p.img, 80, 80)}" alt="">${p.name}</button>`).join('')}</div>` : ''}
    <div class="grid-wrap card"><div class="grid" style="--n:${cols.length};--h:${60 * PX}px">
      <div class="col-head"></div>${cols.map(p => `<div class="col-head"><img src="${pic(p.img, 80, 80)}" alt=""><span>${p.name}<small>${p.role}</small></span></div>`).join('')}
      <div class="times" style="height:${(CLOSE - OPEN) * PX}px">${Array.from({ length: (CLOSE - OPEN) / 60 }, (_, i) => i ? `<span style="top:${i * 60 * PX}px">${hm(OPEN + i * 60)}</span>` : '').join('')}</div>
      ${cols.map(p => `<div class="col" data-col="${p.id}">${list.filter(b => b.who === p.id).map(block).join('')}</div>`).join('')}
    </div></div>`);
  const grid = $('.grid'), headH = $('.col-head').offsetHeight;
  if (ui.dd === 0) grid.insertAdjacentHTML('beforeend', `<div class="nowline" style="top:${headH + (NOW - OPEN) * PX}px"><b class="num">${hm(NOW)}</b></div>`);
  const target = ui.fresh && $(`[data-id="${ui.fresh}"]`);
  $('.grid-wrap').scrollTop = target ? Math.max(0, target.offsetTop - 80) : ui.dd ? 0 : (NOW - OPEN - 90) * PX;
  $$('[data-day-step]').forEach(b => b.onclick = () => { ui.dd += +b.dataset.dayStep; ui.fresh = null; diary(); $(`[data-day-step="${b.dataset.dayStep}"]`).focus(); });
  $$('[data-focus]').forEach(b => b.onclick = () => { ui.fresh = null; ui.focus = b.dataset.focus; diary(); });
  $('[data-walkin]').onclick = walkin;
  $$('.ev').forEach(drag);
}
const LABEL = { confirmed: 'Booked', arrived: 'Arrived', in_service: 'In the chair', completed: 'Finished', noshow: 'Did not show' };
function block(b) {
  const s = svc(b.items[0]), top = (b.start - OPEN) * PX, h = b.mins * PX - 3;
  const icon = { completed: 'check-circle', in_service: 'scissors', arrived: 'hand-waving', noshow: 'x-circle' }[b.status] || (b.online ? 'globe' : '');
  const cls = [b.status === 'completed' ? 'done' : b.status, b.id === ui.fresh ? 'fresh' : ''].join(' ');
  return `<button type="button" class="ev ${cls}" data-id="${b.id}" style="top:${top}px;height:${h}px;--c:${s.color}" aria-label="${esc(b.client)}, ${s.name}, ${hm(b.start)}, ${LABEL[b.status]}">
    <b>${icon ? `<i class="ph-fill ph-${icon}"></i>` : ''}${esc(b.client)}</b><span class="num">${hm(b.start)} · ${b.items.map(i => svc(i).name).join(', ')}</span>
    ${s.gap && b.items.length === 1 ? `<span class="gap" style="top:${s.gap[0] * PX}px;height:${s.gap[1] * PX}px">Colour developing</span>` : ''}</button>`;
}
function drag(el) {
  const b = db.bookings.find(x => x.id === +el.dataset.id);
  el.onkeydown = e => {
    const step = { ArrowUp: -STEP, ArrowDown: STEP }[e.key];
    if (!step || !e.altKey) return;
    e.preventDefault(); move(b, b.who, b.start + step);
  };
  el.onclick = e => { if (e.detail === 0) detail(b); }; // keyboard
  el.onpointerdown = e => {
    if (e.button) return;
    const x0 = e.clientX, y0 = e.clientY; let moved = false;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = m => {
      const dx = m.clientX - x0, dy = m.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true; el.classList.add('drag'); el.style.translate = `${dx}px ${dy}px`;
    };
    el.onpointercancel = () => { el.onpointermove = null; el.classList.remove('drag'); el.style.translate = ''; };
    el.onpointerup = u => {
      el.onpointermove = null;
      if (!moved) return detail(b);
      const col = document.elementsFromPoint(u.clientX, u.clientY).find(n => n.classList.contains('col'));
      const start = b.start + Math.round((u.clientY - y0) / PX / STEP) * STEP;
      if (col) move(b, col.dataset.col, start); else diary();
    };
  };
}
function keep(fn) { const top = $('.grid-wrap')?.scrollTop; fn(); save(); ui.fresh = null; diary(); if (top != null) $('.grid-wrap').scrollTop = top; }
function move(b, who, start) {
  const why = !staff(who).can.includes(b.items[0]) || !b.items.every(i => staff(who).can.includes(i)) ? `${staff(who).name} does not do that service.`
    : !free(who, b.day, start, b.mins, b.id) ? `${staff(who).name} is busy then.` : null;
  if (why) { keep(() => {}); return toast(why); }
  if (who === b.who && start === b.start) return keep(() => {});
  const was = { who: b.who, start: b.start };
  keep(() => Object.assign(b, { who, start }));
  $(`[data-id="${b.id}"]`)?.focus({ preventScroll: true });
  toast(`Moved to ${hm(start)} with ${staff(who).name}`, () => keep(() => Object.assign(b, was)));
}
function walkin() {
  ui.dd = 0; ui.fresh = null;
  const options = STAFF.filter(p => p.can.includes('fade')).map(p => {
    let t = Math.ceil(NOW / STEP) * STEP; while (t < CLOSE && !free(p.id, 0, t, 45)) t += STEP; return { p, t };
  }).filter(o => o.t + 45 <= CLOSE).sort((a, b) => a.t - b.t);
  drawer(`<h2>Walk-in haircut</h2><p class="muted">45 min · ${cedi(60)}</p><div class="choices">${options.map((o, i) =>
    `<button type="button" class="btn ${i ? '' : 'primary'} block" data-pick="${i}">${o.p.name} at ${hm(o.t)}</button>`).join('') || '<p>No barber is free today.</p>'}</div>`);
  $$('[data-pick]').forEach(btn => btn.onclick = () => {
    const { p, t } = options[+btn.dataset.pick], id = db.next++;
    close(); ui.focus = p.id;
    db.bookings.push(bk(id, 0, p.id, 'fade', t, 'Walk-in', 'arrived')); ui.fresh = id; save(); diary();
    toast(`Added: ${p.name} at ${hm(t)}`, () => keep(() => db.bookings.splice(db.bookings.findIndex(x => x.id === id), 1)));
  });
}
function detail(b) {
  const next = { confirmed: ['arrived', 'Mark arrived'], arrived: ['in_service', 'Start'], in_service: ['completed', 'Finish and take payment'] }[b.status];
  drawer(`<h2>${esc(b.client)}</h2><span class="chip" style="justify-self:start">${LABEL[b.status]}</span><div>
    <div class="row"><span>Service</span><b>${b.items.map(i => svc(i).name).join(', ')}</b></div>
    <div class="row"><span>Time</span><b class="num">${hm(b.start)} – ${hm(b.start + b.mins)}</b></div>
    <div class="row"><span>With</span><b>${staff(b.who).name}</b></div>
    <div class="row"><span>To pay</span><b class="num">${cedi(price(b) - (b.paid || 0))}</b></div></div>
    <div class="choices">${next ? `<button type="button" class="btn primary block" data-to="${next[0]}">${next[1]}</button>` : ''}
    ${b.status === 'confirmed' ? '<button type="button" class="btn block" data-to="noshow">Did not show</button><button type="button" class="btn block" data-to="cancelled">Cancel booking</button>' : ''}</div>`);
  $$('[data-to]').forEach(btn => btn.onclick = () => {
    const was = b.status, to = btn.dataset.to; close();
    keep(() => b.status = to);
    toast(to === 'cancelled' ? 'Booking cancelled' : `${b.client}: ${LABEL[to].toLowerCase()}`, () => keep(() => b.status = was));
  });
}
let opener;
function drawer(html) {
  opener = document.activeElement;
  layer.innerHTML = `<div class="scrim"></div><div class="drawer" role="dialog" aria-modal="true" tabindex="-1">${html}<button type="button" class="btn block" data-close>Close</button></div>`;
  view.inert = true;
  $('.scrim').onclick = $('[data-close]').onclick = close;
  $('.drawer').focus();
  if (!calm()) finishSoon(gsap.from('.drawer', { [innerWidth < 700 ? 'yPercent' : 'xPercent']: 105, duration: .35, ease: 'power3.out', clearProps: 'transform' }));
}
function close() { layer.innerHTML = ''; view.inert = false; if (opener?.isConnected) opener.focus({ preventScroll: true }); }
addEventListener('keydown', e => { if (e.key === 'Escape' && layer.innerHTML) close(); });

/* ---------- queue board ---------- */
let line = [{ n: 'Kwesi', s: 'fade' }, { n: 'Ato', s: 'beard' }, { n: 'Maame', s: 'cornrows' }, { n: 'Junior', s: 'fade' }];
function queue() {
  const now = who => today().find(b => b.who === who && b.status === 'in_service');
  // Estimated wait: when each suitable person is next free, in order of the line.
  const freeAt = Object.fromEntries(STAFF.map(p => [p.id, (b => b ? Math.max(NOW + 5, b.start + b.mins) : NOW)(now(p.id))]));
  const rows = line.map(q => {
    const p = STAFF.filter(x => x.can.includes(q.s)).sort((a, b) => freeAt[a.id] - freeAt[b.id])[0];
    const wait = freeAt[p.id] - NOW; freeAt[p.id] += svc(q.s).mins; return { ...q, p, wait };
  });
  const url = 'https://example.com/crown-and-comb/queue';
  let qr = ''; if (window.qrcode) { const q = qrcode(0, 'M'); q.addData(url); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }
  view.innerHTML = `<div class="board">
    <header><h1>Crown &amp; Comb</h1><span class="clock num">${hm(NOW)}</span><a class="btn" href="#diary" style="background:#2b2320">Back</a></header>
    <div class="split"><div style="display:grid;gap:22px">
      <section><h2>In the chair</h2><div class="chairs">${STAFF.map(p => { const b = now(p.id); return `<div class="chair"><img src="${pic(p.img, 420, 560)}" alt=""><div><b>${p.name}</b>${b ? `<span>${esc(b.client)} · done about ${hm(Math.max(NOW + 5, b.start + b.mins))}</span>` : '<span class="free">Free now</span>'}</div></div>`; }).join('')}</div></section>
      <section class="join">${qr}<div><h2>Join the queue</h2><p>Scan with your phone. We text you when you’re nearly up.</p></div></section>
    </div>
    <section><h2>Up next</h2><ul class="queue">${rows.map((r, i) => `<li><span class="pos num">${i + 1}</span><div><b>${esc(r.n)}</b><small>${svc(r.s).name} · ${r.p.name}</small></div><b class="num">${r.wait ? `~${r.wait} min` : 'Now'}</b></li>`).join('') || '<li>No one is waiting.</li>'}</ul>
      <button type="button" class="btn block" data-join style="background:#f8f2ee;color:#1b1512;margin-top:12px"><i class="ph-bold ph-plus"></i>Add to the queue</button></section>
    </div></div>`;
  $('[data-join]').onclick = () => { if (line.length >= 7) return toast('The sample queue is full.'); line.push({ n: ['Efo', 'Lamisi', 'Bright'][line.length % 3], s: 'fade' }); queue(); $('[data-join]').focus(); enter('.queue li:last-child'); };
}

/* ---------- owner ---------- */
let charts = [];
function owner() {
  const list = today(), done = list.filter(b => b.status === 'completed');
  const takings = sum(done, price), booked = sum(list.filter(b => b.status !== 'noshow'), price);
  const gaps = STAFF.map(p => { let t = Math.ceil((NOW + 30) / STEP) * STEP; while (t < CLOSE && !free(p.id, 0, t, 60)) t += STEP; let z = t; while (z < CLOSE && free(p.id, 0, t, z - t + STEP)) z += STEP; return { p, t, z }; }).filter(g => g.z - g.t >= 60);
  view.innerHTML = shell('owner', `<div class="work-head"><h1>Today at a glance</h1></div><div class="owner">
    <section class="card tile money-tile s5"><p class="muted">Finished so far</p><div class="hero-num num" data-count="${takings}">${cedi(takings)}</div>
      <p class="muted num">${cedi(booked)} booked for the whole day</p><div id="spark"></div></section>
    <div class="minis s7">
      <section class="card tile mini"><b class="num">${list.length}</b><span class="muted">bookings today</span></section>
      <section class="card tile mini"><b class="num">${list.filter(b => b.status === 'noshow').length}</b><span class="muted">did not show</span></section>
      <section class="card tile mini"><b class="num">${list.filter(b => b.online).length}</b><span class="muted">booked online today</span></section>
      <section class="card tile mini"><b class="num">${cedi(sum(list, b => b.paid || 0))}</b><span class="muted">deposits in</span></section>
    </div>
    <section class="card tile s8"><h2>Takings, last two weeks</h2><div id="area"></div></section>
    <section class="card tile s4"><h2>What sells today</h2><div id="donut"></div></section>
    <section class="card tile s7"><h2>Busy hours, last four weeks</h2><div id="heat"></div></section>
    <section class="card tile s5"><h2>Empty time today</h2><div class="gaps">${gaps.map(g => `<div class="gap-row"><img src="${pic(g.p.img, 90, 90)}" alt=""><div><b>${g.p.name}</b><small class="num">${hm(g.t)} – ${hm(g.z)}</small></div><button type="button" class="btn" data-offer="${g.p.name}">Offer it</button></div>`).join('') || '<p class="muted">The day is full.</p>'}</div></section>
  </div>`);
  $$('[data-offer]').forEach(b => b.onclick = () => toast(`In the real app this texts clients on ${b.dataset.offer}’s waitlist.`));
  draw(list);
  const n = $('[data-count]');
  if (!calm()) { const o = { v: 0 }; finishSoon(gsap.to(o, { v: takings, duration: .9, ease: 'power2.out', onUpdate: () => n.textContent = cedi(Math.round(o.v)) })); }
}
function draw(list) {
  if (!window.ApexCharts) return;
  const css = k => getComputedStyle(root).getPropertyValue(k).trim();
  const accent = css('--accent'), soft = css('--soft'), line = css('--line'), dark = root.dataset.theme === 'dark';
  const base = { chart: { fontFamily: css('--text'), toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: !calm() }, foreColor: soft }, dataLabels: { enabled: false }, grid: { borderColor: line, strokeDashArray: 4 }, tooltip: { theme: dark ? 'dark' : 'light' } };
  const add = (id, o) => { const c = new ApexCharts($(id), { ...base, ...o, chart: { ...base.chart, ...o.chart } }); c.render(); charts.push(c); };
  const open = Array.from({ length: 14 }, (_, i) => i - 14).filter(d => !sunday(d)); // closed on Sundays
  const days = [620, 880, 1040, 1310, 540, 760, 690, 910, 1280, 1520, 720, 980].slice(0, open.length);
  const labels = open.map(d => fmtDay(d, { day: 'numeric', month: 'short' }));
  add('#spark', { chart: { type: 'area', height: 80, sparkline: { enabled: true } }, series: [{ name: 'Takings', data: days }], colors: [accent], stroke: { curve: 'smooth', width: 3 }, fill: { type: 'gradient', gradient: { opacityFrom: .5, opacityTo: 0 } }, tooltip: { enabled: false } });
  add('#area', { chart: { type: 'area', height: 250 }, series: [{ name: 'Takings', data: days }], colors: [accent], stroke: { curve: 'smooth', width: 3 }, fill: { type: 'gradient', gradient: { opacityFrom: .4, opacityTo: .02 } }, xaxis: { categories: labels, tickAmount: 6, labels: { rotate: 0, hideOverlappingLabels: true }, axisBorder: { show: false }, axisTicks: { show: false }, tooltip: { enabled: false } }, yaxis: { min: 0, labels: { formatter: v => cedi(Math.round(v)) } } });
  const byService = SERVICES.map(s => ({ s, v: sum(list.filter(b => b.status !== 'noshow' && b.items[0] === s.id), price) })).filter(x => x.v);
  add('#donut', { chart: { type: 'donut', height: 300 }, series: byService.map(x => x.v), labels: byService.map(x => x.s.name), colors: byService.map(x => x.s.color), stroke: { width: 0 }, legend: { position: 'bottom' }, plotOptions: { pie: { donut: { size: '70%', labels: { show: true, total: { show: true, label: 'Booked', color: soft, formatter: w => cedi(w.globals.seriesTotals.reduce((a, c) => a + c, 0)) }, value: { color: css('--ink'), formatter: v => cedi(+v) } } } } }, tooltip: { y: { formatter: v => cedi(v) } } });
  const hours = ['8', '10', '12', '14', '16', '18'];
  const heat = [['Sat', [60, 90, 100, 95, 85, 55]], ['Fri', [35, 55, 70, 75, 90, 70]], ['Thu', [25, 45, 55, 50, 60, 40]], ['Wed', [20, 40, 50, 45, 55, 35]], ['Tue', [15, 30, 45, 40, 45, 30]], ['Mon', [10, 25, 35, 30, 35, 20]]];
  add('#heat', { chart: { type: 'heatmap', height: 260 }, series: heat.map(([name, d]) => ({ name, data: d.map((y, i) => ({ x: hours[i] + ':00', y })) })), colors: [accent], stroke: { width: 3, colors: [css('--card')] }, plotOptions: { heatmap: { radius: 8, shadeIntensity: .9 } }, legend: { show: false }, tooltip: { y: { formatter: v => v + '% of chairs busy' } } });
}

/* ---------- router ---------- */
const PAGES = { shop, book, ticket, diary, queue, owner };
function render() {
  charts.forEach(c => c.destroy()); charts = [];
  layer.innerHTML = ''; view.inert = false; $('#toast').classList.remove('on');
  const page = location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'shop';
  PAGES[page](); scrollTo(0, 0);
  if (page === 'shop') enter('.shop-head, .service, .team figure');
  if (page === 'book') enter('.person, .day, .slot', { stagger: .01, y: 10 });
  if (page === 'diary') enter('.ev', { stagger: .02, y: 8 });
  if (page === 'owner') enter('.tile', { stagger: .06 });
}
addEventListener('hashchange', () => { render(); view.focus({ preventScroll: true }); });
let wide = innerWidth < 700;
addEventListener('resize', () => { if ((innerWidth < 700) !== wide) { wide = innerWidth < 700; if (['#diary', '#owner'].includes(location.hash)) render(); } });
render();

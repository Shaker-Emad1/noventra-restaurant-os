// NOVENTRA Restaurant OS - front end
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const LRI = '\u2066', PDI = '\u2069';
const money = (n) => LRI + (Math.round(Number(n) || 0)).toLocaleString('en-US') + PDI;
const num = (n, d = 0) => LRI + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + PDI;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');

// One date format for the whole app: day first, local time, 24h clock.
// The API hands back timestamps as "YYYY-MM-DD HH:mm:ss" in shop-local time,
// so they are parsed as local and never pushed through UTC.
const tsDate = (v) => {
  if (v instanceof Date) return v;
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  // a bare YYYY-MM-DD is a calendar day, so build it in local time
  const bare = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (bare) return new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3]));
  const d = new Date(raw.replace(' ', 'T'));
  return isNaN(d.getTime()) ? null : d;
};
const fmtDate = (v) => { const d = tsDate(v); return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : '—'; };
const fmtTime = (v) => { const d = tsDate(v); return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '—'; };
const fmtDateTime = (v) => { const d = tsDate(v); return d ? `${fmtDate(v)} · ${fmtTime(v)}` : '—'; };
const dayKey = (v) => { const d = tsDate(v); return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : ''; };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

let BOOT = null;

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (res.status === 401) { location.href = '/login.html'; throw new Error('unauthorized'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'حصل خطأ');
  return data;
}

function toast(msg, isErr = false) {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, 2600);
}

function modal(html, onMount) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay"><div class="modal"><button class="close" type="button" id="modal-x" aria-label="قفل" title="قفل">✕</button>${html}</div></div>`;
  const overlay = $('.overlay', root);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  const x = $('#modal-x', root);
  if (x) x.onclick = closeModal;
  if (onMount) onMount($('.modal', root));
}
function closeModal() { $('#modal-root').innerHTML = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#modal-root') && $('#modal-root').innerHTML) closeModal(); });

const ICONS = {
  pos: '<path d="M3 9h18M6 3h12a1 1 0 0 1 1 1v16H5V4a1 1 0 0 1 1-1Z"/><path d="M9 13h6"/>',
  dash: '<path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z"/>',
  floor: '<path d="M3 3h18v18H3z"/><path d="M3 12h18M12 3v18"/>',
  shift: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  orders: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
  kitchen: '<path d="M6 3v8a3 3 0 0 0 6 0V3M9 11v10"/><path d="M18 3c1.5 2 2 4 2 6s-.5 4-2 6v6"/>',
  menu: '<path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  inv: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  reports: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  staff: '<circle cx="9" cy="8" r="3.2"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M17 11a3 3 0 1 0 0-6M22 20c0-2.6-1.6-4.4-4-5"/>',
  cash: '<path d="M3 6h18v12H3z"/><circle cx="12" cy="12" r="3"/>',
  customers: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  delivery: '<path d="M3 16V6h11v10"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.5 19l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3 13.6H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.7 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1A1.6 1.6 0 0 0 16.5 5l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.5Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>'
};
const icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;

const SCREENS = [
  { id: 'pos', title: 'نقطة البيع', short: 'البيع', icon: 'pos', group: 'التشغيل اليومي' },
  { id: 'dashboard', title: 'لوحة المالك', short: 'المالك', icon: 'dash', group: 'التشغيل اليومي' },
  { id: 'floor', title: 'الصالة والطاولات', short: 'الطاولات', icon: 'floor', group: 'التشغيل اليومي' },
  { id: 'shift', title: 'خط الوردية', short: 'الوردية', icon: 'shift', group: 'التشغيل اليومي' },
  { id: 'orders', title: 'الطلبات', short: 'الطلبات', icon: 'orders', group: 'التشغيل اليومي' },
  { id: 'kitchen', title: 'شاشة المطبخ', short: 'المطبخ', icon: 'kitchen', group: 'التشغيل اليومي' },
  { id: 'menu', title: 'إدارة المنيو', short: 'المنيو', icon: 'menu', group: 'الإدارة والمال' },
  { id: 'inventory', title: 'المخزون', short: 'المخزون', icon: 'inv', group: 'الإدارة والمال' },
  { id: 'reports', title: 'التقارير والتحليلات', short: 'التقارير', icon: 'reports', group: 'الإدارة والمال' },
  { id: 'staff', title: 'الموظفون', short: 'الموظفين', icon: 'staff', group: 'الإدارة والمال' },
  { id: 'cash', title: 'الخزنة والمالية', short: 'الخزنة', icon: 'cash', group: 'الإدارة والمال' },
  { id: 'customers', title: 'العملاء والولاء', short: 'العملاء', icon: 'customers', group: 'العملاء والنظام' },
  { id: 'delivery', title: 'التوصيل', short: 'التوصيل', icon: 'delivery', group: 'العملاء والنظام' },
  { id: 'settings', title: 'الإعدادات', short: 'الإعدادات', icon: 'settings', group: 'العملاء والنظام' }
];

function renderRail(active) {
  let html = `<div class="brand"><div class="mark">N</div><div><b>NOVENTRA</b><small>Restaurant OS</small></div></div>`;
  let lastGroup = '';
  for (const s of SCREENS) {
    if (s.group !== lastGroup) { html += `<div class="nav-label">${s.group}</div>`; lastGroup = s.group; }
    html += `<a class="nav-btn ${s.id === active ? 'active' : ''}" href="#${s.id}">${icon(s.icon)}<span class="lbl-full">${s.title}</span><span class="lbl-short">${s.short}</span></a>`;
  }
  html += `<div class="rail-foot">${esc(BOOT?.restaurant || '')}<br>${esc(BOOT?.branch || '')}</div>`;
  $('#rail').innerHTML = html;
}

function renderTopbar(screen) {
  const s = BOOT?.shift;
  const shiftPill = s
    ? `<span class="pill cream"><span class="dot"></span>الوردية مفتوحة</span>`
    : `<span class="pill ghost">مفيش وردية</span>`;
  $('#topbar').innerHTML = `
    <h1>${esc(screen.title)}</h1>
    <div class="spacer"></div>
    ${shiftPill}
    <span class="pill olive">${icon('staff')} admin</span>
    <button class="btn sm ghost" id="btn-logout">${icon('logout')} خروج</button>`;
  $('#btn-logout').onclick = async () => { await api('/logout', { method: 'POST' }); location.href = '/login.html'; };
}

const VIEWS = {};
let CURRENT = 'pos';

async function go(id, opts = {}) {
  const screen = SCREENS.find(s => s.id === id) || SCREENS[0];
  CURRENT = screen.id;
  if (location.hash !== '#' + screen.id) history.replaceState(null, '', '#' + screen.id);
  try { await refreshBoot(); } catch (e) { }
  renderRail(screen.id);
  renderTopbar(screen);
  const view = $('#view');
  view.innerHTML = `<div class="panel cream"><div class="empty">بيتحمّل…</div></div>`;
  try {
    await VIEWS[screen.id](view, opts);
  } catch (e) {
    view.innerHTML = `<div class="panel cream"><div class="empty">${esc(e.message)}</div></div>`;
  }
}

async function refreshBoot() { BOOT = await api('/bootstrap'); }

window.addEventListener('hashchange', () => {
  const id = location.hash.replace('#', '') || 'pos';
  if (id !== CURRENT) go(id);
});

// ---------------- POS ----------------
const posState = { orderId: null, order: null, type: 'dinein', tableId: null, cat: 0, q: '', method: null, received: '', payAmount: '' };

VIEWS.pos = async (view) => {
  if (!BOOT) await refreshBoot();
  const cats = BOOT.categories;
  const products = BOOT.products;
  const tables = BOOT.tables;

  view.innerHTML = `
    <div class="pos">
      <div class="panel cream cart" id="cart"></div>
      <div class="grid" style="gap:13px">
        <div class="row" style="gap:10px">
          <div class="search" style="flex:1;min-width:200px">${icon('menu')}<input id="pos-q" placeholder="ابحث عن صنف أو باركود" value="${esc(posState.q)}"></div>
          <button class="btn cream" id="pos-new">طلب جديد</button>
        </div>
        <div class="seg on-cream" id="pos-cats">
          <button data-cat="0" class="${posState.cat === 0 ? 'active' : ''}">الكل</button>
          ${cats.map(c => `<button data-cat="${c.id}" class="${posState.cat === c.id ? 'active' : ''}">${esc(c.name)}</button>`).join('')}
        </div>
        <div class="prod-grid" id="pos-grid"></div>
        <div class="mobile-cart" id="m-cart"></div>
      </div>
      <div class="pos-side grid" style="gap:13px">
        <div class="panel olive">
          <h3>${icon('floor')} الطاولة</h3>
          <div class="seg" id="pos-types" style="margin-bottom:10px">
            <button data-type="dinein" class="${posState.type === 'dinein' ? 'active' : ''}">صالة</button>
            <button data-type="takeaway" class="${posState.type === 'takeaway' ? 'active' : ''}">تيك أواي</button>
            <button data-type="delivery" class="${posState.type === 'delivery' ? 'active' : ''}">دليفري</button>
          </div>
          <div class="grid" style="gap:8px" id="pos-tables">
            ${tables.map(t => `<button class="pill ${posState.tableId === t.id ? 'cream' : 'ghost'}" data-table="${t.id}" style="justify-content:center">${esc(t.name)} · ${num(t.seats)}</button>`).join('')}
          </div>
        </div>
        <div class="panel deep">
          <h3>${icon('dash')} النهارده</h3>
          <div class="hint muted-on-terra">طلبات شغالة: <b class="num">${num(BOOT.stats.open_orders)}</b></div>
          <div class="hint muted-on-terra" style="margin-top:6px">في المطبخ: <b class="num">${num(BOOT.stats.kitchen)}</b></div>
          <div class="hint muted-on-terra" style="margin-top:6px">طاولات مشغولة: <b class="num">${num(BOOT.stats.tables_busy)}</b> من <b class="num">${num(BOOT.stats.tables_total)}</b></div>
        </div>
      </div>
    </div>`;

  const drawGrid = () => {
    const q = posState.q.trim();
    const list = products.filter(p => (posState.cat === 0 || p.category_id === posState.cat) &&
      (!q || p.name.includes(q) || (p.category || '').includes(q)));
    $('#pos-grid').innerHTML = list.length ? list.map(p => `
      <button class="pcard" data-product="${p.id}">
        <span class="badge-status ${p.available ? '' : 'out'}">${p.available ? 'متاح' : 'خلص'}</span>
        ${tile(p.name, p.category, 'ph')}
        <b>${esc(p.name)}</b>
        <span class="facts"><span class="price">${money(p.price)} ج.م</span><span class="mini">${num(p.prep_minutes)} دقيقة</span></span>
      </button>`).join('') : `<div class="panel cream"><div class="empty">مفيش أصناف مطابقة</div></div>`;
    $$('#pos-grid .pcard').forEach(b => b.onclick = () => addItem(Number(b.dataset.product)));
  };

  const drawCart = async () => {
    const box = $('#cart');
    const posRoot = document.querySelector('.pos');
    if (posRoot) posRoot.classList.toggle('has-order', !!posState.orderId);
    const bar = $('#m-cart');
    if (bar) {
      if (posState.orderId && posState.order) {
        const oo = posState.order, n = (oo.items || []).reduce((a, i) => a + i.qty, 0);
        bar.innerHTML = `<span class="mc-sum"><b class="num">${money(oo.total)}</b> ج.م · ${num(n)} صنف</span><button class="btn wine sm" id="mc-go">الفاتورة</button>`;
        $('#mc-go').onclick = () => box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        bar.style.display = 'flex';
      } else { bar.innerHTML = ''; bar.style.display = 'none'; }
    }
    if (!posState.orderId) {
      box.innerHTML = `
        <h2 style="font-size:22px">طلب جديد؟</h2>
        <p class="hint muted">اختار نوع الطلب والطاولة، وبعدها اضغط على الأصناف.</p>
        <div class="seg on-cream" style="margin-top:8px">
          <button class="${posState.type === 'dinein' ? 'active' : ''}" data-type="dinein">صالة</button>
          <button class="${posState.type === 'takeaway' ? 'active' : ''}" data-type="takeaway">تيك أواي</button>
          <button class="${posState.type === 'delivery' ? 'active' : ''}" data-type="delivery">دليفري</button>
        </div>
        ${posState.type === 'dinein' ? `<div class="grid" style="gap:6px;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:12px">
          ${tables.map(t => `<button class="pill ${posState.tableId === t.id ? 'olive' : 'soft'}" data-ptable="${t.id}" style="justify-content:center;font-size:12.5px;padding:7px 6px">${esc(t.name.replace('طاولة ', ''))}</button>`).join('')}
        </div>` : ''}
        <button class="btn wine block big" style="margin-top:14px" id="cart-open">ابدأ طلب</button>
        <p class="hint muted" style="margin-top:10px">${BOOT.shift ? 'الوردية مفتوحة، جاهز للبيع.' : 'لازم تفتح وردية من خط الوردية الأول.'}</p>`;
      $$('#cart .seg button').forEach(b => b.onclick = () => { posState.type = b.dataset.type; drawCart(); drawTypeBtns(); });
      $$('#cart [data-ptable]').forEach(b => b.onclick = () => { posState.tableId = Number(b.dataset.ptable); drawCart(); drawTypeBtns(); });
      $('#cart-open').onclick = openOrder;
      return;
    }
    const o = posState.order;
    if (!o) return;
    const items = o.items || [];
    const due = Math.max(0, Math.round((Number(o.total) || 0) - (Number(o.paid) || 0)));
    box.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center">
        <b style="font-size:19px">طلب #${num(o.number)}</b>
        <span class="row" style="gap:8px;align-items:center">
          <span class="chip ${o.status === 'open' ? 'cream' : 'olive'}">${statusLabel(o.status)}</span>
          <button class="cart-x" id="cart-close" type="button" aria-label="اقفل تفاصيل الطلب" title="اقفل">✕</button>
        </span>
      </div>
      <div class="hint muted">${o.table_name ? esc(o.table_name) + ' · ' : ''}${typeLabel(o.type)}${o.customer_name ? ' · ' + esc(o.customer_name) : ''}</div>
      <div class="receipt-lines">
        ${items.length ? items.map(i => `
          <div class="rline">
            <div class="grow">
              <b>${esc(i.name)}</b>
              <span class="unit">${money(i.unit_price)} ج.م</span>
            </div>
            <div class="qty">
              <button data-dec="${i.id}">−</button><b>${num(i.qty)}</b><button data-inc="${i.id}">+</button>
            </div>
            <span class="amt">${money(i.qty * i.unit_price)}</span>
          </div>`).join('') : `<div class="empty">لسه مفيش أصناف. اضغط على الأصناف على الشمال.</div>`}
      </div>
      <div class="totals">
        <div><span>المجموع</span><span class="num">${money(o.subtotal)} ج.م</span></div>
        ${(o.discount || 0) > 0 ? `<div><span>خصم</span><span class="num">− ${money(o.discount)} ج.م</span></div>` : ''}
        <div><span>خدمة ${num(BOOT.service_rate)}%</span><span class="num">${money(o.service)} ج.م</span></div>
        <div><span>ضريبة ${num(BOOT.tax_rate)}%</span><span class="num">${money(o.tax)} ج.م</span></div>
        <div class="grand"><span>الإجمالي</span><span class="num">${money(o.total)} ج.م</span></div>
      </div>
      <div class="field"><label>خصم على الفاتورة (ج.م)</label>
        <div class="disc-row">
          <input class="input" id="disc" inputmode="decimal" value="${o.discount ? o.discount : ''}" placeholder="اكتب مبلغ الخصم">
          <div class="disc-btns">
            <button class="btn sm olive" id="disc-apply">تطبيق</button>
            <button class="btn sm ghost-ink" data-discpct="10">10%</button>
            <button class="btn sm ghost-ink" data-discpct="100">100%</button>
          </div>
        </div>
      </div>
      <div class="pay-grid">
        <button class="pay ${posState.method === 'cash' ? 'active' : ''}" data-method="cash">كاش</button>
        <button class="pay ${posState.method === 'card' ? 'active' : ''}" data-method="card">كارت</button>
        <button class="pay ${posState.method === 'wallet' ? 'active' : ''}" data-method="wallet">محفظة</button>
      </div>
      <div class="field"><label>المبلغ اللي هيتحصّل دلوقتي</label><input class="input" id="pay-amount" inputmode="decimal" value="${esc(posState.payAmount === '' || !Number(posState.payAmount) ? Math.round(due) : posState.payAmount)}" placeholder="${Math.round(due)}"></div>
      <div class="field"><label>المستلم من العميل</label><input class="input" id="received" inputmode="decimal" value="${esc(posState.received)}" placeholder="${Math.round(due)}"></div>
      <div class="row" style="justify-content:space-between"><span class="hint muted">الباقي للعميل</span><b class="num" id="change">0</b></div>
      <div class="hint" id="pay-msg" style="color:var(--wine);font-weight:900;display:none"></div>
      <div class="grid g2" style="gap:8px">
        <button class="btn olive" id="send-kitchen" ${items.length && o.status === 'open' ? '' : 'disabled'}>${o.status === 'open' ? 'ابعت للمطبخ' : 'اتبعته للمطبخ'}</button>
        <button class="btn cream" id="hold">علّق الطلب</button>
      </div>
      <button class="btn wine block big" id="pay-now" ${items.length ? '' : 'disabled'}>تحصيل <span id="pay-lbl">${money(due)}</span> ج.م</button>
      ${(o.paid || 0) > 0 ? `<div class="hint muted">مدفوع جزئيًا: ${money(o.paid)} من ${money(o.total)} · المتبقي ${money(due)} — اختار طريقة دفع تانية وكمّل الباقي.</div>` : ''}
      <button class="btn cream block sm" id="cart-dismiss">إغلاق</button>
      <button class="btn sm ghost-ink" id="cancel-order" style="justify-self:start">إلغاء الطلب</button>`;

    $$('#cart [data-method]').forEach(b => b.onclick = () => { posState.method = b.dataset.method; drawCart(); });
    $$('#cart [data-inc]').forEach(b => b.onclick = () => changeQty(Number(b.dataset.inc), 1));
    $$('#cart [data-dec]').forEach(b => b.onclick = () => changeQty(Number(b.dataset.dec), -1));
    const rec = $('#received');
    const amt = $('#pay-amount');
    const payBtn = $('#pay-now');
    const upd = () => {
      const a = Math.max(0, Number(amt.value || 0));
      const v = Number(rec.value || 0);
      posState.received = rec.value;
      posState.payAmount = amt.value;
      $('#change').textContent = v > a ? money(v - a) : '0';
      const lbl = $('#pay-lbl');
      if (lbl) lbl.textContent = money(a);
      const msg = $('#pay-msg');
      let text = '';
      if (!posState.method) text = 'اختار طريقة الدفع الأول: كاش، كارت، أو محفظة.';
      else if (a <= 0) text = 'اكتب المبلغ المطلوب تحصيله.';
      else if (a > due + 0.009) text = `المبلغ أكبر من المتبقي (${Math.round(due)} ج.م).`;
      else if (posState.method === 'cash' && v > 0 && v < a) text = `المستلم أقل من المطلوب بـ ${Math.round(a - v)} ج.م. كمّل المبلغ أو اختار طريقة دفع تانية.`;
      msg.style.display = text ? 'block' : 'none';
      msg.textContent = text;
      if (payBtn) payBtn.disabled = !!text || !(o.items || []).length;
    };
    rec.oninput = upd; amt.oninput = upd; upd();

    const applyDiscount = async (raw) => {
      const subtotal = Number(o.subtotal || 0);
      let d = Number(raw || 0);
      if (!isFinite(d) || d < 0) d = 0;
      let note = '';
      // the server refuses a discount equal to the whole bill, so the ceiling
      // is one pound under the items total
      const cap = Math.max(0, Math.floor(subtotal - 1));
      if (d > cap) {
        d = cap;
        note = `الخصم أكبر من المسموح — أقصى خصم ${Math.round(cap)} ج.م من مجموع ${Math.round(subtotal)} ج.م.`;
      }
      try {
        await api(`/orders/${o.id}/discount`, { method: 'POST', body: { discount: Math.round(d * 100) / 100 } });
        toast(note || (d > 0 ? `اتطبق خصم ${Math.round(d)} ج.م` : 'اتشال الخصم'), !!note);
        await loadOrder();
      } catch (e) { toast(e.message, true); }
    };
    $('#disc-apply').onclick = () => applyDiscount(Number($('#disc').value || 0));
    $$('#cart [data-discpct]').forEach(b => b.onclick = () => {
      const pct = Number(b.dataset.discpct);
      const base = Number(o.subtotal || 0);
      if (pct >= 100) { toast('الخصم لازم يقل عن مجموع الأصناف', true); return; }
      applyDiscount(Math.floor(base * pct) / 100);
    });
    $('#send-kitchen').onclick = async () => {
      try { await api(`/orders/${o.id}/send`, { method: 'POST' }); toast('الطلب راح المطبخ'); await loadOrder(); }
      catch (e) { toast(e.message, true); }
    };
    $('#hold').onclick = () => { posState.orderId = null; posState.order = null; drawCart(); toast('الطلب محفوظ ومفتوح، تقدر ترجع له من الطلبات'); };
    const dismiss = () => { posState.orderId = null; posState.order = null; drawCart(); toast('الطلب مفتوح زي ما هو — تقدر ترجع له من الطلبات'); };
    const cartX = $('#cart-close');
    if (cartX) cartX.onclick = dismiss;
    const cartDismiss = $('#cart-dismiss');
    if (cartDismiss) cartDismiss.onclick = dismiss;
    $('#pay-now').onclick = async () => {
      try {
        const part = Math.max(0, Number(($('#pay-amount') || {}).value || due));
        const r = await api(`/orders/${o.id}/pay`, { method: 'POST', body: { method: posState.method, amount: part, received: Number(posState.received || part) } });
        posState.received = '';
        if (!r.complete) {
          toast(`اتحصّل ${Math.round(part)} ج.م · فاضل ${Math.round(r.remaining)} ج.م`);
          posState.payAmount = '';
          await loadOrder();
          return;
        }
        toast(`تم الدفع · الباقي ${Math.round(r.change)} ج.م`);
        posState.orderId = null; posState.order = null; posState.payAmount = ''; posState.method = null;
        await refreshBoot(); drawGrid();
        view.querySelector('#pos-tables').innerHTML = BOOT.tables.map(t => `<button class="pill ${posState.tableId === t.id ? 'cream' : 'ghost'}" data-table="${t.id}" style="justify-content:center">${esc(t.name)} · ${num(t.seats)}</button>`).join('');
        drawCart();
      } catch (e) { toast(e.message, true); }
    };
    $('#cancel-order').onclick = async () => {
      try { await api(`/orders/${o.id}/cancel`, { method: 'POST' }); posState.orderId = null; posState.order = null; toast('تم إلغاء الطلب'); await refreshBoot(); drawCart(); }
      catch (e) { toast(e.message, true); }
    };
  };

  const drawTypeBtns = () => {
    $$('#pos-types button').forEach(b => b.classList.toggle('active', b.dataset.type === posState.type));
    $$('#pos-tables button').forEach(b => b.classList.toggle('cream', Number(b.dataset.table) === posState.tableId) || b.classList.toggle('ghost', Number(b.dataset.table) !== posState.tableId));
  };

  async function openOrder() {
    posState.payAmount = '';
    try {
      const r = await api('/orders', { method: 'POST', body: { type: posState.type, table_id: posState.type === 'dinein' ? posState.tableId : null } });
      posState.orderId = r.id;
      await loadOrder();
      await refreshBoot();
    } catch (e) { toast(e.message, true); }
  }

  async function loadOrder() {
    if (!posState.orderId) return;
    posState.order = await api(`/orders/${posState.orderId}`);
    drawCart();
  }

  async function addItem(productId) {
    if (!posState.orderId) await openOrder();
    if (!posState.orderId) return;
    try { await api(`/orders/${posState.orderId}/items`, { method: 'POST', body: { product_id: productId, qty: 1 } }); await loadOrder(); }
    catch (e) { toast(e.message, true); }
  }

  async function changeQty(itemId, delta) {
    const item = (posState.order.items || []).find(i => i.id === itemId);
    if (!item) return;
    const q = item.qty + delta;
    try {
      if (q <= 0) await api(`/orders/${posState.orderId}/items/${itemId}`, { method: 'DELETE' });
      else await api(`/orders/${posState.orderId}/items/${itemId}`, { method: 'PATCH', body: { qty: q } });
      await loadOrder();
    } catch (e) { toast(e.message, true); }
  }

  drawGrid();
  $$('#pos-cats button').forEach(b => b.onclick = () => {
    posState.cat = Number(b.dataset.cat);
    $$('#pos-cats button').forEach(x => x.classList.toggle('active', x === b));
    drawGrid();
  });
  $('#pos-q').oninput = (e) => { posState.q = e.target.value; drawGrid(); };
  $('#pos-new').onclick = () => { posState.orderId = null; posState.order = null; posState.received = ''; drawCart(); };
  $$('#pos-types button').forEach(b => b.onclick = () => { posState.type = b.dataset.type; drawTypeBtns(); drawCart(); });
  $$('#pos-tables button').forEach(b => b.onclick = () => { posState.tableId = Number(b.dataset.table); posState.type = 'dinein'; drawTypeBtns(); drawCart(); });
  await drawCart();
};

const IMGS = {
  'برجر لحم': 'burger', 'بيتزا فرن حطب': 'pizza', 'باستا طماطم': 'pasta', 'ساندويتش مشوي': 'sandwich',
  'دجاج مشوي': 'chicken', 'ستيك ريب آي': 'steak', 'قهوة مختصة': 'coffee', 'عصير برتقال فريش': 'juice',
  'مياه معدنية': 'water', 'شاي بالنعناع': 'tea', 'ميلك شيك فانيليا': 'milkshake', 'تشيز كيك': 'cheesecake',
  'أم علي': 'dessert', 'براوني بالشوكولاتة': 'brownie', 'بطاطس مقلية': 'fries', 'سلطة الموسم': 'salad',
  'حلقات بصل': 'onion-rings', 'شوربة عدس': 'soup'
};
const IMG_VER = '2';
function imgFor(name) { return '/img/' + (IMGS[name] || 'dish') + '.webp?v=' + IMG_VER; }
function tile(name, cat, cls) {
  return `<span class="${cls}" style="padding:0;overflow:hidden"><img src="${imgFor(name)}" alt="${esc(name)}" loading="lazy" decoding="async" width="600" height="432" style="width:100%;height:100%;object-fit:cover"></span>`;
}
function grad(cat) {
  const map = {
    'أطباق رئيسية': 'linear-gradient(135deg,#C65D3B,#7E351F)',
    'مشروبات': 'linear-gradient(135deg,#55643A,#2E371F)',
    'حلويات': 'linear-gradient(135deg,#8E2A4A,#64203A)',
    'مقبلات': 'linear-gradient(135deg,#E8C39E,#9E4528)'
  };
  return map[cat] || 'linear-gradient(135deg,#3F4A2A,#2E371F)';
}
const statusLabel = (s) => ({ open: 'مفتوح', sent: 'في المطبخ', ready: 'جاهز', served: 'اتقدم', paid: 'مدفوع', closed: 'مقفول', cancelled: 'ملغي', refunded: 'مسترجع' }[s] || s);
const typeLabel = (t) => ({ dinein: 'صالة', takeaway: 'تيك أواي', delivery: 'دليفري' }[t] || t);

// ---------------- OWNER DASHBOARD ----------------
VIEWS.dashboard = async (view) => {
  const d = await api('/dashboard');
  const maxHour = Math.max(1, ...d.hourly.map(h => Number(h.amount)));
  view.innerHTML = `
    <div class="grid g4">
      <div class="kpi olive"><div class="icon-wrap">${icon('cash')}</div><div class="num">${money(d.today_sales)}</div><b>مبيعات النهارده · ج.م</b></div>
      <div class="kpi wine"><div class="icon-wrap">${icon('orders')}</div><div class="num">${num(d.today_orders)}</div><b>طلبات متحاسبة</b></div>
      <div class="kpi cream"><div class="icon-wrap">${icon('reports')}</div><div class="num">${money(d.avg_ticket)}</div><b>متوسط الفاتورة · ج.م</b></div>
      <div class="kpi deep"><div class="icon-wrap">${icon('shift')}</div><div class="num">${money(d.expected_cash)}</div><b>النقدية المتوقعة في الدرج</b></div>
    </div>
    <div class="grid g2">
      <div class="panel cream">
        <h2>${icon('reports')} مبيعات النهارده بالساعة</h2>
        ${d.hourly.length ? `<div class="bar-chart">${d.hourly.map((h, i) => `<div class="bar"><b class="num">${money(h.amount)}</b><i style="--h:${Math.max(4, Number(h.amount) / maxHour * 100)}%;--i:${i}"></i><span>${esc(h.hour)}</span></div>`).join('')}</div>` : `<div class="empty">لسه مفيش مبيعات النهارده</div>`}
      </div>
      <div class="panel sand">
        <h2>${icon('kitchen')} تشغيل دلوقتي</h2>
        <div class="grid g2" style="gap:10px">
          <div class="kpi cream"><div class="num">${num(d.open_orders)}</div><b>طلبات شغالة</b></div>
          <div class="kpi cream"><div class="num">${num(d.kitchen_queue)}</div><b>أصناف في المطبخ</b></div>
          <div class="kpi cream"><div class="num">${num(d.tables_busy)} / ${num(d.tables_total)}</div><b>طاولات مشغولة</b></div>
          <div class="kpi cream"><div class="num">${num(d.low_stock.length)}</div><b>أصناف قرب تخلص</b></div>
        </div>
        <h3 style="margin-top:16px">${icon('inv')} تنبيهات المخزون</h3>
        ${d.low_stock.length ? d.low_stock.map(i => `<div class="row-card cream" style="margin-bottom:7px"><div class="grow"><b>${esc(i.name)}</b><p>المتاح ${num(i.qty, 1)} ${esc(i.unit)} · الحد ${num(i.min_qty, 1)}</p></div><span class="chip wine">اطلب</span></div>`).join('') : `<div class="hint muted">كل حاجة في المخزون فوق الحد.</div>`}
      </div>
    </div>
    <div class="grid g2">
      <div class="panel cream">
        <h2>${icon('orders')} آخر الطلبات</h2>
        ${d.recent.map(o => `<div class="row-card ${o.status === 'paid' || o.status === 'closed' ? 'cream' : 'sand'}" style="margin-bottom:8px">
          <div class="avatar olive">${esc(String(o.number).slice(-2))}</div>
          <div class="grow"><b>طلب #${num(o.number)}</b><p>${typeLabel(o.type)}${o.table_name ? ' · ' + esc(o.table_name) : ''} · ${statusLabel(o.status)}</p></div>
          <div class="side"><b class="num">${money(o.total)}</b></div></div>`).join('')}
      </div>
      <div class="panel olive">
        <h2>${icon('menu')} الأكثر مبيعًا النهارده</h2>
        ${d.top_products.length ? d.top_products.map((p, i) => `<div class="meter"><span>${esc(p.name)}</span><span class="track"><i class="fill" style="--w:${Math.max(8, Number(p.qty) / Number(d.top_products[0].qty) * 100)}%;background:var(--cream)"></i></span><b class="num">${num(p.qty)}</b></div>`).join('') : `<div class="hint">لسه مفيش مبيعات النهارده.</div>`}
        <h3 style="margin-top:18px">${icon('shift')} الوردية</h3>
        <div class="hint">${d.shift ? `مفتوحة من ${esc(fmtTime(d.shift.opened_at))} · افتتاحي ${money(d.shift.opening_cash)} ج.م` : 'مفيش وردية مفتوحة دلوقتي'}</div>
        <button class="btn cream" style="margin-top:12px" onclick="location.hash='#shift'">روح لخط الوردية</button>
      </div>
    </div>`;
};

// ---------------- FLOOR / TABLES ----------------
VIEWS.floor = async (view) => {
  const tables = await api('/tables');
  const zones = [...new Set(tables.map(t => t.zone))];
  view.innerHTML = `
    <div class="row">
      <span class="pill olive">${icon('floor')} ${num(tables.length)} طاولة</span>
      <span class="pill cream">${num(tables.filter(t => t.status === 'occupied').length)} مشغولة</span>
      <span class="pill ghost">${num(tables.filter(t => t.status === 'available').length)} فاضية</span>
      <span class="pill ghost">${num(tables.filter(t => t.status === 'cleaning').length)} محتاجة تنظيف</span>
      <span class="pill ghost">${num(tables.filter(t => t.status === 'reserved').length)} محجوزة</span>
      <div class="spacer"></div>
      <button class="btn cream sm" id="add-table">+ طاولة جديدة</button>
    </div>
    ${zones.map(z => `
      <div class="panel cream">
        <h2>${esc(z)}</h2>
        <div class="floor">
          ${tables.filter(t => t.zone === z).map(t => `
            <button class="tbl ${t.status}" data-table="${t.id}">
              <b>${esc(t.name)}</b>
              <small>${num(t.seats)} كراسي</small>
              ${t.order_number ? `<span class="num">#${num(t.order_number)}</span><small>${money(t.order_total)} ج.م</small>` : `<small>${t.status === 'available' ? 'جاهزة للطلب' : t.status === 'cleaning' ? 'محتاجة تنظيف' : ''}</small>`}
            </button>`).join('')}
        </div>
      </div>`).join('')}`;

  $$('.tbl').forEach(btn => btn.onclick = async () => {
    const id = Number(btn.dataset.table);
    const t = tables.find(x => x.id === id);
    if (t.order_id) { modalOrder(t.order_id); return; }
    modal(`<h2>${esc(t.name)}</h2><p class="hint muted">${t.status === 'cleaning' ? 'الطاولة محتاجة تنظيف. تقدر تفضيها وتبدأ طلب.' : 'ابدأ طلب جديد على الطاولة دي.'}</p>
      <div class="grid g2" style="gap:8px">
        <button class="btn olive" id="m-start">ابدأ طلب</button>
        <button class="btn cream" id="m-free">فضّي الطاولة</button>
      </div>`, (m) => {
      $('#m-free', m).onclick = async () => { await api(`/tables/${id}/status`, { method: 'POST', body: { status: 'available' } }); closeModal(); go('floor'); };
      $('#m-start', m).onclick = async () => {
        try {
          await api('/orders', { method: 'POST', body: { type: 'dinein', table_id: id } });
          closeModal(); posState.orderId = null; location.hash = '#pos'; setTimeout(() => go('pos'), 30);
          toast('اتفتح طلب على ' + t.name);
        } catch (e) { toast(e.message, true); }
      };
    });
  });

  $('#add-table').onclick = () => modal(`<h2>طاولة جديدة</h2>
    <div class="field"><label>الاسم</label><input class="input" id="t-name" placeholder="طاولة 13"></div>
    <div class="grid g2" style="gap:8px">
      <div class="field"><label>عدد الكراسي</label><input class="input" id="t-seats" type="number" value="4"></div>
      <div class="field"><label>المنطقة</label><input class="input" id="t-zone" value="الصالة الرئيسية"></div>
    </div>
    <button class="btn wine block" id="t-save">حفظ</button>`, (m) => {
    $('#t-save', m).onclick = async () => {
      await api('/tables', { method: 'POST', body: { name: $('#t-name', m).value, seats: Number($('#t-seats', m).value), zone: $('#t-zone', m).value } });
      closeModal(); go('floor'); toast('الطاولة اتضافت');
    };
  });
};

async function modalOrder(id) {
  const o = await api(`/orders/${id}`);
  modal(`<h2>طلب #${num(o.number)}</h2>
    <div class="row"><span class="chip olive">${statusLabel(o.status)}</span><span class="chip soft">${typeLabel(o.type)}</span>${o.table_name ? `<span class="chip soft">${esc(o.table_name)}</span>` : ''}<span class="chip soft">${fmtDateTime(o.created_at)}</span></div>
    <div class="receipt-lines">${(o.items || []).map(i => `<div class="rline"><div class="grow"><b>${esc(i.name)}</b><span class="unit">${money(i.unit_price)} ج.م × ${num(i.qty)}</span></div><span class="amt">${money(i.qty * i.unit_price)} ج.م</span></div>`).join('')}</div>
    <div class="totals">
      <div><span>المجموع</span><span class="num">${money(o.subtotal)} ج.م</span></div>
      ${(o.discount || 0) > 0 ? `<div><span>خصم</span><span class="num">− ${money(o.discount)} ج.م</span></div>` : ''}
      <div><span>خدمة ${num(BOOT.service_rate)}%</span><span class="num">${money(o.service)} ج.م</span></div>
      <div><span>ضريبة ${num(BOOT.tax_rate)}%</span><span class="num">${money(o.tax)} ج.م</span></div>
      <div class="grand"><span>الإجمالي</span><span class="num">${money(o.total)} ج.م</span></div>
      <div><span>المدفوع</span><span class="num">${money(o.paid || 0)} ج.م</span></div>
      ${(o.refunded || 0) > 0 ? `<div><span>المسترجع</span><span class="num">${money(o.refunded)} ج.م</span></div>` : ''}
    </div>
    <button class="btn cream block sm" id="o-print" style="margin-top:10px">طباعة الفاتورة</button>
    <div class="grid g2" style="gap:8px">
      <button class="btn olive" id="o-kitchen" ${o.status === 'open' ? '' : 'disabled'}>ابعت للمطبخ</button>
      <button class="btn wine" id="o-pay" ${['paid','closed','refunded'].includes(o.status) ? 'disabled' : ''}>ادفع</button>
    </div>
    ${['paid','closed','refunded'].includes(o.status) && (o.total - (o.refunded || 0)) > 0 ? `<button class="btn cream" id="o-refund">استرجاع مبلغ</button>` : ''}
    <button class="btn cream" id="o-pos">افتح في نقطة البيع</button>`, (m) => {
    $('#o-kitchen', m).onclick = async () => { await api(`/orders/${id}/send`, { method: 'POST' }); closeModal(); go('floor'); toast('راح المطبخ'); };
    $('#o-print', m).onclick = () => printReceipt(o);
    // paying from here used to book a cash sale without asking; ask first
    $('#o-pay', m).onclick = () => {
      const due = Math.max(0, Math.round(Number(o.total) - Number(o.paid || 0)));
      modal(`<h2>دفع طلب #${num(o.number)}</h2>
        <p class="hint muted">المطلوب ${money(due)} ج.م. اختار طريقة الدفع — مفيش طريقة متحددة افتراضيًا.</p>
        <div class="pay-grid" id="qm">
          <button class="pay" data-m="cash">كاش</button>
          <button class="pay" data-m="card">كارت</button>
          <button class="pay" data-m="wallet">محفظة</button>
        </div>
        <button class="btn wine block" id="q-go" disabled>تأكيد الدفع</button>`, (mm) => {
        let picked = null;
        const confirmBtn = $('#q-go', mm);
        $$('[data-m]', mm).forEach(b => b.onclick = () => {
          picked = b.dataset.m;
          $$('[data-m]', mm).forEach(x => x.classList.toggle('active', x === b));
          confirmBtn.disabled = false;
        });
        confirmBtn.onclick = async () => {
          if (!picked) return;
          try {
            await api(`/orders/${id}/pay`, { method: 'POST', body: { method: picked, received: due } });
            closeModal(); go('floor'); toast(`تم الدفع · ${({ cash: 'كاش', card: 'كارت', wallet: 'محفظة' })[picked]}`);
          } catch (e) { toast(e.message, true); }
        };
      });
    };
    $('#o-pos', m).onclick = () => { closeModal(); posState.orderId = id; location.hash = '#pos'; setTimeout(() => go('pos'), 30); };
    const rb = $('#o-refund', m);
    if (rb) rb.onclick = () => {
      const left = Math.round(o.total - (o.refunded || 0));
      modal(`<h2>استرجاع من طلب #${num(o.number)}</h2>
        <p class="hint muted">المتبقي القابل للاسترجاع: ${money(left)} ج.م</p>
        <div class="field"><label>المبلغ</label><input class="input" id="rf-amount" inputmode="decimal" value="${left}"></div>
        <div class="field"><label>السبب</label><input class="input" id="rf-note" placeholder="مثال: صنف غلط"></div>
        <button class="btn wine block" id="rf-go">تأكيد الاسترجاع</button>`, (mm) => {
        $('#rf-go', mm).onclick = async () => {
          try {
            const r = await api(`/orders/${id}/refund`, { method: 'POST', body: { amount: Number($('#rf-amount', mm).value), note: $('#rf-note', mm).value } });
            closeModal(); toast((r.full ? 'اتسترجع بالكامل' : 'اتسجّل استرجاع ' + Math.round(r.refunded) + ' ج.م') + (r.prior_shift ? ' على وردية مقفولة' : '')); go(CURRENT);
          } catch (e) { toast(e.message, true); }
        };
      });
    };
  });
}

// printable receipt: the same lines the screen shows, so the paper bill adds up
function printReceipt(o) {
  const rows = (o.items || []).map(i => `<tr><td>${esc(i.name)}</td><td class="c">${num(i.qty)}</td><td class="c">${money(i.unit_price)}</td><td class="l">${money(i.qty * i.unit_price)}</td></tr>`).join('');
  const line = (k, v, cls) => `<tr class="${cls || ''}"><td colspan="3">${k}</td><td class="l">${v}</td></tr>`;
  const html = `<div class="print-receipt" dir="rtl">
    <h1>نوفينترا</h1>
    <p class="sub">فاتورة رقم #${num(o.number)}</p>
    <p class="sub">${fmtDateTime(o.created_at)} · ${typeLabel(o.type)}${o.table_name ? ' · ' + esc(o.table_name) : ''}</p>
    <table class="rcp">
      <thead><tr><th>الصنف</th><th class="c">الكمية</th><th class="c">السعر</th><th class="l">المبلغ</th></tr></thead>
      <tbody>${rows}
        ${line('المجموع', money(o.subtotal) + ' ج.م', 'sep')}
        ${(o.discount || 0) > 0 ? line('خصم', '− ' + money(o.discount) + ' ج.م') : ''}
        ${line('خدمة ' + num(BOOT.service_rate) + '%', money(o.service) + ' ج.م')}
        ${line('ضريبة ' + num(BOOT.tax_rate) + '%', money(o.tax) + ' ج.م')}
        ${line('الإجمالي', money(o.total) + ' ج.م', 'total')}
        ${line('المدفوع', money(o.paid || 0) + ' ج.م')}
        ${(o.refunded || 0) > 0 ? line('المسترجع', money(o.refunded) + ' ج.م') : ''}
      </tbody>
    </table>
    <p class="thanks">شكرًا لزيارتكم</p>
  </div>`;
  const host = document.createElement('div');
  host.id = 'print-host';
  host.innerHTML = html;
  document.body.appendChild(host);
  window.print();
  setTimeout(() => host.remove(), 800);
}

// ---------------- SHIFT LINE ----------------
VIEWS.shift = async (view) => {
  const [cur, shifts] = await Promise.all([api('/shifts/current'), api('/shifts')]);
  const open = cur && !cur.none;
  const r = open ? await api(`/shifts/${cur.id}/report`) : null;
  view.innerHTML = `
    <div class="grid g2">
      <div class="panel ${open ? 'olive' : 'cream'}">
        <h2>${icon('shift')} ${open ? 'الوردية مفتوحة' : 'مفيش وردية'}</h2>
        ${open ? `
          <div class="hint">بدأت ${esc(fmtDateTime(cur.opened_at))}</div>
          <div class="grid g2" style="gap:10px;margin-top:12px">
            <div class="kpi cream"><div class="num">${money(cur.opening_cash)}</div><b>رصيد افتتاحي</b></div>
            <div class="kpi cream"><div class="num">${money(r.expected_cash)}</div><b>النقدية المتوقعة</b></div>
          </div>
          <button class="btn wine block" style="margin-top:14px" id="close-shift">اقفل الوردية</button>`
        : `<p class="hint muted">افتح وردية برصيد افتتاحي عشان تقدر تبيع وتسجل الخزنة.</p>
           <div class="field" style="margin-top:10px"><label>الرصيد الافتتاحي (ج.م)</label><input class="input" id="opening" inputmode="decimal" value="2000"></div>
           <button class="btn wine block" style="margin-top:12px" id="open-shift">افتح الوردية</button>`}
      </div>
      <div class="panel cream">
        <h2>${icon('reports')} حركة الوردية</h2>
        ${open ? `<div class="grid g2" style="gap:10px">
            <div class="kpi sand"><div class="num">${num(r.payments.find(p => p.method === 'cash')?.count || 0)}</div><b>عمليات كاش</b></div>
            <div class="kpi sand"><div class="num">${num(r.orders.length)}</div><b>طلبات متحاسبة</b></div>
          </div>
          <h3 style="margin-top:14px">الطلبات</h3>
          ${r.orders.length ? r.orders.slice(-6).reverse().map(o => `<div class="row-card sand" style="margin-bottom:7px"><div class="grow"><b>#${num(o.number)}</b><p>${typeLabel(o.type)} · ${statusLabel(o.status)}</p></div><b class="num">${money(o.total)}</b></div>`).join('') : `<div class="hint muted">لسه مفيش طلبات في الوردية دي.</div>`}
        ` : `<div class="empty">افتح وردية الأول عشان تشوف حركتها.</div>`}
      </div>
    </div>
    <div class="panel cream">
      <h2>${icon('orders')} آخر الورديات</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>الوردية</th><th>الفتح</th><th>القفل</th><th>مبيعات</th><th>تعديلات</th><th>طلبات</th><th>متوقع</th><th>الفعلي</th><th>الفرق</th></tr></thead>
        <tbody>${shifts.map(s => `<tr>
          <td>#${num(s.id)}</td>
          <td>${esc(fmtDateTime(s.opened_at))}</td>
          <td>${s.closed_at ? esc(fmtDateTime(s.closed_at)) : '<span class="chip olive">مفتوحة</span>'}</td>
          <td class="num">${money(s.total_sales)}${(s.adjustments || 0) < 0 ? `<div class="adj-note">قبل التعديل: ${money(Number(s.total_sales) - Number(s.adjustments))}</div>` : ''}</td>
          <td class="num">${(s.adjustments || 0) < 0 ? '− ' + money(Math.abs(s.adjustments)) : '—'}</td>
          <td class="num">${num(s.orders_count)}</td>
          <td class="num">${s.expected_cash != null ? money(s.expected_cash) : '—'}</td>
          <td class="num">${s.counted_cash != null ? money(s.counted_cash) : '—'}</td>
          <td class="num">${s.counted_cash != null && s.expected_cash != null ? money(s.counted_cash - s.expected_cash) : '—'}</td>
        </tr>`).join('')}</tbody>
      </table></div>
      <p class="hint muted">الوردية المقفولة: المتوقع والفعلي بيتقفلوا وقت القفل ومش بيتغيروا بعدها. عمود «تعديلات» بيوضح استرجاعات اتعملت بعد القفل، والمبيعات المعروضة بعد التعديلات = المتوقع + التعديلات.</p>
    </div>`;

  if (open) {
    $('#close-shift').onclick = () => modal(`<h2>قفل الوردية</h2>
      <p class="hint muted">المتوقع في الدرج: <b class="num">${money(r.expected_cash)}</b> ج.م. عدّ الكاش الفعلي واكتبه.</p>
      <div class="field"><label>الكاش الفعلي</label><input class="input" id="counted" inputmode="decimal" value="${Math.round(r.expected_cash)}"></div>
      <button class="btn wine block" id="do-close">اقفل</button>`, (m) => {
      $('#do-close', m).onclick = async () => {
        const res = await api(`/shifts/${cur.id}/close`, { method: 'POST', body: { counted_cash: Number($('#counted', m).value) } });
        closeModal(); toast(`اتقفلت · الفرق ${Math.round(res.difference)} ج.م`); go('shift');
      };
    });
  } else {
    $('#open-shift').onclick = async () => {
      await api('/shifts/open', { method: 'POST', body: { opening_cash: Number($('#opening').value) } });
      toast('الوردية اتفتحت'); await refreshBoot(); go('shift');
    };
  }
};

// ---------------- ORDERS ----------------
let ordersFilter = { status: 'all', type: 'all' };
let ordersPage = 1;
const ORDERS_PER_PAGE = 25;
VIEWS.orders = async (view) => {
  const rows = (await api(`/orders?status=${ordersFilter.status}&type=${ordersFilter.type}`))
    .slice().sort((a, b) => (tsDate(b.created_at)?.getTime() || 0) - (tsDate(a.created_at)?.getTime() || 0));
  const pages = Math.max(1, Math.ceil(rows.length / ORDERS_PER_PAGE));
  if (ordersPage > pages) ordersPage = pages;
  const pageRows = rows.slice((ordersPage - 1) * ORDERS_PER_PAGE, ordersPage * ORDERS_PER_PAGE);
  let lastDay = null;
  const body = pageRows.map(o => {
    const key = dayKey(o.created_at);
    const head = key !== lastDay
      ? `<tr class="day-row"><td colspan="8">${key === todayISO() ? 'النهارده · ' + fmtDate(o.created_at) : fmtDate(o.created_at)}</td></tr>`
      : '';
    lastDay = key;
    return head + `<tr>
          <td><b class="num">${num(o.number)}</b></td>
          <td>${typeLabel(o.type)}</td>
          <td>${esc(o.table_name || '—')}</td>
          <td><span class="chip ${o.status === 'paid' || o.status === 'closed' ? 'olive' : o.status === 'cancelled' ? 'wine' : 'cream'}">${statusLabel(o.status)}</span></td>
          <td class="num">${num(o.items)}</td>
          <td class="num"><b>${money(o.total)}</b></td>
          <td class="num">${esc(fmtTime(o.created_at))}</td>
          <td><button class="btn sm ghost-ink" data-open="${o.id}">فتح</button></td>
        </tr>`;
  }).join('');
  view.innerHTML = `
    <div class="row">
      <div class="seg on-cream" id="f-status">
        ${[['all', 'الكل'], ['open', 'مفتوح'], ['sent', 'في المطبخ'], ['ready', 'جاهز'], ['served', 'اتقدم'], ['paid', 'مدفوع'], ['closed', 'مقفول'], ['cancelled', 'ملغي']].map(([k, v]) => `<button data-k="${k}" class="${ordersFilter.status === k ? 'active' : ''}">${v}</button>`).join('')}
      </div>
      <div class="spacer"></div>
      <div class="seg on-cream" id="f-type">
        ${[['all', 'كل الأنواع'], ['dinein', 'صالة'], ['takeaway', 'تيك أواي'], ['delivery', 'دليفري']].map(([k, v]) => `<button data-k="${k}" class="${ordersFilter.type === k ? 'active' : ''}">${v}</button>`).join('')}
      </div>
    </div>
    <div class="panel cream">
      <h2>${icon('orders')} ${num(rows.length)} طلب</h2>
      ${rows.length ? `<div class="table-wrap"><table>
        <thead><tr><th>#</th><th>النوع</th><th>الطاولة</th><th>الحالة</th><th>الأصناف</th><th>الإجمالي</th><th>الوقت</th><th></th></tr></thead>
        <tbody>${body}</tbody></table></div>
        <div class="pager">
          <button class="btn sm ghost-ink" id="pg-prev" ${ordersPage <= 1 ? 'disabled' : ''}>السابق</button>
          <span class="hint muted">صفحة ${num(ordersPage)} من ${num(pages)} · ${num(rows.length)} طلب</span>
          <button class="btn sm ghost-ink" id="pg-next" ${ordersPage >= pages ? 'disabled' : ''}>التالي</button>
        </div>` : `<div class="empty">مفيش طلبات بالفلتر ده.</div>`}
    </div>`;
  $$('#f-status button').forEach(b => b.onclick = () => { ordersFilter.status = b.dataset.k; ordersPage = 1; go('orders'); });
  $$('#f-type button').forEach(b => b.onclick = () => { ordersFilter.type = b.dataset.k; ordersPage = 1; go('orders'); });
  const prev = $('#pg-prev'), next = $('#pg-next');
  if (prev) prev.onclick = () => { ordersPage = Math.max(1, ordersPage - 1); go('orders'); };
  if (next) next.onclick = () => { ordersPage = Math.min(pages, ordersPage + 1); go('orders'); };
  $$('[data-open]').forEach(b => b.onclick = () => modalOrder(Number(b.dataset.open)));
};

// ---------------- KITCHEN ----------------
VIEWS.kitchen = async (view) => {
  const orders = await api('/kitchen');
  const now = Date.now();
  view.innerHTML = `
    <div class="row">
      <span class="pill cream">${icon('kitchen')} ${num(orders.length)} تيكت في المطبخ</span>
      <div class="spacer"></div>
      <button class="btn cream sm" id="k-refresh">تحديث</button>
    </div>
    ${orders.length ? `<div class="grid g3">${orders.map(o => {
      const mins = Math.max(0, Math.round((now - new Date(String(o.sent_at || o.created_at).replace(' ', 'T')).getTime()) / 60000));
      const late = mins > 15;
      return `<div class="ticket ${late ? 'late' : o.status === 'ready' ? 'ready' : ''}">
        <div class="head"><b>#${num(o.number)}</b><span class="chip ${o.status === 'ready' ? 'olive' : 'cream'}">${statusLabel(o.status)}</span><span class="chip ${late ? 'wine' : 'soft'}">${num(mins)} دقيقة</span></div>
        <div class="hint muted">${typeLabel(o.type)}${o.table_name ? ' · ' + esc(o.table_name) : ''}</div>
        ${(o.items || []).map(i => `<div class="tline ${i.status === 'ready' ? 'done' : ''}">
          <b class="num">${num(i.qty)}×</b><span>${esc(i.name)}</span>
          <div class="spacer"></div>
          ${i.status === 'ready' ? `<span class="chip olive">جاهز</span>` : `<button class="btn sm olive" data-ready="${i.id}">جاهز</button>`}
        </div>`).join('')}
        <button class="btn wine block sm" data-all="${o.id}">التيكت كله جاهز</button>
      </div>`;
    }).join('')}</div>` : `<div class="panel cream"><div class="empty">المطبخ فاضي دلوقتي. أي طلب يتبعت من نقطة البيع هيظهر هنا.</div></div>`}`;

  $('#k-refresh').onclick = () => go('kitchen');
  $$('[data-ready]').forEach(b => b.onclick = async () => { await api(`/kitchen/items/${b.dataset.ready}/status`, { method: 'POST', body: { status: 'ready' } }); go('kitchen'); });
  $$('[data-all]').forEach(b => b.onclick = async () => { await api(`/kitchen/orders/${b.dataset.all}/ready`, { method: 'POST' }); go('kitchen'); });
};

// ---------------- MENU MANAGEMENT ----------------
VIEWS.menu = async (view) => {
  await refreshBoot();
  const cats = BOOT.categories;
  let cat = 0, q = '';
  const draw = () => {
    const list = BOOT.products.filter(p => (cat === 0 || p.category_id === cat) && (!q || p.name.includes(q)));
    view.innerHTML = `
      <div class="row">
        <div class="search" style="flex:1;min-width:200px">${icon('menu')}<input id="m-q" placeholder="ابحث في المنيو" value="${esc(q)}"></div>
        <button class="btn cream" id="m-add">+ صنف جديد</button>
        <button class="btn ghost" id="m-add-cat">+ قسم</button>
      </div>
      <div class="seg on-cream" id="m-cats">
        <button data-cat="0" class="${cat === 0 ? 'active' : ''}">الكل</button>
        ${cats.map(c => `<button data-cat="${c.id}" class="${cat === c.id ? 'active' : ''}">${esc(c.name)}</button>`).join('')}
      </div>
      <div class="grid g4" id="m-grid">
        ${list.map(p => `<div class="menu-card">
          ${tile(p.name, p.category, 'ph')}
          <b style="font-size:17px">${esc(p.name)}</b>
          <div class="row" style="gap:6px"><span class="price">${money(p.price)} ج.م</span><span class="mini">هامش ${num(((p.price - p.cost) / p.price) * 100)}%</span></div>
          <div class="mini">التكلفة ${money(p.cost)} · اتباع ${num(p.sold)} · ${num(p.prep_minutes)} د</div>
          <div class="actions">
            <button class="btn sm ${p.available ? 'olive' : 'wine'}" data-tog="${p.id}" data-v="${p.available ? 0 : 1}">${p.available ? 'متاح' : 'خلص'}</button>
            <button class="btn sm ghost-ink" data-edit="${p.id}">تعديل</button>
          </div>
        </div>`).join('')}
      </div>`;
    $$('#m-cats button').forEach(b => b.onclick = () => { cat = Number(b.dataset.cat); draw(); });
    $('#m-q').oninput = (e) => { q = e.target.value; draw(); };
    $$('[data-tog]').forEach(b => b.onclick = async () => {
      await api(`/products/${b.dataset.tog}`, { method: 'PATCH', body: { available: Number(b.dataset.v) } });
      await refreshBoot(); draw();
    });
    $$('[data-edit]').forEach(b => b.onclick = () => editProduct(Number(b.dataset.edit)));
    $('#m-add').onclick = () => editProduct(null);
    $('#m-add-cat').onclick = () => modal(`<h2>قسم جديد</h2><div class="field"><label>اسم القسم</label><input class="input" id="c-name"></div>
      <button class="btn wine block" id="c-save">حفظ</button>`, (m) => {
      $('#c-save', m).onclick = async () => { await api('/categories', { method: 'POST', body: { name: $('#c-name', m).value } }); closeModal(); await refreshBoot(); draw(); toast('القسم اتضاف'); };
    });
  };
  const editProduct = (id) => {
    const p = BOOT.products.find(x => x.id === id) || { name: '', price: 0, cost: 0, prep_minutes: 12, category_id: cats[0].id };
    modal(`<h2>${id ? 'تعديل صنف' : 'صنف جديد'}</h2>
      <div class="field"><label>الاسم</label><input class="input" id="p-name" value="${esc(p.name)}"></div>
      <div class="grid g2" style="gap:8px">
        <div class="field"><label>السعر</label><input class="input" id="p-price" inputmode="decimal" value="${p.price}"></div>
        <div class="field"><label>التكلفة</label><input class="input" id="p-cost" inputmode="decimal" value="${p.cost}"></div>
        <div class="field"><label>دقايق التحضير</label><input class="input" id="p-prep" type="number" value="${p.prep_minutes}"></div>
        <div class="field"><label>القسم</label><select class="input" id="p-cat">${cats.map(c => `<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      </div>
      <button class="btn wine block" id="p-save">حفظ</button>`, (m) => {
      $('#p-save', m).onclick = async () => {
        const body = { name: $('#p-name', m).value, price: Number($('#p-price', m).value), cost: Number($('#p-cost', m).value), prep_minutes: Number($('#p-prep', m).value), category_id: Number($('#p-cat', m).value) };
        if (id) await api(`/products/${id}`, { method: 'PATCH', body });
        else await api('/products', { method: 'POST', body });
        closeModal(); await refreshBoot(); draw(); toast('تم الحفظ');
      };
    });
  };
  draw();
};

// ---------------- INVENTORY ----------------
VIEWS.inventory = async (view) => {
  const data = await api('/inventory');
  const low = data.items.filter(i => i.qty <= i.min_qty);
  const value = data.items.reduce((s, i) => s + i.qty * i.cost, 0);
  view.innerHTML = `
    <div class="grid g4">
      <div class="kpi olive"><div class="icon-wrap">${icon('inv')}</div><div class="num">${money(value)}</div><b>قيمة المخزون · ج.م</b></div>
      <div class="kpi cream"><div class="icon-wrap">${icon('menu')}</div><div class="num">${num(data.items.length)}</div><b>أصناف خام</b></div>
      <div class="kpi wine"><div class="icon-wrap">${icon('reports')}</div><div class="num">${num(low.length)}</div><b>قرب تخلص</b></div>
      <div class="kpi deep"><div class="icon-wrap">${icon('orders')}</div><div class="num">${num(data.moves.length)}</div><b>حركات مسجلة</b></div>
    </div>
    <div class="panel cream">
      <div class="row"><h2 style="margin:0">${icon('inv')} الخامات</h2><div class="spacer"></div><button class="btn cream sm" id="i-add">+ خامة</button></div>
      <div class="table-wrap" style="margin-top:12px"><table>
        <thead><tr><th>الخامة</th><th>المتاح</th><th>الحد الأدنى</th><th>التكلفة</th><th>الحالة</th><th>حركة</th></tr></thead>
        <tbody>${data.items.map(i => `<tr>
          <td><b>${esc(i.name)}</b></td>
          <td class="num">${num(i.qty, 1)} ${esc(i.unit)}</td>
          <td class="num">${num(i.min_qty, 1)}</td>
          <td class="num">${money(i.cost)}</td>
          <td><span class="chip ${i.qty <= i.min_qty ? 'wine' : 'olive'}">${i.qty <= i.min_qty ? 'اطلب' : 'كويس'}</span></td>
          <td><button class="btn sm ghost-ink" data-move="${i.id}">إضافة / صرف</button></td>
        </tr>`).join('')}</tbody></table></div>
    </div>
    <div class="panel sand">
      <h2>${icon('orders')} آخر حركات المخزون</h2>
      ${data.moves.length ? data.moves.map(m => `<div class="row-card cream" style="margin-bottom:7px">
        <div class="grow"><b>${esc(m.item_name)}</b><p>${m.kind === 'in' ? 'وارد' : 'صرف'} · ${esc(m.note || '')} · ${esc(String(m.created_at).slice(0, 16))}</p></div>
        <b class="num">${num(m.qty, 1)}</b></div>`).join('') : `<div class="empty">مفيش حركات لسه.</div>`}
    </div>`;

  $$('[data-move]').forEach(b => b.onclick = () => {
    const item = data.items.find(i => i.id === Number(b.dataset.move));
    modal(`<h2>${esc(item.name)}</h2><p class="hint muted">المتاح حاليا ${num(item.qty, 1)} ${esc(item.unit)}</p>
      <div class="grid g2" style="gap:8px">
        <div class="field"><label>النوع</label><select class="input" id="mv-kind"><option value="in">وارد</option><option value="out">صرف</option></select></div>
        <div class="field"><label>الكمية</label><input class="input" id="mv-qty" inputmode="decimal" value="1"></div>
      </div>
      <div class="field"><label>ملاحظة</label><input class="input" id="mv-note" placeholder="استلام من المورد"></div>
      <button class="btn wine block" id="mv-save">حفظ الحركة</button>`, (m) => {
      $('#mv-save', m).onclick = async () => {
        await api(`/inventory/${item.id}/move`, { method: 'POST', body: { kind: $('#mv-kind', m).value, qty: Number($('#mv-qty', m).value), note: $('#mv-note', m).value } });
        closeModal(); go('inventory'); toast('اتسجلت الحركة');
      };
    });
  });
  $('#i-add').onclick = () => modal(`<h2>خامة جديدة</h2>
    <div class="grid g2" style="gap:8px">
      <div class="field"><label>الاسم</label><input class="input" id="n-name"></div>
      <div class="field"><label>الوحدة</label><input class="input" id="n-unit" value="كجم"></div>
      <div class="field"><label>الكمية</label><input class="input" id="n-qty" inputmode="decimal" value="0"></div>
      <div class="field"><label>الحد الأدنى</label><input class="input" id="n-min" inputmode="decimal" value="5"></div>
    </div>
    <div class="field"><label>تكلفة الوحدة</label><input class="input" id="n-cost" inputmode="decimal" value="0"></div>
    <button class="btn wine block" id="n-save">حفظ</button>`, (m) => {
    $('#n-save', m).onclick = async () => {
      await api('/inventory', { method: 'POST', body: { name: $('#n-name', m).value, unit: $('#n-unit', m).value, qty: Number($('#n-qty', m).value), min_qty: Number($('#n-min', m).value), cost: Number($('#n-cost', m).value) } });
      closeModal(); go('inventory'); toast('اتضافت');
    };
  });
};

// ---------------- REPORTS ----------------
VIEWS.reports = async (view) => {
  const today = todayISO();
  const from = view.dataset.from || today;
  const to = view.dataset.to || today;
  const r = await api(`/reports?from=${from}&to=${to}`);
  const maxHour = Math.max(1, ...r.by_hour.map(h => Number(h.amount)));
  const maxDay = Math.max(1, ...r.daily.map(d => Number(d.amount)));
  const methodLabel = { cash: 'كاش', card: 'كارت', wallet: 'محفظة' };
  view.innerHTML = `
    <div class="row">
      <div class="field" style="max-width:170px"><label>من</label><input class="input" type="date" id="r-from" value="${from}"></div>
      <div class="field" style="max-width:170px"><label>إلى</label><input class="input" type="date" id="r-to" value="${to}"></div>
      <button class="btn cream" id="r-go">اعرض</button>
      <div class="spacer"></div>
      <span class="pill olive">${icon('reports')} صافي المبيعات</span>
    </div>
    <div class="grid g4">
      <div class="kpi wine"><div class="icon-wrap">${icon('cash')}</div><div class="num">${money(r.totals.sales)}</div><b>إجمالي المبيعات · ج.م</b></div>
      <div class="kpi cream"><div class="icon-wrap">${icon('orders')}</div><div class="num">${num(r.totals.orders)}</div><b>عدد الطلبات</b></div>
      <div class="kpi olive"><div class="icon-wrap">${icon('reports')}</div><div class="num">${money(r.avg_ticket)}</div><b>متوسط الفاتورة</b></div>
      <div class="kpi deep"><div class="icon-wrap">${icon('cash')}</div><div class="num">${money(r.expenses)}</div><b>مصروفات الفترة</b></div>
    </div>
    <div class="grid g2">
      <div class="panel cream">
        <h2>${icon('reports')} المبيعات بالساعة</h2>
        ${r.by_hour.length ? `<div class="bar-chart">${r.by_hour.map((h, i) => `<div class="bar"><b class="num">${money(h.amount)}</b><i style="--h:${Math.max(4, Number(h.amount) / maxHour * 100)}%;--i:${i}"></i><span>${esc(h.hour)}</span></div>`).join('')}</div>` : `<div class="empty">مفيش مبيعات في الفترة دي.</div>`}
      </div>
      <div class="panel sand">
        <h2>${icon('cash')} طرق الدفع</h2>
        ${r.by_method.length ? r.by_method.map(m => `<div class="meter"><span>${methodLabel[m.method] || esc(m.method)}</span><span class="track"><i class="fill" style="--w:${Math.max(6, Number(m.amount) / Number(r.totals.sales) * 100)}%"></i></span><b class="num">${money(m.amount)}</b></div>`).join('') : `<div class="empty">مفيش بيانات.</div>`}
        <h3 style="margin-top:16px">${icon('orders')} أنواع الطلبات</h3>
        ${r.by_type.map(t => `<div class="meter olive"><span>${typeLabel(t.type)}</span><span class="track"><i class="fill" style="--w:${Math.max(6, Number(t.amount) / Number(r.totals.sales) * 100)}%"></i></span><b class="num">${money(t.amount)}</b></div>`).join('')}
      </div>
    </div>
    <div class="grid g2">
      <div class="panel cream">
        <h2>${icon('menu')} أعلى الأصناف إيرادًا</h2>
        <div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>الإيراد</th></tr></thead>
          <tbody>${r.top_products.map(p => `<tr><td>${esc(p.name)}</td><td class="num">${num(p.qty)}</td><td class="num"><b>${money(p.revenue)}</b></td></tr>`).join('') || `<tr><td colspan="3">مفيش بيانات</td></tr>`}</tbody></table></div>
      </div>
      <div class="panel olive">
        <h2>${icon('reports')} المبيعات اليومية</h2>
        ${r.daily.length ? `<div class="bar-chart">${r.daily.map((d, i) => `<div class="bar"><b class="num">${money(d.amount)}</b><i style="--h:${Math.max(4, Number(d.amount) / maxDay * 100)}%;--i:${i}"></i><span>${fmtDate(d.day)}</span></div>`).join('')}</div>` : `<div class="empty">اختار فترة فيها بيانات.</div>`}
        <div class="hint" style="margin-top:12px">الخصومات: <b class="num">${money(r.totals.discount)}</b> ج.م · الخدمة: <b class="num">${money(r.totals.service)}</b> ج.م · الضريبة: <b class="num">${money(r.totals.tax)}</b> ج.م</div>
      </div>
    </div>`;
  $('#r-go').onclick = () => { view.dataset.from = $('#r-from').value; view.dataset.to = $('#r-to').value; go('reports'); };
};

// ---------------- STAFF ----------------
VIEWS.staff = async (view) => {
  const staff = await api('/employees');
  view.innerHTML = `
    <div class="row">
      <span class="pill olive">${icon('staff')} ${num(staff.length)} موظف</span>
      <span class="pill cream">${num(staff.filter(s => s.active).length)} شغال</span>
      <div class="spacer"></div>
      <button class="btn cream" id="s-add">+ موظف</button>
    </div>
    <div class="grid g3">
      ${staff.map(s => `<div class="panel cream">
        <div class="row"><div class="avatar ${s.role === 'مالك' ? 'wine' : s.role === 'شيف' ? 'terra' : 'olive'}">${esc(s.name.slice(0, 1))}</div>
          <div class="grow"><b style="font-size:18px">${esc(s.name)}</b><p class="mini">${esc(s.role)} · ${esc(s.shift_name)}</p></div></div>
        <div class="hint muted" style="margin-top:10px">${esc(s.phone || 'بدون رقم')}</div>
        <div class="row" style="margin-top:10px">
          <span class="chip ${s.active ? 'olive' : 'wine'}">${s.active ? 'شغال' : 'موقوف'}</span>
          <span class="chip soft">${money(s.salary)} ج.م</span>
          <div class="spacer"></div>
          <button class="btn sm ghost-ink" data-tog="${s.id}" data-v="${s.active ? 0 : 1}">${s.active ? 'إيقاف' : 'تفعيل'}</button>
        </div>
      </div>`).join('')}
    </div>
    <div class="panel sand">
      <h2>${icon('staff')} الأدوار والصلاحيات</h2>
      <div class="hint muted">الأدوار المتاحة: مالك، مدير، كاشير، ويتر، شيف، دليفري، محاسب. الدور بيحدد الشاشات المسموح بها، والحساب الحالي مالك بكل الصلاحيات.</div>
    </div>`;
  $$('[data-tog]').forEach(b => b.onclick = async () => { await api(`/employees/${b.dataset.tog}`, { method: 'PATCH', body: { active: Number(b.dataset.v) === 1 } }); go('staff'); });
  $('#s-add').onclick = () => modal(`<h2>موظف جديد</h2>
    <div class="grid g2" style="gap:8px">
      <div class="field"><label>الاسم</label><input class="input" id="e-name"></div>
      <div class="field"><label>الوظيفة</label><select class="input" id="e-role">${['كاشير', 'ويتر', 'شيف', 'دليفري', 'محاسب', 'مدير'].map(r => `<option>${r}</option>`).join('')}</select></div>
      <div class="field"><label>الموبايل</label><input class="input" id="e-phone" inputmode="tel"></div>
      <div class="field"><label>الراتب</label><input class="input" id="e-salary" inputmode="decimal" value="6000"></div>
    </div>
    <button class="btn wine block" id="e-save">حفظ</button>`, (m) => {
    $('#e-save', m).onclick = async () => {
      await api('/employees', { method: 'POST', body: { name: $('#e-name', m).value, role: $('#e-role', m).value, phone: $('#e-phone', m).value, salary: Number($('#e-salary', m).value) } });
      closeModal(); go('staff'); toast('الموظف اتضاف');
    };
  });
};

// ---------------- CASH ----------------
VIEWS.cash = async (view) => {
  const c = await api('/cash');
  if (c.none) {
    view.innerHTML = `<div class="panel cream"><div class="empty">مفيش وردية مفتوحة. افتح وردية من خط الوردية عشان تشوف الخزنة.</div>
      <button class="btn wine" onclick="location.hash='#shift'">روح لخط الوردية</button></div>`;
    return;
  }
  const diff = (c.shift.counted_cash ?? 0) - c.expected;
  view.innerHTML = `
    <div class="grid g4">
      <div class="kpi olive"><div class="icon-wrap">${icon('cash')}</div><div class="num">${money(c.expected)}</div><b>النقدية المتوقعة</b></div>
      <div class="kpi cream"><div class="icon-wrap">${icon('orders')}</div><div class="num">${money(c.cash_sales)}</div><b>مبيعات كاش</b></div>
      <div class="kpi wine"><div class="icon-wrap">${icon('reports')}</div><div class="num">${money(c.card_sales + c.wallet_sales)}</div><b>كارت + محفظة</b></div>
      <div class="kpi deep"><div class="icon-wrap">${icon('shift')}</div><div class="num">${money(c.shift.opening_cash)}</div><b>رصيد افتتاحي</b></div>
    </div>
    <div class="grid g2">
      <div class="panel cream">
        <h2>${icon('cash')} حركة الدرج</h2>
        <div class="row" style="gap:8px;margin-bottom:12px">
          <button class="btn sm olive" data-kind="deposit">إيداع</button>
          <button class="btn sm cream" data-kind="withdraw">سحب</button>
          <button class="btn sm wine" data-kind="expense">مصروف</button>
        </div>
        ${c.moves.map(m => `<div class="row-card ${m.kind === 'expense' || m.kind === 'withdraw' ? 'sand' : 'cream'}" style="margin-bottom:7px">
          <div class="grow"><b>${m.kind === 'opening' ? 'رصيد افتتاحي' : m.kind === 'deposit' ? 'إيداع' : m.kind === 'withdraw' ? 'سحب' : 'مصروف'}</b>
          <p>${esc(m.note || '')} · ${esc(fmtTime(m.created_at))}</p></div>
          <b class="num">${money(m.amount)}</b></div>`).join('')}
      </div>
      <div class="panel sand">
        <h2>${icon('reports')} المصروفات</h2>
        ${c.expenses.map(e => `<div class="row-card cream" style="margin-bottom:7px"><div class="grow"><b>${esc(e.category)}</b><p>${esc(e.note || '')} · ${esc(fmtDate(e.created_at))}</p></div><b class="num">${money(e.amount)}</b><button class="btn sm ghost-ink" data-delexp="${e.id}" style="margin-inline-start:8px">حذف</button></div>`).join('') || `<div class="empty">مفيش مصروفات مسجلة.</div>`}
      </div>
    </div>
    <div class="panel ${c.shift.status === 'closed' ? 'olive' : 'cream'}">
      <h2>${icon('shift')} تسوية الوردية</h2>
      ${(c.prior_refunds || 0) < 0 ? `<div class="hint muted">استرجاعات على ورديات مقفولة النهارده: <b class="num">${money(Math.abs(c.prior_refunds))}</b> ج.م — مسجلة كتعديل على تقفيلة سابقة، مش بتخصم من الوردية الحالية.</div>` : ''}
      <div class="hint">${c.shift.counted_cash != null
        ? `المتوقع: <b class="num">${money(c.expected)}</b> ج.م · الفعلي: <b class="num">${money(c.shift.counted_cash)}</b> ج.م · الفرق: <b class="num">${money(diff)}</b> ج.م`
        : `المتوقع: <b class="num">${money(c.expected)}</b> ج.م · الكاش الفعلي بيتسجل وقت قفل الوردية`}</div>
      ${c.shift.status === 'open' ? `<button class="btn wine" style="margin-top:12px" id="c-close">اقفل الوردية وعدّل الفعلي</button>` : ''}
    </div>`;
  $$('[data-delexp]').forEach(b => b.onclick = async () => {
    if (!confirm('تحذف المصروف ده؟ هيتشال من الخزنة والتقارير كمان.')) return;
    try { await api(`/expenses/${b.dataset.delexp}`, { method: 'DELETE' }); toast('اتحذف المصروف'); go('cash'); }
    catch (e) { toast(e.message, true); }
  });
  $$('[data-kind]').forEach(b => b.onclick = () => modal(`<h2>${b.dataset.kind === 'deposit' ? 'إيداع' : b.dataset.kind === 'withdraw' ? 'سحب' : 'مصروف'}</h2>
    <div class="field"><label>المبلغ</label><input class="input" id="mv-amount" inputmode="decimal" value="0"></div>
    <div class="field"><label>ملاحظة</label><input class="input" id="mv-note"></div>
    <button class="btn wine block" id="mv-save">حفظ</button>`, (m) => {
    $('#mv-save', m).onclick = async () => {
      await api('/cash/move', { method: 'POST', body: { kind: b.dataset.kind, amount: Number($('#mv-amount', m).value), note: $('#mv-note', m).value } });
      closeModal(); go('cash'); toast('اتسجلت الحركة');
    };
  }));
  const closeBtn = $('#c-close');
  if (closeBtn) closeBtn.onclick = () => modal(`<h2>قفل الوردية</h2>
    <p class="hint muted">المتوقع ${money(c.expected)} ج.م. اكتب الكاش الفعلي في الدرج.</p>
    <div class="field"><label>الكاش الفعلي</label><input class="input" id="cnt" inputmode="decimal" value="${Math.round(c.expected)}"></div>
    <button class="btn wine block" id="cnt-save">اقفل</button>`, (m) => {
    $('#cnt-save', m).onclick = async () => {
      const r = await api(`/shifts/${c.shift.id}/close`, { method: 'POST', body: { counted_cash: Number($('#cnt', m).value) } });
      closeModal(); toast(`اتقفلت · الفرق ${Math.round(r.difference)} ج.م`); await refreshBoot(); go('cash');
    };
  });
};

// ---------------- CUSTOMERS ----------------
VIEWS.customers = async (view) => {
  const rows = await api('/customers');
  const total = rows.reduce((s, c) => s + Number(c.total_spent), 0);
  view.innerHTML = `
    <div class="grid g4">
      <div class="kpi olive"><div class="icon-wrap">${icon('customers')}</div><div class="num">${num(rows.length)}</div><b>عميل مسجل</b></div>
      <div class="kpi cream"><div class="icon-wrap">${icon('cash')}</div><div class="num">${money(total)}</div><b>إجمالي مشترياتهم</b></div>
      <div class="kpi wine"><div class="icon-wrap">${icon('reports')}</div><div class="num">${num(rows.reduce((s, c) => s + Number(c.points), 0))}</div><b>نقاط ولاء</b></div>
      <div class="kpi deep"><div class="icon-wrap">${icon('customers')}</div><div class="num">${num(rows.filter(c => c.tier === 'مميز').length)}</div><b>عملاء مميزين</b></div>
    </div>
    <div class="row"><div class="spacer"></div><button class="btn cream" id="c-add">+ عميل</button></div>
    <div class="panel cream">
      <h2>${icon('customers')} العملاء</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>العميل</th><th>الموبايل</th><th>الزيارات</th><th>إجمالي المشتريات</th><th>النقاط</th><th>الفئة</th></tr></thead>
        <tbody>${rows.map(c => `<tr>
          <td><b>${esc(c.name)}</b></td>
          <td class="num">${esc(c.phone || '—')}</td>
          <td class="num">${num(c.visits)}</td>
          <td class="num"><b>${money(c.total_spent)}</b></td>
          <td class="num">${num(c.points)}</td>
          <td><span class="chip ${c.tier === 'مميز' ? 'wine' : c.tier === 'جديد' ? 'cream' : 'soft'}">${esc(c.tier)}</span></td>
        </tr>`).join('')}</tbody></table></div>
    </div>`;
  $('#c-add').onclick = () => modal(`<h2>عميل جديد</h2>
    <div class="field"><label>الاسم</label><input class="input" id="cu-name"></div>
    <div class="field"><label>الموبايل</label><input class="input" id="cu-phone" inputmode="tel"></div>
    <button class="btn wine block" id="cu-save">حفظ</button>`, (m) => {
    $('#cu-save', m).onclick = async () => {
      await api('/customers', { method: 'POST', body: { name: $('#cu-name', m).value, phone: $('#cu-phone', m).value } });
      closeModal(); go('customers'); toast('العميل اتضاف');
    };
  });
};

// ---------------- DELIVERY ----------------
VIEWS.delivery = async (view) => {
  const [rows, staff] = await Promise.all([api('/deliveries'), api('/employees')]);
  const drivers = staff.filter(s => s.role === 'دليفري' || s.role === 'ويتر');
  const active = rows.filter(r => r.status !== 'closed');
  const total = rows.reduce((s, r) => s + Number(r.total), 0);
  view.innerHTML = `
    <div class="grid g4">
      <div class="kpi olive"><div class="icon-wrap">${icon('delivery')}</div><div class="num">${num(rows.length)}</div><b>طلبات دليفري</b></div>
      <div class="kpi cream"><div class="icon-wrap">${icon('orders')}</div><div class="num">${num(active.length)}</div><b>شغالة دلوقتي</b></div>
      <div class="kpi wine"><div class="icon-wrap">${icon('cash')}</div><div class="num">${money(total)}</div><b>قيمة الطلبات</b></div>
      <div class="kpi deep"><div class="icon-wrap">${icon('staff')}</div><div class="num">${num(drivers.length)}</div><b>دليفري متاح</b></div>
    </div>
    <div class="panel cream">
      <h2>${icon('delivery')} الطلبات</h2>
      ${rows.length ? `<div class="table-wrap"><table>
        <thead><tr><th>#</th><th>العميل</th><th>المنطقة</th><th>العنوان</th><th>الرسوم</th><th>الإجمالي</th><th>الدليفري</th><th>الحالة</th></tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td><b class="num">${num(r.number)}</b></td>
          <td>${esc(r.customer_name || 'عميل نقدي')}</td>
          <td>${esc(r.delivery_zone || '—')}</td>
          <td class="mini">${esc(r.delivery_address || '—')}</td>
          <td class="num">${money(r.delivery_fee)}</td>
          <td class="num"><b>${money(r.total)}</b></td>
          <td>${r.driver_name ? esc(r.driver_name) : `<button class="btn sm ghost-ink" data-assign="${r.id}">تعيين</button>`}</td>
          <td><span class="chip ${r.status === 'closed' ? 'olive' : 'cream'}">${r.delivery_status || statusLabel(r.status)}</span></td>
        </tr>`).join('')}</tbody></table></div>` : `<div class="empty">مفيش طلبات دليفري لسه. اعمل طلب دليفري من نقطة البيع.</div>`}
    </div>`;
  $$('[data-assign]').forEach(b => b.onclick = () => modal(`<h2>تعيين دليفري</h2>
    <div class="field"><label>الموظف</label><select class="input" id="d-id">${drivers.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></div>
    <button class="btn wine block" id="d-save">تعيين</button>`, (m) => {
    $('#d-save', m).onclick = async () => {
      await api(`/deliveries/${b.dataset.assign}`, { method: 'POST', body: { driver_id: Number($('#d-id', m).value), status: 'مع الدليفري' } });
      closeModal(); go('delivery'); toast('اتعين');
    };
  }));
};

// ---------------- SETTINGS ----------------
VIEWS.settings = async (view) => {
  const rows = await api('/settings');
  const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
  view.innerHTML = `
    <div class="grid g2">
      <div class="panel cream">
        <h2>${icon('settings')} بيانات المطعم</h2>
        <div class="field"><label>اسم المطعم</label><input class="input" id="s-name" value="${esc(map.restaurant_name || '')}"></div>
        <div class="field" style="margin-top:8px"><label>الفرع</label><input class="input" id="s-branch" value="${esc(map.branch || '')}"></div>
        <div class="grid g2" style="gap:8px;margin-top:8px">
          <div class="field"><label>الموبايل</label><input class="input" id="s-phone" value="${esc(map.phone || '')}"></div>
          <div class="field"><label>مواعيد العمل</label><input class="input" id="s-hours" value="${esc(map.open_hours || '')}"></div>
        </div>
        <div class="field" style="margin-top:8px"><label>العنوان</label><input class="input" id="s-address" value="${esc(map.address || '')}"></div>
      </div>
      <div class="panel sand">
        <h2>${icon('cash')} الفاتورة والضريبة</h2>
        <div class="grid g2" style="gap:8px">
          <div class="field"><label>نسبة الخدمة %</label><input class="input" id="s-service" inputmode="decimal" value="${esc(map.service_rate || '12')}"></div>
          <div class="field"><label>نسبة الضريبة %</label><input class="input" id="s-tax" inputmode="decimal" value="${esc(map.tax_rate || '14')}"></div>
          <div class="field"><label>رسوم التوصيل</label><input class="input" id="s-fee" inputmode="decimal" value="${esc(map.delivery_fee || '25')}"></div>
          <div class="field"><label>نقاط لكل 10 ج.م</label><input class="input" id="s-points" inputmode="decimal" value="${esc(map.points_rate || '1')}"></div>
        </div>
        <div class="field" style="margin-top:8px"><label>تذييل الفاتورة</label><input class="input" id="s-footer" value="${esc(map.receipt_footer || '')}"></div>
        <div class="hint muted" style="margin-top:10px">نِسَب الخدمة والضريبة بتتحسب تلقائي على كل طلب جديد.</div>
      </div>
    </div>
    <div class="row">
      <button class="btn wine big" id="s-save">حفظ الإعدادات</button>
      <span class="pill olive">${icon('settings')} الحساب: admin · دور مالك</span>
    </div>
    <div class="panel olive">
      <h2>${icon('settings')} عن النظام</h2>
      <div class="hint">NOVENTRA Restaurant OS · نسخة 1.0 · قاعدة بيانات SQLite على السيرفر، البيانات بتتحفظ بعد كل عملية.</div>
      <div class="hint" style="margin-top:12px;color:var(--muted-on-olive)">دي نسخة ديمو ببيانات عرض. قبل ما تعرضها على عميل، رجّعها لحالتها الأصلية بزرار واحد.</div>
      <button class="btn sm cream" id="s-reset-demo" style="margin-top:12px">استعادة بيانات الديمو</button>
    </div>`;
  $('#s-save').onclick = async () => {
    await api('/settings', { method: 'POST', body: {
      restaurant_name: $('#s-name').value, branch: $('#s-branch').value, phone: $('#s-phone').value,
      open_hours: $('#s-hours').value, address: $('#s-address').value, service_rate: $('#s-service').value,
      tax_rate: $('#s-tax').value, delivery_fee: $('#s-fee').value, points_rate: $('#s-points').value,
      receipt_footer: $('#s-footer').value
    } });
    await refreshBoot(); toast('الإعدادات اتحفظت');
  };
  $('#s-reset-demo').onclick = (e) => resetDemo(e.currentTarget);
};

// ---------------- demo reset ----------------
async function resetDemo(btn) {
  if (!confirm('هيتم مسح أي تعديل اتعمل في الديمو (طلبات، فواتير، مخزون) وترجع بيانات العرض التجريبية زي أول مرة. نكمل؟')) return;
  const label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'بيسترجع…'; }
  try {
    await api('/demo/reset', { method: 'POST', body: { confirm: 'reset-demo' } });
    toast('بيانات الديمو رجعت زي أول مرة');
    await refreshBoot();
    go(CURRENT);
  } catch (e) {
    toast(e.message, true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}
const demoBtn = $('#demo-reset');
if (demoBtn) demoBtn.onclick = () => resetDemo(demoBtn);
// ---------------- tables: stack on phones ----------------
// Each cell gets its column header as a label so the table can become a card list
// under 760px without losing any column.
function decorateTables(root = document) {
  $$('table', root).forEach(t => {
    const heads = $$('thead th', t).map(th => th.textContent.trim());
    if (!heads.length) return;
    $$('tbody tr', t).forEach(tr => {
      $$('td', tr).forEach((td, i) => {
        if (!td.dataset.label && heads[i]) td.dataset.label = heads[i];
      });
    });
    t.classList.add('stack');
  });
}
(() => {
  const view = $('#view');
  if (!view) return;
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; decorateTables(view); });
  }).observe(view, { childList: true, subtree: true });
})();

// ---------------- boot ----------------
(async () => {
  try {
    BOOT = await api('/bootstrap');
  } catch (e) { return; }
  const id = location.hash.replace('#', '') || 'pos';
  go(SCREENS.find(s => s.id === id) ? id : 'pos');
})();

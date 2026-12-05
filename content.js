// Gumtree Quote Helper v3 - Content Script (Firefox MV3)
// جریان کار: روی همان صفحه لیست، دکمه «Request a quote» هر کارت را کلیک می‌کند ← فرم را پر و ارسال می‌کند
// ← به صفحه لیست برمی‌گردد ← فاصله زمانی ← کارت بعدی.
// همه‌ی وضعیت در storage ذخیره می‌شود، پس اگر سایت حین کار به صفحه دیگری برود، اجرا از همان‌جا ادامه پیدا می‌کند.
'use strict';
const api = browser;

const SEL = {
  cta: '[data-q="service-card-cta"]',
  phone: '[data-q="reply-form-phone"]',
  desc: '[data-q="reply-form-job-description"]'
};
const QUOTE_RE = /^\s*request a quote\s*$/i;
const SUBMIT_RE = /^(send|submit|send request|send quote request|request (a )?quotes?|get (a )?quotes?|send message|send enquiry|continue)$/i;
const SUCCESS_RE = /(request|enquiry|message|quote)s?\s+(has been |was |have been )?(sent|submitted)|thank you|thanks for|we['’]ve sent/i;
const FATAL = new Set(['captcha']);
const STALE_MS = 150000;

const REASONS = {
  captcha: 'سایت کپچا نشان داد؛ دستی حل کنید و دوباره شروع کنید.',
  no_form: 'بعد از کلیک، فرم باز نشد.',
  fill_failed: 'پر کردن فیلد انجام نشد',
  form_incomplete: 'دکمه ارسال فعال نشد؛ فیلدهای خالی/اجباری',
  unconfirmed: 'ارسال تأیید نشد (برای جلوگیری از تکرار، این آگهی دیگر ارسال نمی‌شود)',
  duplicate: 'برای این آگهی قبلاً درخواست ثبت شده (تکراری)',
  exception: 'خطای داخلی'
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;

let myTabId = null;
let driving = false;
let stopFlag = false;

// ---------------- ابزارهای DOM ----------------
function isVisible(el) {
  if (!el || el.getClientRects().length === 0) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none';
}

async function waitFor(fn, timeout = 5000, step = 250) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (stopFlag) return null;
    const v = fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
}

function clickLikeUser(el) {
  const r = el.getBoundingClientRect();
  const opts = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window };
  for (const type of ['pointerover', 'mouseover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    const Ctor = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    el.dispatchEvent(new Ctor(type, opts));
  }
  el.click();
}

function nativeSet(el, value) {
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  desc.set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function typeInto(el, text) {
  el.scrollIntoView({ block: 'center' });
  el.focus();
  try { el.select(); } catch (e) { /* ignore */ }
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch (e) { /* ignore */ }
  if (!ok || el.value !== text) nativeSet(el, text);
  el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  return el.value === text;
}

// کپچای واقعی (قابل‌مشاهده)؛ نشان نامرئی reCAPTCHA v3 را نادیده می‌گیرد
function hasCaptcha() {
  const nodes = document.querySelectorAll('iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], .g-recaptcha, .h-captcha, [class*="captcha" i]');
  return [...nodes].some((el) => {
    if (el.closest('.grecaptcha-badge') || /grecaptcha-badge/.test(String(el.className))) return false;
    return isVisible(el) && el.getBoundingClientRect().height > 60;
  });
}

// ---------------- ذخیره وضعیت ----------------
const getRun = async () => (await api.storage.local.get('run')).run || null;

async function setRun(patch) {
  const r = await getRun();
  if (!r) return null;
  if (!r.active && !('active' in patch)) return null; // توقف کاربر را بازنویسی نکن
  const n = { ...r, ...patch };
  await api.storage.local.set({ run: n });
  return n;
}

// ---------------- دفتر ثبت ضدتکرار (Ledger) ----------------
// هویت آگهی = شناسه‌ی عددی انتهای لینک (پایدار، مستقل از کلاس‌ها و متن‌ها)
// + اثر انگشت محتوا (عنوان+خدمات+منطقه) برای آگهی‌های تکراری با شناسه‌ی متفاوت.
// قبل از کلیک «ارسال» ثبت می‌شود (write-ahead)، پس حتی با کرش یا تغییر صفحه، دوباره ارسال نمی‌شود.
const BLOCKING = new Set(['pending', 'sent', 'unverified']);
const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const hash = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

async function getLedger() {
  const s = await api.storage.local.get(['ledger', 'contacted']);
  const l = s.ledger || {};
  if (Array.isArray(s.contacted) && s.contacted.length) { // مهاجرت از نسخه‌ی قبل
    for (const id of s.contacted) if (!l[id]) l[id] = { t: 0, s: 'sent', fp: null, title: '' };
    await api.storage.local.set({ ledger: l });
    await api.storage.local.remove('contacted');
  }
  return l;
}

async function saveLedger(l) {
  const keys = Object.keys(l);
  if (keys.length > 5000) keys.sort((a, b) => (l[a].t || 0) - (l[b].t || 0)).slice(0, keys.length - 5000).forEach((k) => delete l[k]);
  await api.storage.local.set({ ledger: l });
}

function isBlocked(l, c) {
  if (l[c.id] && BLOCKING.has(l[c.id].s)) return true;
  return !!c.fp && Object.values(l).some((e) => e.fp === c.fp && BLOCKING.has(e.s));
}

async function claim(run) { // اگر آگهی قبلاً ثبت شده باشد false برمی‌گرداند
  const l = await getLedger();
  const c = { id: run.currentId, fp: run.currentFp || null };
  if (isBlocked(l, c)) return false;
  l[c.id] = { t: Date.now(), s: 'pending', fp: c.fp, title: run.currentTitle || '' };
  await saveLedger(l);
  return true;
}

async function markLedger(run, status) {
  const l = await getLedger();
  l[run.currentId] = { t: Date.now(), s: status, fp: run.currentFp || null, title: run.currentTitle || '' };
  await saveLedger(l);
}

// ---------------- نمایشگر روی صفحه (Shadow DOM) ----------------
let ov = null, ovTimer = null;
function ensureOverlay() {
  if (ov && ov.host.isConnected) return ov;
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:16px;bottom:16px;';
  const sh = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    .p{font:13px/1.6 'Segoe UI',Tahoma,sans-serif;direction:rtl;display:flex;gap:10px;align-items:center;max-width:420px;
       padding:10px 14px;border-radius:12px;color:#fff;background:#1565c0;box-shadow:0 4px 16px rgba(0,0,0,.35)}
    .p.success{background:#2e7d32}.p.warning{background:#e65100}.p.error{background:#c62828}
    button{all:unset;cursor:pointer;background:rgba(255,255,255,.2);padding:4px 10px;border-radius:8px;font-weight:600}
    button:hover{background:rgba(255,255,255,.35)}`;
  const box = document.createElement('div'); box.className = 'p';
  const text = document.createElement('span');
  const btn = document.createElement('button'); btn.textContent = '⏹ توقف';
  btn.addEventListener('click', requestStop);
  box.append(text, btn);
  sh.append(style, box);
  document.documentElement.appendChild(host);
  ov = { host, box, text, btn };
  return ov;
}

function showOverlay(text, type, active) {
  const o = ensureOverlay();
  o.text.textContent = text;
  o.box.className = 'p ' + (type || '');
  o.btn.style.display = active ? '' : 'none';
  clearTimeout(ovTimer);
  if (!active) ovTimer = setTimeout(() => { if (ov) ov.host.remove(); }, 12000);
}

function report(text, type = 'info', active = true) {
  api.storage.local.set({ status: { text, type } });
  showOverlay(text, type, active);
}

async function requestStop() {
  const r = await getRun();
  if (r) await api.storage.local.set({ run: { ...r, active: false }, status: { text: `⏹️ متوقف شد. ${r.sent} درخواست ثبت شده بود.`, type: 'warning' } });
}

async function finish(text, type = 'info') {
  const r = await getRun();
  if (r) await api.storage.local.set({ run: { ...r, active: false, phase: 'done' } });
  report(text, type, false);
  return 'stop';
}

// ---------------- صفحه لیست ----------------
const adIdOf = (href) => { const m = /\/(\d{5,})\/?$/.exec(new URL(href, location.origin).pathname); return m ? m[1] : null; };

function collectCards() {
  const seen = new Set(), out = [];
  const buttons = [...document.querySelectorAll(`${SEL.cta} button, ${SEL.cta} a, ${SEL.cta} [role="button"]`)]
    .filter((b) => QUOTE_RE.test(b.textContent || ''));
  for (const btn of buttons) {
    if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') continue;
    const cta = btn.closest(SEL.cta);
    const card = cta.closest('a[href*="/p/"]') || cta.closest('[class*="services-card"], article, li') || cta.parentElement;
    const a = card.matches && card.matches('a[href*="/p/"]') ? card : card.querySelector('a[href*="/p/"]');
    const id = (a && adIdOf(a.href)) || null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const h = card.querySelector('h2, h3, [data-q*="title" i]');
    const txt = (sel) => { const e = card.querySelector(sel); return e ? e.textContent : ''; };
    const t = norm(h && h.textContent);
    const fp = t ? hash([t, norm(txt('[data-q="service-card-skills"]')), norm(txt('[data-q="service-card-metadata"]'))].join('|')) : null;
    out.push({ id, fp, btn, title: ((h && h.textContent) || id).trim().slice(0, 60) });
  }
  return out;
}

// ---------------- صفحه آگهی (اگر کلیک کارت به صفحه آگهی رفت) ----------------
function findAdPageQuoteButton() {
  const ok = (el) => isVisible(el) && !el.closest('header, nav, footer') && !el.closest('a[href*="/p/"]') && !el.closest(SEL.cta);
  return [...document.querySelectorAll('button, a, [role="button"]')].find((el) => ok(el) && QUOTE_RE.test(el.textContent || '')) || null;
}

// ---------------- فرم ----------------
function findDesc() {
  const d = document.querySelector(SEL.desc);
  if (d && isVisible(d)) return d;
  const t = [...document.querySelectorAll('[role="dialog"] textarea, [aria-modal="true"] textarea')].find(isVisible);
  return t || null;
}

const excluded = (b) => b.closest(SEL.cta) || b.closest('a[href*="/p/"]');

function findSubmit(scope) {
  const buttons = [...scope.querySelectorAll('button, [role="button"], input[type="submit"]')].filter((b) => isVisible(b) && !excluded(b));
  return buttons.find((b) => b.type === 'submit')
    || buttons.find((b) => /submit|send/i.test(b.getAttribute('data-q') || ''))
    || buttons.find((b) => SUBMIT_RE.test((b.textContent || b.value || '').trim()))
    || null;
}

function findScope(desc) {
  const c = desc.closest('form, [role="dialog"], [aria-modal="true"]');
  if (c) return c;
  let el = desc.parentElement;
  for (let i = 0; i < 8 && el && el !== document.body; i++, el = el.parentElement) if (findSubmit(el)) return el;
  return desc.parentElement || document.body;
}

function emptyRequired(scope) {
  return [...scope.querySelectorAll('input, textarea, select')]
    .filter((el) => isVisible(el) && (el.required || el.getAttribute('aria-required') === 'true') && !String(el.value || '').trim() && el.type !== 'checkbox')
    .map((el) => el.getAttribute('data-q') || el.name || el.id || el.type);
}

function errorTexts() {
  return [...document.querySelectorAll('[role="alert"], [class*="error" i], [data-q*="error" i]')]
    .filter(isVisible).map((e) => (e.textContent || '').trim()).filter(Boolean).slice(0, 3).join(' | ');
}

async function fillAndSubmit(desc, run) {
  const { cfg } = run;
  const scope = findScope(desc);
  const vis = (sel) => [...scope.querySelectorAll(sel)].find((e) => isVisible(e) && e !== desc);
  await sleep(rand(500, 1000));

  const fields = [
    ['name', vis('input[data-q*="name" i], input[autocomplete~="name"], input[name*="name" i]'), cfg.name],
    ['phone', scope.querySelector(SEL.phone) || vis('input[type="tel"]'), cfg.phone],
    ['email', vis('input[type="email"]'), cfg.email]
  ];
  for (const [label, el, value] of fields) {
    if (!el || !isVisible(el) || !value || el.value === value) continue;
    if (!typeInto(el, value)) return { ok: false, reason: 'fill_failed', detail: label };
    await sleep(rand(400, 900));
  }
  if (!typeInto(desc, cfg.messageText)) return { ok: false, reason: 'fill_failed', detail: 'description' };
  await sleep(rand(800, 1500));

  const submit = await waitFor(() => { const b = findSubmit(scope); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null; }, 5000);
  if (!submit) return { ok: false, reason: 'form_incomplete', detail: emptyRequired(scope).join(', ') || errorTexts() };

  if (cfg.dryRun) return { ok: true, dry: true };

  if (!(await claim(run))) return { ok: false, reason: 'duplicate' }; // آخرین بررسی ضدتکرار درست قبل از ارسال
  const successBefore = SUCCESS_RE.test(document.body.innerText);
  await setRun({ phase: 'submitting' }); // اگر صفحه بعد از کلیک عوض شد، ارسال تکراری نشود
  clickLikeUser(submit);
  const done = await waitFor(() => !desc.isConnected || !isVisible(desc) || (!successBefore && SUCCESS_RE.test(document.body.innerText)), 15000);
  return done ? { ok: true } : { ok: false, reason: 'unconfirmed', detail: errorTexts() };
}

// پنجره‌ی فرم/تأیید بعد از ارسال را ببند
const formDialogs = () => [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')]
  .filter((d) => isVisible(d) && (d.querySelector('[data-q^="reply-form"]') || SUCCESS_RE.test(d.innerText || '')));

async function closeDialogs() {
  for (let i = 0; i < 3 && formDialogs().length; i++) {
    const d = formDialogs()[0];
    const x = [...d.querySelectorAll('button, [role="button"]')].find((b) =>
      isVisible(b) && (/\b(close|dismiss|done|got it)\b/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '')) || /^ok$/i.test((b.textContent || '').trim())));
    if (x) clickLikeUser(x);
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    await sleep(800);
  }
  return formDialogs().length === 0;
}

// ---------------- مراحل ----------------
async function countdown(until, run) {
  let tick = 0;
  while (Date.now() < until) {
    if (stopFlag) return false;
    report(`⏱️ ${run.sent} از ${run.cfg.maxCount} ثبت شد. درخواست بعدی تا ${Math.ceil((until - Date.now()) / 1000)} ثانیه دیگر...`);
    if (++tick % 10 === 0) await setRun({ hb: Date.now() });
    await sleep(Math.min(1000, Math.max(50, until - Date.now())));
  }
  return !stopFlag;
}

async function stepPick(run) {
  if (run.sent >= run.cfg.maxCount) return finish(`🎉 تمام شد! ${run.sent} درخواست ثبت شد.`, 'success');
  if (location.pathname.startsWith('/p/')) { location.assign(run.listUrl); return 'navigating'; }
  if (run.nextAt > Date.now() && !(await countdown(run.nextAt, run))) return 'stop';

  report('🔍 در حال پیدا کردن کارت بعدی...');
  const cards = await waitFor(() => { const c = collectCards(); return c.length ? c : null; }, 15000, 500);
  if (stopFlag) return 'stop';
  if (!cards) return finish('❌ کارتی با دکمه «Request a quote» در این صفحه پیدا نشد. صفحه لیست نتایج را باز کنید.', 'error');

  const ledger = await getLedger();
  const fresh = cards.filter((c) => !run.done.includes(c.id));
  const next = fresh.find((c) => !isBlocked(ledger, c));
  const dupes = fresh.filter((c) => isBlocked(ledger, c)).length;
  if (!next) return finish(`ℹ️ آگهی جدیدی در این صفحه نمانده (${dupes} آگهی تکراری رد شد). ${run.sent} درخواست ثبت شد. صفحه بعد را باز کنید.`, 'warning');

  await setRun({ phase: 'form', currentId: next.id, currentFp: next.fp, currentTitle: next.title, adRetry: false });
  report(`📨 درخواست ${run.sent + 1} از ${run.cfg.maxCount}: ${next.title}`);
  next.btn.scrollIntoView({ block: 'center' });
  await sleep(rand(700, 1400));
  clickLikeUser(next.btn);
  return 'form';
}

async function stepForm(run) {
  await sleep(rand(800, 1500));
  if (hasCaptcha()) return finish('⚠️ ' + REASONS.captcha, 'warning');

  let desc = await waitFor(findDesc, 10000, 300);
  if (!desc && !stopFlag && !run.adRetry && location.pathname.startsWith('/p/')) {
    // کلیک کارت فقط به صفحه آگهی برده است؛ دکمه همان‌جا را بزن
    const b = findAdPageQuoteButton();
    if (b) {
      await setRun({ adRetry: true });
      b.scrollIntoView({ block: 'center' });
      await sleep(rand(600, 1200));
      clickLikeUser(b);
      desc = await waitFor(findDesc, 8000, 300);
    }
  }
  if (stopFlag) return 'stop';
  if (hasCaptcha()) return finish('⚠️ ' + REASONS.captcha, 'warning');
  if (!desc) return itemDone({ ok: false, reason: 'no_form' });
  return itemDone(await fillAndSubmit(desc, run));
}

async function itemDone(res) {
  const run = await getRun();
  if (!run || !run.active) return 'stop';
  const done = [...run.done, run.currentId];
  let { sent, failStreak } = run;

  if (res.dry) return finish('🧪 حالت آزمایشی: فرم پر شد ولی ارسال نشد. فرم را بررسی کنید.', 'info');

  if (res.ok) {
    sent++; failStreak = 0;
    await markLedger(run, res.unverified ? 'unverified' : 'sent');
  } else {
    if (res.reason === 'unconfirmed') await markLedger(run, 'unverified'); // شاید ارسال شده باشد؛ هرگز دوباره نفرست
    if (res.reason !== 'duplicate') failStreak++;
    const why = (REASONS[res.reason] || res.reason) + (res.detail ? `: ${res.detail}` : '');
    console.warn('[GQH] failed', run.currentId, res);
    if (FATAL.has(res.reason)) { await setRun({ done, sent }); return finish(`⚠️ ${why} (${sent} درخواست ثبت شد)`, 'warning'); }
    if (failStreak >= 3) { await setRun({ done, sent }); return finish(`⚠️ سه خطای پشت‌سرهم - ${why} (${sent} ثبت شد)`, 'warning'); }
    report(`⚠️ این آگهی رد شد: ${why}`, 'warning');
  }

  const delay = res.ok ? rand(run.cfg.minDelay, run.cfg.maxDelay) * 1000 : 2500;
  await setRun({ done, sent, failStreak, phase: 'pick', currentId: null, nextAt: Date.now() + delay });

  // برگشت به صفحه لیست
  const samePage = location.pathname === new URL(run.listUrl).pathname;
  if (!samePage) { location.assign(run.listUrl); return 'navigating'; }
  if (!(await closeDialogs())) { location.reload(); return 'navigating'; }
  return 'pick';
}

async function drive() {
  if (driving) return;
  driving = true; stopFlag = false;
  try {
    if (myTabId === null) { const r = await api.runtime.sendMessage({ action: 'WHOAMI' }); myTabId = r && r.tabId != null ? r.tabId : -1; }
    for (let guard = 0; guard < 500; guard++) {
      const run = await getRun();
      if (!run || !run.active || run.tabId !== myTabId || stopFlag) break;
      if (Date.now() - run.hb > STALE_MS) { await finish('⚠️ اجرای قبلی منقضی شده بود؛ دوباره شروع کنید.', 'warning'); break; }
      await setRun({ hb: Date.now() });
      let next;
      if (run.phase === 'pick') next = await stepPick(run);
      else if (run.phase === 'form') next = await stepForm(run);
      else if (run.phase === 'submitting') next = await itemDone({ ok: true }); // صفحه بعد از ارسال عوض شد: موفق فرض می‌شود
      else break;
      if (next === 'navigating' || next === 'stop') break;
    }
  } catch (e) {
    console.error('[GQH]', e);
    await finish('❌ خطای داخلی: ' + (e.message || e), 'error');
  } finally {
    driving = false;
  }
}

// ---------------- Diagnose ----------------
function diagnose() {
  const L = [`URL: ${location.href}`, `Forms: ${document.forms.length}  Dialogs: ${document.querySelectorAll('[role="dialog"],[aria-modal="true"]').length}`, ''];
  const cards = collectCards();
  L.push(`== کارت‌های دارای Request a quote: ${cards.length} ==`);
  cards.slice(0, 5).forEach((c) => L.push(`${c.id} | ${c.title} | <${c.btn.tagName.toLowerCase()} class="${String(c.btn.className).slice(0, 60)}">`));
  L.push('', '== عناصر data-q ==');
  document.querySelectorAll('[data-q]').forEach((el) => {
    const vis = isVisible(el) ? 'V' : '-';
    if (!/^(INPUT|TEXTAREA|SELECT|BUTTON|A|FORM)$/.test(el.tagName) && vis === '-') return;
    L.push(`${vis} <${el.tagName.toLowerCase()}${el.type ? ' type=' + el.type : ''}> data-q="${el.getAttribute('data-q')}"${el.name ? ' name=' + el.name : ''}${el.required ? ' REQUIRED' : ''}${el.disabled ? ' DISABLED' : ''}`);
  });
  L.push('', '== فیلدهای قابل‌مشاهده ==');
  document.querySelectorAll('input, textarea, select').forEach((el) => {
    if (!isVisible(el)) return;
    L.push(`<${el.tagName.toLowerCase()} type=${el.type || '-'} name=${el.name || '-'} id=${el.id || '-'} data-q=${el.getAttribute('data-q') || '-'} placeholder="${el.placeholder || ''}"${el.required ? ' REQUIRED' : ''}>`);
  });
  L.push('', '== دکمه‌ها (quote/send/submit/request/close) ==');
  document.querySelectorAll('button, [role="button"], input[type="submit"]').forEach((el) => {
    const t = (el.textContent || el.value || el.getAttribute('aria-label') || '').trim();
    if (isVisible(el) && t.length < 60 && /quote|send|submit|request|message|contact|close/i.test(t)) {
      L.push(`<${el.tagName.toLowerCase()}${el.type ? ' type=' + el.type : ''}> "${t}" data-q=${el.getAttribute('data-q') || '-'}${el.disabled ? ' DISABLED' : ''}`);
    }
  });
  return L.join('\n');
}

// ---------------- ورودی‌ها ----------------
api.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'PING') return Promise.resolve({ ok: true });
  if (msg.action === 'DIAGNOSE') return Promise.resolve({ report: diagnose() });
  return false;
});

api.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local' || !ch.run) return;
  const n = ch.run.newValue;
  if (!n || !n.active) { stopFlag = true; return; }
  if (!driving) drive();
});

drive(); // ادامه‌ی اجرای در حال انجام بعد از رفرش/ناوبری

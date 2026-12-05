'use strict';
const api = browser;

document.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const startBtn = $('startBtn'), stopBtn = $('stopBtn'), statusDiv = $('status');
  const fields = ['name', 'phone', 'email', 'messageText', 'maxCount', 'minDelay', 'maxDelay'];

  function render(status, running) {
    if (status) { statusDiv.textContent = status.text; statusDiv.className = 'status ' + (status.type || ''); }
    startBtn.disabled = !!running;
    stopBtn.disabled = !running;
  }

  const saved = await api.storage.local.get([...fields, 'dryRun', 'status', 'run']);
  fields.forEach((f) => { if (saved[f]) $(f).value = saved[f]; });
  $('dryRun').checked = !!saved.dryRun;
  render(saved.status, saved.run && saved.run.active);

  api.storage.onChanged.addListener(async (ch) => {
    if (ch.status || ch.run) { const s = await api.storage.local.get(['status', 'run']); render(s.status, s.run && s.run.active); }
  });

  async function activeGumtreeTab() {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    return tab && tab.url && tab.url.startsWith('https://www.gumtree.com/') ? tab : null;
  }

  startBtn.addEventListener('click', async () => {
    const cfg = {
      name: $('name').value.trim(),
      phone: $('phone').value.trim(),
      email: $('email').value.trim(),
      messageText: $('messageText').value.trim(),
      maxCount: Math.min(10, Math.max(1, parseInt($('maxCount').value, 10) || 5)),
      minDelay: Math.min(300, Math.max(15, parseInt($('minDelay').value, 10) || 20)),
      dryRun: $('dryRun').checked
    };
    cfg.maxDelay = Math.min(300, Math.max(cfg.minDelay, parseInt($('maxDelay').value, 10) || 45));

    if (!cfg.messageText) return render({ text: '❌ متن درخواست را وارد کنید.', type: 'error' }, false);
    if (!/^[+\d][\d\s()-]{6,}$/.test(cfg.phone)) return render({ text: '❌ شماره تلفن معتبر وارد کنید.', type: 'error' }, false);

    const tab = await activeGumtreeTab();
    if (!tab) return render({ text: '❌ ابتدا صفحه لیست آگهی‌ها را در gumtree.com باز کنید.', type: 'error' }, false);
    try { await api.tabs.sendMessage(tab.id, { action: 'PING' }); }
    catch (e) { return render({ text: '❌ ارتباط با صفحه برقرار نشد. صفحه را رفرش (F5) کنید و دوباره تلاش کنید.', type: 'error' }, false); }

    const { maxCount, minDelay, maxDelay, ...rest } = cfg;
    await api.storage.local.set({ name: cfg.name, phone: cfg.phone, email: cfg.email, messageText: cfg.messageText, maxCount, minDelay, maxDelay, dryRun: cfg.dryRun });
    await api.storage.local.set({
      run: {
        active: true, phase: 'pick', tabId: tab.id, listUrl: tab.url.split('#')[0],
        cfg, done: [], sent: 0, failStreak: 0, nextAt: 0, hb: Date.now(), currentId: null, adRetry: false
      },
      status: { text: '▶️ شروع شد...', type: 'info' }
    });
  });

  stopBtn.addEventListener('click', async () => {
    const { run } = await api.storage.local.get('run');
    if (run) await api.storage.local.set({ run: { ...run, active: false }, status: { text: `⏹️ متوقف شد. ${run.sent} درخواست ثبت شده بود.`, type: 'warning' } });
  });

  $('diagBtn').addEventListener('click', async () => {
    const tab = await activeGumtreeTab();
    if (!tab) { $('diagOut').value = 'تب فعال، صفحه gumtree.com نیست.'; return; }
    try {
      const r = await api.tabs.sendMessage(tab.id, { action: 'DIAGNOSE' });
      $('diagOut').value = r.report;
      $('diagOut').select();
    } catch (e) {
      $('diagOut').value = 'ارتباط با صفحه برقرار نشد. صفحه را رفرش کنید.\n' + e.message;
    }
  });

  async function refreshHistory() {
    const h = await api.storage.local.get(['ledger', 'contacted']);
    const n = Object.keys(h.ledger || {}).length + (h.contacted ? h.contacted.length : 0);
    $('clearBtn').textContent = `پاک کردن تاریخچه آگهی‌های ثبت‌شده (${n} آگهی)`;
  }
  refreshHistory();
  api.storage.onChanged.addListener((ch) => { if (ch.ledger || ch.contacted) refreshHistory(); });

  $('clearBtn').addEventListener('click', async () => {
    if (!confirm('با پاک کردن تاریخچه، ممکن است برای آگهی‌های قبلی دوباره درخواست ارسال شود. مطمئنید؟')) return;
    await api.storage.local.remove(['ledger', 'contacted']);
    render({ text: 'تاریخچه پاک شد.', type: 'info' }, false);
  });
});

// Background (Firefox MV3 event page): هویت تب، نشان روی آیکون، پاکسازی اجرای نیمه‌کاره
'use strict';
const api = browser;

api.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.action === 'WHOAMI') return Promise.resolve({ tabId: sender.tab ? sender.tab.id : null });
  return false;
});

async function deactivate(note) {
  const { run } = await api.storage.local.get('run');
  if (run && run.active) {
    await api.storage.local.set({ run: { ...run, active: false }, status: { text: note, type: 'warning' } });
  }
}

api.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local' || !ch.run) return;
  const r = ch.run.newValue;
  api.action.setBadgeBackgroundColor({ color: '#2e7d32' });
  api.action.setBadgeText({ text: r && r.active ? String(r.sent || 0) : '' });
});

// بعد از ری‌استارت مرورگر هرگز خودکار ادامه نده
api.runtime.onStartup.addListener(() => deactivate('⚠️ اجرای قبلی به‌خاطر بستن مرورگر متوقف شد.'));
api.runtime.onInstalled.addListener(() => deactivate('⚠️ افزونه به‌روز شد؛ اجرای قبلی متوقف شد.'));

// اگر تب کاری بسته شد، اجرا متوقف شود
api.tabs.onRemoved.addListener(async (tabId) => {
  const { run } = await api.storage.local.get('run');
  if (run && run.active && run.tabId === tabId) await deactivate('⚠️ تب کاری بسته شد؛ اجرا متوقف شد.');
});

// Run before stylesheets so a saved dark theme never waits for app startup.
(() => {
  const key = 'awiw.theme';
  const valid = value => ['light', 'dark', 'system'].includes(value);
  const root = document.documentElement;
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'light';
  try { const saved = localStorage.getItem(key); if (valid(saved)) preference = saved; } catch {}
  function apply() {
    const theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
    root.dataset.theme = theme;
    root.dataset.themePreference = preference;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#101112' : '#f6f7f5');
    document.querySelectorAll('input[name="appearance-theme"]').forEach(input => { input.checked = input.value === preference; });
    window.dispatchEvent(new CustomEvent('awiw:themechange', { detail: { theme, preference } }));
  }
  function set(value) {
    if (!valid(value)) return;
    preference = value;
    let saved = true;
    try { localStorage.setItem(key, preference); } catch { saved = false; }
    apply();
    return saved;
  }
  window.awiwTheme = Object.freeze({ set, get: () => preference });
  system.addEventListener('change', () => { if (preference === 'system') apply(); });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) {
      preference = valid(event.newValue) ? event.newValue : 'light'; apply();
    }
  });
  apply();
})();

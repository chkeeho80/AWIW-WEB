// Run before stylesheets so a saved dark theme never waits for app startup.
(() => {
  const key = 'awiw.theme';
  // Dark is the one finished theme. Light and system-following stay in the
  // styles for a later, properly built return, but are not offered; a saved
  // light or system choice opens in dark.
  const available = ['dark'];
  const valid = value => available.includes(value);
  const root = document.documentElement;
  // Apply the navigation preference before CSS and app startup to avoid a wide-menu flash.
  let sidebarCollapsed = false;
  try { sidebarCollapsed = localStorage.getItem('awiw.sidebar-remember') !== 'false' && localStorage.getItem('awiw.sidebar-collapsed') === 'true'; } catch {}
  root.classList.toggle('sidebar-collapsed', sidebarCollapsed);
  let preference = 'dark';
  try { const saved = localStorage.getItem(key); if (valid(saved)) preference = saved; } catch {}
  function apply() {
    const theme = preference;
    root.dataset.theme = theme;
    root.dataset.themePreference = preference;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#101112' : '#f5f5f7');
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
  window.awiwTheme = Object.freeze({ set, get: () => preference, available: () => [...available] });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) {
      preference = valid(event.newValue) ? event.newValue : 'dark'; apply();
    }
  });
  apply();
})();

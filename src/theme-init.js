// Run before stylesheets: dark is the only theme, so the page and the browser
// chrome are dark before the app starts.
document.documentElement.dataset.theme = 'dark';
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#101112');

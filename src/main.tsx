async function start() {
  const path = window.location.pathname;
  if (path.startsWith('/security-portal')) {
    await import('./SecurityEntry');
  } else if (path === '/guide' || path.startsWith('/guide/')) {
    window.history.replaceState({}, '', '/');
    await import('./LegacyEntry');
  } else if (path.startsWith('/legacy')) {
    await import('./LegacyEntry');
  } else {
    await import('./LegacyEntry');
  }
}
void start();

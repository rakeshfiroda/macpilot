const PUBLIC = new Set(['/login', '/diag']);

let checkedStop = false;

export default defineNuxtRouteMiddleware((to) => {
  // The Mac screen froze or crashed the page last time: open the step log instead of reopening it.
  if (import.meta.client && !checkedStop) {
    checkedStop = true;
    const stopped = takeStoppedScreen();
    if (stopped) {
      crumb(`last time ${maskPath(stopped)} stopped the page`);
      setStepMode(true);
      if (to.path.startsWith('/devices/'))
        return navigateTo({ path: '/diag', query: { stopped: stopped } }, { replace: true });
    }
  }
  const { session } = useAuth();
  if (!session.value && !PUBLIC.has(to.path)) {
    return navigateTo({ path: '/login', query: to.fullPath !== '/' ? { next: to.fullPath } : {} });
  }
  if (session.value && to.path === '/login') return navigateTo('/');
});

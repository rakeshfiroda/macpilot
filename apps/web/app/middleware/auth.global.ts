const PUBLIC = new Set(['/login']);

export default defineNuxtRouteMiddleware((to) => {
  const { session } = useAuth();
  if (!session.value && !PUBLIC.has(to.path)) {
    return navigateTo({ path: '/login', query: to.fullPath !== '/' ? { next: to.fullPath } : {} });
  }
  if (session.value && to.path === '/login') return navigateTo('/');
});

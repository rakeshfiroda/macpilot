/**
 * iOS Safari only applies :active (our press feedback) when the page listens for touchstart.
 * One passive no-op listener turns it on everywhere without affecting scrolling.
 */
export default defineNuxtPlugin(() => {
  document.addEventListener('touchstart', () => {}, { passive: true });
});

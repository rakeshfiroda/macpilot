/**
 * Live charts scroll instead of jumping: when a new sample arrives the series shifts left by one
 * step, so the drawing starts one step to the right and slides into place over the sample
 * interval (linear, like a moving strip). Transform only; skipped under reduced motion.
 */
export function useChartScroll(
  el: Ref<SVGGElement | null>,
  step: () => number,
  source: () => number | undefined,
  intervalMs = 2000,
) {
  let anim: Animation | null = null;
  watch(source, (now, before) => {
    const g = el.value;
    if (!g || now === undefined || before === undefined || now === before) return;
    if (prefersReducedMotion() || typeof g.animate !== 'function') return;
    anim?.cancel();
    anim = g.animate([{ transform: `translateX(${step()}px)` }, { transform: 'translateX(0)' }], {
      duration: intervalMs,
      easing: 'linear',
    });
  });
  onBeforeUnmount(() => anim?.cancel());
}

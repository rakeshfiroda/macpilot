/**
 * Shared-element morph for the album artwork: when the player opens, a copy of the artwork flies
 * from the mini player to its place in the player while the sheet slides up (same duration and
 * curve), then hands over to the real one. Closing flies it back. Transform/opacity only;
 * skipped under reduced motion, without artwork, or when either end is not on screen.
 */
export function useArtworkMorph(
  open: Ref<boolean>,
  target: Ref<HTMLElement | null>,
  src: () => string | null | undefined,
) {
  let ghost: HTMLImageElement | null = null;

  function mini(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[data-mini-art]');
  }
  /** The target's rect once the sheet has finished sliding (its current translate removed). */
  function settledRect(el: HTMLElement): DOMRect {
    const r = el.getBoundingClientRect();
    const panel = el.closest<HTMLElement>('[role="dialog"]');
    const m = panel ? new DOMMatrixReadOnly(getComputedStyle(panel).transform) : null;
    const dy = m ? m.m42 : 0;
    return new DOMRect(r.left, r.top - dy, r.width, r.height);
  }
  function fly(from: DOMRect, to: DOMRect, url: string, ms: number, done: () => void) {
    ghost?.remove();
    const g = document.createElement('img');
    g.src = url;
    g.alt = '';
    g.referrerPolicy = 'no-referrer';
    Object.assign(g.style, {
      position: 'fixed',
      left: `${to.left}px`,
      top: `${to.top}px`,
      width: `${to.width}px`,
      height: `${to.height}px`,
      objectFit: 'cover',
      borderRadius: '16px',
      zIndex: '60',
      pointerEvents: 'none',
      transformOrigin: 'top left',
    });
    document.body.appendChild(g);
    ghost = g;
    const sx = from.width / to.width;
    const sy = from.height / to.height;
    const a = g.animate(
      [
        {
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${sx}, ${sy})`,
        },
        { transform: 'none' },
      ],
      { duration: ms, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
    );
    const finish = () => {
      done();
      g.remove();
      if (ghost === g) ghost = null;
    };
    a.onfinish = finish;
    a.oncancel = finish;
  }

  watch(open, async (isOpen) => {
    const url = src();
    if (!url || prefersReducedMotion() || typeof Element.prototype.animate !== 'function') return;
    if (isOpen) {
      const m = mini();
      if (!m) return;
      const from = m.getBoundingClientRect();
      await nextTick();
      const el = target.value;
      if (!el) return;
      const to = settledRect(el);
      el.style.opacity = '0';
      fly(from, to, url, 460, () => (el.style.opacity = ''));
    } else {
      // Runs before the sheet leaves (pre-flush): both ends are still measurable.
      const el = target.value;
      const m = mini();
      if (!el || !m) return;
      const from = el.getBoundingClientRect();
      const to = m.getBoundingClientRect();
      m.style.opacity = '0';
      el.style.opacity = '0';
      // Fly from the player's artwork down into the mini player (reverse path).
      ghost?.remove();
      const g = document.createElement('img');
      g.src = url;
      g.alt = '';
      g.referrerPolicy = 'no-referrer';
      Object.assign(g.style, {
        position: 'fixed',
        left: `${from.left}px`,
        top: `${from.top}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        objectFit: 'cover',
        borderRadius: '16px',
        zIndex: '60',
        pointerEvents: 'none',
        transformOrigin: 'top left',
      });
      document.body.appendChild(g);
      ghost = g;
      const a = g.animate(
        [
          { transform: 'none' },
          {
            transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${
              to.width / from.width
            }, ${to.height / from.height})`,
          },
        ],
        { duration: 300, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
      );
      const finish = () => {
        m.style.opacity = '';
        el.style.opacity = '';
        g.remove();
        if (ghost === g) ghost = null;
      };
      a.onfinish = finish;
      a.oncancel = finish;
    }
  });
  onBeforeUnmount(() => ghost?.remove());
}

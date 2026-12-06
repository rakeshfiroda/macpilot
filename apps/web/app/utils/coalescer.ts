/**
 * Rate-limits a continuous control (slider) to at most one send per `intervalMs`
 * while dragging, always delivering the latest value, and flushes the final value
 * immediately on release. Values equal to the last sent one are skipped.
 */
export class Coalescer<T> {
  private pending: { value: T } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastSentAt = -Infinity;
  private lastSent: { value: T } | null = null;

  constructor(
    private readonly send: (value: T) => void,
    private readonly intervalMs = 150,
    private readonly now: () => number = () => Date.now(),
    // Wrapped, never stored bare: called as this.schedule(), Safari rejects a setTimeout whose
    // `this` isn't the window ("Can only call Window.setTimeout on instances of Window").
    private readonly schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = (
      fn,
      ms,
    ) => setTimeout(fn, ms),
    private readonly cancel: (t: ReturnType<typeof setTimeout>) => void = (t) => clearTimeout(t),
  ) {}

  update(value: T) {
    this.pending = { value };
    const wait = this.lastSentAt + this.intervalMs - this.now();
    if (wait <= 0) this.flush();
    else
      this.timer ??= this.schedule(() => {
        this.timer = null;
        this.flush();
      }, wait);
  }

  /** Send the final value now (pointer up / change event). */
  commit(value: T) {
    this.pending = { value };
    if (this.timer) (this.cancel(this.timer), (this.timer = null));
    this.flush();
  }

  private flush() {
    if (!this.pending) return;
    const { value } = this.pending;
    this.pending = null;
    if (this.lastSent && Object.is(this.lastSent.value, value)) return;
    this.lastSent = { value };
    this.lastSentAt = this.now();
    this.send(value);
  }

  dispose() {
    if (this.timer) this.cancel(this.timer);
    this.timer = null;
    this.pending = null;
  }
}

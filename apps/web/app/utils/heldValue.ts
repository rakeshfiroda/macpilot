/**
 * The value a continuous control (volume slider) shows while the person sets it and until the Mac
 * confirms it. Rules:
 * - while the finger is down the local value always wins (earlier commands finishing never
 *   release it: that caused the slider to jump back mid-drag);
 * - after release only the final command can release it: when the Mac's state has caught up with
 *   that command, when the confirmed value matches, or 3 s after its result as a safety net;
 * - a failure releases at once (the slider glides back) and keeps the error.
 * Commands are tracked by a sequence number assigned synchronously when they are sent.
 */
export interface HeldResult {
  ok: boolean;
  stateRevision?: number;
  error?: string;
}

export class HeldValue {
  local: number | null = null;
  error: string | null = null;
  private dragging = false;
  private seq = 0;
  private finalSeq: number | null = null;
  private results = new Map<number, HeldResult & { at: number }>();
  private revision = -1;
  private confirmed: number | null = null;

  constructor(
    private readonly onChange: () => void = () => {},
    private readonly now: () => number = () => Date.now(),
    private readonly timeoutMs = 3000,
  ) {}

  begin() {
    this.dragging = true;
    this.finalSeq = null;
    this.error = null;
  }
  update(v: number) {
    this.dragging = true;
    this.finalSeq = null;
    this.error = null;
    this.local = v;
    this.onChange();
  }
  /** Call after the final value was handed to the sender (which may have sent nothing new). */
  commit(v: number) {
    this.dragging = false;
    this.error = null;
    this.local = v;
    this.finalSeq = this.seq;
    this.evaluate();
    this.onChange();
  }
  /** A command left for the Mac; returns its sequence number. */
  sent(): number {
    return ++this.seq;
  }
  result(seq: number, r: HeldResult) {
    this.results.set(seq, { ...r, at: this.now() });
    // Keep the map small: only results at or after the final one matter.
    for (const k of this.results.keys()) if (k < seq - 20) this.results.delete(k);
    this.evaluate();
  }
  state(revision: number, confirmed: number | null) {
    this.revision = revision;
    this.confirmed = confirmed;
    this.evaluate();
  }
  /** Re-check the safety timeout. */
  tick() {
    this.evaluate();
  }
  get holding() {
    return this.local !== null;
  }

  private release(error: string | null = null) {
    this.local = null;
    this.error = error;
    this.finalSeq = null;
    this.onChange();
  }
  private evaluate() {
    if (this.dragging || this.local === null || this.finalSeq === null) return;
    const fin = this.finalSeq;
    if (fin === 0) return this.release(); // nothing was ever sent
    const r = this.results.get(fin);
    if (r && !r.ok) return this.release(r.error ?? 'The Mac did not change it.');
    if (this.confirmed !== null && Math.abs(this.confirmed - this.local) <= 1 && r)
      return this.release();
    if (!r) return;
    if (r.stateRevision === undefined || this.revision >= r.stateRevision) return this.release();
    if (this.now() - r.at >= this.timeoutMs) return this.release();
  }
}

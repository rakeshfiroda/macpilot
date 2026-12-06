import { setResponseHeaders } from 'h3';

/**
 * Shows the step log the app keeps on this phone (utils/diag.ts), without loading the app, so it
 * works even when the app itself is stuck. Nothing is sent anywhere: the person copies it.
 */
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>MacPilot step log</title>
<style>body{font:15px -apple-system,system-ui,sans-serif;margin:0;padding:16px;background:#0b0b0f;color:#f2f2f5}@media (prefers-color-scheme:light){body{background:#f5f5f7;color:#111}}pre{white-space:pre-wrap;word-break:break-word;font:12px ui-monospace,Menlo,monospace}button{font:inherit;font-weight:600;padding:10px 16px;border-radius:10px;border:0;background:#0a84ff;color:#fff;margin-right:8px}</style>
</head><body><h1>MacPilot step log</h1>
<p>What the app did last on this phone (no personal data). Copy it and send it.</p>
<p><button id="copy">Copy</button><button id="clear">Clear</button> <a href="/">Open MacPilot</a></p>
<pre id="log"></pre>
<script>
const log = document.getElementById('log');
function render() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('mp:diag') || '[]'); } catch (e) {}
  const beat = Number(localStorage.getItem('mp:diag:beat') || 0);
  const t0 = list.length ? list[0][0] : Date.now();
  const lines = list.map(([t, s]) => new Date(t).toISOString().slice(11, 23) + '  ' + s);
  lines.push('');
  lines.push('last heartbeat: ' + (beat ? new Date(beat).toISOString().slice(11, 23) : 'none'));
  lines.push('now: ' + new Date().toISOString().slice(11, 23));
  lines.push('browser: ' + navigator.userAgent);
  log.textContent = lines.join('\\n');
}
render();
document.getElementById('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(log.textContent); document.getElementById('copy').textContent = 'Copied'; }
  catch (e) { const r = document.createRange(); r.selectNodeContents(log); getSelection().removeAllRanges(); getSelection().addRange(r); }
};
document.getElementById('clear').onclick = () => { localStorage.removeItem('mp:diag'); render(); };
</script></body></html>`;

export default defineEventHandler((event) => {
  setResponseHeaders(event, { 'Content-Type': 'text/html; charset=utf-8' });
  return PAGE;
});

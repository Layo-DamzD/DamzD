/**
 * DASHBOARD — a small web panel served by the bot's own HTTP server (the same
 * port Render keeps open), so the owner can link WhatsApp from a browser:
 * live QR, pairing code, session logout. Everyone else gets a public
 * "is the bot online?" status page — no PIN needed.
 *
 *   GET  /              → the dashboard (HTML)
 *   GET  /healthz       → the old JSON status (Render health check)
 *   GET  /api/status    → public JSON status (safe to share)
 *   GET  /api/qr        → live QR as a PNG data-URL      (PIN required)
 *   POST /api/pair      → { phone } → 8-digit pairing code (PIN required)
 *   POST /api/logout    → unlink + clear the session        (PIN required)
 *
 * The PIN lives in config.js → dashboard.pin (or the DASHBOARD_PIN env var).
 * No PIN set = owner endpoints stay locked, because the QR links a
 * FULL-ACCESS device — it must never be public.
 */
const QRCode = require('qrcode');
const config = require('../config');

let qrString = null;
let qrAt = 0;

function setQr(qr) {
  qrString = String(qr || '');
  qrAt = Date.now();
}

function clearQr() {
  qrString = null;
  qrAt = 0;
}

function send(res, code, body) {
  const isHtml = typeof body === 'string';
  const out = isHtml ? body : JSON.stringify(body);
  res.writeHead(code, { 'content-type': isHtml ? 'text/html; charset=utf-8' : 'application/json' });
  res.end(out);
}

function pinOk(req, url) {
  const pin = config.dashboard?.pin;
  if (!pin) return false;
  const given = req.headers['x-pin'] || url.searchParams.get('pin') || '';
  return String(given) === String(pin);
}

/** "+234801…678" style mask — the public status never shows the full number. */
function maskNumber(jid) {
  const digits = String(jid || '').split('@')[0].replace(/\D/g, '');
  if (!digits) return null;
  return `+${digits.slice(0, 3)} ••• •${digits.slice(-2)}`;
}

// ── the page ──────────────────────────────────────────────────────────────
// Deliberately one static string: no build step, works offline, and the
// client JS avoids template literals so nothing here needs escaping.
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DamzD dashboard</title>
<style>
  :root { --bg:#0b0f19; --card:#141a2b; --line:#232d47; --txt:#e7ecff; --mut:#8a94b8; --acc:#8b5cf6; --ok:#34d399; --bad:#f87171; }
  * { box-sizing:border-box; margin:0; }
  body { background:var(--bg); color:var(--txt); font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; padding:clamp(14px,4vw,36px); }
  .wrap { max-width:720px; margin:0 auto; display:flex; flex-direction:column; gap:16px; }
  header { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  h1 { font-size:clamp(1.4rem,5vw,2rem); letter-spacing:.5px; }
  h1 small { color:var(--mut); font-size:.6em; font-weight:400; }
  .pill { font-size:clamp(.8rem,3vw,.95rem); padding:.4em 1em; border-radius:999px; border:1px solid var(--line); color:var(--mut); }
  .pill.on { color:var(--ok); border-color:var(--ok); }
  .pill.off { color:var(--bad); border-color:var(--bad); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:clamp(16px,4vw,24px); }
  .card h2 { font-size:clamp(1rem,3.5vw,1.15rem); margin-bottom:14px; color:var(--acc); }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; }
  .kv { background:var(--bg); border:1px solid var(--line); border-radius:10px; padding:10px 12px; }
  .kv b { display:block; font-size:.72rem; text-transform:uppercase; letter-spacing:1px; color:var(--mut); margin-bottom:4px; }
  .kv span { font-size:clamp(.95rem,3.5vw,1.05rem); word-break:break-all; }
  ul.how { margin:8px 0 0 18px; color:var(--mut); line-height:1.7; font-size:clamp(.9rem,3vw,1rem); }
  button { background:var(--acc); border:0; color:#fff; font:inherit; font-weight:600; padding:.65em 1.3em; border-radius:10px; cursor:pointer; }
  button:active { transform:translateY(1px); }
  button.ghost { background:transparent; border:1px solid var(--bad); color:var(--bad); }
  input { background:var(--bg); border:1px solid var(--line); color:var(--txt); font:inherit; padding:.65em .9em; border-radius:10px; width:100%; }
  .row { display:flex; gap:10px; flex-wrap:wrap; }
  .row input { flex:1 1 220px; }
  .muted { color:var(--mut); font-size:clamp(.85rem,3vw,.95rem); line-height:1.6; }
  .err { color:var(--bad); margin-top:10px; display:none; }
  #qrbox { text-align:center; }
  #qrimg { width:min(260px,70vw); height:auto; image-rendering:pixelated; border-radius:12px; background:#fff; padding:10px; }
  .code { font-size:clamp(1.6rem,7vw,2.4rem); font-weight:800; letter-spacing:.2em; text-align:center; color:var(--ok); margin-top:10px; word-break:break-all; }
  .hidden { display:none; }
  footer { text-align:center; color:var(--mut); font-size:.8rem; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>⚡ DamzD <small>dashboard</small></h1>
    <div id="pill" class="pill">checking…</div>
  </header>

  <div class="card">
    <h2>Live status</h2>
    <div class="grid">
      <div class="kv"><b>WhatsApp</b><span id="st-wa">…</span></div>
      <div class="kv"><b>Number</b><span id="st-num">…</span></div>
      <div class="kv"><b>Commands</b><span id="st-cmd">…</span></div>
      <div class="kv"><b>Uptime</b><span id="st-up">…</span></div>
      <div class="kv"><b>Version</b><span id="st-v">…</span></div>
    </div>
  </div>

  <div class="card">
    <h2>Use the bot (everyone)</h2>
    <ul class="how">
      <li>Save the bot's number and send <b>menu</b> in any chat — no prefix needed.</li>
      <li><b>song &lt;name&gt;</b> / <b>video &lt;name&gt;</b> — any genre, montagem sets arrive as documents.</li>
      <li>Send a view-once photo with <b>ggs</b> in the caption to unlock it.</li>
      <li>Deleted messages come back to your DM when <b>antidel</b> is on.</li>
    </ul>
  </div>

  <div class="card hidden" id="gate-setup">
    <h2>Owner panel — locked</h2>
    <p class="muted">No dashboard PIN is configured, so linking stays disabled. Open
    <b>config.js</b>, set <b>dashboard: { pin: 'your-secret' }</b> (or the
    <b>DASHBOARD_PIN</b> environment variable on Render), restart the bot —
    then enter that PIN here.</p>
  </div>

  <div class="card" id="gate">
    <h2>Owner panel — enter PIN</h2>
    <div class="row">
      <input id="pin" type="password" inputmode="numeric" placeholder="dashboard PIN" autocomplete="current-password">
      <button id="unlock">Unlock</button>
    </div>
    <p class="err" id="pinerr">Wrong PIN.</p>
    <p class="muted" style="margin-top:10px">The PIN unlocks the live QR, pairing code and logout. Only you should have it.</p>
  </div>

  <div class="card hidden" id="owner">
    <h2>Link WhatsApp (owner)</h2>
    <div id="qrbox">
      <img id="qrimg" alt="WhatsApp QR">
      <p class="muted" style="margin-top:10px">WhatsApp → Settings → Linked devices → Link a device → scan this.
      The QR refreshes itself while it waits.</p>
    </div>
    <p class="muted hidden" id="noqr">No QR waiting right now — the bot is either already linked or still starting.</p>
    <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
    <p class="muted" style="margin-bottom:10px"><b>Or link with a code:</b> your number with country code, no “+”.</p>
    <div class="row">
      <input id="phone" inputmode="tel" placeholder="2348012345678">
      <button id="pair">Get code</button>
    </div>
    <div class="code hidden" id="code"></div>
    <p class="err" id="pairerr"></p>
    <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
    <button class="ghost" id="logout">Unlink / clear session</button>
  </div>

  <footer>DamzD <span id="f-v"></span> · served by the bot itself</footer>
</div>
<script>
(function () {
  var pin = '';
  try { pin = localStorage.getItem('damzd_pin') || ''; } catch (e) {}
  var $ = function (id) { return document.getElementById(id); };
  var qrPending = false;

  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'x-pin': pin }, opts.headers || {});
    return fetch(path, opts);
  }
  function show(el, on) { el.classList[on ? 'remove' : 'add']('hidden'); }
  function fmtUp(s) {
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return (h ? h + 'h ' : '') + m + 'm';
  }

  function status() {
    fetch('/api/status').then(function (r) { return r.json(); }).then(function (d) {
      var on = d.whatsapp === 'connected';
      $('pill').textContent = on ? '● online' : '○ linking…';
      $('pill').className = 'pill ' + (on ? 'on' : 'off');
      $('st-wa').textContent = on ? 'connected' : 'linking';
      $('st-num').textContent = d.numberMasked || '—';
      $('st-cmd').textContent = d.commands;
      $('st-up').textContent = fmtUp(d.uptimeSec);
      $('st-v').textContent = 'v' + d.version;
      $('f-v').textContent = 'v' + d.version;
      qrPending = !!d.qrPending;
      show($('gate-setup'), !d.pinSet && !pin);
      show($('gate'), !!d.pinSet && !pin);
      show($('owner'), !!pin);
      if (pin) pollQr();
    }).catch(function () {
      $('pill').textContent = '○ unreachable';
      $('pill').className = 'pill off';
    });
  }

  function pollQr() {
    if (!qrPending) { $('qrimg').src = ''; show($('noqr'), true); show($('qrbox'), false); return; }
    show($('noqr'), false); show($('qrbox'), true);
    api('/api/qr').then(function (r) {
      if (r.status === 200) return r.json().then(function (d) { $('qrimg').src = d.qr; });
      if (r.status === 404) { show($('noqr'), true); show($('qrbox'), false); }
    }).catch(function () {});
  }

  $('unlock').onclick = function () {
    var p = $('pin').value.trim();
    fetch('/api/qr', { headers: { 'x-pin': p } }).then(function (r) {
      if (r.status === 403) { show($('pinerr'), true); return; }
      pin = p;
      try { localStorage.setItem('damzd_pin', pin); } catch (e) {}
      show($('pinerr'), false); show($('gate'), false); show($('gate-setup'), false);
      show($('owner'), true); status();
    }).catch(function () { show($('pinerr'), true); });
  };
  $('pin').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('unlock').click(); });

  $('pair').onclick = function () {
    var phone = $('phone').value.replace(/\\D/g, '');
    if (!phone) return;
    api('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: phone }) })
      .then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); })
      .then(function (x) {
        show($('pairerr'), false); show($('code'), false);
        if (x.s === 200 && x.d.code) { $('code').textContent = x.d.code; show($('code'), true); }
        else { $('pairerr').textContent = x.d.error || 'pairing failed'; show($('pairerr'), true); }
      }).catch(function () { $('pairerr').textContent = 'network error'; show($('pairerr'), true); });
  };

  $('logout').onclick = function () {
    if (!confirm('Unlink the WhatsApp session and clear it?')) return;
    api('/api/logout', { method: 'POST' }).then(function () {
      try { localStorage.removeItem('damzd_pin'); } catch (e) {}
      location.reload();
    });
  };

  status();
  setInterval(status, 3000);
})();
</script>
</body>
</html>`;

function makeHandler({ getSock, commandsCount }) {
  return async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://dashboard');
      const p = url.pathname.replace(/\/+$/, '') || '/';
      const sock = typeof getSock === 'function' ? getSock() : null;

      if (p === '/' || p === '/dashboard') return send(res, 200, PAGE);

      if (p === '/healthz' || p === '/api/status') {
        const connected = Boolean(sock?.user);
        return send(res, 200, {
          status: 'up',
          bot: config.botName,
          version: config.botVersion,
          whatsapp: connected ? 'connected' : 'linking',
          numberMasked: connected ? maskNumber(sock.user?.id) : null,
          commands: typeof commandsCount === 'function' ? commandsCount() : 0,
          uptimeSec: Math.floor(process.uptime()),
          qrPending: Boolean(qrString),
          qrAgeSec: qrString ? Math.round((Date.now() - qrAt) / 1000) : null,
          pinSet: Boolean(config.dashboard?.pin),
        });
      }

      if (p === '/api/qr') {
        if (!pinOk(req, url)) {
          return send(res, 403, { error: config.dashboard?.pin ? 'wrong or missing PIN' : 'no dashboard PIN is configured — set dashboard.pin in config.js' });
        }
        if (!qrString) return send(res, 404, { error: 'no QR waiting — the bot is probably already linked' });
        const dataUrl = await QRCode.toDataURL(qrString, { width: 512, margin: 1 });
        return send(res, 200, { qr: dataUrl, ageSec: Math.round((Date.now() - qrAt) / 1000) });
      }

      if (p === '/api/pair') {
        if (!pinOk(req, url)) {
          return send(res, 403, { error: config.dashboard?.pin ? 'wrong or missing PIN' : 'no dashboard PIN is configured — set dashboard.pin in config.js' });
        }
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 2048) return send(res, 413, { error: 'body too large' });
        }
        let phone = '';
        try { phone = String(JSON.parse(body || '{}').phone || '').replace(/\D/g, ''); } catch { phone = ''; }
        if (!sock) return send(res, 503, { error: 'bot socket is not up yet — try again in a moment' });
        if (phone.length < 7 || phone.length > 15) return send(res, 400, { error: 'send the number with country code, digits only (e.g. 2348012345678)' });
        try {
          const code = await sock.requestPairingCode(phone);
          return send(res, 200, { code: String(code).match(/.{1,4}/g).join('-') });
        } catch (e) {
          return send(res, 409, { error: `pairing code refused: ${e.message}` });
        }
      }

      if (p === '/api/logout') {
        if (!pinOk(req, url)) {
          return send(res, 403, { error: config.dashboard?.pin ? 'wrong or missing PIN' : 'no dashboard PIN is configured — set dashboard.pin in config.js' });
        }
        if (!sock) return send(res, 503, { error: 'bot socket is not up' });
        try { await sock.logout({}); } catch { try { sock.end(undefined); } catch { /* already gone */ } }
        return send(res, 200, { ok: true });
      }

      return send(res, 404, { error: 'not found' });
    } catch (e) {
      console.error(`[dashboard] ${req.method} ${req.url} →`, e?.stack || e);
      if (!res.headersSent) return send(res, 500, { error: e?.message || 'dashboard error' });
    }
  };
}

module.exports = { makeHandler, setQr, clearQr };

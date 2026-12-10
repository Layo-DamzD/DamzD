// DamzD dashboard — the pairing website, ported from DamzD v1.4.45 onto the FEI runtime.
const dashboardHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DamzD — dashboard</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { height: 100%; }
  body {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: #0b141a;
    color: #e9edef;
    display: flex; flex-direction: column; align-items: center;
    padding: 24px 14px 18px; position: relative; overflow-x: hidden;
  }
  /* two slow drifting glows — the page breathes instead of sitting flat */
  body::before, body::after {
    content: ""; position: fixed; z-index: -1; border-radius: 50%;
    filter: blur(95px); opacity: .42; pointer-events: none;
  }
  body::before {
    width: 420px; height: 420px; left: -130px; top: -130px; background: #128c7e;
    animation: drift 17s ease-in-out infinite alternate;
  }
  body::after {
    width: 380px; height: 380px; right: -110px; bottom: -110px; background: #25d366;
    animation: drift 21s ease-in-out infinite alternate-reverse;
  }
  @keyframes drift {
    from { transform: translate(0, 0) scale(1); }
    to { transform: translate(70px, 45px) scale(1.18); }
  }
  .wrap { width: 100%; max-width: 430px; display: flex; flex-direction: column; gap: 12px; }
  header { display: flex; align-items: center; gap: 12px; padding: 2px 2px; }
  .avatar {
    width: 46px; height: 46px; border-radius: 50%; flex: none;
    background: linear-gradient(135deg, #25d366, #128c7e);
    display: flex; align-items: center; justify-content: center;
    font-size: 22px; font-weight: 700; color: #06231a;
    box-shadow: 0 0 18px rgba(37, 211, 102, .35);
  }
  .title { flex: 1; min-width: 0; }
  .title h1 { font-size: 19px; font-weight: 700; letter-spacing: .2px; }
  .title p { font-size: 13px; color: #8696a0; margin-top: 2px; }
  .pill {
    flex: none; font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 999px;
    background: #202c33; color: #8696a0; white-space: nowrap;
  }
  .pill.ok    { background: rgba(37,211,102,.16); color: #25d366; box-shadow: 0 0 16px rgba(37,211,102,.3); }
  .pill.warn  { background: rgba(245,166,35,.16); color: #f5a623; }
  .pill.err   { background: rgba(239,83,80,.16);  color: #ef5350; }
  .deploy {
    display: flex; align-items: center; gap: 8px; align-self: center;
    font-size: 12px; font-weight: 600; color: #8696a0; white-space: nowrap;
    background: rgba(32,44,51,.55); border: 1px solid #223038;
    border-radius: 999px; padding: 6px 14px; max-width: 100%; overflow: hidden;
  }
  .deploy .dot {
    width: 8px; height: 8px; border-radius: 50%; flex: none;
    background: #25d366; box-shadow: 0 0 8px rgba(37,211,102,.65);
    animation: pulse 2s ease-in-out infinite;
  }
  @keyframes pulse { 50% { opacity: .35; } }
  .card {
    background: rgba(17,27,33,.78); border: 1px solid rgba(42,57,66,.65);
    backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
    border-radius: 18px; padding: 18px;
    display: flex; flex-direction: column; gap: 12px;
  }
  .label { font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: #8696a0; text-align: center; }
  .btn-row { display: flex; gap: 10px; }
  .btn-row button {
    flex: 1; border: 0; border-radius: 12px; padding: 12px 14px;
    font-weight: 700; font-size: 13px; cursor: pointer;
  }
  .btn-row button:active { transform: scale(.97); }
  #copyBtn { background: #25d366; color: #06231a; box-shadow: 0 4px 18px rgba(37,211,102,.3); }
  #newBtn { background: #202c33; color: #8696a0; border: 1px solid #2a3942; }
  #newBtn:disabled { opacity: .5; cursor: wait; }
  /* the code sits inside a countdown ring — the page's one big moment */
  .ring { position: relative; width: min(238px, 72vw); margin: 2px auto 0; }
  .ring svg { width: 100%; display: block; transform: rotate(-90deg); }
  .ring circle { fill: none; stroke-width: 7; }
  .ring-bg { stroke: rgba(42,57,66,.55); }
  .ring-fg {
    stroke: #25d366; stroke-linecap: round;
    stroke-dasharray: 553; stroke-dashoffset: 0;
    transition: stroke-dashoffset 1s linear, stroke .4s;
    filter: drop-shadow(0 0 6px rgba(37,211,102,.55));
  }
  .ring-fg.warn { stroke: #f5a623; filter: drop-shadow(0 0 6px rgba(245,166,35,.55)); }
  .ring-fg.dead { stroke: #ef5350; filter: drop-shadow(0 0 6px rgba(239,83,80,.55)); }
  .code {
    position: absolute; inset: 0;
    display: flex; align-items: center; justify-content: center;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: clamp(24px, 7.2vw, 32px); font-weight: 700; letter-spacing: 5px;
    color: #25d366; text-shadow: 0 0 18px rgba(37,211,102,.5);
    user-select: all; padding-left: 5px;
  }
  .expires { font-size: 12.5px; font-weight: 700; text-align: center; }
  .expires.fresh { color: #25d366; }
  .expires.stale { color: #f5a623; }
  .expires.dead { color: #ef5350; }
  .chips { display: flex; gap: 8px; }
  .chip {
    flex: 1; background: rgba(32,44,51,.6); border: 1px solid #2a3942;
    border-radius: 12px; padding: 10px 4px; text-align: center;
    font-size: 11px; color: #8696a0; line-height: 1.35;
  }
  .chip b { display: block; color: #25d366; font-size: 15px; margin-bottom: 3px; }
  details {
    border: 1px solid #223038; border-radius: 12px; background: rgba(11,20,26,.55);
    padding: 10px 14px; font-size: 12px; color: #8696a0;
  }
  details summary { cursor: pointer; color: #25d366; font-weight: 700; font-size: 12.5px; }
  details[open] summary { margin-bottom: 8px; }
  .hint { font-size: 12px; color: #8696a0; line-height: 1.5; }
  .divider { display: flex; align-items: center; gap: 10px; color: #66787f; font-size: 10px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; }
  .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: #223038; }
  .qrbox { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .qrbox img { width: 200px; height: 200px; border-radius: 14px; background: #fff; padding: 6px; box-shadow: 0 0 24px rgba(37,211,102,.25); }
  .qrbox small { color: #8696a0; font-size: 12px; }
  .qrbox.big img { width: min(224px, 66vw); height: min(224px, 66vw); }
  .numrow { display: flex; gap: 10px; }
  .numrow input {
    flex: 1; min-width: 0; background: #0b141a; border: 1px solid #2a3942; border-radius: 12px;
    padding: 12px; color: #e9edef; font-size: 15px; letter-spacing: .5px;
  }
  .numrow input::placeholder { color: #4a5a63; }
  .numrow input:focus { outline: none; border-color: #25d366; box-shadow: 0 0 12px rgba(37,211,102,.2); }
  #reqBtn, #sessBtn {
    flex: none; border: 1px solid #2a3942; border-radius: 12px; padding: 12px 16px;
    background: #202c33; color: #25d366; font-weight: 700; font-size: 13px; cursor: pointer;
  }
  #reqBtn:disabled, #sessBtn:disabled { opacity: .5; cursor: wait; }
  #reqBtn:active, #sessBtn:active { transform: scale(.97); }
  .modebtn {
    border: 1px solid #2a3942; border-radius: 12px; padding: 12px 14px;
    background: #202c33; color: #25d366; font-weight: 700; font-size: 13px; cursor: pointer;
  }
  .modebtn:active { transform: scale(.97); }
  .log {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px; line-height: 1.7; color: #9db3ba;
    background: #0b141a; border: 1px solid #223038; border-radius: 10px;
    padding: 10px 12px; max-height: 128px; overflow: hidden;
  }
  .log .t { color: #4a5a63; margin-right: 8px; }
  .log div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #resetBtn {
    border: 1px solid rgba(239,83,80,.45); border-radius: 12px; padding: 11px 14px;
    background: rgba(239,83,80,.08); color: #ef5350; font-weight: 700; font-size: 13px; cursor: pointer; width: 100%;
  }
  #resetBtn:disabled { opacity: .5; cursor: wait; }
  #resetBtn:active { transform: scale(.97); }
  .center { align-items: center; gap: 12px; color: #8696a0; font-size: 14px; }
  .spinner {
    width: 28px; height: 28px; border-radius: 50%;
    border: 3px solid #223038; border-top-color: #25d366;
    animation: spin 1s linear infinite; margin-top: 4px;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .hero {
    background: rgba(37,211,102,.1); border: 1px solid rgba(37,211,102,.35);
    border-radius: 14px; padding: 14px; text-align: center; font-size: 15px; color: #d1d7db;
  }
  .hero b { color: #25d366; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .stat {
    background: rgba(11,20,26,.7); border: 1px solid #223038; border-radius: 14px;
    padding: 13px; display: flex; flex-direction: column; gap: 4px;
  }
  .stat span { font-size: 19px; font-weight: 700; color: #e9edef; }
  .stat small { font-size: 11px; letter-spacing: 1.4px; text-transform: uppercase; color: #8696a0; }
  .sess {
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    background: rgba(11,20,26,.7); border: 1px solid #223038; border-radius: 12px;
    padding: 10px 12px; font-size: 13px;
  }
  .sess .num { font-weight: 700; color: #e9edef; }
  .sess .st { font-size: 11.5px; color: #8696a0; flex: 1; min-width: 100px; text-align: right; }
  .sess .st.ok { color: #25d366; }
  .sess .st.warn { color: #f5a623; }
  .sess .st.err { color: #ff5b5b; }
  .sesscode {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 26px; font-weight: 700; letter-spacing: 5px; color: #25d366;
    background: #0b141a; border: 1px dashed #2a3942; border-radius: 10px;
    padding: 9px 8px 9px 13px; text-align: center; user-select: all; width: 100%;
  }
  .sessbtn {
    border: 1px solid rgba(239,83,80,.45); border-radius: 8px; padding: 7px 10px;
    background: rgba(239,83,80,.08); color: #ef5350; font-weight: 700; font-size: 12px; cursor: pointer; flex: none;
  }
  .sessbtn:disabled { opacity: .5; cursor: wait; }
  .sesscopy {
    border: 1px solid #2a3942; border-radius: 8px; padding: 7px 10px;
    background: #202c33; color: #25d366; font-weight: 700; font-size: 12px; cursor: pointer; width: 100%;
  }
  footer { margin-top: 10px; font-size: 12px; color: #66787f; text-align: center; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="avatar">D</div>
    <div class="title">
      <h1 id="botName">DamzD</h1>
      <p id="subtitle">personal assistant</p>
    </div>
    <span class="pill" id="pill">connecting…</span>
  </header>

  <div class="deploy" id="deployBadge">
    <span class="dot"></span>
    <span id="deployText">reading build info…</span>
  </div>

  <section class="card" id="pairCard" hidden>
    <div id="codeView">
      <p class="label">pairing code · +<span id="pairNumber"></span></p>
      <div class="ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle class="ring-bg" cx="100" cy="100" r="88"></circle>
          <circle id="ringFg" class="ring-fg" cx="100" cy="100" r="88"></circle>
        </svg>
        <div class="code" id="code">--------</div>
      </div>
      <p class="expires fresh" id="expires"></p>
      <div class="btn-row">
        <button id="copyBtn">Copy</button>
        <button id="newBtn">New code ↻</button>
      </div>
      <div class="chips">
        <div class="chip"><b>1</b>WhatsApp<br>open the app</div>
        <div class="chip"><b>2</b>Linked devices<br>inside settings</div>
        <div class="chip"><b>3</b>Type the code<br>link by number</div>
      </div>
      <details>
        <summary>code not taking? start here</summary>
        <p class="hint">Codes live about a minute. If WhatsApp says “check if the code is correct”, it died — tap <b>New code ↻</b> and type the new one. When the phone shows “Logging in…”, put it down and touch nothing here — clicking around can cancel the login. After 2–3 misses, rest 10 minutes (WhatsApp throttles rapid attempts).</p>
        <button id="resetBtn">Start completely over ↻</button>
        <p class="hint">Wipes the half-finished session — a fresh code lands in about 15 seconds. Safe any time.</p>
      </details>
      <div class="divider">or scan a qr</div>
      <button id="qrModeBtn" class="modebtn">Switch to QR scan</button>
    </div>
    <div id="qrView" hidden>
      <p class="label">scan to link</p>
      <div class="qrbox big">
        <img id="qr" alt="Pairing QR" hidden>
        <small id="qrNote">waiting for a fresh QR…</small>
      </div>
      <p class="expires fresh" id="qrAge"></p>
      <details>
        <summary>need a hand with scanning?</summary>
        <p class="hint">A phone cannot scan its own screen — show this page on a <b>second screen</b> (laptop, a friend's phone, a cybercafé PC). On your phone: WhatsApp → Settings → <b>Linked devices</b> → Link a device, then point the camera. The QR rotates every ~20 seconds; this page always shows the newest one.</p>
      </details>
      <button id="codeModeBtn" class="modebtn">Back to pairing code</button>
    </div>
    <div class="divider">or pair another number</div>
    <div class="numrow">
      <input id="pairInput" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="2347087299884">
      <button id="reqBtn">Get code</button>
    </div>
    <p class="hint">Any phone gets its own code — international (234…) or local (0708…).</p>
    <p class="hint" id="connHint" hidden></p>
    <details>
      <summary>live pairing log</summary>
      <div class="log" id="pairLog">waiting for the first code…</div>
    </details>
  </section>

  <section class="card center" id="waitCard" hidden>
    <div class="spinner"></div>
    <p>Starting up — fetching a pairing code…</p>
  </section>

  <section class="card center" id="pausedCard" hidden>
    <div class="hero">⏸️ <b>Paused</b> — the bot is switched off in the code.</div>
    <p class="hint" id="pauseNote"></p>
    <p class="hint">Nothing is being read or sent. When the switch is flipped back, this page returns to the normal pairing screen.</p>
  </section>

  <section id="onlineCard" hidden style="display:flex; flex-direction:column; gap:10px;">
    <div class="hero">✅ Connected — linked to <b id="linkedNumber"></b></div>
    <div class="grid">
      <div class="stat"><span id="uptime">—</span><small>uptime</small></div>
      <div class="stat"><span id="commands">—</span><small>commands</small></div>
      <div class="stat"><span id="mode">—</span><small>access mode</small></div>
      <div class="stat"><span id="ai">—</span><small>AI brain</small></div>
    </div>
  </section>

  <section class="card" id="sessionsCard" hidden>
    <p class="label">other WhatsApps on this bot</p>
    <div id="sessionList" style="display:flex;flex-direction:column;gap:10px;"></div>
    <div class="divider">connect another</div>
    <div class="numrow">
      <input id="sessInput" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="2348012345678">
      <button id="sessBtn">Connect</button>
    </div>
    <details>
      <summary>how the extra phones work</summary>
      <p class="hint">Each connected number becomes its own <b>private bot</b> on this server — commands answer only to that phone, its chats stay its business. The friend opens this page on <b>their own phone</b>, types their number, then links the same way you did. On free hosting about 2 extra phones fit alongside the main bot.</p>
    </details>
  </section>

  <footer>DamzD • linked-device bot • no ads, no footers</footer>
</div>
<script>
  var state = null;
  function fmt(s) {
    var d = parseInt(s, 10) || 0;
    var h = Math.floor(d / 3600), m = Math.floor((d % 3600) / 60), sec = d % 60;
    return (h ? h + "h " : "") + ((h || m) ? m + "m " : "") + sec + "s";
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function updateExpiry() {
    if (!state || state.connected) return;
    var exp = document.getElementById("expires");
    var ring = document.getElementById("ringFg");
    var age = parseInt(state.pairingCodeAgeSeconds, 10);
    if (isNaN(age) || !state.pairingCode) {
      exp.className = "expires";
      exp.textContent = "asking WhatsApp for a code — it lands within ~30 seconds";
      if (ring) { ring.style.strokeDashoffset = "0"; ring.setAttribute("class", "ring-fg"); }
      return;
    }
    var left = 60 - age;
    if (ring) {
      var frac = Math.max(0, Math.min(1, left / 60));
      ring.style.strokeDashoffset = String(Math.round(553 * (1 - frac)));
      ring.setAttribute("class", frac < .15 ? "ring-fg dead" : frac < .5 ? "ring-fg warn" : "ring-fg");
    }
    if (age < 30) { exp.className = "expires fresh"; exp.textContent = "fresh · " + left + "s left"; }
    else if (age < 55) { exp.className = "expires stale"; exp.textContent = "hurry or tap New code · " + left + "s"; }
    else { exp.className = "expires dead"; exp.textContent = "expired — tap New code ↻"; }
  }
  function updateQrAge() {
    var el = document.getElementById("qrAge");
    if (!el) return;
    if (!state || state.connected || !state.qrMode) { el.textContent = ""; return; }
    if (!state.qr) { el.className = "expires"; el.textContent = "the next QR lands within seconds…"; return; }
    var age = parseInt(state.qrAgeSeconds, 10);
    if (isNaN(age)) age = 0;
    if (age < 20) { el.className = "expires fresh"; el.textContent = "QR is fresh — scan it now (" + (20 - age) + "s)"; }
    else if (age < 40) { el.className = "expires stale"; el.textContent = "this QR is getting old — scan the newest one, it lands in seconds"; }
    else { el.className = "expires dead"; el.textContent = "waiting for the next QR…"; }
  }
  function updateLog() {
    var logEl = document.getElementById("pairLog");
    var entries = (state && state.pairingLog) || [];
    if (!entries.length) { logEl.textContent = "waiting for the first code…"; return; }
    logEl.innerHTML = entries.slice().reverse().map(function (e) {
      var t = new Date(e.at);
      var hh = ("0" + t.getHours()).slice(-2), mm = ("0" + t.getMinutes()).slice(-2), ss = ("0" + t.getSeconds()).slice(-2);
      return "<div><span class='t'>" + hh + ":" + mm + ":" + ss + "</span>" + escapeHtml(e.event) + "</div>";
    }).join("");
  }
  function render() {
    if (!state) return;
    document.getElementById("botName").textContent = state.name || "DamzD";
    document.getElementById("subtitle").textContent = (state.ownerName ? state.ownerName + "'s " : "") + "personal assistant";
    document.title = (state.name || "DamzD") + " — dashboard";
    var booted = state.bootedAt ? new Date(state.bootedAt) : null;
    var bt = booted ? ("0" + booted.getHours()).slice(-2) + ":" + ("0" + booted.getMinutes()).slice(-2) : "—";
    document.getElementById("deployText").textContent =
      "running v" + (state.appVersion || "?") + " · booted " + bt + " · up " + fmt(state.uptimeSeconds);
    renderSessions();
    var pill = document.getElementById("pill");
    var pair = document.getElementById("pairCard");
    var wait = document.getElementById("waitCard");
    var on = document.getElementById("onlineCard");
    var pausedCard = document.getElementById("pausedCard");
    if (state.paused) {
      pill.className = "pill err"; pill.textContent = "Paused";
      pair.hidden = true; wait.hidden = true; on.hidden = true; pausedCard.hidden = false;
      document.getElementById("pauseNote").textContent = state.pauseNote || "The bot is switched off for now.";
      return;
    }
    pausedCard.hidden = true;
    if (state.connected) {
      pill.className = "pill ok"; pill.textContent = "Online";
      pair.hidden = true; wait.hidden = true; on.hidden = false;
      document.getElementById("linkedNumber").textContent = state.number ? "+" + state.number : "";
      document.getElementById("uptime").textContent = fmt(state.uptimeSeconds);
      document.getElementById("commands").textContent = state.commands;
      document.getElementById("mode").textContent = state.accessMode;
      document.getElementById("ai").textContent = state.aiBrain ? "Groq ready" : "keyless fallback";
    } else {
      pill.className = "pill warn"; pill.textContent = "Waiting for pairing";
      on.hidden = true; wait.hidden = true; pair.hidden = false;
      var qrMode = !!state.qrMode;
      document.getElementById("codeView").hidden = qrMode;
      document.getElementById("qrView").hidden = !qrMode;
      if (!qrMode) {
        document.getElementById("code").textContent = state.pairingCode || "--------";
        document.getElementById("pairNumber").textContent = state.pairingNumber || "";
      }
      updateExpiry();
      updateQrAge();
      updateLog();
      var qrImg = document.getElementById("qr");
      var qrNote = document.getElementById("qrNote");
      if (state.qr) { qrImg.src = state.qr; qrImg.hidden = false; qrNote.hidden = true; }
      else { qrImg.hidden = true; qrNote.hidden = false; }
      var input = document.getElementById("pairInput");
      if (!input.value && state.pairingNumber) input.placeholder = state.pairingNumber;
      // The honest wait-line: when the socket has been alive a while but
      // WhatsApp has issued no pairing request, say so — that silence is the
      // daily new-device pairing limit, not a broken button.
      var hint = document.getElementById("connHint");
      if (hint) {
        var age = parseInt(state.socketAgeSeconds, 10) || 0;
        if (!state.qrSeen && age > 20 && (state.runtimeStatus === "connecting" || state.runtimeStatus === "reconnecting")) {
          hint.hidden = false;
          hint.textContent = "WhatsApp connection: " + state.runtimeStatus + " for " + age +
            "s, no pairing request yet. WhatsApp caps new-device linkings per day — " +
            "if codes keep failing, wait a few hours, then try again here.";
        } else if (state.qrSeen) {
          hint.hidden = false;
          hint.textContent = "WhatsApp is ready to pair — request a code below.";
        } else {
          hint.hidden = true;
        }
      }
    }
  }
  function renderSessions() {
    var card = document.getElementById("sessionsCard");
    var sessions = (state && state.sessions) || null;
    if (!sessions) { card.hidden = true; return; }
    card.hidden = false;
    var full = state.sessionsMax > 0 && sessions.length >= state.sessionsMax;
    document.getElementById("sessInput").disabled = full;
    var btn = document.getElementById("sessBtn");
    btn.disabled = full;
    if (btn.dataset.resting !== "1") btn.textContent = full ? "All slots used" : "Connect";
    var list = document.getElementById("sessionList");
    if (!sessions.length) {
      list.innerHTML = "<p class='hint' style='margin:0'>Nobody else is connected yet — type a number below to give that phone its own private bot on this server.</p>";
      return;
    }
    list.innerHTML = sessions.map(function (s) {
      var num = escapeHtml("+" + (s.number || ""));
      // The card is read-only: ban and disconnect both live in chat
      // (.ban / .unban / .disconnect from the owner's WhatsApp).
      if (s.banned) {
        return "<div class='sess'><span class='num'>" + num + "</span><span class='st err'>🚫 banned — their bot is off and will not start (unban with .unban " + num.slice(1) + " in chat)</span></div>";
      }
      if (s.connected) {
        return "<div class='sess'><span class='num'>" + num + "</span><span class='st ok'>✅ linked · up " + fmt(s.uptimeSeconds) + (s.appVersion ? " · v" + escapeHtml(s.appVersion) : "") + "</span></div>";
      }
      if (s.pairingCode && !s.stale) {
        var age = parseInt(s.pairingCodeAgeSeconds, 10);
        var left = isNaN(age) ? 60 : Math.max(0, 60 - age);
        return "<div class='sess'><span class='num'>" + num + "</span><span class='st warn'>waiting for that phone · code dies in " + left + "s</span></div>" +
          "<div class='sesscode'>" + escapeHtml(s.pairingCode) + "</div>" +
          "<button class='sesscopy' data-copy='" + escapeHtml(s.pairingCode) + "'>Copy code for " + num + "</button>";
      }
      return "<div class='sess'><span class='num'>" + num + "</span><span class='st " + (s.stale ? "warn" : "") + "'>" + (s.stale ? "restarting…" : "starting up — the pairing code lands in a few seconds…") + "</span></div>";
    }).join("");
  }
  async function tick() {
    try {
      var r = await fetch("/status", { cache: "no-store" });
      state = await r.json();
      render();
    } catch (e) {
      var pill = document.getElementById("pill");
      pill.className = "pill err"; pill.textContent = "Unreachable";
    }
  }
  setInterval(tick, 3000);
  setInterval(updateExpiry, 1000);
  tick();
  document.getElementById("copyBtn").addEventListener("click", function () {
    var code = document.getElementById("code").textContent.trim();
    var btn = document.getElementById("copyBtn");
    var done = function () { btn.textContent = "Copied ✓"; setTimeout(function () { btn.textContent = "Copy"; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(code).then(done, done); } else { done(); }
  });
  document.getElementById("newBtn").addEventListener("click", async function () {
    var btn = document.getElementById("newBtn");
    btn.disabled = true; btn.textContent = "Getting…";
    try {
      var r = await fetch("/pairing/refresh", { method: "POST" });
      var j = await r.json();
      if (j && j.ok && j.code) { state.pairingCode = j.code; state.pairingCodeAgeSeconds = 0; document.getElementById("code").textContent = j.code; }
      else if (j && j.pending) { btn.textContent = "wait…"; }
      else if (j && j.error) { btn.textContent = j.error.slice(0, 18); setTimeout(function () { btn.textContent = "New code ↻"; }, 2500); return; }
    } catch (e) { /* the next poll will resync */ }
    btn.disabled = false; btn.textContent = "New code ↻";
  });
  document.getElementById("reqBtn").addEventListener("click", async function () {
    var btn = document.getElementById("reqBtn");
    var input = document.getElementById("pairInput");
    var digits = input.value.replace(/\D/g, "");
    if (!digits) { btn.textContent = "Type a number"; setTimeout(function () { btn.textContent = "Get code"; }, 2000); return; }
    btn.disabled = true; btn.textContent = "Asking…";
    try {
      var r = await fetch("/pairing/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ number: digits })
      });
      var j = await r.json();
      if (j && j.ok && j.code) {
        state.pairingCode = j.code;
        state.pairingNumber = j.number;
        state.pairingCodeAgeSeconds = 0;
        document.getElementById("code").textContent = j.code;
        document.getElementById("pairNumber").textContent = j.number;
        btn.textContent = "Done ✓";
      } else if (j && j.pending) {
        // The socket was recycling — the runtime re-issues the code on the
        // fresh socket by itself; the 3s poll will show it here shortly.
        btn.textContent = "wait…";
      } else {
        btn.textContent = (j && j.error ? j.error : "failed").slice(0, 20);
      }
    } catch (e) { btn.textContent = "failed — retry"; }
    setTimeout(function () { btn.disabled = false; btn.textContent = "Get code"; }, 4500);
  });
  document.getElementById("qrModeBtn").addEventListener("click", async function () {
    var btn = document.getElementById("qrModeBtn");
    btn.disabled = true;
    try {
      await fetch("/pairing/qr-mode", { method: "POST", headers: { "content-type": "application/json" }, body: '{"on":true}' });
    } catch (e) { /* the next poll will resync */ }
    btn.disabled = false;
    if (state) state.qrMode = true;
    render();
  });
  document.getElementById("codeModeBtn").addEventListener("click", async function () {
    var btn = document.getElementById("codeModeBtn");
    btn.disabled = true;
    try {
      await fetch("/pairing/qr-mode", { method: "POST", headers: { "content-type": "application/json" }, body: '{"on":false}' });
    } catch (e) { /* the next poll will resync */ }
    btn.disabled = false;
    if (state) state.qrMode = false;
    render();
  });
  document.getElementById("resetBtn").addEventListener("click", async function () {
    var btn = document.getElementById("resetBtn");
    if (!confirm("Wipe the half-finished session and start completely over? A fresh QR appears in about 15 seconds.")) return;
    btn.disabled = true; btn.textContent = "Resetting…";
    try { await fetch("/pairing/reset", { method: "POST" }); } catch (e) { /* the next poll will resync */ }
    if (state) { state.pairingCode = null; state.qr = null; }
    setTimeout(function () { btn.disabled = false; btn.textContent = "Start completely over ↻"; }, 12000);
  });
  document.getElementById("sessBtn").addEventListener("click", async function () {
    var btn = document.getElementById("sessBtn");
    var input = document.getElementById("sessInput");
    var digits = input.value.replace(/\D/g, "");
    if (!digits) { btn.textContent = "Type a number"; setTimeout(function () { btn.textContent = "Connect"; }, 2000); return; }
    btn.disabled = true; btn.dataset.resting = "1"; btn.textContent = "Starting…";
    try {
      var r = await fetch("/sessions/connect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ number: digits })
      });
      var j = await r.json();
      if (j && j.ok) { input.value = ""; btn.textContent = "Starting ✓ — code below soon"; }
      else { btn.textContent = (j && j.error ? j.error : "failed").slice(0, 26); }
    } catch (e) { btn.textContent = "failed — retry"; }
    setTimeout(function () {
      btn.disabled = false; btn.dataset.resting = ""; btn.textContent = "Connect";
    }, 4000);
  });
  document.getElementById("sessionList").addEventListener("click", async function (ev) {
    var t = ev.target;
    if (!t.dataset) return;
    if (t.dataset.copy) {
      var code = t.dataset.copy;
      var done = function () { t.textContent = "Copied ✓"; setTimeout(function () { t.textContent = "Copy code"; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(code).then(done, done); } else { done(); }
      return;
    }
  });
</script>
</body>
</html>
`;

import http from "node:http";
import fs from "node:fs";
import QRCode from "qrcode";

// The DamzD pairing dashboard on the FEI runtime — same website as the old
// deploy: "/" serves the page, "/status" feeds it live data, "/health" is a
// plain JSON liveness probe for uptime pingers. Pairing goes through the
// runtime's requestPairingCode; the latest QR is captured from the runtime's
// "qr" event for the scan-to-link fallback.
export function startDashboardServer({ runtime, config, commandCount, sessionDirectory, sessionManager, port }) {
  const bootedAt = new Date().toISOString();
  let pairingCode = null;
  let pairingNumber = null;
  let pairingCodeAt = null;
  let qrString = null;
  let qrDataUrl = null;
  let qrAt = null;
  let qrMode = false;
  let lastManualPairingAt = 0;
  const pairingLog = [];

  function logPairing(event) {
    pairingLog.push({ at: new Date().toISOString(), event: String(event).slice(0, 140) });
    if (pairingLog.length > 12) pairingLog.shift();
  }

  // WhatsApp issues a fresh QR every ~20s while unregistered — keep the
  // latest one for the dashboard's scan-to-link fallback.
  runtime.on("qr", qr => {
    qrString = String(qr);
    qrAt = Date.now();
    QRCode.toDataURL(qrString, { margin: 2, width: 320 })
      .then(url => { if (qrString === String(qr)) qrDataUrl = url; })
      .catch(() => { /* the next QR retries */ });
  });

  function normalizePairingNumber(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 11 && digits.startsWith("0")) {
      return "234" + digits.slice(1); // local Nigerian format → international
    }
    return digits;
  }

  async function issueCode(phoneNumber) {
    const result = await runtime.requestPairingCode(phoneNumber);
    pairingCode = String(result.code || "");
    pairingNumber = String(result.phoneNumber || phoneNumber);
    pairingCodeAt = Date.now();
    return pairingCode;
  }

  const api = {
    status() {
      const s = runtime.getStatus();
      const pairing = !s.connected && pairingCodeAt && Date.now() - pairingCodeAt <= 90000;
      return {
        name: config.name,
        ownerName: config.ownerName,
        appVersion: config.version,
        bootedAt,
        uptimeSeconds: Math.floor(process.uptime()),
        paused: false,
        pauseNote: "",
        connected: Boolean(s.connected),
        number: s.phoneNumber || "",
        // Connection truth for the pairing screen: a socket alive for minutes
        // with qrSeen=false means WhatsApp isn't issuing pairing requests
        // (daily new-device limit) — the site can finally say why.
        runtimeStatus: String(s.status || ""),
        runtimeLastError: String(s.lastError || ""),
        qrSeen: Boolean(s.qrSeen),
        socketAgeSeconds: s.socketAgeSeconds ?? null,
        reconnectAttempts: Number(s.reconnectAttempts || 0),
        sessionBackup: runtime.sessionBackupStatus || { enabled: false },
        pairingCode: pairing ? pairingCode : null,
        pairingNumber: pairing ? pairingNumber : null,
        pairingCodeAgeSeconds: pairingCodeAt ? Math.floor((Date.now() - pairingCodeAt) / 1000) : null,
        pairingLog: pairingLog.slice(),
        qrMode,
        qr: (!s.connected && qrMode && qrDataUrl && qrAt && Date.now() - qrAt <= 65000) ? qrDataUrl : null,
        qrAgeSeconds: qrAt ? Math.floor((Date.now() - qrAt) / 1000) : null,
        commands: commandCount,
        accessMode: String(config.defaultMode || "public").toUpperCase(),
        aiBrain: Boolean(process.env.GROQ_API_KEY),
        sessions: sessionManager && sessionManager.isSessionManagerActive()
          ? sessionManager.sessionStatuses()
          : null,
        sessionsMax: sessionManager && sessionManager.isSessionManagerActive()
          ? sessionManager.sessionSlots()
          : 0
      };
    },

    // Dashboard number box: generate a pairing code for ANY phone the owner
    // types. A pairing code is useless to a stranger without physical access
    // to that phone, so no auth is needed here.
    async requestPairingForNumber(number) {
      const raw = String(number || "").replace(/\D/g, "");
      if (runtime.getStatus().connected) return { ok: false, error: "already connected — no pairing needed" };
      const digits = normalizePairingNumber(raw);
      if (digits.length < 8 || digits.length > 15) {
        return { ok: false, error: "type the full number, e.g. 2347087299884 (or local 07087299884)" };
      }
      if (digits !== raw) logPairing("local number " + raw + " read as +" + digits);
      const now = Date.now();
      if (now - lastManualPairingAt < 5000) return { ok: false, error: "one moment — try again in a few seconds" };
      lastManualPairingAt = now;
      // Same number and the current code is still young? Hand it back instead
      // of requesting again — an extra request could interrupt a login.
      if (digits === pairingNumber && pairingCode && Date.now() - (pairingCodeAt || 0) < 45000) {
        return { ok: true, code: pairingCode, number: digits };
      }
      pairingNumber = digits;
      logPairing("dashboard asked for a code for +" + digits);
      try {
        const code = await issueCode(digits);
        return { ok: true, code, number: digits };
      } catch (error) {
        logPairing("code request refused: " + String(error?.message || error).slice(0, 90));
        return { ok: false, error: String(error?.message || "the request failed — try again in a few seconds").slice(0, 140) };
      }
    },

    // The dashboard's "New code" button: forces a fresh code on the live
    // pairing socket instead of waiting for the next cycle.
    async refreshPairingCode() {
      if (runtime.getStatus().connected) return { ok: false, error: "already connected — no pairing needed" };
      const phoneNumber = pairingNumber || String(config.ownerNumber || "").replace(/\D/g, "");
      if (!phoneNumber) return { ok: false, error: "no number yet — type one in the number box" };
      if (pairingCode && Date.now() - (pairingCodeAt || 0) < 45000) {
        return { ok: true, code: pairingCode };
      }
      try {
        const code = await issueCode(phoneNumber);
        logPairing("fresh code issued for +" + phoneNumber);
        return { ok: true, code };
      } catch (error) {
        logPairing("refresh refused: " + String(error?.message || error).slice(0, 90));
        return { ok: false, error: String(error?.message || "try again in a few seconds").slice(0, 140) };
      }
    },

    // Switch the page to the QR fallback. The FEI runtime never requests
    // codes in the background, so the QR stays valid on its own — the toggle
    // just controls what the page displays.
    setQrMode(on) {
      qrMode = !!on;
      logPairing(qrMode ? "QR scan mode on — the QR stays on screen" : "back to code mode — use New code ↻");
      return { ok: true, qrMode };
    },

    // Everything stuck, or the phone keeps cancelling the login? Wipe the
    // half-finished session and come back fresh. Safe any time.
    async fullReset() {
      try {
        logPairing("full reset — wiping the half-finished session");
        await runtime.stop();
        try { fs.rmSync(sessionDirectory, { recursive: true, force: true }); } catch { /* nothing to wipe */ }
        await runtime.start();
        logPairing("session wiped — a fresh pairing cycle starts now");
        return { ok: true };
      } catch (error) {
        return { ok: false, error: String(error?.message || "reset failed").slice(0, 140) };
      }
    }
  };

  const server = http.createServer(async (request, response) => {
    const url = (request.url || "/").split("?")[0];
    if (url === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, ...api.status() }));
      return;
    }
    if (url === "/status") {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(api.status()));
      return;
    }
    if (url === "/sessions/connect" && request.method === "POST") {
      // Multi-number pairing: each accepted number becomes its own private
      // DamzD runtime on this server, paired with its own code right here.
      let body = "";
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 2000) { request.destroy(); return; }
      }
      let number = "";
      try { number = String(JSON.parse(body).number || ""); } catch { number = ""; }
      const result = sessionManager
        ? await sessionManager.connectSession(number)
        : { ok: false, error: "the session manager is not running on this build" };
      response.writeHead(result.ok ? 200 : 400, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(result));
      return;
    }
    if (url === "/pairing/request" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 2000) { request.destroy(); return; }
      }
      let number = "";
      try { number = String(JSON.parse(body).number || ""); } catch { number = ""; }
      const result = await api.requestPairingForNumber(number);
      response.writeHead(result.ok ? 200 : 400, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(result));
      return;
    }
    if (url === "/pairing/refresh" && request.method === "POST") {
      const result = await api.refreshPairingCode();
      response.writeHead(result.ok ? 200 : 409, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(result));
      return;
    }
    if (url === "/pairing/qr-mode" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 500) { request.destroy(); return; }
      }
      let on = false;
      try { on = !!JSON.parse(body).on; } catch { on = false; }
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(api.setQrMode(on)));
      return;
    }
    if (url === "/pairing/reset" && request.method === "POST") {
      const result = await api.fullReset();
      response.writeHead(result.ok ? 200 : 409, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(result));
      return;
    }
    if (url === "/" || url === "/dashboard" || url === "/index.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      response.end(dashboardHtml);
      return;
    }
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("not found");
  });
  server.listen(port, () => {
    console.log("[dashboard] listening on port " + port + " — open it to pair and watch status");
  });
  return server;
}

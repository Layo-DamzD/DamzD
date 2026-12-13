import test from "node:test";
import assert from "node:assert/strict";

import {
  officialCredentials,
  officialSpotifySearch,
  orderSpotifyCandidates,
  resetSpotifyCachesForTest,
  scoreSpotifyCandidate,
  spotifySearch,
  titleGuard,
  titleTokens
} from "../src/damzd/spotify-bridge.js";

test("titleTokens drops stopwords, punctuation and bracketed noise", () => {
  const tokens = titleTokens("Last Last (Official Video) — by Burna Boy!");
  assert.deepEqual([...tokens].sort(), ["boy", "burna", "last"]);
});

test("the real track outscores the sped-up remix trap (live Burna case)", () => {
  const queryTokens = titleTokens("burna boy last last");
  const real = {
    name: "Last Last",
    artists: [{ name: "Burna Boy" }]
  };
  const trap = {
    name: "Last Last - Sped Up Version",
    artists: [{ name: "sped up nightcore" }]
  };
  assert.ok(scoreSpotifyCandidate(real, queryTokens) > scoreSpotifyCandidate(trap, queryTokens));
});

test("candidates are ordered best-first and non-track URLs are dropped", () => {
  const items = [
    { name: "Last Last - Sped Up Version", artists: [{ name: "sped up nightcore" }], external_urls: { spotify: "https://open.spotify.com/track/AAAAAAAAAAAAAAAAAAAAAA" } },
    { name: "Last Last", artists: [{ name: "Burna Boy" }], external_urls: { spotify: "https://open.spotify.com/track/BBBBBBBBBBBBBBBBBBBBBB" } },
    { name: "no url here", artists: [], external_urls: {} }
  ];
  const ordered = orderSpotifyCandidates(items, "burna boy last last");
  assert.equal(ordered.length, 2);
  assert.match(ordered[0].url, /BBBBBBBBBBBBBBBBBBBBBB/);
});

test("titleGuard accepts the real match", () => {
  const verdict = titleGuard("burna boy last last", "Last Last", "Burna Boy");
  assert.equal(verdict.ok, true);
});

test("titleGuard refuses the sped-up variant and the alien artist", () => {
  const variant = titleGuard("burna boy last last", "Last Last - Sped Up Version", "sped up nightcore");
  assert.equal(variant.ok, false);

  const alien = titleGuard("ariana grande bye", "Some Other Song", "Totally Different DJ");
  assert.equal(alien.ok, false);
});

test("titleGuard refuses titles sharing no word with the query", () => {
  const verdict = titleGuard("kordhell murder in my mind", "Completely Different Track", "Someone Else");
  assert.equal(verdict.ok, false);
});

// ---- official search rung (v2.6.7: the anonymous embed-token pool is
// IP-rate-limited on datacenter hosts; free dev creds get a real quota) ----

test("officialSpotifySearch: creds gate, token flow, search, and caching", async t => {
  resetSpotifyCachesForTest();
  const savedId = process.env.SPOTIFY_CLIENT_ID;
  const savedSecret = process.env.SPOTIFY_CLIENT_SECRET;
  t.after(() => {
    if (savedId === undefined) delete process.env.SPOTIFY_CLIENT_ID; else process.env.SPOTIFY_CLIENT_ID = savedId;
    if (savedSecret === undefined) delete process.env.SPOTIFY_CLIENT_SECRET; else process.env.SPOTIFY_CLIENT_SECRET = savedSecret;
  });
  process.env.SPOTIFY_CLIENT_ID = "cid-test";
  process.env.SPOTIFY_CLIENT_SECRET = "secret-test";
  assert.ok(officialCredentials(), "both env vars → creds present");

  let tokenCalls = 0;
  const calls = [];
  const fetchStub = async (url, options = {}) => {
    calls.push({ url: String(url), auth: options.headers?.authorization || "" });
    if (String(url).includes("/api/token")) {
      tokenCalls += 1;
      return { ok: true, status: 200, json: async () => ({ access_token: "tok-" + tokenCalls }) };
    }
    return { ok: true, status: 200, json: async () => ({ tracks: { items: [{ name: "GIVE PEACE A CHANCE" }] } }) };
  };

  const first = await officialSpotifySearch("give peace a chance", { fetchImpl: fetchStub });
  assert.equal(first[0].name, "GIVE PEACE A CHANCE");
  assert.ok(calls[0].auth.startsWith("Basic "), "token request uses the client-credentials Basic header");
  assert.equal(calls[1].auth, "Bearer tok-1", "search rides the minted token");

  await officialSpotifySearch("another song", { fetchImpl: fetchStub });
  assert.equal(tokenCalls, 1, "second search reuses the cached token (no re-mint)");
  assert.ok(calls[calls.length - 1].url.includes("type=track"), "hits the track search endpoint");

  // no creds → honest refusal, and the env knob actually gates it
  process.env.SPOTIFY_CLIENT_ID = "";
  await assert.rejects(
    () => officialSpotifySearch("x", { fetchImpl: fetchStub }),
    /no SPOTIFY_CLIENT_ID\/SECRET configured/
  );
});

test("spotifySearch: official tier first, anonymous catches it, both failures named", async t => {
  resetSpotifyCachesForTest();
  const savedId = process.env.SPOTIFY_CLIENT_ID;
  const savedSecret = process.env.SPOTIFY_CLIENT_SECRET;
  t.after(() => {
    if (savedId === undefined) delete process.env.SPOTIFY_CLIENT_ID; else process.env.SPOTIFY_CLIENT_ID = savedId;
    if (savedSecret === undefined) delete process.env.SPOTIFY_CLIENT_SECRET; else process.env.SPOTIFY_CLIENT_SECRET = savedSecret;
  });
  process.env.SPOTIFY_CLIENT_ID = "cid";
  process.env.SPOTIFY_CLIENT_SECRET = "secret";

  const realFetch = globalThis.fetch;
  // Case A: official token endpoint down → the anonymous embed-token rung
  // still delivers. Every endpoint the bridge touches is stubbed.
  let tokenCalls = 0;
  globalThis.fetch = async url => {
    const u = String(url);
    if (u.includes("/api/token")) {
      tokenCalls += 1;
      return { ok: false, status: 400, json: async () => ({}) };
    }
    if (u.includes("open.spotify.com/embed")) {
      return { ok: true, status: 200, text: async () =>
        `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
          props: { pageProps: { state: { settings: { session: { accessToken: "anon-tok" } } } } }
        })}</script>` };
    }
    return { ok: true, status: 200, json: async () => ({ tracks: { items: [{ name: "anon hit" }] } }) };
  };
  try {
    const items = await spotifySearch("give peace a chance");
    assert.equal(items[0].name, "anon hit", "anonymous rung catches the failed official one");
    assert.ok(tokenCalls >= 1, "official tier was actually attempted first");
  } finally {
    globalThis.fetch = realFetch;
  }

  // Case B: both tiers down → one honest error naming each attempt.
  globalThis.fetch = async url => {
    const u = String(url);
    if (u.includes("/api/token")) return { ok: false, status: 400, json: async () => ({}) };
    if (u.includes("open.spotify.com/embed")) return { ok: true, status: 200, text: async () => "<html no token here>" };
    return { ok: true, status: 200, json: async () => ({ error: { status: 429, message: "rate limited" } }) };
  };
  try {
    await assert.rejects(
      () => spotifySearch("give peace a chance"),
      error => {
        assert.match(error.message, /official: official spotify token failed \(HTTP 400\)/);
        assert.match(error.message, /anonymous:/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

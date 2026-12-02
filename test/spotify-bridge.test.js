import test from "node:test";
import assert from "node:assert/strict";

import {
  orderSpotifyCandidates,
  scoreSpotifyCandidate,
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

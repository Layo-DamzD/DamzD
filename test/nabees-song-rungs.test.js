// The Nabees song rungs (v2.7.1) — the owner's apis.nabeestech.com hub with
// NABEES_API_KEY: search/spotify rides its servers for track identification
// (no Premium wall, no anonymous 429), download/spotify converts the track
// to a direct MP3 ahead of the DavidCyril pool, and the hub's dedicated
// youtube-mp3 extractor backs up the all-in-one rung. Shapes are
// undocumented — every test pins the defensive parsing contract.
import test from "node:test";
import assert from "node:assert/strict";

import {
  nabeesSpotifySearch,
  nabeesSpotifyDl,
  orderSpotifyCandidates,
  titleGuard
} from "../src/damzd/spotify-bridge.js";
import { nabeesYtmp3 } from "../lib/youtube-play.js";

const SEARCH_URL = q => "/search/spotify?q=" + encodeURIComponent(q);
const DL_URL = u => "/download/spotify?url=" + encodeURIComponent(u);

function stubFetch(routes) {
  return async url => {
    for (const [needle, payload] of routes) {
      if (String(url).includes(needle)) {
        return { ok: true, status: 200, json: async () => payload };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test("nabeesSpotifySearch: wraps {data:{tracks:{items:[…]}}} (Spotify-API shape passthrough)", async () => {
  const items = await nabeesSpotifySearch("ariana grande bye", "k-test", {
    fetchImpl: stubFetch([
      [SEARCH_URL("ariana grande bye"), {
        status: true,
        data: { tracks: { items: [{
          id: "3rPtS4nfpy7PsARctAWpzd",
          name: "bye",
          artists: [{ name: "Ariana Grande" }],
          external_urls: { spotify: "https://open.spotify.com/track/3rPtS4nfpy7PsARctAWpzd" }
        }] } }
      }]
    ])
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "bye");
  assert.equal(items[0].artists[0].name, "Ariana Grande");
  assert.match(items[0].external_urls.spotify, /open\.spotify\.com\/track\//);
});

test("nabeesSpotifySearch: maps the flat {data:[{name, artist, url}]} shape", async () => {
  const items = await nabeesSpotifySearch("burna boy last last", "k-test", {
    fetchImpl: stubFetch([
      [SEARCH_URL("burna boy last last"), {
        status: true,
        data: [{ name: "Last Last", artist: "Burna Boy", url: "https://open.spotify.com/track/2bcjxU3oiAqLKCHaGmFJFA" }]
      }]
    ])
  });
  assert.equal(items[0].name, "Last Last");
  assert.equal(items[0].artists[0].name, "Burna Boy");
  assert.match(items[0].external_urls.spotify, /open\.spotify\.com\/track\//);
});

test("nabeesSpotifySearch: builds the track URL from a bare id when none is given", async () => {
  const items = await nabeesSpotifySearch("kordhell murder in my mind", "k-test", {
    fetchImpl: stubFetch([
      [SEARCH_URL("kordhell murder"), {
        status: true,
        data: { tracks: [{ id: "5rtU07OVcSfSD9cZgBE6FA", name: "MURDER IN MY MIND", artist: "Kordhell" }] }
      }]
    ])
  });
  assert.equal(items[0].external_urls.spotify, "https://open.spotify.com/track/5rtU07OVcSfSD9cZgBE6FA");
});

test("nabeesSpotifySearch: throws on a payload with no usable track list", async () => {
  await assert.rejects(
    nabeesSpotifySearch("x", "k-test", { fetchImpl: stubFetch([["/search/spotify", { status: true, data: {} }]]) }),
    /no track list/
  );
  await assert.rejects(
    nabeesSpotifySearch("x", "k-test", { fetchImpl: stubFetch([["/search/spotify", { status: false, message: "quota" }]]) }),
    /quota/
  );
});

test("nabeesSpotifyDl: parses {data:{url,title,channel}}; falls back to the search meta when fields are missing", async () => {
  const trackUrl = "https://open.spotify.com/track/3rPtS4nfpy7PsARctAWpzd";
  const hit = await nabeesSpotifyDl(trackUrl, "k-test", { title: "bye", artist: "Ariana Grande" }, {
    fetchImpl: stubFetch([
      [DL_URL(trackUrl), { status: true, data: { url: "https://cdn.example.com/bye.mp3" } }]
    ])
  });
  assert.equal(hit.title, "bye");
  assert.equal(hit.channel, "Ariana Grande");
  assert.equal(hit.download, "https://cdn.example.com/bye.mp3");

  const full = await nabeesSpotifyDl(trackUrl, "k-test", {}, {
    fetchImpl: stubFetch([
      [DL_URL(trackUrl), {
        status: true,
        data: { title: "bye", channel: "Ariana Grande", duration: 176, url: "https://cdn.example.com/bye.mp3" }
      }]
    ])
  });
  assert.equal(full.duration, 176);
});

test("nabeesSpotifyDl: prefers the audio medias entry and never serves a cover URL", async () => {
  const trackUrl = "https://open.spotify.com/track/2bcjxU3oiAqLKCHaGmFJFA";
  const hit = await nabeesSpotifyDl(trackUrl, "k-test", {}, {
    fetchImpl: stubFetch([
      [DL_URL(trackUrl), {
        status: true,
        data: {
          title: "Last Last", channel: "Burna Boy",
          image: "https://i.scdn.co/image/cover",
          medias: [
            { type: "video", url: "https://cdn.example.com/last-last.mp4" },
            { type: "audio", url: "https://cdn.example.com/last-last.mp3" }
          ]
        }
      }]
    ])
  });
  assert.equal(hit.download, "https://cdn.example.com/last-last.mp3");
});

test("orderSpotifyCandidates carries meta (title/artist/duration) for the conversion tiers", () => {
  const candidates = orderSpotifyCandidates([{
    name: "bye",
    artists: [{ name: "Ariana Grande" }],
    duration_ms: 176000,
    external_urls: { spotify: "https://open.spotify.com/track/3rPtS4nfpy7PsARctAWpzd" }
  }], "ariana grande bye");
  assert.equal(candidates[0].meta.title, "bye");
  assert.equal(candidates[0].meta.artist, "Ariana Grande");
  assert.equal(Math.round(candidates[0].meta.duration), 176);
  assert.ok(titleGuard("ariana grande bye", candidates[0].meta.title, candidates[0].meta.artist).ok);
});

test("nabeesYtmp3: parses the hub's dedicated mp3 payload; junk URL answers null", async () => {
  const hit = await nabeesYtmp3("https://www.youtube.com/watch?v=SVU-V4xJ2H0", "some song", "k-test", {
    fetchImpl: stubFetch([
      ["/download/youtube-mp3", { status: true, data: { title: "some song", url: "https://cdn.example.com/some-song.mp3" } }]
    ])
  });
  assert.equal(hit.source, "NABEES-YTMP3");
  assert.equal(hit.audioUrl, "https://cdn.example.com/some-song.mp3");
  assert.equal(hit.full, true);

  const dead = await nabeesYtmp3("https://www.youtube.com/watch?v=x", "t", "k-test", {
    fetchImpl: stubFetch([["/download/youtube-mp3", { status: true, data: { url: "not-a-url" } }]])
  });
  assert.equal(dead, null);
});

test("spotifyFullTrack end-to-end on the Nabees tiers: search → conversion → guard (global fetch stubbed)", async () => {
  const previousEnv = { ...process.env };
  const previousFetch = globalThis.fetch;
  process.env.NABEES_API_KEY = "k-test";
  delete process.env.SPOTIFY_CLIENT_ID;
  delete process.env.SPOTIFY_CLIENT_SECRET;
  globalThis.fetch = stubFetch([
    ["/search/spotify", {
      status: true,
      data: [{ name: "bye", artist: "Ariana Grande", url: "https://open.spotify.com/track/3rPtS4nfpy7PsARctAWpzd" }]
    }],
    ["/download/spotify", { status: true, data: { url: "https://cdn.example.com/bye.mp3" } }]
  ]);
  try {
    const { spotifyFullTrack } = await import("../src/damzd/spotify-bridge.js");
    const result = await spotifyFullTrack("ariana grande bye");
    assert.equal(result.via, "spotify");
    assert.equal(result.url, "https://cdn.example.com/bye.mp3");
    assert.match(result.title, /bye/);
  } finally {
    process.env = previousEnv;
    globalThis.fetch = previousFetch;
  }
});

// ---- live-probed shapes (2026-12-19, key=nabeestech) pinned as contracts ----

test("nabeesSpotifySearch: parses the live top-level `results` array shape (2026-12-19)", async () => {
  const items = await nabeesSpotifySearch("burna boy last last", "nabeestech", {
    fetchImpl: stubFetch([
      ["/search/spotify", {
        status: 200, creator: "nabees", success: true,
        query: "burna boy last last", count: 1,
        results: [{ id: "2bcjxU3oiAqLKCHaGmFJFA", name: "Last Last", artist: "Burna Boy" }]
      }]
    ])
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "Last Last");
  assert.equal(items[0].artists[0].name, "Burna Boy");
  assert.equal(items[0].external_urls.spotify, "https://open.spotify.com/track/2bcjxU3oiAqLKCHaGmFJFA");
});

test("nabeesSpotifyDl: the live metadata-only shape (downloadAvailable:false) is refused honestly", async () => {
  const trackUrl = "https://open.spotify.com/track/3rPtS4nfpy7PsARctAWpzd";
  await assert.rejects(
    nabeesSpotifyDl(trackUrl, "nabeestech", {}, {
      fetchImpl: stubFetch([
        ["/download/spotify", {
          status: 200, creator: "nabees", success: true,
          id: "3rPtS4nfpy7PsARctAWpzd", title: "Best Friend", spotifyUrl: trackUrl,
          thumbnail: "https://image-cdn-ak.spotifycdn.com/image/ab67616d",
          previewUrl: null, downloadAvailable: false,
          message: "Spotify does not expose a downloadable full-track file through this public endpoint."
        }]
      ])
    }),
    /no full-track file/
  );
});

test("nabeesSpotifyDl: a thumbnail-only payload never stands in for audio", async () => {
  const trackUrl = "https://open.spotify.com/track/2bcjxU3oiAqLKCHaGmFJFA";
  await assert.rejects(
    nabeesSpotifyDl(trackUrl, "nabeestech", {}, {
      fetchImpl: stubFetch([
        ["/download/spotify", {
          status: 200, success: true, title: "Last Last",
          thumbnail: "https://image-cdn-ak.spotifycdn.com/image/cover", previewUrl: null
        }]
      ])
    }),
    /no download link/
  );
});

test("nabeesYtmp3: real hub shape — HTML download pages are refused, audio passes with the searched title", async () => {
  const realPayload = {
    status: 200, creator: "nabees", success: true,
    videoId: "SVU-V4xJ2H0", title: "YouTube video", format: "mp3",
    downloadUrl: "https://www.youtubedownloader.com.in/download.php?token=x&name=YouTube_Audio.mp3",
    originalUrl: "https://www.youtube.com/watch?v=SVU-V4xJ2H0",
    message: "MP3 conversion completed."
  };
  const stubWithHead = routes => async (url, options = {}) => {
    for (const [needle, payload, contentType] of routes) {
      if (String(url).includes(needle)) {
        if (options.method === "HEAD") {
          return { ok: true, status: 200, headers: { get: () => contentType } };
        }
        return { ok: true, status: 200, json: async () => payload };
      }
    }
    return { ok: false, status: 404, json: async () => ({}), headers: { get: () => "" } };
  };

  // The hub answered "MP3 conversion completed" whose link serves HTML.
  const htmlPage = await nabeesYtmp3("https://www.youtube.com/watch?v=SVU-V4xJ2H0", "real song", "nabeestech", {
    fetchImpl: stubWithHead([["/download/youtube-mp3", realPayload, "text/html; charset=UTF-8"], ["youtubedownloader.com.in", null, "text/html; charset=UTF-8"]])
  });
  assert.equal(htmlPage, null);

  // Same shape over a genuinely audio content-type — the searched title wins
  // over the hub's generic "YouTube video".
  const audio = await nabeesYtmp3("https://www.youtube.com/watch?v=SVU-V4xJ2H0", "real song", "nabeestech", {
    fetchImpl: stubWithHead([["/download/youtube-mp3", realPayload, "audio/mpeg"], ["youtubedownloader.com.in", null, "audio/mpeg"]])
  });
  assert.equal(audio.source, "NABEES-YTMP3");
  assert.equal(audio.title, "real song");
  assert.equal(audio.audioUrl, realPayload.downloadUrl);
});

// ---- the hub's Audiomack proxy: live-probed 2026-12-19 (search + play both
// answer; play hands a signed CloudFront m4a) — same guard contract ----
import { nabeesAudiomackTrack } from "../lib/render-music.js";

const AM_SEARCH = {
  status: 200, creator: "nabees", success: true,
  data: { results: [{
    id: 24462196, type: "song", status: "complete", title: "Lonely At The Top",
    artist: "Asake", duration: "158", genre: "afrobeats", geo_restricted: false,
    premium_user_only: "no", live: false,
    uploader: { verified: "yes", url_slug: "asakemusic", name: "Asake" }
  }]}
};
const AM_PLAY = {
  status: 200, success: true, expires: "signed",
  data: { signedUrl: "https://music.audiomack.com/albums/asakemusic/lonely-at-the-top-ep/streaming/197342412582_01_004.m4a?Expires=1&Signature=s&Key-Pair-Id=k" }
};

test("nabeesAudiomackTrack: hub search → play → signed audio URL, guard intact", async () => {
  const previousFetch = globalThis.fetch;
  let playCalls = 0;
  globalThis.fetch = async url => {
    const target = String(url);
    if (target.includes("/audiomack/search")) {
      return { ok: true, status: 200, json: async () => AM_SEARCH };
    }
    if (target.includes("/audiomack/play")) {
      playCalls += 1;
      return { ok: true, status: 200, json: async () => AM_PLAY };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const hit = await nabeesAudiomackTrack("asake lonely at the top", "Asake", "Lonely At The Top", "afrobeats");
    assert.equal(hit.source, "Audiomack (Nabees hub)");
    assert.equal(hit.title, "Lonely At The Top");
    assert.equal(hit.artist, "Asake");
    assert.equal(hit.mimetype, "audio/mp4");
    assert.match(hit.audioUrl, /^https:\/\/music\.audiomack\.com/);
    assert.equal(hit.full, true);
    assert.equal(playCalls, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("nabeesAudiomackTrack: the uploader guard rejects re-uploads through the hub too", async () => {
  const previousFetch = globalThis.fetch;
  let playCalls = 0;
  const reupload = JSON.parse(JSON.stringify(AM_SEARCH));
  reupload.data.results[0].uploader = { verified: "no", url_slug: "djlandlord", name: "DJ Landlord" };
  globalThis.fetch = async url => {
    const target = String(url);
    if (target.includes("/audiomack/search")) return { ok: true, status: 200, json: async () => reupload };
    if (target.includes("/audiomack/play")) { playCalls += 1; return { ok: true, status: 200, json: async () => AM_PLAY }; }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const hit = await nabeesAudiomackTrack("asake lonely at the top", "Asake", "Lonely At The Top", "afrobeats");
    assert.equal(hit, null);
    assert.equal(playCalls, 0); // never even asked the hub to play it
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("nabeesAudiomackTrack: non-African artists never touch the hub tier", async () => {
  const previousFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return { ok: true, status: 200, json: async () => AM_SEARCH }; };
  try {
    const hit = await nabeesAudiomackTrack("miles davis so what", "Miles Davis", "So What", "jazz");
    assert.equal(hit, null);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

import path from "node:path";
import { EventEmitter } from "node:events";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  useMultiFileAuthState
} from "@whiskeysockets/baileys";
import pino from "pino";

import { resolveCommandInput } from "../handlers/command-loader.js";
import { getMessageSender, messageText, numberFromJid, reportCommandFailure } from "./message-utils.js";
import { isOwnerNumber } from "./owner-utils.js";
import { buildMenu } from "./menu.js";
import { getGroupGreetingSettings } from "./group-greetings.js";
import { handleGroupLinkMessage } from "./group-moderation.js";
import { getStatusAutomationSettings, processIncomingStatus } from "./status-automation.js";
import { createAntiDeleteRuntime, handleEditMessage } from "./anti-delete.js";
import { createSessionBackup } from "./session-backup.js";
import { stashViewOnce, stashRememberMedia, stashWithheldStub } from "../src/damzd/viewonce.js";
import { maybeHumanReply } from "../src/damzd/human.js";
import { bumpActivity } from "../src/damzd/activity.js";
import { handleDamzDTriggers } from "../src/damzd/triggers.js";
import { recordChatMessage } from "../src/damzd/chat-log.js";
import { getActivePrefix } from "../src/damzd/prefix-store.js";
import { getAutoPresence } from "../src/damzd/presence.js";
import { getAccessMode } from "../src/damzd/access-mode.js";
import { maybeBotWar } from "../src/damzd/botwar.js";
import { deliverAutoViewOnce } from "../src/damzd/autoextract.js";
import { reactResult } from "./reaction-feedback.js";

const MAX_PROCESSED_IDS = 2000;
const VERSION_LOOKUP_TIMEOUT_MS = 8000;
const QR_READY_TIMEOUT_MS = 25000;

function isPaired(creds) {
  return Boolean(creds && (creds.registered || creds.account));
}

function statusCodeFrom(error) {
  return Number(error?.output?.statusCode || error?.data?.statusCode || error?.statusCode || 0);
}

// A content-withheld arrival (WhatsApp's view-once / offline media fanout):
// Baileys upserts a CIPHERTEXT stub — messageStubType set, "Message absent
// from node" as the first stub parameter — and asks the primary phone to
// re-serve. The re-served copy arrives under the SAME message id, so the
// stub must never claim the dedup slot: if it does, the real message is
// dropped by rememberProcessed before the view-once stash ever sees it,
// and every recovery path dies with nothing cached.
export function isContentWithheldStub(msg) {
  return Boolean(msg?.messageStubType) &&
    String(msg?.messageStubParameters?.[0] || "") === "Message absent from node";
}

function createDeferred() {
  let resolve;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
}

export function createWhatsAppRuntime({
  config,
  theme,
  commands = [],
  lookup = new Map(),
  sessionDirectory: requestedSessionDirectory,
  sessionId = "primary",
  socketFactory = makeWASocket
} = {}) {
  if (!config) throw new TypeError("Bot configuration is required.");

  const events = new EventEmitter();
  const sessionDirectory = path.resolve(String(
    requestedSessionDirectory || config.sessionDirectory || "./auth_info_baileys"
  ));
  const logger = pino({ level: config.logLevel || process.env.LOG_LEVEL || "info" });
  const processedIds = new Set();
  const antiDelete = createAntiDeleteRuntime();
  // Session backup (MongoDB via MONGODB_URI — Atlas M0 is free forever; or
  // Postgres via DATABASE_URL): deploys reconnect instead of forcing a fresh
  // pairing on Render's ephemeral disk. No URI → no-op.
  const sessionBackup = createSessionBackup({
    sessionDirectory,
    mongoUri: String(process.env.MONGODB_URI || process.env.MONGO_URL || ""),
    connectionString: String(process.env.DATABASE_URL || ""),
    logger
  });

  let authState = null;
  let saveCreds = null;
  let socket = null;
  let status = "idle";
  let connected = false;
  let stopped = false;
  let startPromise = null;
  // Safety net under the creds.update→scheduleSave debounce: even a quiet
  // session (no creds changes) re-lands in Atlas every 5 minutes, so a crash
  // or force-kill can never lose more than that.
  let autosaveTimer = null;
  const AUTOSAVE_INTERVAL_MS = 300_000;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let lastError = "";
  let qrSeen = false;
  let qrReady = createDeferred();
  let lastQrAt = 0;
  let socketCreatedAt = 0;
  let messageQueue = Promise.resolve();

  function getStatus() {
    const self = socket?.user?.id || socket?.user?.lid || authState?.creds?.me?.id || "";
    return {
      id: String(sessionId),
      status,
      paired: isPaired(authState?.creds),
      connected,
      phoneNumber: numberFromJid(self),
      reconnectAttempts,
      lastError,
      // Pairing diagnostics: lets the dashboard say WHY no code is coming —
      // a socket that has been alive for minutes with qrSeen=false means
      // WhatsApp is not issuing pairing requests (daily new-device limit).
      qrSeen,
      qrAgeSeconds: lastQrAt ? Math.round((Date.now() - lastQrAt) / 1000) : null,
      socketAgeSeconds: socketCreatedAt ? Math.round((Date.now() - socketCreatedAt) / 1000) : null
    };
  }

  function rememberProcessed(id) {
    if (!id) return false;
    if (processedIds.has(id)) return true;
    processedIds.add(id);
    if (processedIds.size > MAX_PROCESSED_IDS) {
      const oldest = processedIds.values().next().value;
      processedIds.delete(oldest);
    }
    return false;
  }

  function scheduleReconnect(error) {
    if (stopped || reconnectTimer) return;
    lastError = String(error?.message || error || "Connection closed");
    connected = false;
    status = "reconnecting";
    const delayMs = Math.min(30000, 1000 * (2 ** Math.min(reconnectAttempts, 5)));
    reconnectAttempts += 1;
    events.emit("reconnecting", { delayMs, attempts: reconnectAttempts, error: lastError });
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connect().catch(connectError => {
        lastError = String(connectError?.message || connectError);
        events.emit("runtimeError", connectError);
        scheduleReconnect(connectError);
      });
    }, delayMs);
  }

  async function dispatchMessage(msg, activeSocket) {
    if (!msg?.message || !msg?.key?.remoteJid) return;
    const jid = String(msg.key.remoteJid);
    if (jid === "status@broadcast") {
      try {
        const settings = await getStatusAutomationSettings();
        await processIncomingStatus({ sock: activeSocket, msg, settings });
      } catch (error) {
        logger.warn({ err: error }, "Incoming status automation failed");
      }
      return;
    }
    if (jid === "newsletter") return;
    const messageId = String(msg.key.id || "");
    if (messageId && isContentWithheldStub(msg)) {
      logger.info({ msgId: messageId, chat: jid },
        "view-once arrival withheld by WhatsApp — re-serve requested, waiting for the real copy");
      // The marker lets a .ggs fired during the re-serve window say "the
      // bytes are expected, hold on" instead of "nothing was ever seen".
      try { stashWithheldStub(msg); } catch { /* passive tracking */ }
      return; // nothing processable yet; the re-served copy carries the content
    }
    if (messageId && rememberProcessed(jid + ":" + messageId)) return;

    await antiDelete.cacheIncomingMessage(activeSocket, msg);
    // Edit alerts (antiedit) watch protocol edits before anything else.
    try {
      await handleEditMessage(activeSocket, msg);
    } catch (error) {
      logger.warn({ err: error, chat: jid }, "Edit alert handling failed");
    }

    // DamzD: the view-once stash sees every arrival before any gating (the
    // capture-on-arrival bytes make 🔓 reactions and Ggs work hours later),
    // and the group activity rows are how .onlineusers/.top/.ghost stay honest.
    try {
      if (stashViewOnce(msg)) {
        logger.info({ msgId: messageId, chat: jid },
          "view-once arrived in full — stashed and capture started");
        // Auto-extract (owner request): a view-once that arrives in full is
        // forwarded to the owner's own chat the moment its bytes are in —
        // no reaction, no message in the original chat, sender LID resolved
        // to a real number in the caption. Fire-and-forget: the 28s capture
        // wait must never stall the message queue.
        void deliverAutoViewOnce({ sock: activeSocket, msg, config });
      }
      stashRememberMedia(msg);
      if (jid.endsWith("@g.us") && msg.key.participant) {
        const participant = String(msg.key.participant);
        const digits = participant.split("@")[0].split(":")[0].replace(/\D/g, "");
        if (participant.endsWith("@lid")) bumpActivity(jid, "", digits);
        else bumpActivity(jid, digits, "");
      }
    } catch { /* passive tracking must never break the runtime */ }

    const text = messageText(msg.message);
    const prefix = await getActivePrefix(config);
    // Presence automation (autotype/autorec) fires when a real chat message
    // arrives, and the chat log feeds .tldr/.lore/.roast.
    try {
      const auto = getAutoPresence(jid);
      if (auto.typing) void activeSocket.sendPresenceUpdate("composing", jid).catch(() => {});
      if (auto.recording) void activeSocket.sendPresenceUpdate("recording", jid).catch(() => {});
      if (text && jid.endsWith("@g.us")) {
        const senderDigits = String(msg.key.participant || "").split("@")[0].split(":")[0].replace(/\D/g, "");
        recordChatMessage(jid, senderDigits, text.startsWith(prefix) ? text.slice(prefix.length) : text);
      }
    } catch { /* passive features must never break the runtime */ }
    // Bot-superiority (botwar): 👑-claim media commands / taunt rival bots
    // when the group's war mode is on. Must never break the message flow.
    try {
      await maybeBotWar({ sock: activeSocket, msg, jid, text, prefix, config });
    } catch { /* war mode is cosmetic by design */ }
    const moderateLinks = async () => {
      try {
        await handleGroupLinkMessage({ sock: activeSocket, msg, text, config });
      } catch (error) {
        logger.warn({ err: error, group: jid }, "Group link moderation failed");
      }
    };

    const runParsed = async parsed => {
      const senderJid = getMessageSender(msg, activeSocket);
      const context = {
        sock: activeSocket,
        msg,
        jid,
        senderJid,
        text: text.slice(prefix.length).trim(),
        commandName: parsed.commandName,
        args: parsed.args,
        config,
        theme,
        sessionId,
        commands,
        connectionOpen: connected,
        mode: await getAccessMode(),
        command: parsed.commandName,
        owner: isOwnerNumber(config, senderJid),
        buildMenu: () => buildMenu({ commands, config, theme }),
        send: (content, options = {}) => activeSocket.sendMessage(jid, content, options === false ? {} : options),
        reply: async (content, options = {}) => {
          const payload = typeof content === "string" ? { text: content } : content;
          if (!payload || typeof payload !== "object") {
            throw new TypeError("A reply must be text or a WhatsApp message payload.");
          }
          const replyOptions = options === false ? { quoted: false } : options;
          const { quoted, ...sendOptions } = replyOptions;
          return activeSocket.sendMessage(jid, payload, {
            ...sendOptions,
            ...(quoted === false ? {} : { quoted: quoted || msg })
          });
        }
      };

      // Access mode: private locks commands to the configured owner numbers.
      if (context.mode === "private" && !context.owner) {
        await context.reply(
          "🔒 DamzD is in *private mode* — only the owner can run commands right now.\n" +
          "The owner flips it back with " + config.prefix + "accessmode public."
        ).catch(() => {});
        return;
      }

      try {
        await parsed.definition.run(context);
        // Batman-style ✅ reaction on the command message (owner request —
        // the face stickers are retired, calibrated against Batman-md's
        // song.js/spam.js). .ggs is excluded there (feedbackAllowed), its
        // save stays 👍 only.
        void reactResult({ sock: activeSocket, jid, msg, config, commandName: parsed.commandName }, true);
      } catch (error) {
        logger.error({ err: error, command: parsed.commandName, chat: jid }, "Command execution failed");
        events.emit("runtimeError", error);
        // Batman's way: ❌ on the command, in the same chat.
        void reactResult({ sock: activeSocket, jid, msg, config, commandName: parsed.commandName }, false);
        // v2.6.8 (owner request): the REASON leaves the chat — the ❌ reaction
        // is all members see, the owner's DM carries command + chat + reason.
        // Full traces stay in the log line above for deep debugging.
        await reportCommandFailure({
          sock: activeSocket,
          config,
          jid,
          commandName: parsed.commandName,
          error
        }).catch(() => {});
      }
    };

    if (!text || !prefix || !text.startsWith(prefix)) {
      // DamzD dotless triggers: 🔓 reactions recover a remembered view-once
      // silently to the owner's own chat, and bare "onlineusers"/"ghost"
      // answer without the prefix.
      const handled = await handleDamzDTriggers({
        sock: activeSocket,
        msg,
        jid,
        text,
        prefix,
        lookup,
        config,
        runParsed
      });
      await moderateLinks();
      // Dotless commands (owner request — "let every command work without
      // the dot"): bare "song ariana bye" runs the real command. Groups by
      // default; DMs opt-in via DAMZD_DOTLESS_DM=1 so plain human-mode
      // conversations stay natural unless the owner flips the switch.
      if (!handled && text) {
        const dotless = resolveCommandInput(text, lookup);
        if (dotless && (jid.endsWith("@g.us") || String(process.env.DAMZD_DOTLESS_DM || "") === "1")) {
          await runParsed(dotless);
          return;
        }
      }
      // DamzD human mode: plain DM chatter gets a natural, human-style
      // reply (no branding, a typing pause) — only when nothing else
      // handled the message. Fire-and-forget: a slow AI answer must never
      // stall the incoming message queue.
      if (!handled && text) {
        void maybeHumanReply({ sock: activeSocket, jid, text, msg })
          .catch(() => { /* human mode must never break the runtime */ });
      }
      return;
    }

    const parsed = resolveCommandInput(text.slice(prefix.length).trim(), lookup);
    if (!parsed) {
      await moderateLinks();
      return;
    }
    await runParsed(parsed);
  }

  function queueMessages(upsert, activeSocket) {
    if (!upsert || upsert.type !== "notify" || !Array.isArray(upsert.messages)) return;
    messageQueue = messageQueue.then(async () => {
      for (const msg of upsert.messages) {
        if (stopped || socket !== activeSocket) break;
        await dispatchMessage(msg, activeSocket);
      }
    }).catch(error => {
      logger.error({ err: error }, "Incoming message queue failed");
      events.emit("runtimeError", error);
    });
  }

  async function connect() {
    if (stopped) return null;
    if (!authState || !saveCreds) throw new Error("Baileys authentication state has not been initialized.");

    status = "connecting";
    // Each fresh connection gets its own pairing-ready state, so a code
    // request always waits for THIS socket's QR, never a stale one.
    qrSeen = false;
    lastQrAt = 0;
    qrReady = createDeferred();
    let version;
    try {
      const versionInfo = await fetchLatestWaWebVersion({
        signal: AbortSignal.timeout(VERSION_LOOKUP_TIMEOUT_MS)
      });
      if (Array.isArray(versionInfo?.version)) version = versionInfo.version;
      if (versionInfo?.isLatest === false) {
        logger.warn({ error: versionInfo.error?.message }, "Using the Baileys bundled WhatsApp Web version");
      }
    } catch (error) {
      logger.warn({ err: error }, "WhatsApp Web version lookup failed; using the Baileys default version");
    }

    if (stopped) return null;

    socketCreatedAt = Date.now();
    const nextSocket = socketFactory({
      ...(version ? { version } : {}),
      auth: authState,
      logger,
      browser: Browsers.windows(String(config.browser || "Chrome")),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      connectTimeoutMs: 30000,
      keepAliveIntervalMs: 25000,
      defaultQueryTimeoutMs: 60000
    });

    socket = nextSocket;
    nextSocket.ev.on("creds.update", () => {
      saveCreds();
      // Persist the paired session to Postgres (debounced) so the next
      // deploy restores it instead of demanding a fresh pairing code.
      sessionBackup.scheduleSave();
    });
    nextSocket.ev.on("messages.upsert", update => queueMessages(update, nextSocket));
    nextSocket.ev.on("messages.update", updates => {
      void (async () => {
        if (!Array.isArray(updates)) return;
        for (const update of updates) {
          await antiDelete.handleDeleteUpdate(nextSocket, update);
        }
      })().catch(error => {
        logger.warn({ err: error }, "Anti-delete update handling failed");
      });
    });
    nextSocket.ev.on("group-participants.update", update => {
      void (async () => {
        if (!update?.id || !Array.isArray(update.participants)) return;
        if (update.action !== "add" && update.action !== "remove") return;
        const settings = await getGroupGreetingSettings(update.id);
        const type = update.action === "add" ? "welcome" : "goodbye";
        const greeting = settings[type];
        if (!greeting?.enabled || !greeting.message) return;

        let groupName = "this group";
        try {
          const metadata = await nextSocket.groupMetadata(update.id);
          groupName = String(metadata?.subject || groupName);
        } catch {}

        for (const participant of update.participants) {
          const candidateIds = [
            participant?.pn,
            participant?.phoneNumber,
            participant?.id,
            participant?.jid,
            participant?.lid,
            participant
          ].map(value => String(value || "").trim()).filter(value => value.includes("@"));
          const participantId = candidateIds.find(value => value.endsWith("@s.whatsapp.net")) ||
            candidateIds[0] || "";
          if (!participantId) continue;

          const numberSource = String(
            participant?.phoneNumber || participant?.pn || participantId
          );
          const number = numberSource.split("@")[0].split(":")[0].replace(/\D/g, "");
          const user = number ? "@" + number : "a group member";
          const text = String(greeting.message)
            .replace(/\{user\}/g, user)
            .replace(/\{number\}/g, number || "unknown")
            .replace(/\{group\}/g, groupName.slice(0, 100))
            .slice(0, 900);

          try {
            await nextSocket.sendMessage(update.id, {
              text,
              mentions: number ? [participantId] : []
            });
          } catch (error) {
            logger.warn({ err: error, group: update.id }, "Could not send group greeting");
          }
        }
      })().catch(error => {
        logger.warn({ err: error }, "Group greeting event failed");
      });
    });

    nextSocket.ev.on("connection.update", update => {
      if (socket !== nextSocket || stopped) return;

      if (update.qr) {
        qrSeen = true;
        lastQrAt = Date.now();
        qrReady.resolve(update.qr);
        events.emit("qr", update.qr);
      }

      if (update.connection === "connecting") status = "connecting";

      if (update.connection === "open") {
        connected = true;
        status = "connected";
        reconnectAttempts = 0;
        lastError = "";
        // The session is valid THIS second — tar it into Atlas right away
        // (don't wait for the creds.update debounce or the 5-minute net).
        // Covers the moment that matters most: just-paired.
        void sessionBackup.flush().catch(() => {});
        events.emit("connected", getStatus());
      }

      if (update.connection === "close") {
        connected = false;
        const error = update.lastDisconnect?.error;
        const code = statusCodeFrom(error);
        lastError = String(error?.message || "WhatsApp connection closed");

        if (code === DisconnectReason.loggedOut) {
          status = "logged_out";
          // The identity is dead server-side — restoring its backup would
          // logout-loop. Burn the stored tarball AND the local dir; the next
          // boot pairs fresh and the fresh session overwrites the slot.
          void (async () => {
            try {
              await sessionBackup.clear();
              logger.warn({ slot: "session" }, "WhatsApp logged out — dead session backup burned, pair again on the dashboard");
            } catch (error) {
              logger.warn({ err: error }, "Could not burn the logged-out session backup");
            }
            events.emit("loggedOut", { status: getStatus(), error });
          })();
          return;
        }

        status = "reconnecting";
        scheduleReconnect(error || "WhatsApp connection closed");
      }
    });

    events.emit("socketCreated", { sessionId, socket: nextSocket });
    return nextSocket;
  }

  async function start() {
    if (startPromise) return startPromise;
    stopped = false;
    startPromise = (async () => {
      status = "starting";
      // Restore the backed-up session BEFORE Baileys touches the directory —
      // useMultiFileAuthState writes an empty creds.json that would otherwise
      // mask the backup (this is what makes deploys reconnect, not re-pair).
      if (sessionBackup.enabled) {
        await sessionBackup.restoreIfMissing();
      }
      const auth = await useMultiFileAuthState(sessionDirectory);
      authState = auth.state;
      saveCreds = auth.saveCreds;
      await connect();
      if (sessionBackup.enabled) {
        clearInterval(autosaveTimer);
        autosaveTimer = setInterval(() => {
          // flush() self-guards (no-session / not-paired) — cheap no-op when
          // there is nothing worth saving.
          void sessionBackup.flush().catch(() => {});
        }, AUTOSAVE_INTERVAL_MS);
        autosaveTimer.unref?.();
      }
      return getStatus();
    })().catch(error => {
      startPromise = null;
      status = "error";
      lastError = String(error?.message || error);
      throw error;
    });
    return startPromise;
  }

  async function requestPairingCode(phoneNumber) {
    const phone = String(phoneNumber || "").replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(phone)) {
      throw new Error("Enter a valid WhatsApp number with country code (8–15 digits).");
    }
    if (!socket) {
      // The socket vanishes on stop() (e.g. the dashboard's full reset).
      // start() is idempotent: it reconnects here, or no-ops while a start
      // is already in flight.
      await start();
    }
    if (!socket) throw new Error("The WhatsApp socket is not ready yet — try again in a few seconds.");
    if (isPaired(authState?.creds)) throw new Error("This session is already paired.");

    if (!qrSeen) {
      const waitedSince = Date.now();
      let timeout;
      try {
        await Promise.race([
          qrReady.promise,
          new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error(
              // Say what is actually happening, not just "try again": no QR
              // after the whole window almost always means WhatsApp is
              // throttling NEW-DEVICE pairing for this number (it allows only
              // a few linkings per day), or the socket never reached it.
              qrSeen
                ? "WhatsApp sent a pairing request but it expired — press New code."
                : "WhatsApp did not issue a pairing request in " +
                  Math.round((Date.now() - waitedSince) / 1000) +
                  "s. Usually the daily new-device pairing limit for this number " +
                  "(a few linkings per day) — wait a few hours and try again, " +
                  "or switch to QR mode."
            )), QR_READY_TIMEOUT_MS);
          })
        ]);
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }

    if (!socket || stopped) throw new Error("The WhatsApp connection stopped before pairing.");
    const code = await socket.requestPairingCode(phone);
    return { code: String(code), phoneNumber: phone };
  }

  async function stop() {
    stopped = true;
    connected = false;
    status = "stopped";
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
    if (autosaveTimer) clearInterval(autosaveTimer);
    autosaveTimer = null;
    // Drop the cached start promise — otherwise the next start() would
    // return the old resolved promise and never reconnect the socket.
    startPromise = null;

    antiDelete.clear();
    const activeSocket = socket;
    socket = null;
    if (activeSocket) {
      try {
        activeSocket.end(new Error("DamzD runtime stopped"));
      } catch (error) {
        logger.debug({ err: error }, "Socket shutdown completed with a warning");
      }
    }
    await messageQueue.catch(() => {});
    // Final backup write so a redeploy right after pairing keeps the session.
    await sessionBackup.flush().catch(() => {});
    events.emit("stopped", getStatus());
  }

  return {
    start,
    stop,
    getStatus,
    requestPairingCode,
    on: (event, listener) => {
      events.on(event, listener);
      return () => events.off(event, listener);
    },
    get socket() {
      return socket;
    },
    get sessionDirectory() {
      return sessionDirectory;
    },
    get sessionBackupStatus() {
      return sessionBackup.status();
    }
  };
}

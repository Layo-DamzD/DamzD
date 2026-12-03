// Sessions admin — the owner's WhatsApp controls which numbers get a private
// DamzD bot on this server (.sessions / .ban / .unban), matching the
// dashboard's "other WhatsApps on this bot" card. Only the MAIN bot's owner
// may run these: a session runtime's ownerNumber is the friend's own phone,
// and the friend must never manage other sessions or the main bot.
import {
  isMainOwner,
  sessionSlots,
  sessionStatuses,
  banSession,
  unbanSession
} from "../../src/session-manager.js";

async function mainOwnerOnly(ctx, feature) {
  if (!isMainOwner(ctx)) {
    await ctx.reply("⛔ Sessions are managed from the main bot's owner only.");
    return false;
  }
  if (!ctx.owner) {
    await ctx.reply("⛔ Only the configured bot owner can manage " + feature + ".");
    return false;
  }
  return true;
}

function targetNumber(ctx) {
  return String(ctx.args || "").trim().replace(/\D/g, "");
}

export default [
  {
    name: "sessions",
    category: "Owner",
    description: "show every WhatsApp paired on this server and its state",
    run: async ctx => {
      if (!await mainOwnerOnly(ctx, "sessions")) return;
      const rows = sessionStatuses();
      if (!rows.length) {
        await ctx.reply("No extra WhatsApps are paired. Connect one from the dashboard — each gets its own private bot on this server.");
        return;
      }
      const lines = rows.map(row => {
        const state = row.banned
          ? "🚫 banned"
          : (row.connected ? "✅ linked" : "⏳ pairing");
        return state + " +" + row.number;
      });
      await ctx.reply(
        "📱 *PAIRED WHATSAPPS*\n" + lines.join("\n") +
        "\n\nSlots: " + rows.filter(row => !row.banned).length + "/" + sessionSlots() +
        "\nBan: .ban <number> · Unban: .unban <number>"
      );
    }
  },
  {
    name: "ban",
    category: "Owner",
    description: "ban a paired number — their bot stops and cannot pair again",
    run: async ctx => {
      if (!await mainOwnerOnly(ctx, "session bans")) return;
      const number = targetNumber(ctx);
      if (!number) {
        await ctx.reply("Reply with the number: .ban 2348012345678");
        return;
      }
      const result = await banSession(number);
      await ctx.reply(result.ok
        ? "🚫 Banned +" + result.number + " — their bot is stopped and the slot is freed. Undo: .unban " + result.number
        : "⚠️ " + result.error);
    }
  },
  {
    name: "unban",
    category: "Owner",
    description: "unban a number so it can pair again from the dashboard",
    run: async ctx => {
      if (!await mainOwnerOnly(ctx, "session unbans")) return;
      const number = targetNumber(ctx);
      if (!number) {
        await ctx.reply("Reply with the number: .unban 2348012345678");
        return;
      }
      const result = await unbanSession(number);
      await ctx.reply(result.ok
        ? "✅ Unbanned +" + result.number + " — they can pair again from the dashboard."
        : "⚠️ " + result.error);
    }
  }
];

import { getAccessMode, setAccessMode } from "../src/damzd/access-mode.js";

function duration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor(total % 86400 / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const rest = total % 60;
  return (days ? days + "d " : "") + hours + "h " + minutes + "m " + rest + "s";
}

export default [
  {
    name: "runtime",
    category: "Owner",
    description: "Show a read-only DamzD process uptime summary.",
    run: async ctx => {
      await ctx.reply(
        "⏱️ *DamzD RUNTIME*\n" +
        "Uptime: " + duration(process.uptime()) + "\n" +
        "WhatsApp connection: " + (ctx.connectionOpen ? "Connected" : "Not connected")
      );
    }
  },
  {
    name: "mode",
    aliases: ["accessmode"],
    category: "Owner",
    description: "Show or change my access mode — public: everyone can use me · private: only you.",
    run: async ctx => {
      if (!ctx.owner) {
        return ctx.reply("🔒 Only the bot owner can view or change the access mode.");
      }
      const arg = String(ctx.args || "").trim().toLowerCase();
      if (!arg) {
        const current = await getAccessMode();
        return ctx.reply(
          "🔓 Access mode is *" + current + "*.\n" +
          "Flip it: *" + ctx.config.prefix + "mode public* / *" + ctx.config.prefix + "mode private* — " +
          "or use *" + ctx.config.prefix + "public* / *" + ctx.config.prefix + "private* directly."
        );
      }
      if (!["public", "private"].includes(arg)) {
        return ctx.reply("Usage: *" + ctx.config.prefix + "mode public* or *" + ctx.config.prefix + "mode private*.");
      }
      const next = await setAccessMode(arg);
      return ctx.reply(next === "private"
        ? "🔒 *Private mode ON* — only you can run commands now."
        : "🔓 *Public mode ON* — everyone can use me.");
    }
  },
  {
    name: "public",
    category: "Owner",
    description: "Switch to public mode — everyone can use the bot.",
    run: async ctx => {
      if (!ctx.owner) {
        return ctx.reply("🔒 Only the bot owner can change the access mode.");
      }
      await setAccessMode("public");
      return ctx.reply("🔓 *Public mode ON* — everyone can run commands. Lock it back with *" + ctx.config.prefix + "private*.");
    }
  },
  {
    name: "private",
    category: "Owner",
    description: "Switch to private mode — only you can use the bot.",
    run: async ctx => {
      if (!ctx.owner) {
        return ctx.reply("🔒 Only the bot owner can change the access mode.");
      }
      await setAccessMode("private");
      return ctx.reply("🔒 *Private mode ON* — only you can run commands now. Open it back with *" + ctx.config.prefix + "public*.");
    }
  }
];

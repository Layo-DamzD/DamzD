/**
 * Human mode — when no AI bridge is configured, plain DMs still get a
 * short, natural one-liner instead of silence (or a robotic error).
 */
const REPLIES = [
  'yo 👋',
  "hey! what's up?",
  "I hear you 😄 send .menu and let's go",
  'hmm interesting — tell me more',
  'lol okay okay 😌',
  "so how's your day going?",
  "ngl that's a vibe",
  "send .menu and you'll see everything I can do 👀",
  "I'm here for it 😂",
  'say less 🤝',
];

function humanReply(pool = REPLIES) {
  return pool[Math.floor(Math.random() * pool.length)];
}

module.exports = { humanReply, REPLIES };

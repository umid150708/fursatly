/**
 * Is this Telegram update from the channel Fursatly itself posts to?
 *
 * The bot is an admin of the public channel (it has to edit the inline buttons
 * under each post), so Telegram delivers a `channel_post` update for every post
 * the broadcast and digest crons make. The webhook must not read those back in
 * as new opportunities.
 *
 * Only the chat the update arrived in is compared. A forward of a Fursatly post
 * that a person sends to the bot names the channel as its origin, but it comes
 * from their private chat, and it is ingested as before.
 */

type Env = Record<string, string | undefined>;

/**
 * The channel the crons post to: `TELEGRAM_CHANNEL` (`@name` or a numeric
 * `-100…` id), else `@fursatly`. The same fallback as /api/cron/broadcast and
 * /api/cron/digest, which keep their own copy of this expression.
 */
export const ownChannel = (env: Env = process.env): string => env.TELEGRAM_CHANNEL?.trim() || '@fursatly';

/**
 * True when `chat` (a message's `chat` object) is `channel`: a `-100…` id is
 * compared with `chat.id`, an `@name` with `chat.username`, ignoring case.
 * Never throws; anything that isn't a chat object is simply not the channel.
 */
export function isOwnChannel(chat: unknown, channel: string): boolean {
  if (typeof chat !== 'object' || chat === null) return false;
  const { id, type, username } = chat as { id?: unknown; type?: unknown; username?: unknown };

  // A person's DM is never the channel. The deep link `/start <token>` arrives
  // this way, and a user's username could one day collide with a freed handle.
  if (type === 'private') return false;

  const want = channel.trim();
  if (/^-?\d+$/.test(want)) return String(id) === want;

  const handle = want.replace(/^@/, '').toLowerCase();
  return handle !== '' && typeof username === 'string' && username.toLowerCase() === handle;
}

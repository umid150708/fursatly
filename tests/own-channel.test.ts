/**
 * The guard that keeps the webhook from re-ingesting Fursatly's own channel
 * posts. Pure: the chat and the configured channel go in, a boolean comes out.
 * The route wiring is covered in telegram-webhook.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { isOwnChannel, ownChannel } from '../src/lib/own-channel';

// `chat` as Telegram sends it on a channel_post.
const CHANNEL = { id: -1001234567890, type: 'channel', title: 'Fursatly', username: 'fursatly' };
const OTHER = { id: -1009876543210, type: 'channel', title: 'Scholarships UZ', username: 'scholarships_uz' };

describe('ownChannel', () => {
  it('is TELEGRAM_CHANNEL, the channel both crons post to', () => {
    expect(ownChannel({ TELEGRAM_CHANNEL: '@my_channel' })).toBe('@my_channel');
    expect(ownChannel({ TELEGRAM_CHANNEL: '-1001234567890' })).toBe('-1001234567890');
  });

  it('falls back to @fursatly when it is missing or blank, as the crons do', () => {
    expect(ownChannel({})).toBe('@fursatly');
    expect(ownChannel({ TELEGRAM_CHANNEL: '' })).toBe('@fursatly');
    expect(ownChannel({ TELEGRAM_CHANNEL: '  ' })).toBe('@fursatly');
  });
});

describe('isOwnChannel, channel given as an @name', () => {
  it('matches the chat with that username', () => {
    expect(isOwnChannel(CHANNEL, '@fursatly')).toBe(true);
  });

  it('ignores case on both sides (Telegram usernames are case-insensitive)', () => {
    expect(isOwnChannel(CHANNEL, '@Fursatly')).toBe(true);
    expect(isOwnChannel({ ...CHANNEL, username: 'FurSatly' }, '@fursatly')).toBe(true);
  });

  it('also takes the name without its @', () => {
    expect(isOwnChannel(CHANNEL, 'fursatly')).toBe(true);
  });

  it('does not match another channel', () => {
    expect(isOwnChannel(OTHER, '@fursatly')).toBe(false);
  });

  it('does not match a name that merely contains or extends it', () => {
    expect(isOwnChannel({ ...CHANNEL, username: 'fursatly_uz' }, '@fursatly')).toBe(false);
    expect(isOwnChannel({ ...CHANNEL, username: 'not_fursatly' }, '@fursatly')).toBe(false);
  });

  it('does not match a chat that has no username', () => {
    const { username, ...private_channel } = CHANNEL;
    expect(isOwnChannel(private_channel, '@fursatly')).toBe(false);
  });
});

describe('isOwnChannel, channel given as a numeric -100… id', () => {
  it('matches the chat with that id', () => {
    expect(isOwnChannel(CHANNEL, '-1001234567890')).toBe(true);
  });

  it('matches by id alone, whatever the username says (or lacks)', () => {
    const { username, ...noUsername } = CHANNEL;
    expect(isOwnChannel(noUsername, '-1001234567890')).toBe(true);
    expect(isOwnChannel({ ...CHANNEL, username: 'renamed_channel' }, '-1001234567890')).toBe(true);
  });

  it('does not match another channel, nor an id that only starts the same', () => {
    expect(isOwnChannel(OTHER, '-1001234567890')).toBe(false);
    expect(isOwnChannel({ ...CHANNEL, id: -10012345678901 }, '-1001234567890')).toBe(false);
  });
});

describe('isOwnChannel, never for', () => {
  it('a private chat, even one whose username is the channel\'s handle', () => {
    const dm = { id: 42, type: 'private', first_name: 'Aziza', username: 'fursatly' };
    expect(isOwnChannel(dm, '@fursatly')).toBe(false);
    expect(isOwnChannel({ ...dm, username: 'aziza_uz', id: -1001234567890 }, '-1001234567890')).toBe(false);
  });

  it('a missing or malformed chat — it answers false and never throws', () => {
    for (const junk of [undefined, null, '', 'fursatly', 42, true, [], {}, { id: null, username: 7 }]) {
      expect(isOwnChannel(junk, '@fursatly'), JSON.stringify(junk)).toBe(false);
      expect(isOwnChannel(junk, '-1001234567890'), JSON.stringify(junk)).toBe(false);
    }
  });
});

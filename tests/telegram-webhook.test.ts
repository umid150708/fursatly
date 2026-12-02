/**
 * The Telegram webhook, end to end minus the network: a mocked extractor and
 * database, the real route handler.
 *
 * Why it exists: the bot is an admin of the public channel (it has to edit the
 * inline buttons under each post), so Telegram delivers a `channel_post` update
 * for every post Fursatly itself broadcasts. Left alone, the webhook read each
 * one as a fresh opportunity (extraction call, then dedupe). On 2026-11-16 one
 * slipped through as a duplicate listing, its apply link `https://t.me/fursatly`
 * taken from the `@fursatly` signature every post ends with.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const ingest = vi.hoisted(() => vi.fn());
vi.mock('@/services/event-ingestion', () => ({ ingestEventFromText: ingest }));

// `/start` links a chat to an account through Supabase; capture the write
// instead of making it.
const db = vi.hoisted(() => ({ eq: vi.fn(), update: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: () => ({ update: db.update }) }),
}));

import { POST } from '../src/app/api/telegram/webhook/route';
import { signConnectToken } from '../src/lib/connect-token';

const SECRET = 'test-webhook-secret';
const USER_ID = '4ad634f9-05bd-48a1-bd5b-a35a9d5e4dce';
const POST_TEXT = 'Fully funded summer school in Seoul for undergraduates. Apply by 15 January 2027.\n\n@fursatly';

// What Telegram sends for a post in the Fursatly channel.
const OWN_CHANNEL = { id: -1001234567890, type: 'channel', title: 'Fursatly', username: 'fursatly' };
const OTHER_CHANNEL = { id: -1009876543210, type: 'channel', title: 'Scholarships UZ', username: 'scholarships_uz' };

const channelPost = (chat: object, text = POST_TEXT) => ({
  update_id: 1,
  channel_post: { message_id: 7, sender_chat: chat, chat, date: 1_800_000_000, text },
});

const privateMessage = (text: string, extra: object = {}) => ({
  update_id: 2,
  message: {
    message_id: 8,
    from: { id: 42, is_bot: false, first_name: 'Aziza', username: 'aziza_uz', language_code: 'uz' },
    chat: { id: 42, type: 'private', first_name: 'Aziza', username: 'aziza_uz' },
    date: 1_800_000_000,
    text,
    ...extra,
  },
});

async function deliver(update: unknown, secret: string | null = SECRET) {
  const res = await POST(new Request('https://fursatly.uz/api/telegram/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(secret ? { 'x-telegram-bot-api-secret-token': secret } : {}) },
    body: JSON.stringify(update),
  }));
  return { status: res.status, body: await res.json() };
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', SECRET);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', ''); // no confirmation DMs, so nothing to fetch
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-test');
  delete process.env.TELEGRAM_CHANNEL; // each test sets its own
  ingest.mockResolvedValue('event-1');
  db.update.mockReturnValue({ eq: db.eq });
  db.eq.mockResolvedValue({ error: null });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('webhook: the bot\'s own channel', () => {
  const IGNORED = { status: 'ignored', reason: 'own_channel' };

  it('ignores its own channel post without running extraction (TELEGRAM_CHANNEL unset → @fursatly)', async () => {
    expect(await deliver(channelPost(OWN_CHANNEL))).toEqual({ status: 200, body: IGNORED });
    expect(ingest).not.toHaveBeenCalled();
  });

  it('ignores it when TELEGRAM_CHANNEL is an @name, whatever the case', async () => {
    vi.stubEnv('TELEGRAM_CHANNEL', '@Fursatly');
    expect(await deliver(channelPost(OWN_CHANNEL))).toEqual({ status: 200, body: IGNORED });
    expect(ingest).not.toHaveBeenCalled();
  });

  it('ignores it when TELEGRAM_CHANNEL is the numeric -100… id', async () => {
    vi.stubEnv('TELEGRAM_CHANNEL', '-1001234567890');
    expect(await deliver(channelPost(OWN_CHANNEL))).toEqual({ status: 200, body: IGNORED });
    expect(ingest).not.toHaveBeenCalled();
  });

  it('ignores the numeric-id channel even when the update carries no username', async () => {
    vi.stubEnv('TELEGRAM_CHANNEL', '-1001234567890');
    const { username, ...noUsername } = OWN_CHANNEL;
    expect(await deliver(channelPost(noUsername))).toEqual({ status: 200, body: IGNORED });
    expect(ingest).not.toHaveBeenCalled();
  });

  it('still requires the webhook secret before anything else', async () => {
    expect((await deliver(channelPost(OWN_CHANNEL), 'wrong-secret')).status).toBe(401);
    expect((await deliver(channelPost(OWN_CHANNEL), null)).status).toBe(401);
    expect(ingest).not.toHaveBeenCalled();
  });
});

describe('webhook: everything else flows to ingestion as before', () => {
  it('ingests a post from another channel', async () => {
    expect(await deliver(channelPost(OTHER_CHANNEL))).toEqual({
      status: 200, body: { status: 'success', eventId: 'event-1' },
    });
    expect(ingest).toHaveBeenCalledExactlyOnceWith(POST_TEXT);
  });

  it('ingests another channel when TELEGRAM_CHANNEL is a numeric id too', async () => {
    vi.stubEnv('TELEGRAM_CHANNEL', '-1001234567890');
    await deliver(channelPost(OTHER_CHANNEL));
    expect(ingest).toHaveBeenCalledExactlyOnceWith(POST_TEXT);
  });

  it('ingests a private message', async () => {
    const res = await deliver(privateMessage(POST_TEXT));
    expect(res).toEqual({ status: 200, body: { status: 'success', eventId: 'event-1' } });
    expect(ingest).toHaveBeenCalledExactlyOnceWith(POST_TEXT);
  });

  it('ingests a forward of an own-channel post sent in a private chat', async () => {
    // The forward names @fursatly as its origin, but the update comes from a DM.
    const forwarded = privateMessage(POST_TEXT, {
      forward_origin: { type: 'channel', chat: OWN_CHANNEL, message_id: 7, date: 1_800_000_000 },
      forward_from_chat: OWN_CHANNEL,
    });
    await deliver(forwarded);
    expect(ingest).toHaveBeenCalledExactlyOnceWith(POST_TEXT);
  });

  it('keeps answering "no text provided" for updates without text', async () => {
    const photo = { update_id: 3, channel_post: { message_id: 9, chat: OTHER_CHANNEL, date: 1, photo: [] } };
    expect((await deliver(photo)).body).toEqual({ status: 'ignored', reason: 'no text provided' });
    expect(ingest).not.toHaveBeenCalled();
  });
});

describe('webhook: the /start account-connect deep link', () => {
  it('still links the chat to the account and never reaches ingestion', async () => {
    const token = signConnectToken(USER_ID, SECRET);
    const res = await deliver(privateMessage(`/start ${token}`));
    expect(res).toEqual({ status: 200, body: { status: 'connected' } });
    expect(db.update).toHaveBeenCalledWith({ telegram_chat_id: 42, telegram_username: 'aziza_uz' });
    expect(db.eq).toHaveBeenCalledWith('id', USER_ID);
    expect(ingest).not.toHaveBeenCalled();
  });

  it('still links it when TELEGRAM_CHANNEL is configured', async () => {
    vi.stubEnv('TELEGRAM_CHANNEL', '@fursatly');
    const res = await deliver(privateMessage(`/start ${signConnectToken(USER_ID, SECRET)}`));
    expect(res.body).toEqual({ status: 'connected' });
  });

  it('still rejects a bad token the same way', async () => {
    const res = await deliver(privateMessage('/start not-a-real-token'));
    expect(res).toEqual({ status: 200, body: { status: 'ignored', reason: 'bad_connect_token' } });
    expect(db.update).not.toHaveBeenCalled();
    expect(ingest).not.toHaveBeenCalled();
  });
});

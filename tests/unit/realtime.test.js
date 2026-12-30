import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import { io as ioClient } from 'socket.io-client';
import {
  ACTOR_IDS,
  CHAT_MAX_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  assignActor,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  partnerActor,
  roomCodeFromUrl,
  sanitizeChatMessage,
  sanitizePeerState,
  shareLink,
  smoothRemoteState,
  wrapAngle,
} from '../../src/realtimeProtocol.js';
import { RoomRegistry } from '../../server/roomRegistry.js';
import { createRealtimeServer } from '../../server/realtime.js';
import { RealtimeClient, LIVE_STATUS } from '../../src/realtime.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sequence(values) {
  let index = 0;
  return () => values[index++ % values.length];
}

describe('live room protocol helpers', () => {
  it('creates readable room codes without look-alike characters', () => {
    expect(ROOM_CODE_LENGTH).toBe(4);
    expect(generateRoomCode(() => 0)).toBe('AAAA');
    expect(generateRoomCode(() => 0.999999)).toBe('9'.repeat(ROOM_CODE_LENGTH));
    for (const char of generateRoomCode()) expect(ROOM_CODE_ALPHABET).toContain(char);
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[01OI]/);
    expect(generateRoomCode()).toMatch(/^[A-Z2-9]{4}$/);
    expect(normalizeRoomCode(' ab-12 ')).toBe('AB12');
    expect(normalizeRoomCode(null)).toBe('');
    expect(isValidRoomCode('AB12')).toBe(true);
    expect(isValidRoomCode('A1')).toBe(false);
    expect(isValidRoomCode('ABCDEFGHIJ')).toBe(false);
  });

  it('reads ?room= from a link and builds share links', () => {
    expect(roomCodeFromUrl('?room=ab12')).toBe('AB12');
    expect(roomCodeFromUrl('https://island.test/?room=ab-12&x=1')).toBe('AB12');
    expect(roomCodeFromUrl('?foo=1&room=ABCD#frag')).toBe('ABCD');
    expect(roomCodeFromUrl('?room=a')).toBe('');
    expect(roomCodeFromUrl('?room=ABCDEFGHI')).toBe('');
    expect(roomCodeFromUrl('')).toBe('');
    expect(roomCodeFromUrl(null)).toBe('');
    expect(shareLink('https://island.test', '/', 'ab12')).toBe('https://island.test/?room=AB12');
    expect(shareLink('https://island.test/', '/index.html', 'ABCD')).toBe('https://island.test/index.html?room=ABCD');
  });

  it('assigns each person one of the two actors', () => {
    expect(ACTOR_IDS).toEqual(['girl', 'boy']);
    expect(partnerActor('girl')).toBe('boy');
    expect(partnerActor('boy')).toBe('girl');
    expect(partnerActor('cat')).toBeNull();
    expect(assignActor('boy', [])).toBe('boy');
    expect(assignActor('boy', ['boy'])).toBe('girl');
    expect(assignActor('girl', ['girl', 'boy'])).toBeNull();
    expect(assignActor('ghost', [])).toBe('girl');
  });

  it('sanitizes remote movement and chat before they reach the island', () => {
    expect(sanitizePeerState(null)).toEqual({ x: 0, y: 0, z: 0, heading: 0, pose: 'roam', activity: '' });
    const clamped = sanitizePeerState({ x: 9999, y: 999, z: -9999, heading: Math.PI * 4, pose: 'run', activity: 'boat' });
    expect(clamped).toMatchObject({ x: 125, y: 60, z: -125, pose: 'run', activity: 'boat' });
    expect(clamped.heading).toBeCloseTo(0, 4);
    const odd = sanitizePeerState({ x: 'abc', y: NaN, z: '12.5', heading: 'Infinity', pose: 'hack', activity: '<script>' });
    expect(odd).toMatchObject({ x: 0, y: 0, z: 12.5, heading: 0, pose: 'roam', activity: '' });
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(-Math.PI, 5);
    expect(sanitizeChatMessage('  hi\n\nthere  ')).toBe('hi there');
    expect(sanitizeChatMessage('a\u0000b')).toBe('a b');
    expect(sanitizeChatMessage(42)).toBe('');
    expect(sanitizeChatMessage('x'.repeat(300))).toHaveLength(CHAT_MAX_LENGTH);
  });

  it('glides the partner smoothly and snaps on teleports', () => {
    expect(smoothRemoteState({ x: 0, y: 0, z: 0, heading: 0 }, { x: 80, y: 0, z: 0, heading: 1 }, 0.016)).toEqual({ x: 80, y: 0, z: 0, heading: 1 });
    const target = { x: 10, y: 0, z: 0, heading: 0 };
    let current = { x: 0, y: 0, z: 0, heading: 0 };
    current = smoothRemoteState(current, target, 0.1);
    expect(current.x).toBeGreaterThan(0);
    expect(current.x).toBeLessThan(10);
    for (let i = 0; i < 80; i += 1) current = smoothRemoteState(current, target, 0.1);
    expect(current.x).toBeCloseTo(10, 1);
    // Shortest way round: heading 3.1 to -3.1 crosses the +π seam instead of spinning backwards.
    const turned = smoothRemoteState({ x: 0, y: 0, z: 0, heading: 3.1 }, { x: 0, y: 0, z: 0, heading: -3.1 }, 0.1);
    const before = Math.abs(wrapAngle(3.1 - (-3.1)));
    const after = Math.abs(wrapAngle(turned.heading - (-3.1)));
    expect(after).toBeLessThan(before);
    expect(turned.heading).toBeLessThan(-3.1);
  });
});

describe('room registry', () => {
  it('pairs two people in a room and frees it after a quiet spell', () => {
    let time = 1000;
    const registry = new RoomRegistry({
      random: sequence([0, 0, 0, 0, 0.04, 0.04, 0.04, 0.04]),
      now: () => time,
    });
    const created = registry.create('s1', 'girl');
    expect(created).toMatchObject({ ok: true, code: 'AAAA', actor: 'girl', partner: null });
    expect(registry.create('s9', 'boy')).toMatchObject({ ok: true, code: 'BBBB', actor: 'boy' });

    const joined = registry.join('s2', 'aaaa', 'boy');
    expect(joined).toMatchObject({ ok: true, code: 'AAAA', actor: 'boy', partner: 'girl', peerSocketId: 's1' });
    expect(registry.join('s3', 'AAAA', 'girl')).toEqual({ ok: false, error: 'full' });
    expect(registry.join('s4', 'ZZZZ', 'girl')).toEqual({ ok: false, error: 'not_found' });
    expect(registry.join('s4', '!', 'girl')).toEqual({ ok: false, error: 'invalid_code' });
    expect(registry.join('s2', 'AAAA', 'boy')).toMatchObject({ ok: true, actor: 'boy', partner: 'girl', rejoined: true });
    expect(registry.members('AAAA').map((member) => member.actor)).toEqual(['girl', 'boy']);

    const left = registry.leave('s1');
    expect(left).toMatchObject({ code: 'AAAA', actor: 'girl', peer: { socketId: 's2', actor: 'boy' }, deleted: false });
    expect(registry.leave('s2')).toMatchObject({ code: 'AAAA', actor: 'boy', peer: null, deleted: true });
    time += 80000;
    registry.prune();
    expect(registry.rooms.has('AAAA')).toBe(true);
    time += 20000;
    registry.prune();
    expect(registry.rooms.has('AAAA')).toBe(false);
    expect(registry.join('s5', 'AAAA', 'girl')).toEqual({ ok: false, error: 'not_found' });
    expect(registry.nextChatId('BBBB')).toBe(1);
    expect(registry.nextChatId('BBBB')).toBe(2);
  });

  it('gives the second joiner the free actor when both prefer the same one', () => {
    const registry = new RoomRegistry({ random: sequence([0, 0, 0, 0]) });
    const created = registry.create('s1', 'boy');
    const joined = registry.join('s2', created.code, 'boy');
    expect(joined).toMatchObject({ ok: true, actor: 'girl', partner: 'boy' });
    registry.leave('s1');
    registry.leave('s2');
  });
});

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 2000 });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function nextEvent(socket, event, timeout = 2500) {
  return new Promise((resolve, reject) => {
    const handler = (payload) => { clearTimeout(timer); socket.off(event, handler); resolve(payload); };
    const timer = setTimeout(() => { socket.off(event, handler); reject(new Error(`timed out waiting for ${event}`)); }, timeout);
    socket.on(event, handler);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(2000).emit(event, payload, (error, response) => {
      if (error) reject(error);
      else resolve(response);
    });
  });
}

function reconnect(socket) {
  return new Promise((resolve) => {
    socket.once('connect', resolve);
    socket.connect();
  });
}

describe('socket.io live server', () => {
  const cleanups = [];
  afterEach(async () => {
    while (cleanups.length) {
      const cleanup = cleanups.pop();
      await cleanup();
    }
  });

  async function startServer() {
    const server = http.createServer();
    const realtime = createRealtimeServer(server);
    const port = await listen(server);
    const sockets = [];
    cleanups.push(async () => {
      for (const socket of sockets) socket.disconnect();
      await realtime.close();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    });
    return { url: `http://127.0.0.1:${port}`, realtime, connect: async () => { const socket = await connectClient(`http://127.0.0.1:${port}`); sockets.push(socket); return socket; } };
  }

  it('lets two phones join a room, share movement, chat, typing and reactions', async () => {
    const { realtime, connect } = await startServer();
    const a = await connect();
    const b = await connect();

    const created = await emitAck(a, 'room:create', { preferred: 'boy' });
    expect(created).toMatchObject({ ok: true, actor: 'boy', partner: null });
    expect(created.code).toMatch(/^[A-Z2-9]{4}$/);

    const peerJoined = nextEvent(a, 'room:peer');
    const joined = await emitAck(b, 'room:join', { code: created.code.toLowerCase(), preferred: 'boy' });
    expect(joined).toMatchObject({ ok: true, code: created.code, actor: 'girl', partner: 'boy' });
    await expect(peerJoined).resolves.toEqual({ joined: true, actor: 'girl' });

    // Movement: relayed to the partner only, validated and rounded.
    const statePromise = nextEvent(a, 'peer:state');
    let echoed = 0;
    b.on('peer:state', () => { echoed += 1; });
    b.emit('state', { x: 12.34567, y: 0.5, z: -5, heading: 7, pose: 'walk', activity: 'roam' });
    const state = await statePromise;
    expect(state).toMatchObject({ actor: 'girl', x: 12.346, y: 0.5, z: -5, pose: 'walk', activity: 'roam' });
    expect(Math.abs(state.heading)).toBeLessThanOrEqual(Math.PI + 0.001);
    await wait(80);
    expect(echoed).toBe(0);

    // Chat: server assigns the id and relays to the other phone.
    const chatPromise = nextEvent(a, 'peer:chat');
    const chatAck = await emitAck(b, 'chat', { text: '  hello\n\nworld  ' });
    expect(chatAck).toMatchObject({ ok: true, id: 1 });
    await expect(chatPromise).resolves.toMatchObject({ id: 1, from: 'girl', text: 'hello world', at: expect.any(Number) });
    expect(await emitAck(b, 'chat', { text: '   ' })).toEqual({ ok: false, error: 'empty' });
    expect(await emitAck(await connect(), 'chat', { text: 'hi' })).toEqual({ ok: false, error: 'not_in_room' });

    const typingPromise = nextEvent(a, 'peer:typing');
    b.emit('typing', { typing: true });
    await expect(typingPromise).resolves.toEqual({ actor: 'girl', typing: true });

    const reactionPromise = nextEvent(a, 'peer:reaction');
    b.emit('reaction', { kind: 'heart' });
    await expect(reactionPromise).resolves.toEqual({ actor: 'girl', kind: 'heart' });
    let badReaction = 0;
    a.on('peer:reaction', () => { badReaction += 1; });
    b.emit('reaction', { kind: '<script>' });
    await wait(80);
    expect(badReaction).toBe(0);

    // A dropped phone leaves the room open for a quick rejoin.
    const dropped = nextEvent(a, 'room:peer');
    b.disconnect();
    await expect(dropped).resolves.toEqual({ joined: false, actor: 'girl' });
    expect(realtime.registry.rooms.has(created.code)).toBe(true);

    await reconnect(b);
    const rejoined = await emitAck(b, 'room:join', { code: created.code, preferred: 'girl' });
    expect(rejoined).toMatchObject({ ok: true, actor: 'girl', partner: 'boy' });

    const left = nextEvent(b, 'room:peer');
    expect(await emitAck(a, 'room:leave', {})).toEqual({ ok: true });
    await expect(left).resolves.toEqual({ joined: false, actor: 'boy' });
    // A third phone takes the free seat: the room already holds b as the girl, so it becomes the boy.
    expect(await emitAck(await connect(), 'room:join', { code: created.code, preferred: 'girl' })).toMatchObject({ ok: true, actor: 'boy', partner: 'girl' });

    expect(await emitAck(b, 'room:join', { code: 'ZZZZ', preferred: 'girl' })).toEqual({ ok: false, error: 'not_found' });
    expect(await emitAck(b, 'room:join', { code: '!!', preferred: 'girl' })).toEqual({ ok: false, error: 'invalid_code' });
  });
});

describe('RealtimeClient', () => {
  const cleanups = [];
  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()();
  });

  it('pairs two clients, sends chat/typing/reactions and returns to solo on leave', async () => {
    const server = http.createServer();
    const realtimeServer = createRealtimeServer(server);
    const port = await listen(server);
    const url = `http://127.0.0.1:${port}`;
    cleanups.push(async () => {
      await realtimeServer.close();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    });

    const makeClient = () => {
      const inbox = { statuses: [], joined: [], peers: [], chats: [], typing: [], reactions: [], errors: [], left: [] };
      const client = new RealtimeClient({
        url,
        handlers: {
          onStatus: (snapshot) => inbox.statuses.push(snapshot),
          onJoined: (room) => inbox.joined.push(room),
          onLeft: (reason) => inbox.left.push(reason),
          onPeer: (peer) => inbox.peers.push(peer),
          onChat: (message) => inbox.chats.push(message),
          onTyping: (payload) => inbox.typing.push(payload),
          onReaction: (payload) => inbox.reactions.push(payload),
          onError: (error) => inbox.errors.push(error),
        },
      });
      cleanups.push(async () => client.destroy());
      return { client, inbox };
    };

    const a = makeClient();
    const b = makeClient();
    const invalid = await a.client.joinRoom('!', 'boy');
    expect(invalid).toEqual({ ok: false, error: 'invalid_code' });
    expect(a.inbox.errors.at(-1)).toEqual({ error: 'invalid_code', mode: 'join' });

    const created = await a.client.createRoom('boy');
    expect(created).toMatchObject({ ok: true, actor: 'boy' });
    expect(a.client.status).toBe(LIVE_STATUS.waiting);
    expect(a.client.paired).toBe(false);

    const joined = await b.client.joinRoom(created.code, 'girl');
    expect(joined).toMatchObject({ ok: true, actor: 'girl', partner: 'boy' });
    await wait(60);
    expect(b.client.status).toBe(LIVE_STATUS.paired);
    expect(a.client.status).toBe(LIVE_STATUS.paired);
    expect(a.client.partner).toBe('girl');
    expect(a.inbox.peers).toContainEqual({ joined: true, actor: 'girl' });
    expect(b.inbox.joined.at(-1)).toMatchObject({ code: created.code, actor: 'girl', partner: 'boy' });

    // Movement: a sends, b smooths it onto the partner character.
    a.client.sendState({ x: 4, y: 0, z: 8, heading: 1.5, pose: 'walk', activity: '' });
    await wait(80);
    expect(b.client.target).toMatchObject({ x: 4, z: 8, pose: 'walk' });
    const step = b.client.remoteStep(0.016);
    expect(step).toMatchObject({ x: 4, z: 8, pose: 'walk' });

    // Tick only sends when something moved.
    const before = a.client.sentCount;
    a.client.tick(0.2, { x: 4, y: 0, z: 8, heading: 1.5, pose: 'walk', activity: '' });
    expect(a.client.sentCount).toBe(before);
    a.client.tick(0.2, { x: 5, y: 0, z: 8, heading: 1.5, pose: 'walk', activity: '' });
    expect(a.client.sentCount).toBe(before + 1);

    expect(a.client.sendChat('   ')).toBeNull();
    expect(a.client.sendChat('  chalo beach  ')).toBe('chalo beach');
    await wait(80);
    expect(b.inbox.chats.at(-1)).toMatchObject({ from: 'boy', text: 'chalo beach' });

    b.client.setTyping(true);
    await wait(60);
    expect(a.inbox.typing.at(-1)).toEqual({ actor: 'girl', typing: true });
    b.client.setTyping(false);
    await wait(60);
    expect(a.inbox.typing.at(-1)).toEqual({ actor: 'girl', typing: false });

    a.client.sendReaction('heart');
    a.client.sendReaction('nope');
    await wait(80);
    expect(b.inbox.reactions).toEqual([{ actor: 'boy', kind: 'heart' }]);

    // Partner leaving keeps the room code for a rejoin; we go back to waiting.
    b.client.leave();
    await wait(80);
    expect(a.client.status).toBe(LIVE_STATUS.waiting);
    expect(a.inbox.peers.at(-1)).toEqual({ joined: false, actor: 'girl' });
    expect(b.client.status).toBe(LIVE_STATUS.offline);
    expect(b.client.sendChat('later')).toBeNull();

    const rejoined = await b.client.joinRoom(created.code, 'girl');
    expect(rejoined).toMatchObject({ ok: true, actor: 'girl', partner: 'boy' });
    await wait(60);
    expect(a.client.status).toBe(LIVE_STATUS.paired);

    a.client.leave();
    await wait(80);
    expect(b.client.status).toBe(LIVE_STATUS.waiting);
    expect(a.client.hasRoom).toBe(false);
    expect(a.client.debug()).toMatchObject({ status: 'offline', code: null, paired: false });
  });
});

import { describe, it, expect, vi } from 'vitest';
import { Group } from 'three';
import {
  CHAT_LIMITS,
  CHAT_QUICK,
  CHAT_TIMING,
  ChatSystem,
  composeReply,
  detectChatIntent,
  sanitizeChatText,
} from '../../src/chat.js';

function fakeCharacters(activeId = 'girl') {
  return {
    activeId,
    actors: { girl: { id: 'girl', holder: new Group() }, boy: { id: 'boy', holder: new Group() } },
  };
}

function fakeUI() {
  const state = { open: false, unread: 0, typing: null };
  const ui = {
    names: { girlfriend: 'Shubhiii', sender: 'shubham' },
    state,
    appended: [],
    events: [],
    reactionName(id) { return id === 'girl' ? 'Shubhiii' : id === 'boy' ? 'Shubham' : ''; },
    appendChatMessage: vi.fn((message) => ui.appended.push(message)),
    setChatOpen: vi.fn((open) => { state.open = open; }),
    setChatTyping: vi.fn((actorId) => { state.typing = actorId; }),
    setChatUnread: vi.fn((count) => { state.unread = count; }),
    scrollChatToEnd: vi.fn(),
    chatEvent: vi.fn((event) => ui.events.push(event.type)),
  };
  return ui;
}

function makeSystem(activeId = 'girl') {
  const characters = fakeCharacters(activeId);
  const ui = fakeUI();
  const audio = { effect: vi.fn() };
  const system = new ChatSystem({ characters, camera: null, ui, audio, layer: null, getLanguage: () => 'hi' });
  return { system, characters, ui, audio };
}

describe('live chat text helpers', () => {
  it('cleans, trims and limits messages', () => {
    expect(sanitizeChatText('  hi\n\nthere  ')).toBe('hi there');
    expect(sanitizeChatText('   ')).toBe('');
    expect(sanitizeChatText(null)).toBe('');
    expect(sanitizeChatText(42)).toBe('');
    expect(sanitizeChatText(`  ${'x'.repeat(300)}  `).length).toBe(CHAT_LIMITS.maxLength);
    expect(sanitizeChatText('a\u0000b')).toBe('a b');
  });

  it('understands Hinglish and English intent', () => {
    expect(detectChatIntent('I love you')).toBe('love');
    expect(detectChatIntent('good night')).toBe('night');
    expect(detectChatIntent('kya kar rahe ho')).toBe('doing');
    expect(detectChatIntent('chalo bike pe')).toBe('bike');
    expect(detectChatIntent('Happy New Year')).toBe('newyear');
    expect(detectChatIntent('chalo boat pe')).toBe('boat');
    expect(detectChatIntent('photo lo')).toBe('photo');
    expect(detectChatIntent('zzzz')).toBe('fallback');
  });

  it('composes a gendered, named companion reply in both languages', () => {
    const boyReply = composeReply('miss you', { language: 'hi', senderName: 'Shubhiii', speakerId: 'boy', seed: 1 });
    expect(boyReply).toContain('Shubhiii');
    expect(boyReply).toContain('raha tha');
    expect(boyReply).not.toMatch(/\{sender\}|\{g:/);
    const girlReply = composeReply('miss you', { language: 'hi', senderName: 'Shubham', speakerId: 'girl', seed: 1 });
    expect(girlReply).toContain('rahi thi');
    const english = composeReply('I love you', { language: 'en', senderName: 'Shubham', speakerId: 'girl', seed: 2 });
    expect(english).toMatch(/love you/i);
    expect(english).toContain('Shubham');
    const fallback = composeReply('zzzz', { language: 'en', senderName: 'Shubham', speakerId: 'girl', seed: 0 });
    expect(fallback.length).toBeGreaterThan(5);
    expect(CHAT_QUICK.hi).toHaveLength(4);
    expect(CHAT_QUICK.en).toHaveLength(4);
  });
});

describe('live chat exchange between both people', () => {
  it('sends a message, shows typing, and lets the companion reply live', () => {
    const { system, ui, audio } = makeSystem('girl');
    system.open();
    expect(system.isOpen()).toBe(true);
    expect(ui.state.open).toBe(true);
    expect(ui.scrollChatToEnd).toHaveBeenCalled();

    const message = system.send('  hello  ');
    expect(message).toMatchObject({ id: 1, from: 'girl', to: 'boy', text: 'hello', reply: false });
    expect(ui.appended).toHaveLength(1);
    expect(ui.events).toEqual(['send']);
    expect(audio.effect).toHaveBeenCalledWith('tap');
    expect(system.debug()).toMatchObject({ open: true, unread: 0, pending: 1, count: 1, typing: null });

    system.update(CHAT_TIMING.typingDelay - 0.02);
    expect(ui.state.typing).toBeNull();
    system.update(0.05);
    expect(ui.state.typing).toBe('boy');
    expect(system.debug().typing).toBe('boy');

    system.update(2);
    expect(ui.state.typing).toBeNull();
    expect(ui.events).toEqual(['send', 'reply']);
    expect(ui.appended).toHaveLength(2);
    expect(ui.appended[1]).toMatchObject({ from: 'boy', to: 'girl', reply: true });
    expect(ui.appended[1].text).toContain('Shubhiii');
    expect(system.debug()).toMatchObject({ pending: 0, typing: null, count: 2, last: { from: 'boy', reply: true } });
    expect(system.lastReply).toBe(ui.appended[1].text);
    expect(audio.effect).toHaveBeenCalled();
  });

  it('lets the other person write too and answers with the right speaker', () => {
    const { system, ui } = makeSystem('boy');
    const message = system.send('miss you');
    expect(message).toMatchObject({ from: 'boy', to: 'girl', reply: false });
    system.update(CHAT_TIMING.typingDelay + 0.01);
    expect(ui.state.typing).toBe('girl');
    system.update(3);
    const reply = ui.appended[1];
    expect(reply).toMatchObject({ from: 'girl', to: 'boy', reply: true });
    expect(reply.text).toContain('Shubham');
    expect(reply.text).toContain('rahi thi');
    expect(system.send('', { fromId: 'boy' })).toBeNull();
    expect(system.send('hello', { fromId: 'ghost' })).toBeNull();
  });

  it('queues multiple lines and answers each in order once', () => {
    const { system, ui } = makeSystem('girl');
    system.open();
    system.send('hi');
    system.send('love you');
    expect(system.debug().pending).toBe(2);
    for (let i = 0; i < 4; i += 1) system.update(2);
    expect(system.debug().pending).toBe(0);
    expect(ui.appended.map((message) => [message.from, message.reply])).toEqual([
      ['girl', false],
      ['girl', false],
      ['boy', true],
      ['boy', true],
    ]);
    expect(ui.appended[2].text).toMatch(/Shubhiii/);
    expect(ui.appended[3].text).toMatch(/love you|pyaar|dil/i);
    expect(system.debug().count).toBe(4);
    for (let i = 0; i < 3; i += 1) system.update(5);
    expect(ui.appended).toHaveLength(4);
  });

  it('counts unread companion replies while the panel is closed, then clears them on open', () => {
    const { system, ui } = makeSystem('girl');
    system.open();
    system.send('good night');
    system.close();
    expect(system.isOpen()).toBe(false);
    expect(ui.state.open).toBe(false);
    system.update(0.5);
    expect(system.debug().typing).toBe('boy');
    system.update(3);
    expect(system.debug()).toMatchObject({ unread: 1, pending: 0, typing: null, count: 2 });
    expect(ui.state.unread).toBe(1);
    expect(ui.appended[1].from).toBe('boy');
    system.open();
    expect(system.debug().unread).toBe(0);
    expect(ui.state.unread).toBe(0);
    expect(ui.state.open).toBe(true);
  });

  it('takes a real message from a live partner without scripting a reply', () => {
    const { system, ui, audio } = makeSystem('girl');
    system.open();
    const incoming = system.receive('  chalo beach  ', { fromId: 'boy' });
    expect(incoming).toMatchObject({ from: 'boy', to: 'girl', text: 'chalo beach', reply: true, remote: true });
    expect(ui.appended).toHaveLength(1);
    expect(ui.events).toEqual(['reply']);
    expect(audio.effect).toHaveBeenCalledWith('tap');
    expect(system.debug()).toMatchObject({ pending: 0, typing: null, count: 1 });
    system.update(5);
    expect(ui.appended).toHaveLength(1);
    expect(system.receive('   ')).toBeNull();
    expect(system.receive('hi', { fromId: 'nobody' })).toBeNull();
    // Our own live message goes out without a scripted reply when autoReply is off.
    const outgoing = system.send('miss you', { autoReply: false });
    expect(outgoing).toMatchObject({ from: 'girl', reply: false, remote: false });
    system.update(5);
    expect(system.debug()).toMatchObject({ pending: 0, count: 2 });
  });

  it('drops scripted replies that are mid-typing when a real partner joins', () => {
    const { system, ui } = makeSystem('girl');
    system.open();
    system.send('hi');
    system.update(0.5);
    expect(system.debug()).toMatchObject({ pending: 1, typing: 'boy' });
    system.cancelPending();
    expect(system.debug()).toMatchObject({ pending: 0, typing: null });
    expect(ui.state.typing).toBeNull();
    expect(system.isOpen()).toBe(true);
    expect(ui.state.open).toBe(true);
    system.update(5);
    expect(ui.appended).toHaveLength(1);
  });

  it('keeps the panel open state and history while switching who speaks', () => {
    const { system, characters, ui } = makeSystem('girl');
    system.open();
    system.send('hi');
    system.cancel();
    expect(system.isOpen()).toBe(false);
    expect(ui.state.open).toBe(false);
    expect(ui.state.typing).toBeNull();
    expect(system.debug()).toMatchObject({ pending: 0, typing: null, unread: 0, count: 1 });
    characters.activeId = 'boy';
    system.attach(characters);
    system.open();
    const message = system.send('bike chalein');
    expect(message.from).toBe('boy');
    system.update(3);
    expect(ui.appended[ui.appended.length - 1]).toMatchObject({ from: 'girl', reply: true });
    expect(system.debug().count).toBe(3);
  });

  it('stacks floating bubbles so they never overlap on screen', () => {
    const { system } = makeSystem('girl');
    system.headScreen = (id) => (id === 'girl' ? { x: 200, y: 200 } : { x: 216, y: 204 });
    const bubble = (actorId, order, width, height) => ({ node: { style: {}, offsetWidth: width, offsetHeight: height }, actorId, ttl: 3, typing: false, order });
    const girlOlder = bubble('girl', 1, 160, 30);
    const girlNewer = bubble('girl', 2, 160, 40);
    const boyTyping = bubble('boy', 3, 40, 20);
    system.bubbles.add(girlOlder);
    system.bubbles.add(girlNewer);
    system.bubbles.add(boyTyping);
    system.updateBubbles(0);
    const rect = ({ node }) => {
      const bottom = parseFloat(node.style.top);
      const x = parseFloat(node.style.left);
      return { left: x - node.offsetWidth / 2, right: x + node.offsetWidth / 2, bottom, top: bottom - node.offsetHeight };
    };
    const rects = [girlOlder, girlNewer, boyTyping].map(rect);
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    expect(overlaps(rects[0], rects[1])).toBe(false);
    expect(overlaps(rects[0], rects[2])).toBe(false);
    expect(overlaps(rects[1], rects[2])).toBe(false);
    // The newest bubble stays nearest its speaker; older lines and the person standing close by sit above it.
    expect(rects[2].bottom).toBe(200);
    expect(rects[1].bottom).toBe(rects[2].top - 4);
    expect(rects[0].bottom).toBe(rects[1].top - 4);
    // Bubbles of the same speaker stack cleanly above one another.
    expect(rects[0].bottom).toBeLessThanOrEqual(rects[1].top - 4);
  });

  it('ignores blank messages and caps stored history', () => {
    const { system, ui } = makeSystem('girl');
    expect(system.send('')).toBeNull();
    expect(system.send('   ')).toBeNull();
    expect(system.send(null)).toBeNull();
    expect(system.send('hi', { fromId: 'nobody' })).toBeNull();
    expect(ui.appended).toHaveLength(0);
    const total = CHAT_LIMITS.history + 8;
    for (let i = 0; i < total; i += 1) system.send(`line ${i}`);
    expect(system.messages).toHaveLength(CHAT_LIMITS.history);
    expect(system.messages[0].text).toBe(`line ${total - CHAT_LIMITS.history}`);
    expect(system.debug().count).toBe(CHAT_LIMITS.history);
    expect(system.debug().pending).toBe(total);
    system.cancel();
    const sent = ui.appended.length;
    system.update(4);
    expect(system.debug()).toMatchObject({ pending: 0, typing: null });
    expect(ui.appended).toHaveLength(sent);
  });
});

import * as THREE from 'three';

/**
 * Live chatting between the two people on the island.
 * The active person writes; the companion sees it live, types, and answers back.
 * Mobile landscape is the primary surface, so the model stays tiny and frame-driven.
 */
export const CHAT_LIMITS = Object.freeze({ maxLength: 160, history: 32, bubbles: 4 });
export const CHAT_TIMING = Object.freeze({
  typingDelay: 0.4,
  replyBase: 0.95,
  replyPerChar: 0.012,
  replyMax: 1.55,
  bubbleLife: 3.6,
});

export const CHAT_INTENTS = Object.freeze([
  ['newyear', /\b(happy new year|new year|naya saal|naye saal|nav varsh)\b/i],
  ['love', /\b(i love you|love you|love u|pyaar|pyar|luv|dil|jaan|babu|cutie|sweetheart)\b/i],
  ['miss', /\b(miss you|miss u|yaad aa|yaad aati|yaad kar)\b/i],
  ['kiss', /\b(kiss|chumma|pappi)\b/i],
  ['night', /\b(good night|goodnight|so jao|so jaa|sona|neend|sleep)\b/i],
  ['bye', /\b(bye|goodbye|alvida|chalta hu|milte hai|milte hain)\b/i],
  ['thanks', /\b(thanks|thank you|shukriya|dhanyavad)\b/i],
  ['greeting', /\b(hi+|hello|hey+|namaste|namaskar|salaam|good morning|good evening)\b/i],
  ['doing', /\b(kya kar|kya kr|what are you doing|what r u doing|kahan ho|where are you|kaise ho|kaisi ho|how are you)\b/i],
  ['food', /\b(food|khana|bhook|bhuk|ice cream|chai|coffee|dinner|lunch|chocolate)\b/i],
  ['boat', /\b(boat|naav|nav|harbour|harbor|dock|sail)\b/i],
  ['bike', /\b(bike|bicycle|cycle|saikal|pedal)\b/i],
  ['balloon', /\b(balloon|gubbara|gubara|udaan)\b/i],
  ['photo', /\b(photo|camera|pic|picture|selfie|capture)\b/i],
  ['dance', /\b(dance|naach|nach|gaana|gana|song|music|sing)\b/i],
  ['sea', /\b(sea|samundar|samandar|beach|pani|water|sunset|sunrise|sky|stars?|chand|moon|tara)\b/i],
]);

export const CHAT_QUICK = Object.freeze({
  hi: Object.freeze(['Hi 👋', 'Pyaar ♥', 'Miss you', 'Good night']),
  en: Object.freeze(['Hi 👋', 'Love you ♥', 'Miss you', 'Good night']),
});

const REPLY_POOLS = Object.freeze({
  greeting: {
    hi: ['Hi {sender}! Tum yahan ho, ab sab accha hai ♥', 'Hello {sender}! Main yahin hoon, tumhare paas ✦', 'Namaste {sender} — saath ghoomne chalein?'],
    en: ['Hi {sender}! You are here — now everything feels lovely ♥', 'Hello {sender}! I am right here with you ✦', 'Hey {sender} — shall we wander together?'],
  },
  love: {
    hi: ['Pyaar toh dono taraf hai, {sender} ♥', '{sender}, tumhari baat se dil khush ho gaya ♥', 'I love you too, {sender} — har pal, har jagah ♥'],
    en: ['I love you too, {sender} ♥', '{sender}, that just made my whole night ♥', 'Always and every day, {sender} ♥'],
  },
  miss: {
    hi: ['Main bhi tumhe miss kar {g:rahi thi|raha tha}, {sender}… ab tum saamne ho ♥', 'Tumhari yaad bhi pyaari lagti hai, {sender} ♥', 'Door mat jao, {sender} — bas paas raho ✦'],
    en: ['I missed you too, {sender}… and now you are right here ♥', 'Even missing you feels sweet, {sender} ♥', 'Stay close, {sender} — that is all I want ✦'],
  },
  kiss: {
    hi: ['Aww {sender}! Ek pyaari si kiss tumhare liye ♥', 'Sharmaa {g:gayi|gaya}… par haan, ek aur ♥'],
    en: ['Aww {sender}! Sending you a little kiss ♥', 'That made me blush… one more ♥'],
  },
  night: {
    hi: ['Good night {sender} — sapno mein milte hain ♥', 'So jao {sender}, kal phir saath ghoomenge ✦'],
    en: ['Good night {sender} — meet me in the dreams ♥', 'Sleep well {sender}, we will wander again tomorrow ✦'],
  },
  newyear: {
    hi: ['Happy New Year {sender}! Ye saal sirf humara hai ✦', 'Naya saal mubarak ho, {sender} — har saal tumhare saath ♥'],
    en: ['Happy New Year, {sender}! This year is ours ✦', 'New year, same favourite person — you, {sender} ♥'],
  },
  food: {
    hi: ['Ice cream pehle, {sender}! Phir jo tum kaho ♥', 'Chalo {sender}, ek chai aur do pakode — perfect ✦'],
    en: ['Ice cream first, {sender}! Then whatever you want ♥', 'Come on {sender}, chai and pakode — perfect ✦'],
  },
  boat: {
    hi: ['Harbour chalein? Paani par boat ka safar sirf humara ✦', 'Nadi ki hawa aur tum — {sender}, best combo ♥'],
    en: ['To the harbour? A boat ride on the water, just ours ✦', 'River breeze and you — {sender}, best combo ♥'],
  },
  bike: {
    hi: ['Bicycle pe tumhare peeche baithna hai mujhe, {sender} ♥', 'Chalo cycle pe ghoomein, {sender} — dheere dheere ✦'],
    en: ['I want to sit behind you on the bicycle, {sender} ♥', 'Let us cycle around slowly, {sender} ✦'],
  },
  balloon: {
    hi: ['Balloon mein upar! {sender}, duniya neeche chhod aayein ✦', 'Bas hum dono aur aasman — kitna pyaara hai ♥'],
    en: ['Up in the balloon! {sender}, let us leave the world below ✦', 'Just us and the sky — how lovely is that ♥'],
  },
  photo: {
    hi: ['Ek photo {sender} ke saath — is pal ko sambhal lo ♥', 'Smile! Ye moment hamesha ke liye rakhna hai ✦'],
    en: ['A photo with you, {sender} — keep this moment ♥', 'Smile! This one is forever ✦'],
  },
  dance: {
    hi: ['Gaana chalao {sender}, dance sirf humara ♪', 'Naachte hain, {sender} — is raat ko yaad rakhna hai ♪'],
    en: ['Play the song, {sender} — this dance is ours ♪', 'Let us dance, {sender} — tonight is for remembering ♪'],
  },
  sea: {
    hi: ['Samundar, chand aur tum… {sender}, ye raat perfect hai ✦', 'Sunset kitna pyaara hai na? Tumhare saath aur bhi ♥'],
    en: ['The sea, the moon and you… {sender}, this night is perfect ✦', 'The sunset is lovely, is it not? Even more with you ♥'],
  },
  doing: {
    hi: ['Bas tumhara intezaar kar {g:rahi thi|raha tha}, {sender} ♥', 'Tumhare saath island ghoom rahe hain — aur batao? ✦'],
    en: ['Just waiting for you, {sender} ♥', 'Wandering the island with you — tell me more? ✦'],
  },
  thanks: {
    hi: ['Mere liye toh kuch bhi, {sender} ♥', 'Hamesha, {sender} — bina kisi shart ke ✦'],
    en: ['Anything for you, {sender} ♥', 'Always, {sender} — no conditions ✦'],
  },
  bye: {
    hi: ['Itni jaldi? Thoda aur ruko na, {sender} ♥', 'Milte hain, par pehle ek smile toh do ✦'],
    en: ['So soon? Stay a little longer, {sender} ♥', 'See you soon — but first, one little smile ✦'],
  },
  fallback: {
    hi: ['Hmm, tumhari baat sun kar accha laga, {sender} ♥', 'Tum jo bhi kaho, main hamesha saath hoon ✦', 'Sach? Aur batao {sender}…', 'Ye toh pyaara hai ♥', 'Main yahin hoon, tumhare saath ✦'],
    en: ['Hmm, that was lovely to hear, {sender} ♥', 'Whatever you say, I am always with you ✦', 'Really? Tell me more, {sender}…', 'That is so sweet ♥', 'I am right here, with you ✦'],
  },
});

export function partnerIdOf(id) {
  return id === 'girl' ? 'boy' : id === 'boy' ? 'girl' : null;
}

/** Trim, collapse whitespace and cap the message so both bubbles and history stay readable. */
export function sanitizeChatText(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= CHAT_LIMITS.maxLength) return cleaned;
  return cleaned.slice(0, CHAT_LIMITS.maxLength).trimEnd();
}

export function detectChatIntent(text) {
  const value = typeof text === 'string' ? text : '';
  for (const [intent, pattern] of CHAT_INTENTS) if (pattern.test(value)) return intent;
  return 'fallback';
}

/** The companion's live reply, deterministic for a given message and history seed. */
export function composeReply(text, { language = 'hi', senderName = '', speakerId = 'girl', seed = 0, previous = null } = {}) {
  const lang = language === 'en' ? 'en' : 'hi';
  const intent = detectChatIntent(text);
  const pool = REPLY_POOLS[intent]?.[lang] ?? REPLY_POOLS.fallback[lang];
  const base = Math.abs(Number.isFinite(seed) ? Math.trunc(seed) : 0) + String(text ?? '').length;
  let index = base % pool.length;
  const fill = (template) => template
    .replace(/\{sender\}/g, senderName || (lang === 'hi' ? 'dost' : 'you'))
    .replace(/\{g:([^|}]+)\|([^}]+)\}/g, (_, girl, boy) => (speakerId === 'girl' ? girl : boy));
  let reply = fill(pool[index]);
  if (previous && reply === previous && pool.length > 1) {
    index = (index + 1) % pool.length;
    reply = fill(pool[index]);
  }
  return reply;
}

export class ChatSystem {
  constructor({ characters = null, camera = null, ui = null, audio = null, layer = null, getLanguage = null } = {}) {
    this.characters = characters;
    this.camera = camera;
    this.ui = ui;
    this.audio = audio;
    this.getLanguage = getLanguage;
    this.layer = layer ?? (typeof document !== 'undefined' ? document.getElementById('chat-layer') : null);
    this.messages = [];
    this.queue = [];
    this.bubbles = new Set();
    this.bubbleOrder = 0;
    this.sequence = 0;
    this.messagesSeen = 0;
    this.elapsed = 0;
    this.opened = false;
    this.unread = 0;
    this.typingActor = null;
    this.typingBubble = null;
    this.lastReply = null;
  }

  attach(characters) {
    this.cancel();
    this.characters = characters;
  }

  setCamera(camera) {
    this.camera = camera;
  }

  language() {
    const lang = this.getLanguage?.() ?? this.ui?.language ?? 'hi';
    return lang === 'en' ? 'en' : 'hi';
  }

  nameOf(id) {
    if (this.ui?.reactionName) return this.ui.reactionName(id);
    if (id === 'girl') return this.ui?.names?.girlfriend ?? 'Girl';
    if (id === 'boy') return 'Boy';
    return '';
  }

  isOpen() {
    return this.opened;
  }

  open() {
    if (this.opened) return;
    this.opened = true;
    this.unread = 0;
    this.ui?.setChatOpen?.(true);
    this.ui?.setChatUnread?.(0);
    this.ui?.setChatTyping?.(this.typingActor);
    this.ui?.scrollChatToEnd?.();
  }

  close() {
    if (!this.opened) return;
    this.opened = false;
    this.ui?.setChatOpen?.(false);
    this.ui?.setChatTyping?.(null);
  }

  toggle() {
    if (this.opened) this.close(); else this.open();
  }

  send(raw, { fromId, autoReply = true } = {}) {
    if (!this.characters) return null;
    const text = sanitizeChatText(raw);
    if (!text) return null;
    const senderId = fromId ?? this.characters.activeId;
    const recipientId = partnerIdOf(senderId);
    if (!recipientId || !this.characters.actors?.[senderId]) return null;
    const message = this.pushMessage(senderId, recipientId, text, { reply: false });
    this.audio?.effect?.('tap');
    if (autoReply) {
      const delay = CHAT_TIMING.typingDelay + Math.min(CHAT_TIMING.replyMax, CHAT_TIMING.replyBase + text.length * CHAT_TIMING.replyPerChar);
      this.queue.push({ text, fromId: senderId, recipientId, elapsed: 0, delay, typing: false });
    }
    this.ui?.chatEvent?.({ type: 'send', message });
    return message;
  }

  /** A real message from the partner's phone (live room): deliver it, no scripted reply. */
  receive(raw, { fromId } = {}) {
    if (!this.characters) return null;
    const text = sanitizeChatText(raw);
    if (!text) return null;
    const senderId = fromId ?? partnerIdOf(this.characters.activeId);
    const recipientId = partnerIdOf(senderId);
    if (!recipientId || !this.characters.actors?.[senderId]) return null;
    const message = this.pushMessage(senderId, recipientId, text, { reply: true, remote: true });
    this.audio?.effect?.('tap');
    this.ui?.chatEvent?.({ type: 'reply', message });
    return message;
  }

  pushMessage(fromId, recipientId, text, { reply = false, remote = false } = {}) {
    const message = {
      id: ++this.sequence,
      from: fromId,
      to: recipientId,
      text,
      at: Number(this.elapsed.toFixed(2)),
      reply,
      remote,
    };
    this.messages.push(message);
    if (this.messages.length > CHAT_LIMITS.history) this.messages.shift();
    this.ui?.appendChatMessage?.(message);
    this.spawnBubble(fromId, text, reply ? 'reply' : 'send');
    if (fromId !== this.characters?.activeId && !this.opened) {
      this.unread += 1;
      this.ui?.setChatUnread?.(this.unread);
    }
    return message;
  }

  update(dt) {
    const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
    this.elapsed += step;
    this.updateBubbles(step);
    if (!this.queue.length) return;
    const job = this.queue[0];
    job.elapsed += step;
    if (!job.typing && job.elapsed >= CHAT_TIMING.typingDelay) {
      job.typing = true;
      this.setTyping(job.recipientId);
    }
    if (job.elapsed < job.delay) return;
    this.queue.shift();
    this.setTyping(null);
    const senderName = this.nameOf(job.fromId);
    const text = composeReply(job.text, {
      language: this.language(),
      senderName,
      speakerId: job.recipientId,
      seed: this.sequence,
      previous: this.lastReply,
    });
    this.lastReply = text;
    const reply = this.pushMessage(job.recipientId, job.fromId, text, { reply: true });
    const intent = detectChatIntent(job.text);
    this.audio?.effect?.(['love', 'miss', 'kiss'].includes(intent) ? 'heart' : 'tap');
    this.ui?.chatEvent?.({ type: 'reply', message: reply });
    if (this.queue.length) {
      const next = this.queue[0];
      if (next.elapsed >= CHAT_TIMING.typingDelay) { next.typing = true; this.setTyping(next.recipientId); }
    }
  }

  setTyping(actorId) {
    if (this.typingActor === actorId) return;
    this.typingActor = actorId;
    this.ui?.setChatTyping?.(actorId);
    if (this.typingBubble) {
      this.typingBubble.node.remove();
      this.bubbles.delete(this.typingBubble);
      this.typingBubble = null;
    }
    if (!actorId || typeof document === 'undefined') return;
    this.layer ??= document.getElementById('chat-layer');
    const point = this.headScreen(actorId);
    if (!this.layer || !point) return;
    const node = document.createElement('div');
    node.className = 'chat-bubble chat-bubble--typing';
    node.dataset.actor = actorId;
    node.dataset.typing = 'true';
    node.textContent = '•••';
    node.setAttribute('aria-hidden', 'true');
    node.style.left = `${point.x.toFixed(1)}px`;
    node.style.top = `${point.y.toFixed(1)}px`;
    this.layer.append(node);
    this.typingBubble = { node, actorId, ttl: Infinity, typing: true, order: ++this.bubbleOrder };
    this.bubbles.add(this.typingBubble);
    this.layoutBubbles();
  }

  updateBubbles(dt) {
    for (const bubble of [...this.bubbles]) {
      if (bubble.typing) continue;
      bubble.ttl -= dt;
      if (bubble.ttl <= 0) {
        bubble.node.remove();
        this.bubbles.delete(bubble);
      }
    }
    this.layoutBubbles();
  }

  /**
   * Keep floating bubbles off each other: per speaker the newest sits right above the head and
   * older lines stack upward; bubbles of the two people standing close together also never overlap.
   * Bubbles use `translate(-50%, -100%)`, so `top` is the bottom edge of the bubble.
   */
  layoutBubbles() {
    const items = [];
    for (const bubble of this.bubbles) {
      const point = this.headScreen(bubble.actorId);
      if (!point) {
        bubble.node.style.opacity = '0';
        continue;
      }
      const width = bubble.node.offsetWidth || 130;
      const height = bubble.node.offsetHeight || (bubble.typing ? 20 : 30);
      const bottom = point.y - 4;
      bubble.node.style.opacity = bubble.typing ? '' : String(Math.min(1, Math.max(0, bubble.ttl / 0.35)));
      items.push({ bubble, x: point.x, bottom, width, height, order: bubble.order ?? 0 });
    }
    // Newest first so the latest words always stay nearest their speaker and old lines make room.
    items.sort((a, b) => b.order - a.order);
    const gap = 4;
    const placed = [];
    for (const item of items) {
      const sameActor = placed.filter((other) => other.item.bubble.actorId === item.bubble.actorId);
      // Same speaker: stack above the previous bubble of that speaker.
      const above = sameActor[0];
      if (above) item.bottom = above.top - gap;
      // Anyone on screen (the other person standing close by): slide up until clear.
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const top = item.bottom - item.height;
        const left = item.x - item.width / 2;
        const hit = placed.find((other) => left < other.left + other.width && left + item.width > other.left && top < other.bottom && item.bottom > other.top);
        if (!hit) break;
        item.bottom = hit.top - gap;
      }
      placed.push({ item, left: item.x - item.width / 2, top: item.bottom - item.height, width: item.width, height: item.height, bottom: item.bottom });
    }
    for (const { bubble, x, bottom } of items) {
      bubble.node.style.left = `${x.toFixed(1)}px`;
      bubble.node.style.top = `${bottom.toFixed(1)}px`;
    }
  }

  headScreen(actorId) {
    const actor = this.characters?.actors?.[actorId];
    const camera = this.camera;
    if (!actor || !camera) return null;
    const height = actor.id === 'girl' ? 1.95 : 2.1;
    const base = actor.holder.getWorldPosition(new THREE.Vector3());
    const point = new THREE.Vector3(base.x, base.y + height, base.z);
    point.project(camera);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.z > 1) return null;
    const width = typeof window !== 'undefined' ? window.innerWidth : 0;
    const screenHeight = typeof window !== 'undefined' ? window.innerHeight : 0;
    const x = (point.x * 0.5 + 0.5) * width;
    const y = (-point.y * 0.5 + 0.5) * screenHeight;
    if (x < 24 || x > width - 24 || y < 40 || y > screenHeight - 24) return null;
    return { x, y };
  }

  spawnBubble(actorId, text, role = 'send') {
    if (typeof document === 'undefined') return null;
    this.layer ??= document.getElementById('chat-layer');
    if (!this.layer) return null;
    const point = this.headScreen(actorId);
    if (!point) return null;
    const node = document.createElement('div');
    node.className = `chat-bubble chat-bubble--${actorId === 'girl' ? 'girl' : actorId === 'boy' ? 'boy' : 'neutral'} chat-bubble--${role}`;
    node.dataset.actor = actorId;
    node.dataset.role = role;
    node.textContent = text;
    node.setAttribute('aria-hidden', 'true');
    node.style.left = `${point.x.toFixed(1)}px`;
    node.style.top = `${point.y.toFixed(1)}px`;
    this.layer.append(node);
    const bubble = { node, actorId, ttl: CHAT_TIMING.bubbleLife, typing: false, order: ++this.bubbleOrder };
    this.bubbles.add(bubble);
    while (this.bubbles.size > CHAT_LIMITS.bubbles) {
      const oldest = [...this.bubbles].find((item) => !item.typing) ?? this.bubbles.values().next().value;
      oldest.node.remove();
      this.bubbles.delete(oldest);
      if (oldest === this.typingBubble) this.typingBubble = null;
    }
    this.layoutBubbles();
    return node;
  }

  /** Stop scripted replies that are still typing (a real partner joined the live room). */
  cancelPending() {
    this.queue.length = 0;
    if (this.typingActor || this.typingBubble) this.setTyping(null);
    this.layoutBubbles?.();
  }

  cancel() {
    this.queue.length = 0;
    this.typingActor = null;
    this.typingBubble = null;
    for (const bubble of this.bubbles) bubble.node.remove();
    this.bubbles.clear();
    this.unread = 0;
    this.ui?.setChatTyping?.(null);
    this.ui?.setChatUnread?.(0);
    if (this.opened) {
      this.opened = false;
      this.ui?.setChatOpen?.(false);
    }
  }

  debug() {
    const pick = (message) => message ? { id: message.id, from: message.from, to: message.to, text: message.text, reply: message.reply, at: message.at } : null;
    return {
      open: this.opened,
      unread: this.unread,
      typing: this.typingActor,
      pending: this.queue.length,
      count: this.messages.length,
      bubbles: this.bubbles.size,
      last: pick(this.messages[this.messages.length - 1]),
      messages: this.messages.slice(-6).map(pick),
    };
  }
}

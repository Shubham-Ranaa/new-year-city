import { describe, it, expect, vi } from 'vitest';
import { Group } from 'three';
import { REACTIONS, REACTION_ORDER, REACTION_TIMING, createExchange, stepExchange, partnerOf, reactionLabel, ReactionSystem } from '../../src/reactions.js';
import { CharacterController, REACTION_POSES } from '../../src/characters.js';

function fakeCharacters(activeId = 'girl') {
  const calls = [];
  return {
    activeId,
    actors: { girl: { id: 'girl', holder: new Group() }, boy: { id: 'boy', holder: new Group() } },
    performReaction: vi.fn((id, kind, options) => { calls.push({ id, kind, options }); return true; }),
    cancelReactions: vi.fn(),
    calls,
  };
}

function fakeUI() {
  const events = [];
  return { events, reactionEvent: vi.fn((event) => events.push(event.phase)), clearReactionStatus: vi.fn() };
}

function fakeAudio() {
  return { effect: vi.fn() };
}

describe('live reaction exchange', () => {
  it('supports both people as sender and validates kinds', () => {
    expect(partnerOf('girl')).toBe('boy');
    expect(partnerOf('boy')).toBe('girl');
    expect(partnerOf('nobody')).toBeNull();
    expect(() => createExchange('unknown', 'girl')).toThrow();
    expect(() => createExchange('heart', 'nobody')).toThrow();
    expect(REACTION_ORDER).toEqual(['heart', 'smile', 'sparkle', 'dance']);
    expect(reactionLabel('heart', 'hi')).toBe('Dil');
    expect(reactionLabel('heart', 'en')).toBe('Heart');
  });

  it('walks one exchange through send, live reply, return and settle exactly once', () => {
    const exchange = createExchange('smile', 'boy', 7);
    expect(exchange).toMatchObject({ id: 7, kind: 'smile', senderId: 'boy', recipientId: 'girl', elapsed: 0 });
    const events = [];
    events.push(...stepExchange(exchange, REACTION_TIMING.replyAt - 0.01));
    expect(events).toEqual([]);
    events.push(...stepExchange(exchange, 0.02));
    expect(events).toEqual([{ type: 'reply', actorId: 'girl', kind: 'smile' }]);
    events.length = 0;
    events.push(...stepExchange(exchange, 0.2));
    expect(events).toEqual([]);
    events.push(...stepExchange(exchange, REACTION_TIMING.returnAt - exchange.elapsed + 0.01));
    expect(events).toEqual([{ type: 'return', actorId: 'boy', kind: 'smile' }]);
    events.length = 0;
    events.push(...stepExchange(exchange, 2));
    expect(events).toEqual([{ type: 'settle', kind: 'smile' }]);
    expect(exchange.completed).toBe(true);
    expect(stepExchange(exchange, 5)).toEqual([]);
  });

  it('updates both characters in order and notifies the HUD', () => {
    const characters = fakeCharacters('girl');
    const ui = fakeUI();
    const audio = fakeAudio();
    const system = new ReactionSystem({ characters, camera: null, ui, audio, layer: null });
    const exchange = system.send('heart');
    expect(exchange.senderId).toBe('girl');
    expect(exchange.recipientId).toBe('boy');
    expect(characters.performReaction).toHaveBeenCalledWith('girl', 'heart', { duration: REACTION_TIMING.settleAt });
    expect(audio.effect).toHaveBeenCalledTimes(1);
    expect(system.debug().active).toMatchObject({ senderId: 'girl', recipientId: 'boy', replied: false, returned: false });

    system.update(REACTION_TIMING.replyAt + 0.01);
    expect(characters.performReaction).toHaveBeenLastCalledWith('boy', 'heart', { duration: REACTION_TIMING.settleAt - REACTION_TIMING.replyAt });
    system.update(REACTION_TIMING.returnAt - exchange.elapsed + 0.01);
    expect(characters.performReaction).toHaveBeenLastCalledWith('girl', 'heart', { duration: REACTION_TIMING.settleAt - REACTION_TIMING.returnAt });
    system.update(2);
    expect(ui.events).toEqual(['send', 'reply', 'return']);
    expect(ui.clearReactionStatus).toHaveBeenCalledTimes(1);
    expect(system.active).toBeNull();
    expect(system.last).toMatchObject({ kind: 'heart', senderId: 'girl', completed: true });
  });

  it('lets the other person initiate the next exchange after switching', () => {
    const characters = fakeCharacters('girl');
    const ui = fakeUI();
    const system = new ReactionSystem({ characters, camera: null, ui, audio: fakeAudio(), layer: null });
    system.send('sparkle');
    system.cancel();
    expect(characters.cancelReactions).toHaveBeenCalled();
    expect(ui.clearReactionStatus).toHaveBeenCalled();
    characters.activeId = 'boy';
    system.attach(characters);
    const exchange = system.send('dance');
    expect(exchange.senderId).toBe('boy');
    expect(exchange.recipientId).toBe('girl');
    expect(characters.performReaction).toHaveBeenLastCalledWith('boy', 'dance', { duration: REACTION_TIMING.settleAt });
    system.update(REACTION_TIMING.replyAt + 0.01);
    expect(characters.performReaction).toHaveBeenLastCalledWith('girl', 'dance', { duration: REACTION_TIMING.settleAt - REACTION_TIMING.replyAt });
  });
});

function makeActor(id) {
  return { id, holder: new Group(), model: new Group(), bones: [], pose: 'roam', mixer: { update() {}, stopAllAction() {} }, play(name) { this.pose = name; }, clips: [] };
}

describe('character live reaction poses', () => {
  it('faces the partner, plays the matching pose, locks movement and recovers', () => {
    const actors = { girl: makeActor('girl'), boy: makeActor('boy') };
    const controller = new CharacterController(actors, 'girl', { colliders: [] }, { x: 0, z: 0 });
    const girl = actors.girl;
    const boy = actors.boy;
    boy.holder.position.set(4, 0, 0);
    const start = girl.holder.position.clone();
    expect(controller.performReaction('girl', 'smile', { duration: 1 })).toBe(true);
    expect(girl.pose).toBe(REACTION_POSES.smile);
    expect(controller.reactionLocked()).toBe(true);
    expect(girl.holder.rotation.y).toBeCloseTo(Math.PI / 2, 4);
    controller.jump();
    expect(controller.jumping).toBe(false);
    for (let i = 0; i < 20; i++) controller.update(1 / 60, { x: 1, y: 0, run: true }, 0, {});
    expect(Math.hypot(girl.holder.position.x - start.x, girl.holder.position.z - start.z)).toBeLessThan(0.001);
    expect(Math.abs(girl.model.rotation.x) + Math.abs(girl.model.rotation.z)).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) controller.update(1 / 60, { x: 0, y: 0, run: false }, 0, {});
    expect(controller.reactionLocked()).toBe(false);
    expect(girl.pose).toBe('roam');
    expect(girl.model.rotation.x).toBe(0);
    expect(girl.model.rotation.z).toBe(0);
  });

  it('lets the companion hold a live reply facing back toward the sender', () => {
    const actors = { girl: makeActor('girl'), boy: makeActor('boy') };
    const controller = new CharacterController(actors, 'boy', { colliders: [] }, { x: 0, z: 0 });
    const girl = actors.girl;
    const boy = actors.boy;
    girl.holder.position.set(-3, 0, 1);
    expect(controller.performReaction('girl', 'sparkle', { duration: 0.8 })).toBe(true);
    expect(girl.pose).toBe('wave');
    expect(girl.pose).toBe(REACTION_POSES.sparkle);
    expect(girl.holder.rotation.y).toBeCloseTo(Math.atan2(boy.holder.position.x - girl.holder.position.x, boy.holder.position.z - girl.holder.position.z), 4);
    controller.cancelReactions();
    expect(controller.reactionLocked()).toBe(false);
    expect(girl.pose).toBe('roam');
    expect(Object.values(REACTIONS).every((spec) => typeof spec.clip === 'string')).toBe(true);
  });
});

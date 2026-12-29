import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Group } from 'three';

import { CharacterController } from '../../src/characters.js';

const idle = { x: 0, y: 0, run: false };

function makeController(selected = 'boy', position = { x: 20, z: 88 }) {
  const actors = { girl: makeActor('girl'), boy: makeActor('boy') };
  return { actors, controller: new CharacterController(actors, selected, { colliders: [] }, position) };
}

function makeActor(id) {
  return { id, holder: new Group(), model: new Group(), bones: [], pose: 'roam', mixer: { update() {}, stopAllAction() {} }, play(name) { this.pose = name; }, clips: [] };
}

test('both default character land positions remain upright at the origin', () => {
  const { actors, controller } = makeController('girl', { x: 0, z: 0 });
  const player = controller.player;
  const companion = controller.companion;
  for (let i = 0; i < 120; i++) controller.update(1 / 60, idle, 0, {});
  assert.strictEqual(controller.wading, false);
  assert.equal(player.model.rotation.x, 0);
  assert.equal(player.model.rotation.z, 0);
  assert.equal(companion.model.rotation.x, 0);
  assert.equal(player.holder.position.y, 0);
  assert.equal(companion.holder.position.y, 0);
  assert.equal(actors.boy.pose, 'roam');
});

test('wading keeps the male body upright instead of laying him on the ground', () => {
  const { actors, controller } = makeController();
  controller.update(1 / 60, idle, 0, {});
  assert.equal(controller.wading, true);
  assert.equal(actors.boy.model.rotation.x, 0, 'male must not pitch toward the ground while wading');
  assert.equal(actors.boy.model.rotation.y, 0);
  assert.equal(actors.girl.model.rotation.x, 0);
  assert.equal(actors.boy.holder.position.y, -0.34);
  assert.ok(Math.abs(actors.boy.model.rotation.z) < 0.07);
});

test('switching to male clears stale tilt and restores land height', () => {
  const { actors, controller } = makeController('boy', { x: 0, z: 0 });
  actors.boy.model.rotation.set(0.8, 0, 0.06);
  controller.player.holder.position.y = -0.34;
  controller.switch('girl');
  controller.switch('boy');
  assert.equal(actors.boy.model.rotation.x, 0, 'newly selected character must reset its visual pose immediately');
  assert.equal(actors.boy.model.rotation.z, 0);
  assert.equal(actors.girl.model.rotation.x, 0);
  controller.update(1 / 60, idle, 0, {});
  assert.equal(controller.player.holder.position.y, 0);
  assert.equal(controller.wading, false);
});

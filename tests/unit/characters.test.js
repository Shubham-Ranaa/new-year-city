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

test('live partner: remote state drives the companion and remote reactions never freeze the player', () => {
  const { actors, controller } = makeController('boy', { x: 0, z: 0 });
  controller.update(1 / 60, idle, 0, {});
  controller.setRemotePartner(true);
  assert.equal(controller.remotePartner, true);
  const girl = actors.girl;
  assert.ok(Math.hypot(girl.holder.position.x - 1.4, girl.holder.position.z - 1.2) < 0.01, 'partner starts beside the player');

  // Far jump snaps; nearby update glides and switches pose.
  controller.applyRemoteState({ x: 30, y: 0, z: -20, heading: 1.2, pose: 'walk' }, 1 / 60);
  assert.ok(Math.hypot(girl.holder.position.x - 30, girl.holder.position.z + 20) < 0.001);
  assert.equal(girl.pose, 'walk');
  assert.ok(Math.abs(girl.holder.rotation.y - 1.2) < 1e-6);
  controller.applyRemoteState({ x: 31, y: 0, z: -20, heading: 1.2, pose: 'run' }, 0.1);
  assert.ok(girl.holder.position.x > 30 && girl.holder.position.x < 31);
  assert.equal(girl.pose, 'run');

  // The follow AI is off while a real partner is driving: walking away leaves them where their phone says.
  for (let i = 0; i < 30; i += 1) controller.update(1 / 60, { x: 1, y: 0, run: true }, 0, {});
  assert.ok(Math.abs(girl.holder.position.x - controller.player.holder.position.x) > 20);

  // A partner's reaction plays on their character without locking our controls.
  controller.performRemoteReaction('girl', 'heart', { duration: 1.9 });
  assert.equal(controller.reactionLocked(), false);
  controller.update(1 / 60, { x: 1, y: 0, run: true }, 0, {});
  assert.equal(controller.moving, true, 'local player keeps moving during the partner reaction');
  for (let i = 0; i < 130; i += 1) controller.update(1 / 60, idle, 0, {});
  assert.equal(girl.reaction, null);

  // Leaving the room hands the companion back to the follow AI.
  controller.setRemotePartner(false);
  assert.equal(controller.remotePartner, false);
  for (let i = 0; i < 30; i += 1) controller.update(1 / 60, idle, 0, {});
  assert.ok(girl.holder.position.distanceTo(controller.player.holder.position) < 30, 'companion walks back to the player');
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

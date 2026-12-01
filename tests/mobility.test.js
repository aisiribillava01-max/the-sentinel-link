import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../sim/lora.js';
import { createUavMover, createRwpMover } from '../sim/mobility.js';

const AREA = { widthM: 200, lengthM: 1000 };

describe('sim/mobility.js', () => {
  it('keeps static UAV anchored at area center', () => {
    const uav = createUavMover({
      model: 'static',
      area: AREA,
      altitudeM: 60,
      speedMs: 10,
      rng: createRng(1),
    });
    uav.step(500);
    assert.equal(uav.x, 100);
    assert.equal(uav.y, 500);
    assert.equal(uav.z, 60);
  });

  it('sweeps linear UAV back and forth along corridor within bounds', () => {
    const uav = createUavMover({
      model: 'linear',
      area: AREA,
      altitudeM: 60,
      speedMs: 10,
      rng: createRng(1),
    });
    for (let t = 0; t < 300; t += 10) {
      uav.step(10);
      assert.equal(uav.x, 100);
      assert.ok(uav.y >= 50 && uav.y <= 950);
    }
  });

  it('keeps Random Waypoint soldiers and UAV inside [0,200] x [0,1000] deterministically', () => {
    const s1 = createRwpMover({
      widthM: 200,
      lengthM: 1000,
      z: 1.5,
      speedMinMs: 0.97,
      speedMaxMs: 1.81,
      rng: createRng(77),
    });
    const s2 = createRwpMover({
      widthM: 200,
      lengthM: 1000,
      z: 1.5,
      speedMinMs: 0.97,
      speedMaxMs: 1.81,
      rng: createRng(77),
    });

    for (let i = 0; i < 100; i += 1) {
      s1.step(12);
      s2.step(12);
      assert.ok(s1.x >= 0 && s1.x <= 200);
      assert.ok(s1.y >= 0 && s1.y <= 1000);
      assert.ok(s1.speed >= 0.97 && s1.speed <= 1.81);
    }
    assert.equal(s1.x, s2.x);
    assert.equal(s1.y, s2.y);
  });

  it('keeps Gauss-Markov UAV inside bounds for any alpha in [0, 1]', () => {
    for (const alpha of [0, 0.5, 1]) {
      const gm = createUavMover({
        model: 'gauss_markov',
        area: AREA,
        altitudeM: 60,
        speedMs: 12,
        alpha,
        rng: createRng(42),
      });
      for (let i = 0; i < 150; i += 1) {
        gm.step(10);
        assert.ok(gm.x >= 0 && gm.x <= 200);
        assert.ok(gm.y >= 0 && gm.y <= 1000);
      }
    }
  });
});

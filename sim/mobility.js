/**
 * Mobility models for soldier nodes (Random Waypoint) and UAV gateway
 * (Static, Random Waypoint, Linear corridor patrol, Gauss-Markov).
 */

import { gaussianRandom } from './lora.js';

function reflectBoundary(pos, min, max, vel) {
  let p = pos;
  let v = vel;
  if (p < min) {
    p = min + (min - p);
    v = Math.abs(v);
  } else if (p > max) {
    p = max - (p - max);
    v = -Math.abs(v);
  }
  return { pos: Math.min(max, Math.max(min, p)), vel: v };
}

/**
 * Random Waypoint mobility state in a 2D rectangle [0, widthM] x [0, lengthM].
 */
export function createRwpMover({
  x,
  y,
  z = 0,
  widthM,
  lengthM,
  speedMinMs,
  speedMaxMs,
  rng,
}) {
  const pickTarget = () => ({
    tx: rng() * widthM,
    ty: rng() * lengthM,
    speed: speedMinMs + rng() * (speedMaxMs - speedMinMs),
  });

  const initial = pickTarget();
  return {
    type: 'random_waypoint',
    x: x ?? rng() * widthM,
    y: y ?? rng() * lengthM,
    z,
    tx: initial.tx,
    ty: initial.ty,
    speed: initial.speed,
    step(dtSec) {
      let remaining = dtSec;
      while (remaining > 1e-9) {
        const dx = this.tx - this.x;
        const dy = this.ty - this.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-6) {
          const next = pickTarget();
          this.tx = next.tx;
          this.ty = next.ty;
          this.speed = next.speed;
          continue;
        }
        const travel = this.speed * remaining;
        if (travel >= dist) {
          this.x = this.tx;
          this.y = this.ty;
          remaining -= dist / this.speed;
          const next = pickTarget();
          this.tx = next.tx;
          this.ty = next.ty;
          this.speed = next.speed;
        } else {
          const ratio = travel / dist;
          this.x += dx * ratio;
          this.y += dy * ratio;
          remaining = 0;
        }
      }
    },
  };
}

/**
 * Static gateway mobility (fixed at central deployment point).
 */
export function createStaticMover({ x, y, z }) {
  return {
    type: 'static',
    x,
    y,
    z,
    speed: 0,
    step() {},
  };
}

/**
 * Linear corridor patrol along Y-axis at x = widthM / 2.
 * Sweeps back and forth across [marginY, lengthM - marginY] to cover the 200x1000 m strip.
 */
export function createLinearMover({
  widthM,
  lengthM,
  z,
  speedMs,
  marginY = 50,
}) {
  const minY = Math.min(marginY, lengthM * 0.1);
  const maxY = Math.max(lengthM - marginY, lengthM * 0.9);
  let dir = 1;

  return {
    type: 'linear',
    x: widthM / 2,
    y: lengthM / 2,
    z,
    speed: speedMs,
    step(dtSec) {
      let remaining = dtSec;
      while (remaining > 1e-9 && this.speed > 0) {
        const targetY = dir > 0 ? maxY : minY;
        const dist = Math.abs(targetY - this.y);
        const travel = this.speed * remaining;
        if (travel >= dist) {
          this.y = targetY;
          dir *= -1;
          remaining -= dist / this.speed;
        } else {
          this.y += dir * travel;
          remaining = 0;
        }
      }
    },
  };
}

/**
 * Gauss-Markov 2D mobility model with memory parameter alpha in [0, 1].
 * s_t = alpha * s_{t-1} + (1 - alpha) * meanSpeed + sqrt(1 - alpha^2) * sigma_s * G
 * theta_t = alpha * theta_{t-1} + (1 - alpha) * meanAngle + sqrt(1 - alpha^2) * sigma_theta * G
 */
export function createGaussMarkovMover({
  x,
  y,
  z,
  widthM,
  lengthM,
  meanSpeedMs,
  alpha = 0.75,
  speedStdMs = 1.5,
  angleStdRad = 0.5,
  rng,
}) {
  const clampedAlpha = Math.min(1, Math.max(0, alpha));
  let speed = meanSpeedMs;
  let angle = rng() * 2 * Math.PI;
  let meanAngle = angle;

  return {
    type: 'gauss_markov',
    x: x ?? widthM / 2,
    y: y ?? lengthM / 2,
    z,
    get speed() {
      return speed;
    },
    step(dtSec) {
      // Update velocity in 1-second sub-steps for smooth Gauss-Markov correlation
      const stepSize = 1.0;
      let elapsed = 0;
      while (elapsed < dtSec - 1e-9) {
        const dt = Math.min(stepSize, dtSec - elapsed);
        const noiseScale = Math.sqrt(Math.max(0, 1 - clampedAlpha * clampedAlpha));

        speed =
          clampedAlpha * speed +
          (1 - clampedAlpha) * meanSpeedMs +
          noiseScale * speedStdMs * gaussianRandom(rng);
        speed = Math.max(0.5, Math.min(meanSpeedMs * 1.8, speed));

        angle =
          clampedAlpha * angle +
          (1 - clampedAlpha) * meanAngle +
          noiseScale * angleStdRad * gaussianRandom(rng);

        let vx = speed * Math.cos(angle);
        let vy = speed * Math.sin(angle);

        const nextX = reflectBoundary(this.x + vx * dt, 0, widthM, vx);
        const nextY = reflectBoundary(this.y + vy * dt, 0, lengthM, vy);
        this.x = nextX.pos;
        this.y = nextY.pos;

        if (nextX.vel !== vx || nextY.vel !== vy) {
          angle = Math.atan2(nextY.vel, nextX.vel);
          meanAngle = angle;
        }
        elapsed += dt;
      }
    },
  };
}

/**
 * Factory for UAV gateway mobility models.
 */
export function createUavMover({
  model,
  area,
  altitudeM,
  speedMs,
  speedMinMs,
  speedMaxMs,
  alpha,
  rng,
}) {
  const centerX = area.widthM / 2;
  const centerY = area.lengthM / 2;
  const sMin = speedMinMs ?? speedMs;
  const sMax = speedMaxMs ?? speedMs;

  switch (model) {
    case 'static':
      return createStaticMover({ x: centerX, y: centerY, z: altitudeM });
    case 'random_waypoint':
      return createRwpMover({
        x: centerX,
        y: centerY,
        z: altitudeM,
        widthM: area.widthM,
        lengthM: area.lengthM,
        speedMinMs: sMin,
        speedMaxMs: sMax,
        rng,
      });
    case 'linear':
      return createLinearMover({
        widthM: area.widthM,
        lengthM: area.lengthM,
        z: altitudeM,
        speedMs,
      });
    case 'gauss_markov':
      return createGaussMarkovMover({
        x: centerX,
        y: centerY,
        z: altitudeM,
        widthM: area.widthM,
        lengthM: area.lengthM,
        meanSpeedMs: speedMs,
        alpha,
        rng,
      });
    default:
      throw new Error(`Unknown UAV mobility model: ${model}`);
  }
}

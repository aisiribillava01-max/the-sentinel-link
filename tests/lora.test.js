import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SF_SENSITIVITIES_125KHZ,
  computeTimeOnAirSec,
  getSensitivityDbm,
  distance3D,
  computePathLossDb,
  selectAdrSf,
  resolveCollisions,
  computePacketEnergyJ,
  createRng,
} from '../sim/lora.js';

describe('sim/lora.js', () => {
  it('computes Semtech Time-on-Air accurately for SF7 and SF12 (20B, CR 4/8, BW 125 kHz)', () => {
    const toa7 = computeTimeOnAirSec({ sf: 7, payloadBytes: 20, bandwidthHz: 125000, codingRate: 4 });
    const toa12 = computeTimeOnAirSec({ sf: 12, payloadBytes: 20, bandwidthHz: 125000, codingRate: 4 });

    assert.ok(Math.abs(toa7 * 1000 - 78.08) < 0.05, `Expected ~78.08ms, got ${toa7 * 1000}`);
    assert.ok(Math.abs(toa12 * 1000 - 1712.13) < 0.1, `Expected ~1712.13ms, got ${toa12 * 1000}`);
    assert.ok(toa12 > toa7 * 15);
  });

  it('returns exact 125 kHz receiver sensitivities for SF7..SF12', () => {
    assert.equal(getSensitivityDbm(7), -123);
    assert.equal(getSensitivityDbm(8), -126);
    assert.equal(getSensitivityDbm(9), -129);
    assert.equal(getSensitivityDbm(10), -132);
    assert.equal(getSensitivityDbm(11), -134.5);
    assert.equal(getSensitivityDbm(12), -137);
    assert.throws(() => getSensitivityDbm(6));
  });

  it('computes 3D distance and log-distance path loss with shadowing', () => {
    const d = distance3D({ x: 0, y: 0, z: 0 }, { x: 30, y: 40, z: 120 });
    assert.equal(d, 130);

    const cfg = { d0M: 40, plD0Db: 122, exponent: 2.2, shadowingStdDb: 3.5 };
    const det = computePathLossDb(40, cfg, null);
    assert.equal(det.pathLossDb, 122);
    assert.equal(det.shadowingDb, 0);

    const far = computePathLossDb(400, cfg, null);
    assert.ok(Math.abs(far.pathLossDb - 144) < 0.01);

    const rng = createRng(123);
    const shadowed = computePathLossDb(200, cfg, rng);
    assert.notEqual(shadowed.shadowingDb, 0);
  });

  it('selects lowest valid SF via ADR with link margin', () => {
    const phyConfig = {
      sfMin: 7,
      sfMax: 12,
      sensitivitiesDbm: SF_SENSITIVITIES_125KHZ,
      pathLoss: { d0M: 40, plD0Db: 122, exponent: 2.2 },
      adrMarginDb: 6,
    };
    const sfNear = selectAdrSf({
      txPos: { x: 100, y: 500, z: 1.5 },
      rxPos: { x: 100, y: 500, z: 60 },
      txPowerDbm: 14,
      phyConfig,
    });
    const sfFar = selectAdrSf({
      txPos: { x: 100, y: 50, z: 1.5 },
      rxPos: { x: 100, y: 950, z: 60 },
      txPowerDbm: 14,
      phyConfig,
    });
    assert.equal(sfNear, 7);
    assert.ok(sfFar >= 11);
  });

  it('detects same-channel same-SF collisions and supports capture effect', () => {
    const recs = [
      { id: 'A', channel: 868.1, sf: 7, startSec: 10.0, endSec: 10.1, rssiDbm: -100 },
      { id: 'B', channel: 868.1, sf: 7, startSec: 10.05, endSec: 10.15, rssiDbm: -110 },
      { id: 'C', channel: 868.1, sf: 8, startSec: 10.05, endSec: 10.2, rssiDbm: -115 },
    ];
    const noCap = resolveCollisions(recs, { captureEffect: false });
    assert.equal(noCap.get('A').collided, true);
    assert.equal(noCap.get('B').collided, true);
    assert.equal(noCap.get('C').collided, false);

    const withCap = resolveCollisions(recs, { captureEffect: true, captureThresholdDb: 6 });
    assert.equal(withCap.get('A').collided, false);
    assert.equal(withCap.get('B').collided, true);
  });

  it('computes node energy E = Ptx*ttx + Prx*trx', () => {
    const e = computePacketEnergyJ({ tTxSec: 0.1, tRxSec: 0.05, pTxWatts: 0.145, pRxWatts: 0.04 });
    assert.ok(Math.abs(e - 0.0165) < 1e-9);
  });
});

/**
 * Simulated LoRaWAN PHY layer (Semtech ToA, 3D log-distance path loss + shadowing,
 * SF sensitivity, ADR, collision detection, downlink ACK, and node energy model).
 */

export const SF_SENSITIVITIES_125KHZ = Object.freeze({
  7: -123.0,
  8: -126.0,
  9: -129.0,
  10: -132.0,
  11: -134.5,
  12: -137.0,
});

/**
 * Mulberry32 deterministic PRNG for reproducible simulation runs.
 * @param {number} seed
 * @returns {() => number} Uniform float in [0, 1)
 */
export function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Standard normal N(0, 1) variate via Box-Muller transform.
 * @param {() => number} rng
 * @returns {number}
 */
export function gaussianRandom(rng) {
  const u1 = Math.max(rng(), 1e-12);
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Semtech LoRa Time-on-Air formula (SX1276 / AN1200.13).
 * @param {object} params
 * @param {number} params.sf Spreading factor (7..12)
 * @param {number} [params.payloadBytes=20]
 * @param {number} [params.bandwidthHz=125000]
 * @param {number} [params.codingRate=4] 1=4/5 .. 4=4/8
 * @param {number} [params.preambleSymbols=8]
 * @param {boolean} [params.crc=true]
 * @param {boolean} [params.explicitHeader=true]
 * @returns {number} Time-on-air in seconds
 */
export function computeTimeOnAirSec({
  sf,
  payloadBytes = 20,
  bandwidthHz = 125000,
  codingRate = 4,
  preambleSymbols = 8,
  crc = true,
  explicitHeader = true,
}) {
  const tSym = Math.pow(2, sf) / bandwidthHz;
  const de = sf >= 11 && bandwidthHz <= 125000 ? 1 : 0;
  const h = explicitHeader ? 0 : 1;
  const crcBit = crc ? 1 : 0;

  const numerator = 8 * payloadBytes - 4 * sf + 28 + 16 * crcBit - 20 * h;
  const denominator = 4 * (sf - 2 * de);
  const payloadSymbNb = 8 + Math.max(Math.ceil(numerator / denominator) * (codingRate + 4), 0);

  const tPreamble = (preambleSymbols + 4.25) * tSym;
  const tPayload = payloadSymbNb * tSym;
  return tPreamble + tPayload;
}

/**
 * Receiver sensitivity in dBm for a given SF at 125 kHz.
 * @param {number} sf
 * @param {Record<string|number, number>} [table]
 * @returns {number}
 */
export function getSensitivityDbm(sf, table = SF_SENSITIVITIES_125KHZ) {
  const val = table[sf] ?? table[String(sf)];
  if (typeof val !== 'number') {
    throw new Error(`Unsupported spreading factor: ${sf}`);
  }
  return val;
}

/**
 * 3D Euclidean distance in meters between two 3D points.
 */
export function distance3D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Log-distance path loss with 3D distance and optional log-normal shadowing.
 * PL(d) = PL(d0) + 10 * n * log10(max(d, d0) / d0) + X_sigma
 * @param {number} distM
 * @param {object} pathLossCfg
 * @param {() => number} [rng]
 * @returns {{ pathLossDb: number, shadowingDb: number }}
 */
export function computePathLossDb(distM, pathLossCfg, rng = null) {
  const { d0M, plD0Db, exponent, shadowingStdDb = 0 } = pathLossCfg;
  const effectiveD = Math.max(distM, d0M);
  const deterministicLoss = plD0Db + 10 * exponent * Math.log10(effectiveD / d0M);
  const shadowingDb = rng && shadowingStdDb > 0 ? gaussianRandom(rng) * shadowingStdDb : 0;
  return {
    pathLossDb: deterministicLoss + shadowingDb,
    shadowingDb,
  };
}

/**
 * Compute RSSI, SNR, and sensitivity check for a single link.
 */
export function evaluateLink({
  txPos,
  rxPos,
  txPowerDbm,
  sf,
  phyConfig,
  rng = null,
}) {
  const distM = distance3D(txPos, rxPos);
  const { pathLossDb } = computePathLossDb(distM, phyConfig.pathLoss, rng);
  const rssiDbm = txPowerDbm - pathLossDb;
  const sensitivityDbm = getSensitivityDbm(sf, phyConfig.sensitivitiesDbm);
  const snrDb = rssiDbm - (phyConfig.pathLoss.noiseFloorDbm ?? -117);
  const aboveSensitivity = rssiDbm >= sensitivityDbm;
  return {
    distM,
    pathLossDb,
    rssiDbm,
    snrDb,
    sensitivityDbm,
    aboveSensitivity,
  };
}

/**
 * Simple ADR: select lowest SF (sfMin..sfMax) whose sensitivity + margin <= expected RSSI.
 * Uses deterministic path loss (without random shadowing) to mimic link-margin estimation.
 */
export function selectAdrSf({
  txPos,
  rxPos,
  txPowerDbm,
  phyConfig,
  marginDb = phyConfig.adrMarginDb ?? 6,
}) {
  const distM = distance3D(txPos, rxPos);
  const { pathLossDb } = computePathLossDb(distM, phyConfig.pathLoss, null);
  const expectedRssi = txPowerDbm - pathLossDb;
  const sfMin = phyConfig.sfMin ?? 7;
  const sfMax = phyConfig.sfMax ?? 12;

  for (let sf = sfMin; sf <= sfMax; sf += 1) {
    const sens = getSensitivityDbm(sf, phyConfig.sensitivitiesDbm);
    if (expectedRssi >= sens + marginDb) {
      return sf;
    }
  }
  return sfMax;
}

/**
 * Resolve collisions at a single gateway across a set of heard transmissions.
 * Two packets collide if they share channel and SF and their [start, end] windows overlap.
 * Optional capture effect: a packet survives if its RSSI exceeds every overlapping
 * packet's RSSI by at least `captureThresholdDb`.
 *
 * @param {Array<{id: string, channel: number, sf: number, startSec: number, endSec: number, rssiDbm: number}>} receptions
 * @param {object} opts
 * @param {boolean} [opts.captureEffect=false]
 * @param {number} [opts.captureThresholdDb=6]
 * @returns {Map<string, { collided: boolean, survivors: number }>}
 */
export function resolveCollisions(receptions, { captureEffect = false, captureThresholdDb = 6 } = {}) {
  const outcomes = new Map();
  // Group by (channel, sf) and sweep sorted by startSec
  const groups = new Map();
  for (const rec of receptions) {
    const key = `${rec.channel}:${rec.sf}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(rec);
  }

  for (const list of groups.values()) {
    list.sort((a, b) => a.startSec - b.startSec);
    for (let i = 0; i < list.length; i += 1) {
      const target = list[i];
      let collided = false;

      // Check backward overlaps
      for (let j = i - 1; j >= 0; j -= 1) {
        const other = list[j];
        if (other.endSec <= target.startSec) {
          // Since earlier packets could still have longer ToA, keep checking slightly or check all;
          // max LoRa ToA is < 3s, so break only if start difference > 5s.
          if (target.startSec - other.startSec > 5) break;
          continue;
        }
        if (!captureEffect || target.rssiDbm < other.rssiDbm + captureThresholdDb) {
          collided = true;
          break;
        }
      }

      // Check forward overlaps if not already collided
      if (!collided) {
        for (let j = i + 1; j < list.length; j += 1) {
          const other = list[j];
          if (other.startSec >= target.endSec) break;
          if (!captureEffect || target.rssiDbm < other.rssiDbm + captureThresholdDb) {
            collided = true;
            break;
          }
        }
      }

      outcomes.set(target.id, { collided });
    }
  }

  return outcomes;
}

/**
 * Node energy consumption for one uplink + optional RX window / ACK reception.
 * E = P_tx * t_tx + P_rx * t_rx (Joules)
 */
export function computePacketEnergyJ({ tTxSec, tRxSec, pTxWatts, pRxWatts }) {
  return pTxWatts * tTxSec + pRxWatts * tRxSec;
}

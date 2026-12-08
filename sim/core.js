/**
 * Unified LoRaWAN simulation core used by both BATCH experiments and LIVE streaming.
 * No separate data path: both modes call createSimulation() and process identical PHY/MAC events.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  createRng,
  computeTimeOnAirSec,
  evaluateLink,
  selectAdrSf,
  computePacketEnergyJ,
} from './lora.js';
import { createRwpMover, createUavMover } from './mobility.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CONFIG = JSON.parse(
  readFileSync(join(__dirname, 'config.json'), 'utf8')
);

/**
 * Minimal binary min-heap for discrete-event scheduling by timestamp.
 */
class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  peek() {
    return this.items[0];
  }
  push(item) {
    this.items.push(item);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.items[parent].time <= this.items[idx].time) break;
      [this.items[parent], this.items[idx]] = [this.items[idx], this.items[parent]];
      idx = parent;
    }
  }
  pop() {
    if (this.items.length === 0) return null;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let idx = 0;
      const len = this.items.length;
      while (true) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && this.items[left].time < this.items[smallest].time) smallest = left;
        if (right < len && this.items[right].time < this.items[smallest].time) smallest = right;
        if (smallest === idx) break;
        [this.items[idx], this.items[smallest]] = [this.items[smallest], this.items[idx]];
        idx = smallest;
      }
    }
    return top;
  }
}

const CALLSIGNS = [
  'ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL',
  'INDIA', 'JULIET', 'KILO', 'LIMA', 'MIKE', 'NOVEMBER', 'OSCAR', 'PAPA',
];

function makeVitals(rng, abnormal, isSos) {
  if (isSos) {
    return {
      heartRate: Math.round(138 + rng() * 35),
      spo2: Math.round(84 + rng() * 7),
      tempC: Number((38.2 + rng() * 1.4).toFixed(1)),
      status: 'SOS',
    };
  }
  if (abnormal) {
    return {
      heartRate: Math.round(118 + rng() * 24),
      spo2: Math.round(89 + rng() * 5),
      tempC: Number((37.9 + rng() * 1.0).toFixed(1)),
      status: 'ABNORMAL',
    };
  }
  return {
    heartRate: Math.round(64 + rng() * 26),
    spo2: Math.round(96 + rng() * 4),
    tempC: Number((36.4 + rng() * 0.8).toFixed(1)),
    status: 'NORMAL',
  };
}

/**
 * Create a simulation instance.
 * @param {object} [userOpts]
 */
export function createSimulation(userOpts = {}) {
  const cfg = DEFAULT_CONFIG;
  const opts = {
    seed: cfg.simulation.baseSeed,
    numNodes: 100,
    durationSec: cfg.simulation.durationSec,
    intervalSec: cfg.simulation.defaultIntervalSec,
    uavModel: cfg.mobility.uavDefaultModel,
    uavAltitudeM: cfg.mobility.uavDefaultAltitudeM,
    uavSpeedMs: cfg.mobility.uavDefaultSpeedMs,
    uavSpeedMinMs: cfg.mobility.uavSpeedMinMs,
    uavSpeedMaxMs: cfg.mobility.uavSpeedMaxMs,
    gaussMarkovAlpha: cfg.mobility.gaussMarkovAlpha,
    adaptiveInterval: false,
    normalIntervalSec: cfg.sentinelAdditions.adaptiveNormalIntervalSec,
    emergencyIntervalSec: cfg.sentinelAdditions.adaptiveEmergencyIntervalSec,
    sosAckRetransmit: false,
    sosMaxRetries: cfg.sentinelAdditions.sosMaxRetries,
    sosBackoffMinSec: cfg.sentinelAdditions.sosBackoffMinSec,
    sosBackoffMaxSec: cfg.sentinelAdditions.sosBackoffMaxSec,
    storeAndForward: false,
    storeAndForwardMaxBuffer: cfg.sentinelAdditions.storeAndForwardMaxBuffer,
    redundantGateway: false,
    uavFailed: false,
    towerFailed: false,
    captureEffect: cfg.phy.captureEffect,
    captureThresholdDb: cfg.phy.captureThresholdDb,
    dutyCycleEnforced: cfg.phy.dutyCycleEnforced,
    dutyCycleMax: cfg.phy.dutyCycleMax,
    abnormalVitalProbPerHour: 0,
    autoSosProbPerHour: 0,
    injectSosCount: 0,
    onPacketResolved: null,
    ...userOpts,
  };

  const rng = createRng(opts.seed);
  const phy = {
    ...cfg.phy,
    captureEffect: opts.captureEffect,
    captureThresholdDb: opts.captureThresholdDb,
  };

  const area = cfg.area;
  let uavMover = createUavMover({
    model: opts.uavModel,
    area,
    altitudeM: opts.uavAltitudeM,
    speedMs: opts.uavSpeedMs,
    speedMinMs: opts.uavSpeedMinMs,
    speedMaxMs: opts.uavSpeedMaxMs,
    alpha: opts.gaussMarkovAlpha,
    rng,
  });
  let uavLastMoveSec = 0;

  const fixedTower = {
    id: cfg.mobility.fixedTower.id,
    x: cfg.mobility.fixedTower.x,
    y: cfg.mobility.fixedTower.y,
    z: cfg.mobility.fixedTower.z,
  };

  const nodes = [];
  for (let i = 0; i < opts.numNodes; i += 1) {
    const mover = createRwpMover({
      widthM: area.widthM,
      lengthM: area.lengthM,
      z: cfg.mobility.soldierHeightM,
      speedMinMs: cfg.mobility.soldierSpeedMinMs,
      speedMaxMs: cfg.mobility.soldierSpeedMaxMs,
      rng,
    });
    const baseInterval = opts.adaptiveInterval ? opts.normalIntervalSec : opts.intervalSec;
    const callsign = `${CALLSIGNS[i % CALLSIGNS.length]}-${String(Math.floor(i / CALLSIGNS.length) + 1).padStart(2, '0')}`;
    nodes.push({
      index: i,
      id: `SLD-${String(i + 1).padStart(3, '0')}`,
      callsign,
      unit: `SQUAD-${(i % 4) + 1}`,
      mission: 'PERIMETER PATROL',
      mover,
      lastMoveSec: 0,
      seq: 0,
      sf: 7,
      baseIntervalSec: baseInterval,
      currentIntervalSec: baseInterval,
      dutyCycleFreeSec: 0,
      abnormal: false,
      sosActive: false,
      sosIncidentId: null,
      sosAttempt: 0,
      sosStartSec: 0,
      energyJ: 0,
      radioSilent: false,
      sfBuffer: [],
      vitals: makeVitals(rng, false, false),
    });
  }

  const heap = new MinHeap();
  // Stagger initial transmissions uniformly across [1, baseInterval] to avoid synchronized t=0 storm
  for (const node of nodes) {
    const firstTx = 1 + rng() * node.baseIntervalSec;
    heap.push({ type: 'TX', time: firstTx, nodeIndex: node.index, isSosRetry: false });
  }

  // Optional deterministic SOS injections for batch SOS evaluation
  if (opts.injectSosCount > 0) {
    for (let k = 0; k < opts.injectSosCount; k += 1) {
      const nodeIdx = Math.floor((k / opts.injectSosCount) * nodes.length) % nodes.length;
      const sosTime = 120 + rng() * Math.max(60, opts.durationSec - 600);
      heap.push({ type: 'SOS_TRIGGER', time: sosTime, nodeIndex: nodeIdx });
    }
  }

  let simTimeSec = 0;
  let packetCounter = 0;
  let sosCounter = 0;
  const gatewayPending = new Map(); // gwId -> Array<{ packetId, channel, sf, startSec, endSec, rssiDbm }>

  const metrics = {
    generatedPackets: 0,
    deliveredPackets: 0,
    totalReceptions: 0,
    uniqueDeliveredWithMultiGw: 0,
    collidedReceptions: 0,
    belowSensitivityDrops: 0,
    rssiSum: 0,
    rssiCount: 0,
    sosTriggered: 0,
    sosDelivered: 0,
    sosAcked: 0,
    sosFailed: 0,
    sosLatencySumSec: 0,
    sosAckLatencySumSec: 0,
    bufferedPackets: 0,
    forwardedPackets: 0,
    bufferDropped: 0,
  };

  function getActiveGateways(atTimeSec) {
    if (atTimeSec > uavLastMoveSec) {
      uavMover.step(atTimeSec - uavLastMoveSec);
      uavLastMoveSec = atTimeSec;
    }
    const list = [];
    if (!opts.uavFailed) {
      list.push({
        id: 'GW-UAV-01',
        type: 'uav',
        x: uavMover.x,
        y: uavMover.y,
        z: uavMover.z,
      });
    }
    if (opts.redundantGateway && !opts.towerFailed) {
      list.push({
        id: fixedTower.id,
        type: 'tower',
        x: fixedTower.x,
        y: fixedTower.y,
        z: fixedTower.z,
      });
    }
    return list;
  }

  function advanceNode(node, atTimeSec) {
    if (atTimeSec > node.lastMoveSec) {
      node.mover.step(atTimeSec - node.lastMoveSec);
      node.lastMoveSec = atTimeSec;
    }
  }

  function pruneGatewayPending(cutoffSec) {
    for (const [gwId, list] of gatewayPending.entries()) {
      if (list.length === 0) continue;
      // Fast path: skip allocation if oldest item is still inside window
      if (list[0].endSec > cutoffSec && list.length < 32) continue;
      const filtered = list.filter((rec) => rec.endSec > cutoffSec);
      gatewayPending.set(gwId, filtered);
    }
  }

  function triggerAbnormalVitalsOnNode(nodeIndex, atTimeSec = simTimeSec) {
    const node = nodes[nodeIndex];
    if (!node) return false;
    node.abnormal = true;
    node.vitals = makeVitals(rng, true, false);
    if (opts.adaptiveInterval) {
      node.currentIntervalSec = opts.emergencyIntervalSec;
    }
    heap.push({
      type: 'TX',
      time: atTimeSec + 0.05,
      nodeIndex: node.index,
      isSosRetry: false,
    });
    return true;
  }

  function setNodeRadioSilent(nodeId, silent = true) {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return false;
    node.radioSilent = Boolean(silent);
    if (!node.radioSilent) {
      heap.push({
        type: 'TX',
        time: simTimeSec + 0.1,
        nodeIndex: node.index,
        isSosRetry: false,
      });
    }
    return true;
  }

  function resolveSosOnNode(nodeId) {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return false;
    node.sosActive = false;
    node.sosFirstDelivered = false;
    node.abnormal = false;
    node.currentIntervalSec = node.baseIntervalSec;
    node.vitals = makeVitals(rng, false, false);
    return true;
  }

  function triggerSosOnNode(nodeIndex, atTimeSec = simTimeSec) {
    const node = nodes[nodeIndex];
    if (!node) return null;
    sosCounter += 1;
    node.sosActive = true;
    node.abnormal = true;
    node.sosIncidentId = `SOS-${String(sosCounter).padStart(4, '0')}`;
    node.sosAttempt = 0;
    node.sosStartSec = atTimeSec;
    node.vitals = makeVitals(rng, true, true);
    if (opts.adaptiveInterval) {
      node.currentIntervalSec = opts.emergencyIntervalSec;
    }
    metrics.sosTriggered += 1;
    heap.push({
      type: 'TX',
      time: atTimeSec + 0.05,
      nodeIndex: node.index,
      isSosRetry: false,
      incidentId: node.sosIncidentId,
    });
    return node.sosIncidentId;
  }

  function handleTxEvent(event) {
    const t = event.time;
    const node = nodes[event.nodeIndex];
    advanceNode(node, t);

    if (node.radioSilent) {
      if (!event.isSosRetry) {
        const nextTime = t + node.currentIntervalSec;
        if (nextTime <= opts.durationSec) {
          heap.push({ type: 'TX', time: nextTime, nodeIndex: node.index, isSosRetry: false });
        }
      }
      return;
    }

    const gateways = getActiveGateways(t);

    // Duty-cycle check (EU868 1% optional)
    if (opts.dutyCycleEnforced && t < node.dutyCycleFreeSec) {
      heap.push({ ...event, time: node.dutyCycleFreeSec });
      return;
    }

    // Stochastic abnormal vitals / SOS in live or stochastic experiments
    if (!node.sosActive && opts.autoSosProbPerHour > 0) {
      const pSos = 1 - Math.exp(-(opts.autoSosProbPerHour * node.currentIntervalSec) / 3600);
      if (rng() < pSos) {
        sosCounter += 1;
        node.sosActive = true;
        node.abnormal = true;
        node.sosIncidentId = `SOS-${String(sosCounter).padStart(4, '0')}`;
        node.sosAttempt = 0;
        node.sosStartSec = t;
        metrics.sosTriggered += 1;
        if (opts.adaptiveInterval) {
          node.currentIntervalSec = opts.emergencyIntervalSec;
        }
      }
    }
    if (!node.sosActive && opts.abnormalVitalProbPerHour > 0) {
      const pAbn = 1 - Math.exp(-(opts.abnormalVitalProbPerHour * node.currentIntervalSec) / 3600);
      if (rng() < pAbn) {
        node.abnormal = true;
        if (opts.adaptiveInterval) {
          node.currentIntervalSec = opts.emergencyIntervalSec;
        }
      }
    }

    node.vitals = makeVitals(rng, node.abnormal, node.sosActive);

    // Choose nearest active gateway for ADR estimation (or UAV position if all failed)
    let adrTarget = gateways[0];
    if (!adrTarget) {
      adrTarget = { x: uavMover.x, y: uavMover.y, z: uavMover.z };
    } else if (gateways.length > 1) {
      let bestDist = Infinity;
      for (const gw of gateways) {
        const d = Math.hypot(node.mover.x - gw.x, node.mover.y - gw.y, node.mover.z - gw.z);
        if (d < bestDist) {
          bestDist = d;
          adrTarget = gw;
        }
      }
    }

    const sf = selectAdrSf({
      txPos: node.mover,
      rxPos: adrTarget,
      txPowerDbm: phy.txPowerDbm,
      phyConfig: phy,
    });
    node.sf = sf;

    const channel = phy.channels[Math.floor(rng() * phy.channels.length)];
    const toaSec = computeTimeOnAirSec({
      sf,
      payloadBytes: phy.payloadBytes,
      bandwidthHz: phy.bandwidthHz,
      codingRate: phy.codingRate,
      preambleSymbols: phy.preambleSymbols,
      crc: phy.crc,
      explicitHeader: phy.explicitHeader,
    });

    if (opts.dutyCycleEnforced) {
      node.dutyCycleFreeSec = t + toaSec / opts.dutyCycleMax - toaSec;
    }

    const isSos = node.sosActive;
    if (isSos) {
      node.sosAttempt += 1;
    }
    node.seq += 1;
    packetCounter += 1;
    metrics.generatedPackets += 1;

    const packet = {
      packetId: `PKT-${opts.seed}-${packetCounter}`,
      nodeId: node.id,
      nodeIndex: node.index,
      callsign: node.callsign,
      unit: node.unit,
      mission: node.mission,
      seq: node.seq,
      sf,
      channel,
      startSec: t,
      endSec: t + toaSec,
      toaSec,
      intervalSec: node.currentIntervalSec,
      isSos,
      abnormal: node.abnormal,
      incidentId: node.sosIncidentId,
      sosAttempt: isSos ? node.sosAttempt : 0,
      sosStartSec: node.sosStartSec,
      nodePos: { x: node.mover.x, y: node.mover.y, z: node.mover.z },
      vitals: { ...node.vitals },
      heardBy: [],
    };

    for (const gw of gateways) {
      const link = evaluateLink({
        txPos: packet.nodePos,
        rxPos: gw,
        txPowerDbm: phy.txPowerDbm,
        sf,
        phyConfig: phy,
        rng,
      });
      if (link.aboveSensitivity) {
        const rec = {
          packetId: packet.packetId,
          gatewayId: gw.id,
          gatewayType: gw.type,
          channel,
          sf,
          startSec: packet.startSec,
          endSec: packet.endSec,
          rssiDbm: link.rssiDbm,
          snrDb: link.snrDb,
          distM: link.distM,
          gwPos: { x: gw.x, y: gw.y, z: gw.z },
        };
        packet.heardBy.push(rec);
        if (!gatewayPending.has(gw.id)) gatewayPending.set(gw.id, []);
        gatewayPending.get(gw.id).push(rec);
      } else {
        metrics.belowSensitivityDrops += 1;
      }
    }

    heap.push({
      type: 'RESOLVE_TX',
      time: packet.endSec + 1e-6,
      packet,
    });

    // Schedule next periodic uplink (unless this was an extra SOS retry while periodic already queued)
    if (!event.isSosRetry) {
      const nextTime = t + node.currentIntervalSec;
      if (nextTime <= opts.durationSec) {
        heap.push({
          type: 'TX',
          time: nextTime,
          nodeIndex: node.index,
          isSosRetry: false,
        });
      }
    }
  }

  function hasCollisionAtGateway(rec) {
    const list = gatewayPending.get(rec.gatewayId) || [];
    for (const other of list) {
      if (other.packetId === rec.packetId) continue;
      if (other.channel !== rec.channel || other.sf !== rec.sf) continue;
      const overlaps = other.startSec < rec.endSec && other.endSec > rec.startSec;
      if (!overlaps) continue;
      if (!phy.captureEffect || rec.rssiDbm < other.rssiDbm + phy.captureThresholdDb) {
        return true;
      }
    }
    return false;
  }

  function handleResolveTx(event) {
    const packet = event.packet;
    const node = nodes[packet.nodeIndex];
    const survivingReceptions = [];

    for (const rec of packet.heardBy) {
      const collided = hasCollisionAtGateway(rec);
      rec.collided = collided;
      if (collided) {
        metrics.collidedReceptions += 1;
      } else {
        survivingReceptions.push(rec);
        metrics.totalReceptions += 1;
        metrics.rssiSum += rec.rssiDbm;
        metrics.rssiCount += 1;
      }
    }

    const delivered = survivingReceptions.length > 0;
    if (delivered) {
      metrics.deliveredPackets += 1;
      if (survivingReceptions.length > 1) {
        metrics.uniqueDeliveredWithMultiGw += 1;
      }
    }

    // Evaluate ACK downlink from strongest surviving gateway using same link model
    let acked = false;
    let ackToaSec = 0;
    if (delivered) {
      const bestGw = survivingReceptions.reduce((a, b) => (b.rssiDbm > a.rssiDbm ? b : a));
      const ackTime = packet.endSec + cfg.sentinelAdditions.ackDelaySec;
      advanceNode(node, ackTime);
      const ackLink = evaluateLink({
        txPos: bestGw.gwPos,
        rxPos: node.mover,
        txPowerDbm: phy.txPowerDbm,
        sf: packet.sf,
        phyConfig: phy,
        rng,
      });
      if (ackLink.aboveSensitivity) {
        acked = true;
        ackToaSec = computeTimeOnAirSec({
          sf: packet.sf,
          payloadBytes: cfg.sentinelAdditions.ackPayloadBytes,
          bandwidthHz: phy.bandwidthHz,
          codingRate: phy.codingRate,
          preambleSymbols: phy.preambleSymbols,
          crc: phy.crc,
          explicitHeader: phy.explicitHeader,
        });
      }
    }

    const rxTimeSec = acked
      ? cfg.energy.rxWindowListenSec + ackToaSec
      : cfg.energy.rxWindowListenSec;

    node.energyJ += computePacketEnergyJ({
      tTxSec: packet.toaSec,
      tRxSec: rxTimeSec,
      pTxWatts: cfg.energy.pTxWatts,
      pRxWatts: cfg.energy.pRxWatts,
    });

    // Handle SOS & Adaptive Interval state transitions
    if (packet.isSos && node.sosActive && node.sosIncidentId === packet.incidentId) {
      if (delivered && !node.sosFirstDelivered) {
        node.sosFirstDelivered = true;
        metrics.sosDelivered += 1;
        metrics.sosLatencySumSec += packet.endSec - packet.sosStartSec;
      }

      if (opts.sosAckRetransmit) {
        if (acked) {
          metrics.sosAcked += 1;
          metrics.sosAckLatencySumSec +=
            packet.endSec + cfg.sentinelAdditions.ackDelaySec + ackToaSec - packet.sosStartSec;
          node.sosActive = false;
          node.sosFirstDelivered = false;
          node.abnormal = false;
          node.currentIntervalSec = node.baseIntervalSec;
        } else if (packet.sosAttempt < opts.sosMaxRetries) {
          const backoff =
            opts.sosBackoffMinSec +
            rng() * (opts.sosBackoffMaxSec - opts.sosBackoffMinSec);
          const retryTime = packet.endSec + cfg.sentinelAdditions.ackDelaySec + backoff;
          if (retryTime <= opts.durationSec) {
            heap.push({
              type: 'TX',
              time: retryTime,
              nodeIndex: node.index,
              isSosRetry: true,
              incidentId: node.sosIncidentId,
            });
          }
        } else {
          metrics.sosFailed += 1;
          node.sosActive = false;
          node.sosFirstDelivered = false;
          node.currentIntervalSec = node.baseIntervalSec;
        }
      } else {
        // Unacknowledged single-shot SOS (baseline comparison)
        node.sosActive = false;
        node.sosFirstDelivered = false;
      }
    } else if (node.abnormal && !node.sosActive && opts.adaptiveInterval && acked) {
      node.abnormal = false;
      node.currentIntervalSec = node.baseIntervalSec;
    }

    pruneGatewayPending(event.time - 5.0);

    if (typeof opts.onPacketResolved === 'function') {
      opts.onPacketResolved({
        packet,
        delivered,
        acked,
        survivingReceptions,
        simTimeSec: event.time,
      });
    }

    // Store-and-forward: buffer undelivered packets when out of range/outage,
    // and flush buffered backlog once a gateway link succeeds.
    if (!delivered && opts.storeAndForward) {
      if (node.sfBuffer.length >= opts.storeAndForwardMaxBuffer) {
        node.sfBuffer.shift();
        metrics.bufferDropped += 1;
      }
      node.sfBuffer.push({
        packetId: packet.packetId,
        seq: packet.seq,
        sf: packet.sf,
        channel: packet.channel,
        toaSec: packet.toaSec,
        intervalSec: packet.intervalSec,
        isSos: packet.isSos,
        abnormal: packet.abnormal,
        incidentId: packet.incidentId,
        sosAttempt: packet.sosAttempt,
        nodePos: { ...packet.nodePos },
        vitals: { ...packet.vitals },
        originSimTimeSec: packet.startSec,
      });
      metrics.bufferedPackets += 1;
    } else if (delivered && opts.storeAndForward && node.sfBuffer.length > 0) {
      const drained = node.sfBuffer.splice(0, node.sfBuffer.length);
      for (const item of drained) {
        metrics.forwardedPackets += 1;
        metrics.deliveredPackets += 1;
        if (typeof opts.onPacketResolved === 'function') {
          opts.onPacketResolved({
            packet: {
              ...item,
              nodeId: node.id,
              nodeIndex: node.index,
              callsign: node.callsign,
              unit: node.unit,
              mission: node.mission,
              forwardedFromBuffer: true,
              forwardDelaySec: Number((event.time - item.originSimTimeSec).toFixed(2)),
            },
            delivered: true,
            acked,
            survivingReceptions,
            simTimeSec: event.time,
          });
        }
      }
    }
  }

  function step(dtSec) {
    const targetTime = Math.min(simTimeSec + dtSec, opts.durationSec);
    while (heap.size > 0 && heap.peek().time <= targetTime) {
      const ev = heap.pop();
      simTimeSec = ev.time;
      if (ev.type === 'TX') {
        handleTxEvent(ev);
      } else if (ev.type === 'RESOLVE_TX') {
        handleResolveTx(ev);
      } else if (ev.type === 'SOS_TRIGGER') {
        triggerSosOnNode(ev.nodeIndex, ev.time);
      }
    }
    simTimeSec = targetTime;
    // Sync all movers to targetTime so live map coordinates are continuous
    if (targetTime > uavLastMoveSec) {
      uavMover.step(targetTime - uavLastMoveSec);
      uavLastMoveSec = targetTime;
    }
    for (const node of nodes) {
      advanceNode(node, targetTime);
    }
    return simTimeSec;
  }

  function runToEnd() {
    while (heap.size > 0 && heap.peek().time <= opts.durationSec) {
      const ev = heap.pop();
      simTimeSec = ev.time;
      if (ev.type === 'TX') {
        handleTxEvent(ev);
      } else if (ev.type === 'RESOLVE_TX') {
        handleResolveTx(ev);
      } else if (ev.type === 'SOS_TRIGGER') {
        triggerSosOnNode(ev.nodeIndex, ev.time);
      }
    }
    simTimeSec = opts.durationSec;
    return getMetrics();
  }

  function getMetrics() {
    const totalEnergyJ = nodes.reduce((sum, n) => sum + n.energyJ, 0);
    const totalReceptionsAttempted = metrics.totalReceptions + metrics.collidedReceptions;
    return {
      seed: opts.seed,
      numNodes: opts.numNodes,
      uavModel: opts.uavModel,
      uavAltitudeM: opts.uavAltitudeM,
      uavSpeedMs: opts.uavSpeedMs,
      intervalSec: opts.adaptiveInterval ? opts.normalIntervalSec : opts.intervalSec,
      generatedPackets: metrics.generatedPackets,
      deliveredPackets: metrics.deliveredPackets,
      der: metrics.generatedPackets > 0 ? metrics.deliveredPackets / metrics.generatedPackets : 0,
      avgRssiDbm: metrics.rssiCount > 0 ? metrics.rssiSum / metrics.rssiCount : null,
      energyPerNodeJ: opts.numNodes > 0 ? totalEnergyJ / opts.numNodes : 0,
      collisionCount: metrics.collidedReceptions,
      collisionProb:
        totalReceptionsAttempted > 0 ? metrics.collidedReceptions / totalReceptionsAttempted : 0,
      belowSensitivityDrops: metrics.belowSensitivityDrops,
      uniqueDeliveredWithMultiGw: metrics.uniqueDeliveredWithMultiGw,
      sosTriggered: metrics.sosTriggered,
      sosDelivered: metrics.sosDelivered,
      sosAcked: metrics.sosAcked,
      sosFailed: metrics.sosFailed,
      sosDeliveryRate: metrics.sosTriggered > 0 ? metrics.sosDelivered / metrics.sosTriggered : 1,
      sosAckRate: metrics.sosTriggered > 0 ? metrics.sosAcked / metrics.sosTriggered : 1,
      avgSosLatencySec:
        metrics.sosDelivered > 0 ? metrics.sosLatencySumSec / metrics.sosDelivered : 0,
      avgSosAckLatencySec:
        metrics.sosAcked > 0 ? metrics.sosAckLatencySumSec / metrics.sosAcked : 0,
      bufferedPackets: metrics.bufferedPackets,
      forwardedPackets: metrics.forwardedPackets,
      bufferDropped: metrics.bufferDropped,
      bufferedQueueSize: nodes.reduce((sum, n) => sum + n.sfBuffer.length, 0),
    };
  }

  function setRuntimeOptions(patch) {
    if (typeof patch.uavFailed === 'boolean') opts.uavFailed = patch.uavFailed;
    if (typeof patch.towerFailed === 'boolean') opts.towerFailed = patch.towerFailed;
    if (typeof patch.redundantGateway === 'boolean') opts.redundantGateway = patch.redundantGateway;
    if (typeof patch.adaptiveInterval === 'boolean') opts.adaptiveInterval = patch.adaptiveInterval;
    if (typeof patch.sosAckRetransmit === 'boolean') opts.sosAckRetransmit = patch.sosAckRetransmit;
    if (typeof patch.storeAndForward === 'boolean') opts.storeAndForward = patch.storeAndForward;
    if (typeof patch.uavSpeedMs === 'number' && patch.uavSpeedMs >= 1) {
      opts.uavSpeedMs = patch.uavSpeedMs;
      uavMover.speed = patch.uavSpeedMs;
    }
    if (typeof patch.uavModel === 'string' && patch.uavModel !== opts.uavModel) {
      opts.uavModel = patch.uavModel;
      uavMover = createUavMover({
        model: opts.uavModel,
        area,
        altitudeM: opts.uavAltitudeM,
        speedMs: opts.uavSpeedMs,
        speedMinMs: opts.uavSpeedMinMs,
        speedMaxMs: opts.uavSpeedMaxMs,
        alpha: opts.gaussMarkovAlpha,
        rng,
      });
      uavLastMoveSec = simTimeSec;
    }
  }

  function getSnapshot() {
    return {
      simTimeSec,
      area,
      config: {
        uavModel: opts.uavModel,
        uavAltitudeM: opts.uavAltitudeM,
        uavSpeedMs: opts.uavSpeedMs,
        redundantGateway: opts.redundantGateway,
        uavFailed: opts.uavFailed,
        towerFailed: opts.towerFailed,
        adaptiveInterval: opts.adaptiveInterval,
        sosAckRetransmit: opts.sosAckRetransmit,
        storeAndForward: opts.storeAndForward,
      },
      gateways: [
        {
          id: 'GW-UAV-01',
          type: 'uav',
          x: Number(uavMover.x.toFixed(1)),
          y: Number(uavMover.y.toFixed(1)),
          z: uavMover.z,
          active: !opts.uavFailed,
        },
        ...(opts.redundantGateway
          ? [
              {
                id: fixedTower.id,
                type: 'tower',
                x: fixedTower.x,
                y: fixedTower.y,
                z: fixedTower.z,
                active: !opts.towerFailed,
              },
            ]
          : []),
      ],
      nodes: nodes.map((n) => ({
        id: n.id,
        callsign: n.callsign,
        unit: n.unit,
        x: Number(n.mover.x.toFixed(1)),
        y: Number(n.mover.y.toFixed(1)),
        sf: n.sf,
        status: n.vitals.status,
        heartRate: n.vitals.heartRate,
        spo2: n.vitals.spo2,
        tempC: n.vitals.tempC,
        intervalSec: n.currentIntervalSec,
        sosActive: n.sosActive,
        radioSilent: Boolean(n.radioSilent),
        bufferedCount: n.sfBuffer.length,
        energyJ: Number(n.energyJ.toFixed(4)),
      })),
      metrics: getMetrics(),
    };
  }

  return {
    step,
    runToEnd,
    getMetrics,
    getSnapshot,
    triggerSosOnNode,
    triggerAbnormalVitalsOnNode,
    resolveSosOnNode,
    setNodeRadioSilent,
    setRuntimeOptions,
    nodes,
  };
}

/**
 * Convenience wrapper for single BATCH experiment execution.
 */
export function runBatchSimulation(options = {}) {
  const sim = createSimulation(options);
  return sim.runToEnd();
}

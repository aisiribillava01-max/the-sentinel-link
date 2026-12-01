import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, runBatchSimulation } from '../sim/core.js';

describe('sim/core.js additions (ACK/retransmit, adaptive interval, redundant failover)', () => {
  it('switches to 10s adaptive interval on SOS and returns to 600s after ACK', () => {
    const sim = createSimulation({
      seed: 99,
      numNodes: 5,
      durationSec: 3600,
      uavModel: 'static',
      adaptiveInterval: true,
      normalIntervalSec: 600,
      emergencyIntervalSec: 10,
      sosAckRetransmit: true,
    });

    sim.nodes[0].mover.x = 100;
    sim.nodes[0].mover.y = 500;
    sim.triggerSosOnNode(0, 10);
    assert.equal(sim.nodes[0].currentIntervalSec, 10);
    assert.equal(sim.nodes[0].sosActive, true);

    sim.step(30);
    assert.equal(sim.nodes[0].sosActive, false);
    assert.equal(sim.nodes[0].currentIntervalSec, 600);
    assert.equal(sim.getMetrics().sosAcked, 1);
  });

  it('switches to 10s adaptive interval on abnormal vitals and returns to 600s after ACK', () => {
    const sim = createSimulation({
      seed: 105,
      numNodes: 3,
      durationSec: 3600,
      uavModel: 'static',
      uavFailed: true,
      adaptiveInterval: true,
      normalIntervalSec: 600,
      emergencyIntervalSec: 10,
    });

    sim.nodes[0].mover.x = 100;
    sim.nodes[0].mover.y = 500;
    sim.triggerAbnormalVitalsOnNode(0, 5);
    assert.equal(sim.nodes[0].abnormal, true);
    assert.equal(sim.nodes[0].currentIntervalSec, 10);

    // While UAV is failed, node keeps emergency 10s interval
    sim.step(12);
    assert.equal(sim.nodes[0].abnormal, true);
    assert.equal(sim.nodes[0].currentIntervalSec, 10);

    // Recover UAV: next 10s report gets ACKed and interval restores to 600s
    sim.setRuntimeOptions({ uavFailed: false });
    sim.step(15);
    assert.equal(sim.nodes[0].abnormal, false);
    assert.equal(sim.nodes[0].currentIntervalSec, 600);
  });

  it('retransmits SOS with backoff and recovers when gateway returns before max 5 tries', () => {
    const attemptsSeen = [];
    const sim = createSimulation({
      seed: 120,
      numNodes: 1,
      durationSec: 1200,
      uavModel: 'static',
      uavFailed: true,
      adaptiveInterval: true,
      sosAckRetransmit: true,
      sosMaxRetries: 5,
      onPacketResolved: ({ packet }) => {
        if (packet.isSos) attemptsSeen.push(packet.sosAttempt);
      },
    });

    sim.nodes[0].mover.x = 100;
    sim.nodes[0].mover.y = 500;
    sim.triggerSosOnNode(0, 10);

    // Fail first 2 tries, then restore UAV before retry 3
    sim.step(12);
    assert.equal(sim.getMetrics().sosAcked, 0);
    sim.setRuntimeOptions({ uavFailed: false });
    sim.step(20);

    assert.equal(sim.getMetrics().sosAcked, 1);
    assert.ok(attemptsSeen.length >= 2 && attemptsSeen.length <= 5);
  });

  it('stops retransmitting SOS after max 5 tries when gateway stays unreachable', () => {
    let sosPackets = 0;
    const res = runBatchSimulation({
      seed: 101,
      numNodes: 1,
      durationSec: 1200,
      uavModel: 'static',
      uavFailed: true,
      redundantGateway: false,
      sosAckRetransmit: true,
      sosMaxRetries: 5,
      injectSosCount: 1,
      onPacketResolved: ({ packet }) => {
        if (packet.isSos) sosPackets += 1;
      },
    });
    assert.equal(res.sosTriggered, 1);
    assert.equal(res.sosAcked, 0);
    assert.equal(res.sosFailed, 1);
    assert.equal(sosPackets, 5);
  });

  it('fails over to fixed tower when UAV fails under redundant gateway mode', () => {
    const noRedundancy = runBatchSimulation({
      seed: 202,
      numNodes: 40,
      durationSec: 7200,
      uavModel: 'linear',
      uavFailed: true,
      redundantGateway: false,
      injectSosCount: 5,
    });
    const withRedundancy = runBatchSimulation({
      seed: 202,
      numNodes: 40,
      durationSec: 7200,
      uavModel: 'linear',
      uavFailed: true,
      redundantGateway: true,
      sosAckRetransmit: true,
      injectSosCount: 5,
    });
    assert.equal(noRedundancy.der, 0);
    assert.ok(withRedundancy.der > 0.5);
    assert.ok(withRedundancy.sosDeliveryRate > 0.5);
  });
});

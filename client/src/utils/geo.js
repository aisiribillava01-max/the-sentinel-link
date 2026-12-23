/**
 * Geographic projection mapping the simulated patrol sector onto mountain terrain
 * in the North Kashmir Line of Control (LoC) border sector (Kupwara / Keran / Tangdhar / Uri).
 * Patrol units are spread wide (~8 km x 13 km) across surrounding ridges and border outposts.
 */
export const SECTOR_ORIGIN = {
  placeName: 'Kupwara–Keran Border Sector, Jammu & Kashmir',
  shortPlace: 'Kashmir Border Sector',
  lat: 34.395,
  lon: 73.885,
  latSpanDeg: 0.075, // ~8.3 km North–South
  lonSpanDeg: 0.14, // ~12.9 km West–East
  simWidthM: 200,
  simLengthM: 1000,
};

// Broad city hub far from the border patrol zone (used strictly in Family view)
export const FAMILY_SUPPORT_HUB = {
  placeName: 'Srinagar Care & Family Liaison Hub, Jammu & Kashmir',
  shortPlace: 'Srinagar, Jammu & Kashmir',
  lat: 34.08366,
  lon: 74.79737,
};

function getSoldierFractions(xMeters = 100, yMeters = 500, nodeId = null) {
  const rawX = Math.min(1, Math.max(0, Number(xMeters) / SECTOR_ORIGIN.simWidthM));
  const rawY = Math.min(1, Math.max(0, Number(yMeters) / SECTOR_ORIGIN.simLengthM));
  if (!nodeId) {
    return { xFrac: rawX, yFrac: rawY };
  }

  // Spread numbered soldiers (e.g. SLD-001..SLD-030) across a wide 6x5 surrounding grid
  // while keeping dynamic motion around their assigned border sector.
  const match = String(nodeId).match(/(\d+)/);
  const idx = match ? Math.max(0, Number(match[1]) - 1) : 0;
  const cols = 6;
  const rows = 5;
  const col = idx % cols;
  const row = Math.floor(idx / cols) % rows;

  const anchorX = 0.08 + (row / (rows - 1)) * 0.84;
  const anchorY = 0.06 + (col / (cols - 1)) * 0.88;

  // Deterministic slight stagger so columns/rows feel natural on ridges
  const jitterX = (((idx * 37) % 11) - 5) * 0.012;
  const jitterY = (((idx * 53) % 11) - 5) * 0.012;

  const xFrac = Math.min(0.98, Math.max(0.02, anchorX + jitterX + (rawX - 0.5) * 0.14));
  const yFrac = Math.min(0.98, Math.max(0.02, anchorY + jitterY + (rawY - 0.5) * 0.12));
  return { xFrac, yFrac };
}

export function sectorMetersToLatLon(xMeters = 100, yMeters = 500, nodeId = null) {
  const { xFrac, yFrac } = getSoldierFractions(xMeters, yMeters, nodeId);
  const lat = SECTOR_ORIGIN.lat + xFrac * SECTOR_ORIGIN.latSpanDeg;
  const lon = SECTOR_ORIGIN.lon + yFrac * SECTOR_ORIGIN.lonSpanDeg;
  return {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
  };
}

export function latLonToSectorPlace(lat, lon) {
  const xFrac = (lat - SECTOR_ORIGIN.lat) / SECTOR_ORIGIN.latSpanDeg;
  const yFrac = (lon - SECTOR_ORIGIN.lon) / SECTOR_ORIGIN.lonSpanDeg;
  return describeFromFractions(xFrac, yFrac);
}

const BORDER_ZONES = [
  ['Uri South Post', 'Kupwara Ridge', 'Tithwal Outpost'],
  ['Tangdhar Pass', 'Kanzalwan Valley', 'Chowkibal Overlook'],
  ['Keran Border Post', 'Neelum North Ridge', 'Machil Forward Post'],
];

function describeFromFractions(xFrac, yFrac) {
  const rf = Math.min(0.999, Math.max(0, xFrac));
  const cf = Math.min(0.999, Math.max(0, yFrac));
  const row = Math.min(2, Math.floor(rf * 3));
  const col = Math.min(2, Math.floor(cf * 3));
  return `${BORDER_ZONES[row][col]}, Kashmir`;
}

export function describeSectorPlace(xMeters = 100, yMeters = 500, nodeId = null) {
  const { xFrac, yFrac } = getSoldierFractions(xMeters, yMeters, nodeId);
  return describeFromFractions(xFrac, yFrac);
}

export const SOLDIER_REAL_NAMES = [
  'Rohan Sharma',
  'Vikram Singh',
  'Arjun Nair',
  'Karan Patel',
  'Aditya Verma',
  'Rajesh Kumar',
  'Siddharth Rao',
  'Manish Thakur',
  'Deepak Joshi',
  'Nikhil Chauhan',
  'Suresh Yadav',
  'Pradeep Rana',
  'Harish Rawat',
  'Anil Deshmukh',
  'Vivek Kulkarni',
  'Gaurav Tiwari',
  'Amit Mishra',
  'Sanjay Rathore',
  'Rakesh Bisht',
  'Naveen Negi',
  'Tarun Gill',
  'Pankaj Dubey',
  'Mohit Pawar',
  'Kunal Mehta',
  'Ashok Reddy',
  'Sumit Bansal',
  'Dinesh Dogra',
  'Lalit Solanki',
  'Yashwant Patil',
  'Devendra Bhatt',
];

export function getSoldierRealName(nodeId) {
  const match = String(nodeId || '').match(/(\d+)/);
  if (match) {
    const idx = Math.max(0, Number(match[1]) - 1);
    return SOLDIER_REAL_NAMES[idx % SOLDIER_REAL_NAMES.length];
  }
  return 'Soldier';
}

export function formatLatLon(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || Number.isNaN(lat) || Number.isNaN(lon)) {
    return '—';
  }
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lon).toFixed(5)}° ${ew}`;
}

export function distanceMetersLatLon(a, b) {
  if (!a || !b) return Infinity;
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistance(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function findNearbyRescuers(targetNode, allNodes = [], missingNodeIds = [], limit = 4) {
  if (!targetNode || !Array.isArray(allNodes)) return [];
  const missingSet = new Set(missingNodeIds);
  const targetGeo = sectorMetersToLatLon(targetNode.x, targetNode.y, targetNode.id);

  return allNodes
    .filter(
      (n) =>
        n.id !== targetNode.id &&
        n.status !== 'SOS' &&
        n.status !== 'ABNORMAL' &&
        !n.radioSilent &&
        !missingSet.has(n.id)
    )
    .map((cand) => {
      const geo = sectorMetersToLatLon(cand.x, cand.y, cand.id);
      const distM = distanceMetersLatLon(targetGeo, geo);
      return {
        node: cand,
        distanceM: Math.round(distM),
        distanceLabel: formatDistance(distM),
        place: describeSectorPlace(cand.x, cand.y, cand.id),
      };
    })
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, limit);
}

export function assessSoldierCondition(node, { isMissing = false, breachSeverity = null } = {}) {
  if (!node) {
    return {
      severity: isMissing ? 'Overdue' : 'Unknown',
      summary: isMissing ? 'Radio contact lost — check-in overdue' : 'Awaiting vital signs',
      findings: [],
    };
  }

  const findings = [];
  if (node.heartRate >= 145) findings.push('Severe tachycardia (high heart rate)');
  else if (node.heartRate >= 115) findings.push('Elevated heart rate');
  else if (node.heartRate > 0 && node.heartRate < 50) findings.push('Bradycardia (low heart rate)');

  if (node.spo2 > 0 && node.spo2 <= 87) findings.push('Severe hypoxia (low oxygen)');
  else if (node.spo2 > 0 && node.spo2 <= 93) findings.push('Low blood oxygen');

  if (node.tempC >= 39.0) findings.push('High fever / heat stress');
  else if (node.tempC >= 37.8) findings.push('Mild fever');
  else if (node.tempC > 0 && node.tempC <= 35.5) findings.push('Hypothermia risk (low temp)');

  if (isMissing || node.radioSilent) {
    return {
      severity: 'Overdue',
      summary:
        findings.length > 0
          ? `Contact lost · ${findings.join(', ')}`
          : 'Radio contact lost — last known vitals stable',
      findings,
    };
  }

  if (node.status === 'SOS' || breachSeverity === 'CRITICAL') {
    return {
      severity: 'Critical',
      summary:
        findings.length > 0
          ? findings.join(' · ')
          : 'Emergency SOS active — urgent medical triage',
      findings,
    };
  }

  if (node.status === 'ABNORMAL' || findings.length > 0) {
    return {
      severity: 'Warning',
      summary: findings.length > 0 ? findings.join(' · ') : 'Abnormal vital reading detected',
      findings,
    };
  }

  return {
    severity: 'Stable',
    summary: 'Stable — vital signs within normal range',
    findings: [],
  };
}

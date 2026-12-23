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

export function formatLatLon(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || Number.isNaN(lat) || Number.isNaN(lon)) {
    return '—';
  }
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lon).toFixed(5)}° ${ew}`;
}

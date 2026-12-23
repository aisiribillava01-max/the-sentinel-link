/**
 * Geographic projection mapping the 200m x 1000m patrol sector onto real terrain
 * in Leh Sector, Indus Valley, Ladakh (34.1526° N, 77.5720° E anchor).
 */
export const SECTOR_ORIGIN = {
  placeName: 'Indus Ridge Patrol Sector, Leh, Ladakh',
  shortPlace: 'Leh Sector, Ladakh',
  lat: 34.1526,
  lon: 77.572,
  metersPerDegLat: 110925,
  metersPerDegLon: 92120,
};

export const FAMILY_SUPPORT_HUB = {
  placeName: 'Leh Regional Support & Family Liaison Hub, Ladakh',
  shortPlace: 'Leh District, Ladakh',
  lat: 34.16504,
  lon: 77.58402,
};

export function sectorMetersToLatLon(xMeters = 100, yMeters = 500) {
  const lat = SECTOR_ORIGIN.lat + Number(xMeters) / SECTOR_ORIGIN.metersPerDegLat;
  const lon = SECTOR_ORIGIN.lon + Number(yMeters) / SECTOR_ORIGIN.metersPerDegLon;
  return {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
  };
}

export function latLonToSectorPlace(lat, lon) {
  const yMeters = (lon - SECTOR_ORIGIN.lon) * SECTOR_ORIGIN.metersPerDegLon;
  const xMeters = (lat - SECTOR_ORIGIN.lat) * SECTOR_ORIGIN.metersPerDegLat;
  return describeSectorPlace(xMeters, yMeters);
}

export function describeSectorPlace(xMeters = 100, yMeters = 500) {
  let zone = 'Indus Valley Pass';
  if (yMeters < 250) zone = 'West Ridge Outpost';
  else if (yMeters < 550) zone = 'Indus Valley Pass';
  else if (yMeters < 800) zone = 'Central Overwatch';
  else zone = 'East Ridge Checkpoint';

  const band = xMeters < 65 ? 'South Slope' : xMeters > 135 ? 'North Crest' : '';
  return band ? `${zone} · ${band}, Leh` : `${zone}, Leh`;
}

export function formatLatLon(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || Number.isNaN(lat) || Number.isNaN(lon)) {
    return '—';
  }
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lon).toFixed(5)}° ${ew}`;
}

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Compass, Layers, LocateFixed, Minus, Plus } from 'lucide-react';
import {
  FAMILY_SUPPORT_HUB,
  SECTOR_ORIGIN,
  formatLatLon,
  latLonToSectorPlace,
  sectorMetersToLatLon,
} from '../utils/geo.js';

const MAP_LAYERS = {
  terrain: {
    label: 'Terrain',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri Topo',
    maxZoom: 18,
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    overlayUrl:
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri World Imagery',
    maxZoom: 18,
  },
  streets: {
    label: 'Map',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function TerrainMap({
  mode = 'patrol', // 'patrol' | 'family'
  snapshot = null,
  packets = [],
  missingNodeIds = [],
  rescueAssignments = [],
  selectedNodeId = null,
  onSelectNode,
  heightClass = 'h-[400px]',
  titleOverride = '',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileGroupRef = useRef(null);
  const overlayGroupRef = useRef(null);
  const lastFocusedIdRef = useRef(null);

  const [mapStyle, setMapStyle] = useState('terrain');
  const [zoomLevel, setZoomLevel] = useState(mode === 'family' ? 12 : 13);
  const [cursorInfo, setCursorInfo] = useState(null);

  const areaWidth = snapshot?.area?.widthM || 200;
  const areaLength = snapshot?.area?.lengthM || 1000;
  const sectorCenter =
    mode === 'family'
      ? { lat: FAMILY_SUPPORT_HUB.lat, lon: FAMILY_SUPPORT_HUB.lon }
      : sectorMetersToLatLon(areaWidth / 2, areaLength / 2);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialZoom = mode === 'family' ? 12 : 13;
    const map = L.map(containerRef.current, {
      center: [sectorCenter.lat, sectorCenter.lon],
      zoom: initialZoom,
      minZoom: 4,
      maxZoom: 18,
      zoomControl: false,
      scrollWheelZoom: true,
    });

    if (mode === 'patrol') {
      const sw = sectorMetersToLatLon(0, 0);
      const ne = sectorMetersToLatLon(areaWidth, areaLength);
      map.fitBounds(
        [
          [sw.lat, sw.lon],
          [ne.lat, ne.lon],
        ],
        { padding: [36, 36] }
      );
      setZoomLevel(map.getZoom());
    }

    L.control.scale({ metric: true, imperial: false, position: 'bottomright' }).addTo(map);

    const tileGroup = L.layerGroup().addTo(map);
    const overlayGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    tileGroupRef.current = tileGroup;
    overlayGroupRef.current = overlayGroup;

    map.on('zoomend', () => setZoomLevel(map.getZoom()));
    map.on('mousemove', (e) => {
      const { lat, lng } = e.latlng;
      setCursorInfo({
        lat,
        lon: lng,
        place:
          mode === 'family' ? FAMILY_SUPPORT_HUB.shortPlace : latLonToSectorPlace(lat, lng),
      });
    });

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileGroupRef.current = null;
      overlayGroupRef.current = null;
    };
  }, [mode]);

  // Swap tile layer when user switches Terrain / Satellite / Map
  useEffect(() => {
    const group = tileGroupRef.current;
    if (!group) return;
    group.clearLayers();
    const spec = MAP_LAYERS[mapStyle] || MAP_LAYERS.terrain;
    L.tileLayer(spec.url, {
      attribution: spec.attribution,
      maxZoom: spec.maxZoom,
    }).addTo(group);
    if (spec.overlayUrl) {
      L.tileLayer(spec.overlayUrl, {
        maxZoom: spec.maxZoom,
        opacity: 0.85,
      }).addTo(group);
    }
  }, [mapStyle]);

  // Render overlays, markers, and link lines whenever telemetry updates
  useEffect(() => {
    const map = mapRef.current;
    const overlay = overlayGroupRef.current;
    if (!map || !overlay) return;
    overlay.clearLayers();

    if (mode === 'family') {
      // Privacy-safe broad regional zone ONLY — never individual soldier field GPS
      L.circle([FAMILY_SUPPORT_HUB.lat, FAMILY_SUPPORT_HUB.lon], {
        radius: 1800,
        color: '#38bdf8',
        weight: 2,
        dashArray: '6 5',
        fillColor: '#0ea5e9',
        fillOpacity: 0.12,
      }).addTo(overlay);

      const hubIcon = L.divIcon({
        className: 'sentinel-marker-icon',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-85%);">
            <div style="width:18px;height:18px;border-radius:9999px;background:#0ea5e9;border:3px solid #ffffff;box-shadow:0 2px 10px rgba(0,0,0,0.45);"></div>
            <div style="margin-top:4px;padding:2px 8px;border-radius:9999px;background:rgba(15,23,42,0.88);color:#f8fafc;font-size:11px;font-weight:600;white-space:nowrap;border:1px solid rgba(56,189,248,0.5);box-shadow:0 2px 6px rgba(0,0,0,0.4);">
              Srinagar Family Support Hub
            </div>
          </div>
        `,
        iconSize: [0, 0],
      });
      L.marker([FAMILY_SUPPORT_HUB.lat, FAMILY_SUPPORT_HUB.lon], { icon: hubIcon }).addTo(overlay);
      return;
    }

    // Patrol Mode (Command & Officer): sector bounds + gateways + links + soldier pins
    const sw = sectorMetersToLatLon(0, 0);
    const nw = sectorMetersToLatLon(areaWidth, 0);
    const ne = sectorMetersToLatLon(areaWidth, areaLength);
    const se = sectorMetersToLatLon(0, areaLength);

    L.polygon(
      [
        [sw.lat, sw.lon],
        [nw.lat, nw.lon],
        [ne.lat, ne.lon],
        [se.lat, se.lon],
      ],
      {
        color: '#38bdf8',
        weight: 1.5,
        dashArray: '5 4',
        fillColor: '#0f172a',
        fillOpacity: 0.08,
      }
    ).addTo(overlay);

    const nodes = snapshot?.nodes || [];
    const gateways = snapshot?.gateways || [];

    // Link lines from recent receptions
    const seenPairs = new Set();
    for (const pkt of packets.slice(0, 12)) {
      const node = nodes.find((n) => n.id === pkt.node_id);
      if (!node) continue;
      for (const rec of pkt.receptions || []) {
        const gw = gateways.find((g) => g.id === rec.gateway_id && g.active);
        if (!gw) continue;
        const key = `${node.id}:${gw.id}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        const p1 = sectorMetersToLatLon(node.x, node.y, node.id);
        const p2 = sectorMetersToLatLon(gw.x, gw.y);
        const stroke = pkt.is_sos ? '#f43f5e' : gw.type === 'tower' ? '#a78bfa' : '#06b6d4';
        L.polyline(
          [
            [p1.lat, p1.lon],
            [p2.lat, p2.lon],
          ],
          {
            color: stroke,
            weight: pkt.is_sos ? 2.5 : 1.5,
            opacity: pkt.is_sos ? 0.85 : 0.45,
            dashArray: '4 4',
          }
        ).addTo(overlay);
      }
    }

    // Active rescue team route lines (rescue responder -> distressed soldier)
    const activeRescues = (rescueAssignments || []).filter((r) => r.status === 'dispatched');
    const activeRescueIds = new Set(activeRescues.map((r) => r.rescue_node_id));
    for (const r of activeRescues) {
      const targetNode = nodes.find((n) => n.id === r.target_node_id);
      const rescueNode = nodes.find((n) => n.id === r.rescue_node_id);
      if (!targetNode || !rescueNode) continue;
      const pStart = sectorMetersToLatLon(rescueNode.x, rescueNode.y, rescueNode.id);
      const pEnd = sectorMetersToLatLon(targetNode.x, targetNode.y, targetNode.id);
      L.polyline(
        [
          [pStart.lat, pStart.lon],
          [pEnd.lat, pEnd.lon],
        ],
        {
          color: '#34d399',
          weight: 3.5,
          opacity: 0.95,
          dashArray: '7 5',
        }
      ).addTo(overlay);
    }

    // Gateway markers
    for (const gw of gateways) {
      const pos = sectorMetersToLatLon(gw.x, gw.y);
      const isUav = gw.type === 'uav';
      const color = !gw.active ? '#ef4444' : isUav ? '#06b6d4' : '#8b5cf6';
      const label = `${isUav ? 'Drone Relay' : 'Backup Tower'} (${gw.z}m)${
        !gw.active ? ' · Offline' : ''
      }`;
      const gwIcon = L.divIcon({
        className: 'sentinel-marker-icon',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
            <div style="width:16px;height:16px;border-radius:${
              isUav ? '4px' : '9999px'
            };background:${color};border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.5);"></div>
            <div style="margin-top:3px;padding:1px 6px;border-radius:9999px;background:rgba(15,23,42,0.88);color:#e2e8f0;font-size:10px;font-weight:700;white-space:nowrap;border:1px solid ${color};">
              ${escapeHtml(label)}
            </div>
          </div>
        `,
        iconSize: [0, 0],
      });
      L.marker([pos.lat, pos.lon], { icon: gwIcon, interactive: false }).addTo(overlay);
    }

    // Soldier pins (callsign-only label beneath dot; click opens side detail panel)
    for (const node of nodes) {
      const pos = sectorMetersToLatLon(node.x, node.y, node.id);
      const isSelected = node.id === selectedNodeId;
      const isMissing = missingNodeIds.includes(node.id) || Boolean(node.radioSilent);
      const isRescueUnit = activeRescueIds.has(node.id);
      const color =
        node.status === 'SOS'
          ? '#f43f5e'
          : isMissing
          ? '#64748b'
          : node.status === 'ABNORMAL'
          ? '#f59e0b'
          : isRescueUnit
          ? '#34d399'
          : '#10b981';
      const size = node.status === 'SOS' ? 16 : isSelected ? 15 : isRescueUnit ? 14 : 12;
      const ring =
        node.status === 'SOS'
          ? 'box-shadow:0 0 0 6px rgba(244,63,94,0.32),0 2px 6px rgba(0,0,0,0.55);'
          : isRescueUnit
          ? 'box-shadow:0 0 0 5px rgba(52,211,153,0.4),0 2px 6px rgba(0,0,0,0.55);'
          : isSelected
          ? 'box-shadow:0 0 0 4px rgba(255,255,255,0.65),0 2px 6px rgba(0,0,0,0.55);'
          : 'box-shadow:0 2px 6px rgba(0,0,0,0.5);';
      const labelText = isRescueUnit
        ? `${node.callsign || node.id} · RESCUE`
        : node.callsign || node.id;

      const soldierIcon = L.divIcon({
        className: 'sentinel-marker-icon',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:pointer;">
            <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2px solid #ffffff;${ring}"></div>
            <div style="margin-top:2px;padding:1px 5px;border-radius:4px;background:${
              isRescueUnit
                ? 'rgba(5,150,105,0.95)'
                : isSelected
                ? 'rgba(16,185,129,0.95)'
                : 'rgba(15,23,42,0.86)'
            };color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;border:1px solid rgba(255,255,255,0.22);">
              ${escapeHtml(labelText)}
            </div>
          </div>
        `,
        iconSize: [0, 0],
      });

      const marker = L.marker([pos.lat, pos.lon], { icon: soldierIcon }).addTo(overlay);
      marker.on('click', () => onSelectNode?.(node));
    }
  }, [mode, snapshot, packets, missingNodeIds, rescueAssignments, selectedNodeId, onSelectNode, areaWidth, areaLength]);

  // Smoothly focus map when a new soldier is selected
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode === 'family') return;
    if (!selectedNodeId) {
      lastFocusedIdRef.current = null;
      return;
    }
    if (lastFocusedIdRef.current === selectedNodeId) return;
    const node = (snapshot?.nodes || []).find((n) => n.id === selectedNodeId);
    if (!node) return;
    lastFocusedIdRef.current = selectedNodeId;
    const pos = sectorMetersToLatLon(node.x, node.y, node.id);
    map.flyTo([pos.lat, pos.lon], Math.max(map.getZoom(), 15), { duration: 0.55 });
  }, [selectedNodeId, snapshot, mode]);

  const recenterMap = () => {
    const map = mapRef.current;
    if (!map) return;
    if (mode === 'family') {
      map.flyTo([FAMILY_SUPPORT_HUB.lat, FAMILY_SUPPORT_HUB.lon], 12, { duration: 0.5 });
      return;
    }
    const sw = sectorMetersToLatLon(0, 0);
    const ne = sectorMetersToLatLon(areaWidth, areaLength);
    map.fitBounds(
      [
        [sw.lat, sw.lon],
        [ne.lat, ne.lon],
      ],
      { padding: [36, 36] }
    );
  };

  const selectedNodeObj =
    mode === 'patrol' && selectedNodeId
      ? (snapshot?.nodes || []).find((n) => n.id === selectedNodeId) || null
      : null;
  const activeCoord = cursorInfo
    ? cursorInfo
    : selectedNodeObj
    ? (() => {
        const p = sectorMetersToLatLon(selectedNodeObj.x, selectedNodeObj.y, selectedNodeObj.id);
        return {
          lat: p.lat,
          lon: p.lon,
          place: latLonToSectorPlace(p.lat, p.lon),
        };
      })()
    : {
        lat: sectorCenter.lat,
        lon: sectorCenter.lon,
        place:
          mode === 'family' ? FAMILY_SUPPORT_HUB.placeName : SECTOR_ORIGIN.placeName,
      };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden shadow-lg">
      {/* Top Location & Legend Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="font-semibold text-white">
            {titleOverride ||
              (mode === 'family' ? FAMILY_SUPPORT_HUB.placeName : SECTOR_ORIGIN.placeName)}
          </span>
        </div>

        {mode === 'patrol' ? (
          <div className="flex flex-wrap items-center gap-3 text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" /> OK
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> Needs attention
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> SOS Alert
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-500 inline-block" /> No recent contact
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-cyan-400 inline-block" /> Drone
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-violet-400 inline-block" /> Tower
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-sky-300">
            Regional support area · Exact patrol GPS coordinates protected
          </span>
        )}
      </div>

      {/* Interactive Leaflet Map Canvas + Google-Maps-style Floating Controls */}
      <div className={`relative w-full ${heightClass}`}>
        <div ref={containerRef} className="w-full h-full z-0" />

        {/* Top-Right Google-Maps-style Layer Switcher */}
        <div className="absolute top-3 right-3 z-[400] flex items-center gap-1 rounded-lg bg-slate-950/90 border border-slate-700 p-1 shadow-lg backdrop-blur">
          <Layers className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
          {Object.entries(MAP_LAYERS).map(([key, item]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMapStyle(key)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition ${
                mapStyle === key
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Bottom-Right Zoom +/- and Recenter Controls */}
        <div className="absolute bottom-8 right-3 z-[400] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={recenterMap}
            title="Recenter map"
            aria-label="Recenter map"
            className="w-8 h-8 rounded-lg bg-slate-950/90 hover:bg-slate-800 border border-slate-700 text-slate-100 flex items-center justify-center shadow-lg"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
          <div className="flex flex-col rounded-lg overflow-hidden bg-slate-950/90 border border-slate-700 shadow-lg">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              title="Zoom in"
              aria-label="Zoom in"
              className="w-8 h-8 hover:bg-slate-800 text-slate-100 flex items-center justify-center border-b border-slate-800"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              title="Zoom out"
              aria-label="Zoom out"
              className="w-8 h-8 hover:bg-slate-800 text-slate-100 flex items-center justify-center"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Bottom-Left Exact Place + Lat/Lon Coordinate Readout */}
        <div className="absolute bottom-2.5 left-2.5 z-[400] rounded-lg bg-slate-950/90 border border-slate-700/80 px-2.5 py-1.5 text-[11px] text-slate-200 shadow-lg backdrop-blur flex flex-wrap items-center gap-2 max-w-[75%]">
          <span className="font-semibold text-white truncate">{activeCoord.place}</span>
          <span className="text-slate-400 font-mono">
            {formatLatLon(activeCoord.lat, activeCoord.lon)}
          </span>
          <span className="text-emerald-400 font-mono">Zoom {zoomLevel}x</span>
        </div>
      </div>
    </div>
  );
}

import React from 'react';
import InfoTip from './InfoTip.jsx';

/**
 * Pure SVG tactical field map (no external tiles).
 * Coordinates: lengthM = 1000 m (horizontal Y-axis for wide view), widthM = 200 m (vertical X-axis).
 * Renders soldiers, UAV + fixed tower gateways, and recent RF link lines with signal strength labels.
 */
export default function FieldMap({
  snapshot,
  packets = [],
  missingNodeIds = [],
  selectedNodeId,
  onSelectNode,
}) {
  if (!snapshot) {
    return (
      <div className="h-64 rounded-xl border border-slate-800 bg-slate-900/50 flex items-center justify-center text-slate-400 text-sm">
        Waiting for live simulator telemetry stream...
      </div>
    );
  }

  const lengthM = snapshot.area?.lengthM || 1000;
  const widthM = snapshot.area?.widthM || 200;
  const padX = 42;
  const padY = 26;
  const svgW = 1000 + padX * 2;
  const svgH = 260 + padY * 2;
  const plotW = 1000;
  const plotH = 260;

  const toSvgX = (yMeters) => padX + (yMeters / lengthM) * plotW;
  const toSvgY = (xMeters) => padY + (xMeters / widthM) * plotH;

  const gateways = snapshot.gateways || [];
  const nodes = snapshot.nodes || [];

  // Map latest reception RSSI per (nodeId, gatewayId) from recent packets
  const recentLinks = [];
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
      recentLinks.push({
        key,
        x1: toSvgX(node.y),
        y1: toSvgY(node.x),
        x2: toSvgX(gw.y),
        y2: toSvgY(gw.x),
        rssiDbm: rec.rssi_dbm,
        isSos: Boolean(pkt.is_sos),
        isTower: gw.type === 'tower',
      });
    }
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-200 font-semibold flex items-center">
          Sector Field Map ({widthM}m × {lengthM}m)
          <InfoTip text="Pure SVG map (no external map tiles). Dashed lines show recent radio links with signal strength (RSSI in dBm); node labels show soldier ID and LoRa Spreading Factor (SF7–SF12)." />
        </span>
        <div className="flex flex-wrap items-center gap-3 text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" /> Healthy
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> Needs check (10s)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> SOS Alert
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-400 border border-dashed border-slate-200 inline-block" /> Missing contact
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-cyan-400 inline-block" /> Drone gateway
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rotate-45 bg-violet-400 inline-block" /> Backup tower
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full min-w-[680px] h-auto bg-slate-950 rounded-lg border border-slate-800"
        >
          {/* Grid lines every 100m along Y (1000m) and 50m along X (200m) */}
          {[0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map((m) => (
            <g key={`vy-${m}`}>
              <line
                x1={toSvgX(m)}
                y1={padY}
                x2={toSvgX(m)}
                y2={padY + plotH}
                stroke="#1e293b"
                strokeDasharray="3 3"
              />
              <text
                x={toSvgX(m)}
                y={padY + plotH + 16}
                textAnchor="middle"
                fill="#64748b"
                fontSize="10"
                fontFamily="monospace"
              >
                {m}m
              </text>
            </g>
          ))}
          {[0, 50, 100, 150, 200].map((m) => (
            <g key={`hx-${m}`}>
              <line
                x1={padX}
                y1={toSvgY(m)}
                x2={padX + plotW}
                y2={toSvgY(m)}
                stroke="#1e293b"
                strokeDasharray="3 3"
              />
              <text
                x={padX - 8}
                y={toSvgY(m) + 3}
                textAnchor="end"
                fill="#64748b"
                fontSize="10"
                fontFamily="monospace"
              >
                {m}m
              </text>
            </g>
          ))}

          {/* Sector border */}
          <rect
            x={padX}
            y={padY}
            width={plotW}
            height={plotH}
            fill="none"
            stroke="#334155"
            strokeWidth="1.5"
          />

          {/* RF Link Lines + RSSI Labels */}
          {recentLinks.map((lnk) => {
            const mx = (lnk.x1 + lnk.x2) / 2;
            const my = (lnk.y1 + lnk.y2) / 2;
            const stroke = lnk.isSos ? '#f43f5e' : lnk.isTower ? '#a78bfa' : '#22d3ee';
            return (
              <g key={lnk.key}>
                <line
                  x1={lnk.x1}
                  y1={lnk.y1}
                  x2={lnk.x2}
                  y2={lnk.y2}
                  stroke={stroke}
                  strokeOpacity={lnk.isSos ? 0.8 : 0.35}
                  strokeWidth={lnk.isSos ? 1.8 : 1}
                  strokeDasharray="4 3"
                />
                <text
                  x={mx}
                  y={my - 3}
                  textAnchor="middle"
                  fill={stroke}
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  {lnk.rssiDbm} dBm
                </text>
              </g>
            );
          })}

          {/* Gateways + RF coverage rings */}
          {gateways.map((gw) => {
            const cx = toSvgX(gw.y);
            const cy = toSvgY(gw.x);
            const isUav = gw.type === 'uav';
            const color = !gw.active ? '#ef4444' : isUav ? '#22d3ee' : '#a78bfa';

            return (
              <g key={gw.id}>
                {gw.active && (
                  <ellipse
                    cx={cx}
                    cy={cy}
                    rx={260}
                    ry={140}
                    fill={color}
                    fillOpacity="0.04"
                    stroke={color}
                    strokeOpacity="0.25"
                    strokeDasharray="5 4"
                  />
                )}
                {isUav ? (
                  <g transform={`translate(${cx}, ${cy})`}>
                    <rect
                      x="-9"
                      y="-9"
                      width="18"
                      height="18"
                      rx="3"
                      fill="#0f172a"
                      stroke={color}
                      strokeWidth="2"
                    />
                    <circle cx="0" cy="0" r="3" fill={color} />
                  </g>
                ) : (
                  <polygon
                    points={`${cx},${cy - 10} ${cx + 9},${cy + 8} ${cx - 9},${cy + 8}`}
                    fill="#0f172a"
                    stroke={color}
                    strokeWidth="2"
                  />
                )}
                {!gw.active && (
                  <g stroke="#ef4444" strokeWidth="2.5">
                    <line x1={cx - 11} y1={cy - 11} x2={cx + 11} y2={cy + 11} />
                    <line x1={cx + 11} y1={cy - 11} x2={cx - 11} y2={cy + 11} />
                  </g>
                )}
                <text
                  x={cx}
                  y={cy - 14}
                  textAnchor="middle"
                  fill={color}
                  fontSize="10"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {gw.id} ({gw.z}m){!gw.active ? ' [OFFLINE]' : ''}
                </text>
              </g>
            );
          })}

          {/* Soldier Nodes */}
          {nodes.map((node) => {
            const cx = toSvgX(node.y);
            const cy = toSvgY(node.x);
            const isSelected = node.id === selectedNodeId;
            const isMissing = missingNodeIds.includes(node.id) || node.radioSilent;
            const color =
              node.status === 'SOS'
                ? '#f43f5e'
                : isMissing
                ? '#94a3b8'
                : node.status === 'ABNORMAL'
                ? '#f59e0b'
                : '#10b981';

            return (
              <g
                key={node.id}
                onClick={() => onSelectNode?.(node)}
                className="cursor-pointer"
              >
                {node.status === 'SOS' && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="13"
                    fill="#f43f5e"
                    fillOpacity="0.25"
                    stroke="#f43f5e"
                    strokeWidth="1.5"
                  />
                )}
                {isMissing && node.status !== 'SOS' && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="11"
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="1.3"
                    strokeDasharray="3 2"
                  />
                )}
                {isSelected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="10"
                    fill="none"
                    stroke="#f8fafc"
                    strokeWidth="1.5"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={node.status === 'SOS' ? 6 : 4.5}
                  fill={color}
                  stroke="#020617"
                  strokeWidth="1.2"
                />
                <text
                  x={cx}
                  y={cy + 12}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="8"
                  fontFamily="monospace"
                >
                  {node.id.replace('SLD-', '')}·SF{node.sf}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

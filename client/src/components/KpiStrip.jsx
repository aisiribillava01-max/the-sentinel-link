import React from 'react';
import InfoTip from './InfoTip.jsx';

export default function KpiStrip({ snapshot, metrics = {}, dbNodes = [], missingContacts = [] }) {
  const liveNodes = snapshot?.nodes || [];
  const gateways = snapshot?.gateways || [];
  const dbNodeMap = new Map(dbNodes.map((n) => [n.node_id, n]));
  const missingIds = new Set(
    missingContacts.filter((m) => m.status !== 'found').map((m) => m.node_id)
  );

  const totalSoldiers = liveNodes.length;
  const missingCount = liveNodes.filter(
    (n) => n.radioSilent || missingIds.has(n.id) || dbNodeMap.get(n.id)?.contact_status === 'MISSING'
  ).length;
  const reportingCount = Math.max(0, totalSoldiers - missingCount);

  const sosCount = liveNodes.filter((n) => n.status === 'SOS').length;
  const attentionOnlyCount = liveNodes.filter(
    (n) =>
      n.status !== 'SOS' &&
      (n.status === 'ABNORMAL' || dbNodeMap.get(n.id)?.last_status === 'ABNORMAL')
  ).length;
  const attentionTotal = sosCount + attentionOnlyCount;

  const onlineGateways = gateways.filter((g) => g.active);
  const generatedPackets = metrics.generatedPackets || 0;
  const deliveredPackets = metrics.deliveredPackets || 0;
  const hasDeliveryData = Boolean(snapshot) && generatedPackets > 0 && metrics.der != null;

  const kpis = [
    {
      label: 'Soldiers reporting',
      tip: 'Soldiers with recent radio contact out of the active patrol roster.',
      value: snapshot && totalSoldiers > 0 ? `${reportingCount} / ${totalSoldiers}` : '—',
      sub:
        !snapshot || totalSoldiers === 0
          ? 'Awaiting patrol telemetry'
          : missingCount > 0
          ? `${missingCount} without recent contact`
          : 'All soldiers in contact',
    },
    {
      label: 'Needs attention',
      tip: 'Soldiers with active SOS alerts or abnormal vital-sign warnings.',
      value: snapshot && totalSoldiers > 0 ? String(attentionTotal) : '—',
      sub:
        !snapshot || totalSoldiers === 0
          ? 'No active alerts'
          : attentionTotal === 0
          ? 'All vitals normal'
          : sosCount > 0 && attentionOnlyCount > 0
          ? `${sosCount} SOS · ${attentionOnlyCount} vitals warning`
          : sosCount > 0
          ? `${sosCount} SOS alert${sosCount === 1 ? '' : 's'}`
          : `${attentionOnlyCount} vitals warning`,
      valueClass:
        sosCount > 0
          ? 'text-rose-400'
          : attentionTotal > 0
          ? 'text-amber-300'
          : 'text-white',
    },
    {
      label: 'Gateways online',
      tip: 'Active airborne drone and ground relay gateways receiving soldier check-ins.',
      value: snapshot && gateways.length > 0 ? `${onlineGateways.length} / ${gateways.length}` : '—',
      sub:
        !snapshot || gateways.length === 0
          ? 'Awaiting gateway status'
          : onlineGateways.length === 0
          ? 'No gateways active'
          : onlineGateways.map((g) => (g.type === 'uav' ? 'Drone' : 'Backup tower')).join(' + '),
    },
    {
      label: 'Messages delivered',
      tip: 'Percentage of sent patrol messages delivered cleanly without radio loss or interference.',
      value: hasDeliveryData ? `${(metrics.der * 100).toFixed(1)}%` : '—',
      sub: hasDeliveryData
        ? `${deliveredPackets} of ${generatedPackets} delivered${
            metrics.bufferedQueueSize > 0 ? ` · ${metrics.bufferedQueueSize} queued` : ''
          }`
        : 'No messages sent yet',
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {kpis.map((kpi) => (
        <div
          key={kpi.label}
          className="rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5"
        >
          <div className="text-[11px] font-medium text-slate-400 flex items-center">
            <span>{kpi.label}</span>
            <InfoTip text={kpi.tip} />
          </div>
          <div className={`text-lg font-bold font-mono mt-0.5 ${kpi.valueClass || 'text-white'}`}>
            {kpi.value}
          </div>
          <div className="text-[11px] text-slate-400">{kpi.sub}</div>
        </div>
      ))}
    </div>
  );
}

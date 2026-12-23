import React from 'react';
import TerrainMap from './TerrainMap.jsx';

export default function FieldMap({
  snapshot,
  packets = [],
  missingNodeIds = [],
  rescueAssignments = [],
  selectedNodeId,
  onSelectNode,
}) {
  return (
    <div className="space-y-2">
      {!snapshot && (
        <div className="px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900/70 text-xs text-slate-400">
          Waiting for live patrol telemetry... showing sector terrain.
        </div>
      )}
      <TerrainMap
        mode="patrol"
        snapshot={snapshot}
        packets={packets}
        missingNodeIds={missingNodeIds}
        rescueAssignments={rescueAssignments}
        selectedNodeId={selectedNodeId}
        onSelectNode={onSelectNode}
        heightClass="h-[410px]"
      />
    </div>
  );
}

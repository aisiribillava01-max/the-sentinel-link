import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle } from 'lucide-react';
import { apiFetch, checkBackendHealth, connectWs } from './api.js';
import LoginView from './components/LoginView.jsx';
import Header from './components/Header.jsx';
import KpiStrip from './components/KpiStrip.jsx';
import TacticalView from './components/TacticalView.jsx';
import ResponseView from './components/ResponseView.jsx';
import ResearchAdminView from './components/ResearchAdminView.jsx';
import FamilyPortal from './components/FamilyPortal.jsx';

export default function App() {
  const [auth, setAuth] = useState(() => {
    try {
      const saved = localStorage.getItem('sentinel_auth');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [tab, setTab] = useState(() =>
    auth?.user?.role === 'officer' ? 'gate' : 'tactical'
  );
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [wsFeed, setWsFeed] = useState([]);
  const [snapshot, setSnapshot] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [selectedPacketId, setSelectedPacketId] = useState(null);
  const [packets, setPackets] = useState([]);
  const [dbNodes, setDbNodes] = useState([]);
  const [sosEvents, setSosEvents] = useState([]);
  const [missingContacts, setMissingContacts] = useState([]);
  const [vitalsRules, setVitalsRules] = useState(null);
  const [vitalsBreaches, setVitalsBreaches] = useState([]);
  const [rescueAssignments, setRescueAssignments] = useState([]);
  const [devices, setDevices] = useState([]);
  const [storeForward, setStoreForward] = useState(null);
  const [familyMessages, setFamilyMessages] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [experiments, setExperiments] = useState(null);
  const [familyNetStatus, setFamilyNetStatus] = useState(null);
  const [backendConnected, setBackendConnected] = useState(true);
  const [actionError, setActionError] = useState('');

  const token = auth?.token;
  const user = auth?.user;
  const isFamily = user?.role === 'family';
  const isOfficer = user?.role === 'officer';

  const clearLiveData = useCallback(() => {
    setSnapshot(null);
    setPackets([]);
    setDbNodes([]);
    setSosEvents([]);
    setMissingContacts([]);
    setVitalsRules(null);
    setVitalsBreaches([]);
    setRescueAssignments([]);
    setDevices([]);
    setStoreForward(null);
    setFamilyMessages([]);
    setAuditLogs([]);
    setExperiments(null);
    setWsFeed([]);
    setFamilyNetStatus(null);
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('sentinel_auth');
    setAuth(null);
    clearLiveData();
  }, [clearLiveData]);

  const refreshData = useCallback(async () => {
    if (!token || !user) return;
    try {
      const famRes = await apiFetch('/api/family/messages', { token });
      setBackendConnected(true);
      setFamilyMessages(famRes.messages || []);

      if (user.role !== 'family') {
        const [pktRes, nodeRes, sosRes, mcRes, vitRes, rescueRes, devRes, sfRes, audRes, simRes] =
          await Promise.all([
            apiFetch('/api/packets?limit=30', { token }),
            apiFetch('/api/nodes', { token }),
            apiFetch('/api/sos', { token }),
            apiFetch('/api/contacts/missing', { token }),
            apiFetch('/api/vitals/rules', { token }),
            apiFetch('/api/rescue', { token }),
            apiFetch('/api/devices', { token }),
            apiFetch('/api/store-forward', { token }),
            apiFetch('/api/audit?limit=60', { token }),
            apiFetch('/api/sim/state', { token }),
          ]);
        setPackets(pktRes.packets || []);
        setDbNodes(nodeRes.nodes || []);
        setSosEvents(sosRes.sosEvents || []);
        setMissingContacts(mcRes.missingContacts || []);
        setVitalsRules(vitRes.rules || null);
        setVitalsBreaches(vitRes.breaches || []);
        setRescueAssignments(rescueRes.rescueAssignments || []);
        setDevices(devRes.devices || []);
        setStoreForward(sfRes || null);
        setAuditLogs(audRes.logs || []);
        setSnapshot(simRes.snapshot || null);
      }
    } catch (err) {
      if (err.status === 401 || err.message.includes('token')) {
        handleLogout();
        return;
      }
      if (err.isBackendDown) {
        setBackendConnected(false);
        clearLiveData();
      }
    }
  }, [token, user, clearLiveData, handleLogout]);

  useEffect(() => {
    if (!token || !user) return;
    refreshData();
    if (user.role !== 'family') {
      apiFetch('/api/experiments', { token })
        .then(setExperiments)
        .catch((err) => {
          if (err.isBackendDown) {
            setBackendConnected(false);
            clearLiveData();
          }
        });
    }

    const ws = connectWs(
      token,
      (msg) => {
        setBackendConnected(true);
        if (msg.type === 'SIM_SNAPSHOT') {
          setSnapshot(msg.data);
        } else if (msg.type === 'FAMILY_HEARTBEAT') {
          setFamilyNetStatus(msg.data?.networkStatus || null);
        } else if (msg.type === 'FAMILY_MESSAGE_RELEASED') {
          setFamilyMessages((prev) => [msg.data, ...prev.filter((m) => m.id !== msg.data.id)]);
        } else if (
          [
            'UPLINK_RECEIVED',
            'PACKET_INGESTED',
            'SOS_CREATED',
            'SOS_UPDATED',
            'CONTACT_MISSING',
            'CONTACT_RESTORED',
            'CONTACT_UPDATED',
            'VITALS_BREACH',
            'VITALS_RULES_UPDATED',
            'DEVICE_REGISTRY_UPDATED',
            'RESCUE_DISPATCHED',
            'RESCUE_UPDATED',
          ].includes(msg.type)
        ) {
          setWsFeed((prev) => [
            { id: `${Date.now()}-${Math.random()}`, ts: new Date().toLocaleTimeString(), ...msg },
            ...prev.slice(0, 14),
          ]);
          refreshData();
        }
      },
      async (status) => {
        setWsStatus(status);
        if (status === 'disconnected' || status === 'error') {
          const ok = await checkBackendHealth();
          if (!ok) {
            setBackendConnected(false);
            clearLiveData();
          }
        } else if (status === 'connected') {
          setBackendConnected(true);
        }
      }
    );

    const poll = setInterval(refreshData, 4000);
    return () => {
      ws.close();
      clearInterval(poll);
    };
  }, [token, user, refreshData, clearLiveData]);

  function handleLogin(data) {
    localStorage.setItem('sentinel_auth', JSON.stringify(data));
    setBackendConnected(true);
    setAuth(data);
    setTab(data?.user?.role === 'officer' ? 'gate' : 'tactical');
  }

  async function sendSimCmd(cmd) {
    setActionError('');
    try {
      await apiFetch('/api/sim/command', { token, method: 'POST', body: cmd });
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function triggerSosApi(nodeId) {
    setActionError('');
    try {
      await apiFetch('/api/sim/sos', { token, method: 'POST', body: { nodeId } });
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function decideSos(id, decision, note = '') {
    setActionError('');
    try {
      await apiFetch(`/api/sos/${id}/decision`, {
        token,
        method: 'POST',
        body: { decision, note: note || undefined },
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function decideFamily(id, decision) {
    setActionError('');
    try {
      await apiFetch(`/api/family/messages/${id}/decision`, {
        token,
        method: 'POST',
        body: { decision },
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function decideMissingContact(id, decision, note = '') {
    setActionError('');
    try {
      await apiFetch(`/api/contacts/missing/${id}/decision`, {
        token,
        method: 'POST',
        body: { decision, note: note || undefined },
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function toggleNodeSilence(nodeId, silent) {
    setActionError('');
    try {
      await apiFetch('/api/sim/node-silence', {
        token,
        method: 'POST',
        body: { nodeId, silent },
      });
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function triggerAbnormalApi(nodeId) {
    setActionError('');
    try {
      await apiFetch('/api/sim/abnormal', {
        token,
        method: 'POST',
        body: { nodeId },
      });
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function saveVitalsRules(patch) {
    setActionError('');
    try {
      const res = await apiFetch('/api/vitals/rules', {
        token,
        method: 'PUT',
        body: patch,
      });
      setVitalsRules(res.rules);
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function ackVitalsBreach(id) {
    setActionError('');
    try {
      await apiFetch(`/api/vitals/breaches/${id}/ack`, {
        token,
        method: 'POST',
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function dispatchRescueTeam(payload) {
    setActionError('');
    try {
      await apiFetch('/api/rescue/dispatch', {
        token,
        method: 'POST',
        body: payload,
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function completeRescueTeam(id) {
    setActionError('');
    try {
      await apiFetch(`/api/rescue/${id}/complete`, {
        token,
        method: 'POST',
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function sendFamilyReassurance(nodeId) {
    setActionError('');
    try {
      await apiFetch('/api/family/messages/send', {
        token,
        method: 'POST',
        body: { nodeId },
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function registerNewDevice(payload) {
    setActionError('');
    try {
      await apiFetch('/api/devices', {
        token,
        method: 'POST',
        body: payload,
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function setDeviceStatus(nodeId, status) {
    setActionError('');
    try {
      await apiFetch(`/api/devices/${encodeURIComponent(nodeId)}`, {
        token,
        method: 'PATCH',
        body: { status },
      });
      await refreshData();
    } catch (err) {
      setActionError(err.message);
    }
  }

  if (!auth) {
    return <LoginView onLogin={handleLogin} />;
  }

  const metrics = snapshot?.metrics || {};
  const simCfg = snapshot?.config || {};
  const pendingSosCount = sosEvents.filter((s) => s.status === 'pending').length;
  const pendingMissingCount = missingContacts.filter((m) => m.status === 'missing').length;
  const pendingBreachCount = vitalsBreaches.filter((b) => !b.acknowledged_by).length;
  const pendingFamCount = familyMessages.filter((m) => m.approval_status === 'pending').length;
  const pendingActionCount =
    pendingSosCount + pendingMissingCount + pendingBreachCount + pendingFamCount;
  const inspectedPacket = packets.find((p) => p.packet_id === selectedPacketId) || packets[0] || null;
  const latestSos = sosEvents[0] || null;
  const isConnected =
    backendConnected &&
    (wsStatus === 'connected' ||
      Boolean(snapshot) ||
      familyMessages.length > 0 ||
      packets.length > 0 ||
      backendConnected);

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <Header
        user={user}
        isConnected={isConnected}
        isFamily={isFamily}
        tab={tab}
        onSelectTab={setTab}
        pendingCount={pendingActionCount}
        onLogout={handleLogout}
      />

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-5 space-y-5">
        {!backendConnected ? (
          <div className="rounded-xl border border-rose-500/60 bg-rose-950/70 p-6 flex items-center gap-3 text-rose-100">
            <AlertTriangle className="w-6 h-6 text-rose-400 shrink-0" />
            <div className="space-y-1 text-sm">
              <div className="font-bold text-white">Backend disconnected</div>
              <p className="text-xs text-rose-200">
                Unable to reach the Express API or WebSocket server. No data is displayed until the
                backend reconnects. Start the full stack with <code>npm run dev</code>.
              </p>
            </div>
          </div>
        ) : (
          <>
            {actionError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-4 py-2 text-xs text-rose-200">
                {actionError}
              </div>
            )}

            {isFamily ? (
              <FamilyPortal messages={familyMessages} user={user} />
            ) : (
              <>
                <KpiStrip
                  snapshot={snapshot}
                  metrics={metrics}
                  dbNodes={dbNodes}
                  missingContacts={missingContacts}
                />

            {tab === 'tactical' && (
              <TacticalView
                snapshot={snapshot}
                packets={packets}
                dbNodes={dbNodes}
                missingContacts={missingContacts}
                rescueAssignments={rescueAssignments}
                selectedNode={selectedNode}
                onSelectNode={setSelectedNode}
                onSelectPacketId={setSelectedPacketId}
                simCfg={simCfg}
                onSendSimCmd={sendSimCmd}
                onTriggerSos={triggerSosApi}
                onTriggerAbnormal={triggerAbnormalApi}
                onToggleNodeSilence={toggleNodeSilence}
              />
            )}

            {tab === 'gate' && (
              <ResponseView
                snapshot={snapshot}
                sosEvents={sosEvents}
                warnings={(snapshot?.nodes || []).filter((n) => n.status === 'ABNORMAL')}
                nodes={snapshot?.nodes || []}
                missingContacts={missingContacts}
                vitalsBreaches={vitalsBreaches}
                rescueAssignments={rescueAssignments}
                familyMessages={familyMessages}
                isOfficer={isOfficer}
                onDecideSos={decideSos}
                onDecideMissingContact={decideMissingContact}
                onAckVitalsBreach={ackVitalsBreach}
                onDispatchRescue={dispatchRescueTeam}
                onCompleteRescue={completeRescueTeam}
                onSendFamilyReassurance={sendFamilyReassurance}
                onDecideFamily={decideFamily}
              />
            )}

            {tab === 'research' && (user?.role === 'command' || user?.role === 'officer') && (
              <ResearchAdminView
                wsFeed={wsFeed}
                inspectedPacket={inspectedPacket}
                experiments={experiments}
                auditLogs={auditLogs}
                devices={devices}
                vitalsRules={vitalsRules}
                storeForward={storeForward}
                onRegisterDevice={registerNewDevice}
                onSetDeviceStatus={setDeviceStatus}
                onSaveVitalsRules={saveVitalsRules}
              />
            )}
          </>
        )}
          </>
        )}
      </main>

      {/* Mandatory Honesty Footer on Every Page */}
      <footer className="border-t border-slate-900 bg-slate-950 py-3 px-4 text-center text-[11px] text-slate-500">
        Radio network simulated; server, database and security are real.
      </footer>
    </div>
  );
}

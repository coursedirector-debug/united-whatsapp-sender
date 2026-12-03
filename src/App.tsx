/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { SetupKeyModal } from './components/SetupKeyModal';
import { SimpleDashboard } from './components/SimpleDashboard';
import { TopBar } from './components/TopBar';
import { DEFAULT_COUNSELOR_MESSAGE } from './utils/messageFormatter';
import type {
  ApiConnectionConfig,
  CampaignRuntimeState,
  CampaignSettings,
  ConnectedSystemInfo,
  LeadItem,
  PromptsAndMediaConfig,
  QrSessionState,
  WhatsAppMode,
  WorkspacePublicState,
} from './types/workspace';

const DEFAULT_SYNC_KEY = 'UNITED-DESK-2026';

function getOrCreateDeviceId(): string {
  const storageKey = 'united_wa_device_id';
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing) return existing;
    const created = `dev-${crypto.randomUUID().slice(0, 12)}`;
    localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `dev-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getInitialDeviceLabel(): string {
  try {
    return localStorage.getItem('united_wa_device_label') || 'System 1 - Office PC';
  } catch {
    return 'System 1 - Office PC';
  }
}

function getInitialSenderName(): string {
  try {
    return localStorage.getItem('united_wa_sender_name') || '';
  } catch {
    return '';
  }
}

function getInitialInstitutionName(): string {
  try {
    const saved = localStorage.getItem('united_wa_institution_name');
    return saved !== null && saved.trim() ? saved : 'United NDT';
  } catch {
    return 'United NDT';
  }
}

function getInitialSyncKey(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('sync');
    if (fromUrl && /^[A-Z0-9_-]{4,40}$/i.test(fromUrl.trim())) {
      return fromUrl.trim().toUpperCase();
    }
    const saved = localStorage.getItem('united_wa_sync_key');
    if (saved && /^[A-Z0-9_-]{4,40}$/i.test(saved.trim())) {
      return saved.trim().toUpperCase();
    }
  } catch {
    // ignore
  }
  return DEFAULT_SYNC_KEY;
}

function getBrowserSummary(): string {
  const ua = navigator.userAgent;
  if (ua.includes('Edg/')) return 'Microsoft Edge';
  if (ua.includes('Chrome/')) return 'Google Chrome';
  if (ua.includes('Firefox/')) return 'Mozilla Firefox';
  if (ua.includes('Safari/')) return 'Apple Safari';
  return 'Desktop Browser';
}

const INITIAL_WORKSPACE: WorkspacePublicState = {
  syncKey: DEFAULT_SYNC_KEY,
  createdAt: '',
  updatedAt: '',
  whatsappMode: 'api',
  apiConfig: {
    endpointUrl: '',
    apiKeyMasked: '',
    hasApiKey: false,
    instanceId: '',
    templateName: '',
    verified: false,
    lastVerifiedAt: null,
    lastVerifyNote: '',
  },
  promptsAndMedia: {
    systemPrompt: DEFAULT_COUNSELOR_MESSAGE,
    brochurePdfUrl: '',
    posterImageUrl: '',
    mapsUrl: '',
    contactNumber: '',
    websiteUrl: '',
  },
  leads: [],
  campaignSettings: {
    minDelaySec: 8,
    maxDelaySec: 12,
    batchSize: 25,
    batchCooldownSec: 45,
    includeOptOut: true,
  },
  connectedSystems: [],
  maxSystems: 10,
  qrSession: {
    status: 'idle',
    qrDataUrl: null,
    linkedPhone: null,
    linkedName: null,
    message: 'Click "Show QR Code" to link your WhatsApp.',
  },
  campaign: {
    status: 'idle',
    total: 0,
    sent: 0,
    failed: 0,
    currentLeadId: null,
    currentLeadName: null,
    countdownSec: 0,
    phaseLabel: 'Ready',
    startedAt: null,
    logs: [],
  },
};

export default function App() {
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [deviceLabel, setDeviceLabel] = useState<string>(() => getInitialDeviceLabel());
  const [senderName, setSenderName] = useState<string>(() => getInitialSenderName());
  const [institutionName, setInstitutionName] = useState<string>(() => getInitialInstitutionName());
  const [syncKey, setSyncKey] = useState<string>(() => getInitialSyncKey());
  const [workspace, setWorkspace] = useState<WorkspacePublicState>(INITIAL_WORKSPACE);
  const [socketConnected, setSocketConnected] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  const socketRef = useRef<Socket | null>(null);

  const joinWorkspaceRoom = useCallback(
    (sock: Socket, targetKey: string, label: string) => {
      sock.emit('workspace:join', {
        syncKey: targetKey,
        deviceId,
        label,
        userAgentSummary: getBrowserSummary(),
      });
    },
    [deviceId],
  );

  useEffect(() => {
    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      setSyncError(null);
      joinWorkspaceRoom(socket, syncKey, deviceLabel);
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('workspace:state', (state: WorkspacePublicState) => {
      setWorkspace(state);
      setSyncError(null);
    });

    socket.on('workspace:systems', (connectedSystems: ConnectedSystemInfo[]) => {
      setWorkspace((prev) => ({ ...prev, connectedSystems }));
    });

    socket.on('workspace:mode', (whatsappMode: WhatsAppMode) => {
      setWorkspace((prev) => ({ ...prev, whatsappMode }));
    });

    socket.on('workspace:api-config', (apiConfig: ApiConnectionConfig) => {
      setWorkspace((prev) => ({ ...prev, apiConfig }));
    });

    socket.on('workspace:prompts', (promptsAndMedia: PromptsAndMediaConfig) => {
      setWorkspace((prev) => ({ ...prev, promptsAndMedia }));
    });

    socket.on('workspace:campaign-settings', (campaignSettings: CampaignSettings) => {
      setWorkspace((prev) => ({ ...prev, campaignSettings }));
    });

    socket.on('workspace:leads', (leads: LeadItem[]) => {
      setWorkspace((prev) => ({ ...prev, leads }));
    });

    socket.on('workspace:campaign', (campaign: CampaignRuntimeState) => {
      setWorkspace((prev) => ({ ...prev, campaign }));
    });

    socket.on('wa:qr-state', (qrSession: QrSessionState) => {
      setWorkspace((prev) => ({ ...prev, qrSession }));
    });

    socket.on('workspace:error', (err: { message?: string }) => {
      setSyncError(err?.message || 'Workspace synchronization error.');
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  const handleJoinSyncKey = useCallback(
    (nextKeyRaw: string) => {
      const nextKey = nextKeyRaw.trim().toUpperCase();
      if (!nextKey) return;
      setSyncKey(nextKey);
      setSyncError(null);
      try {
        localStorage.setItem('united_wa_sync_key', nextKey);
        const url = new URL(window.location.href);
        url.searchParams.set('sync', nextKey);
        window.history.replaceState({}, '', url.toString());
      } catch {
        // ignore
      }
      if (socketRef.current?.connected) {
        joinWorkspaceRoom(socketRef.current, nextKey, deviceLabel);
      }
    },
    [deviceLabel, joinWorkspaceRoom],
  );

  const handleGenerateNewKey = useCallback(async () => {
    const res = await fetch('/api/workspace/create', { method: 'POST' });
    const data = (await res.json()) as { syncKey?: string };
    if (data.syncKey) {
      handleJoinSyncKey(data.syncKey);
    }
  }, [handleJoinSyncKey]);

  const handleRenameDevice = useCallback((label: string) => {
    setDeviceLabel(label);
    try {
      localStorage.setItem('united_wa_device_label', label);
    } catch {
      // ignore
    }
    socketRef.current?.emit('workspace:rename-device', { label });
  }, []);

  const handleChangeSenderName = useCallback((name: string) => {
    setSenderName(name);
    try {
      localStorage.setItem('united_wa_sender_name', name);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeInstitutionName = useCallback((name: string) => {
    setInstitutionName(name);
    try {
      localStorage.setItem('united_wa_institution_name', name);
    } catch {
      // ignore
    }
  }, []);

  const handleKickDevice = useCallback((targetDeviceId: string) => {
    socketRef.current?.emit('workspace:kick-device', { targetDeviceId });
  }, []);

  const handleChangeMode = useCallback((mode: WhatsAppMode) => {
    setWorkspace((prev) => ({ ...prev, whatsappMode: mode }));
    socketRef.current?.emit('workspace:update-mode', { mode });
  }, []);

  const handleVerifyApi = useCallback(
    async (payload: {
      endpointUrl: string;
      apiKey: string;
      instanceId: string;
      templateName: string;
    }) => {
      const res = await fetch(`/api/workspace/${encodeURIComponent(syncKey)}/verify-api`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        note?: string;
        error?: string;
        apiConfig?: ApiConnectionConfig;
      };
      if (data.apiConfig) {
        setWorkspace((prev) => ({ ...prev, apiConfig: data.apiConfig! }));
      }
      return {
        ok: Boolean(res.ok && data.ok),
        message: data.note || data.error || 'Saved.',
      };
    },
    [syncKey],
  );

  const handleInitQr = useCallback(async () => {
    await fetch('/api/whatsapp/qr/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey }),
    });
  }, [syncKey]);

  const handleDisconnectQr = useCallback(async () => {
    await fetch('/api/whatsapp/qr/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey }),
    });
  }, [syncKey]);

  const handleAppendLeads = useCallback(
    (newLeads: Array<{ name: string; phone: string; course: string; details: string }>) => {
      socketRef.current?.emit('workspace:leads-append', { leads: newLeads });
    },
    [],
  );

  const handleDeleteLead = useCallback((id: string) => {
    socketRef.current?.emit('workspace:lead-delete', { id });
  }, []);

  const handleClearLeads = useCallback(() => {
    socketRef.current?.emit('workspace:leads-clear');
  }, []);

  const handleUpdateLeadFields = useCallback(
    (id: string, fields: { aiMessage?: string; course?: string; details?: string }) => {
      setWorkspace((prev) => ({
        ...prev,
        leads: prev.leads.map((l) => {
          if (l.id !== id) return l;
          const nextAi = fields.aiMessage !== undefined ? fields.aiMessage : l.aiMessage;
          return {
            ...l,
            ...fields,
            status: l.status === 'pending' && nextAi.trim() ? 'ready' : l.status,
          };
        }),
      }));
      socketRef.current?.emit('workspace:lead-update', { id, ...fields });
    },
    [],
  );

  const handleSavePromptsAndMedia = useCallback((config: PromptsAndMediaConfig) => {
    setWorkspace((prev) => ({ ...prev, promptsAndMedia: config }));
    socketRef.current?.emit('workspace:update-prompts', config);
  }, []);

  const handleUploadMediaFile = useCallback(
    async (kind: 'pdf' | 'poster', file: File) => {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      const res = await fetch(`/api/workspace/${encodeURIComponent(syncKey)}/upload-media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, fileName: file.name, dataBase64 }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        promptsAndMedia?: PromptsAndMediaConfig;
      };
      if (data.promptsAndMedia) {
        setWorkspace((prev) => ({ ...prev, promptsAndMedia: data.promptsAndMedia! }));
      }
      return { ok: Boolean(res.ok && data.ok), error: data.error };
    },
    [syncKey],
  );

  const handleGenerateAiMessages = useCallback(async () => {
    const res = await fetch('/api/ai/generate-messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey, senderName, institutionName }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      generatedCount?: number;
      error?: string;
      leads?: LeadItem[];
    };
    if (!res.ok) {
      return {
        ok: false,
        message: data.error || 'Could not generate AI messages.',
      };
    }
    if (data.leads) {
      setWorkspace((prev) => ({ ...prev, leads: data.leads! }));
    }
    return {
      ok: true,
      message: `Personalized course advice written for ${data.generatedCount ?? 0} students.`,
    };
  }, [syncKey, senderName, institutionName]);

  const handleStartCampaign = useCallback(async () => {
    const res = await fetch('/api/campaign/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey, senderName, institutionName }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(res.ok && data.ok), error: data.error };
  }, [syncKey, senderName, institutionName]);

  const handlePauseCampaign = useCallback(async () => {
    await fetch('/api/campaign/pause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey }),
    });
  }, [syncKey]);

  const handleResumeCampaign = useCallback(async () => {
    await fetch('/api/campaign/resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey }),
    });
  }, [syncKey]);

  const handleStopCampaign = useCallback(async () => {
    await fetch('/api/campaign/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncKey }),
    });
  }, [syncKey]);

  const isWhatsappReady = useMemo(() => {
    if (workspace.whatsappMode === 'api') {
      return Boolean(workspace.apiConfig.endpointUrl && workspace.apiConfig.verified);
    }
    return workspace.qrSession.status === 'ready';
  }, [workspace.whatsappMode, workspace.apiConfig, workspace.qrSession.status]);

  return (
    <div id="top" className="min-h-screen bg-[#F6F8F7] text-slate-900 flex flex-col">
      <TopBar
        socketConnected={socketConnected}
        activeSystemsCount={workspace.connectedSystems.length}
        maxSystems={workspace.maxSystems}
        isWhatsappReady={isWhatsappReady}
        onOpenSetup={() => setSetupOpen(true)}
      />

      {syncError && (
        <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-4 print:hidden">
          <div
            role="alert"
            className="px-4 py-2.5 text-xs text-red-900 bg-red-50 border border-red-200 rounded-xl"
          >
            {syncError}
          </div>
        </div>
      )}

      <div className="flex-1">
        <SimpleDashboard
          syncKey={syncKey}
          leads={workspace.leads}
          promptsAndMedia={workspace.promptsAndMedia}
          includeOptOut={workspace.campaignSettings.includeOptOut}
          campaign={workspace.campaign}
          isWhatsappReady={isWhatsappReady}
          senderName={senderName}
          institutionName={institutionName}
          onChangeSenderName={handleChangeSenderName}
          onChangeInstitutionName={handleChangeInstitutionName}
          onOpenSetup={() => setSetupOpen(true)}
          onAppendLeads={handleAppendLeads}
          onDeleteLead={handleDeleteLead}
          onClearLeads={handleClearLeads}
          onUpdateLeadFields={handleUpdateLeadFields}
          onSavePromptsAndMedia={handleSavePromptsAndMedia}
          onUploadMediaFile={handleUploadMediaFile}
          onGenerateAiMessages={handleGenerateAiMessages}
          onStartCampaign={handleStartCampaign}
          onPauseCampaign={handlePauseCampaign}
          onResumeCampaign={handleResumeCampaign}
          onStopCampaign={handleStopCampaign}
        />
      </div>

      <SetupKeyModal
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        syncKey={syncKey}
        deviceId={deviceId}
        deviceLabel={deviceLabel}
        connectedSystems={workspace.connectedSystems}
        maxSystems={workspace.maxSystems}
        mode={workspace.whatsappMode}
        apiConfig={workspace.apiConfig}
        qrSession={workspace.qrSession}
        onJoinSyncKey={handleJoinSyncKey}
        onGenerateNewKey={handleGenerateNewKey}
        onRenameDevice={handleRenameDevice}
        onKickDevice={handleKickDevice}
        onChangeMode={handleChangeMode}
        onVerifyApi={handleVerifyApi}
        onInitQr={handleInitQr}
        onDisconnectQr={handleDisconnectQr}
      />
    </div>
  );
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import type {
  CampaignLogEntry,
  CampaignRuntimeState,
  CampaignSettings,
  ConnectedSystemInfo,
  LeadItem,
  PromptsAndMediaConfig,
  QrSessionState,
  WhatsAppMode,
  WorkspacePublicState,
} from './src/types/workspace.ts';
import { generatePersonalizedBatch } from './server/aiEngine.ts';
import {
  maskSecret,
  normalizePhoneNumber,
  sanitizePublicUrl,
  sanitizeSyncKey,
} from './server/security.ts';
import {
  type InternalApiConfig,
  QrSessionManager,
  sendViaWhatsappApi,
  verifyWhatsappApiEndpoint,
} from './server/whatsappManager.ts';
import {
  DEFAULT_COUNSELOR_MESSAGE,
  formatHelplineNumber,
  type SenderProfile,
} from './src/utils/messageFormatter.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const MAX_SYSTEMS_PER_WORKSPACE = 10;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const WORKSPACES_FILE = path.join(DATA_DIR, 'workspaces.json');

interface InternalWorkspaceRecord {
  syncKey: string;
  createdAt: string;
  updatedAt: string;
  whatsappMode: WhatsAppMode;
  apiConfig: InternalApiConfig;
  promptsAndMedia: PromptsAndMediaConfig;
  leads: LeadItem[];
  campaignSettings: CampaignSettings;
}

interface ActiveDeviceEntry extends ConnectedSystemInfo {
  socketIds: Set<string>;
}

interface CampaignControl {
  abortRequested: boolean;
  paused: boolean;
}

const DEFAULT_SYSTEM_PROMPT = DEFAULT_COUNSELOR_MESSAGE;

function createDefaultWorkspace(syncKey: string): InternalWorkspaceRecord {
  const now = new Date().toISOString();
  return {
    syncKey,
    createdAt: now,
    updatedAt: now,
    whatsappMode: 'api',
    apiConfig: {
      endpointUrl: '',
      apiKey: '',
      instanceId: '',
      templateName: '',
      verified: false,
      lastVerifiedAt: null,
      lastVerifyNote: '',
    },
    promptsAndMedia: {
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      brochurePdfUrl: '',
      posterImageUrl: '',
      mapsUrl: '',
      contactNumber: '',
      websiteUrl: '',
    },
    leads: [],
    campaignSettings: {
      minDelaySec: 8,
      maxDelaySec: 15,
      batchSize: 25,
      batchCooldownSec: 45,
      includeOptOut: true,
    },
  };
}

function createInitialCampaignState(): CampaignRuntimeState {
  return {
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
  };
}

// Persistent workspace store
const workspaceStore = new Map<string, InternalWorkspaceRecord>();
const connectedDevices = new Map<string, Map<string, ActiveDeviceEntry>>();
const campaignStates = new Map<string, CampaignRuntimeState>();
const campaignControls = new Map<string, CampaignControl>();

function loadWorkspacesFromDisk(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(WORKSPACES_FILE)) {
      const raw = fs.readFileSync(WORKSPACES_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, InternalWorkspaceRecord>;
      for (const [key, rec] of Object.entries(parsed)) {
        const cleanKey = sanitizeSyncKey(key);
        if (cleanKey && rec && typeof rec === 'object') {
          workspaceStore.set(cleanKey, {
            ...createDefaultWorkspace(cleanKey),
            ...rec,
            syncKey: cleanKey,
          });
        }
      }
    }
  } catch (err) {
    console.error('Failed to load workspaces from disk:', err);
  }

  if (!workspaceStore.has('UNITED-DESK-2026')) {
    workspaceStore.set('UNITED-DESK-2026', createDefaultWorkspace('UNITED-DESK-2026'));
  }
}

let saveTimer: NodeJS.Timeout | null = null;
function scheduleSaveWorkspaces(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const obj: Record<string, InternalWorkspaceRecord> = {};
      for (const [key, val] of workspaceStore.entries()) {
        obj[key] = val;
      }
      const tmpPath = `${WORKSPACES_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmpPath, WORKSPACES_FILE);
    } catch (err) {
      console.error('Failed to persist workspaces:', err);
    }
  }, 250);
}

function getOrCreateWorkspace(syncKey: string): InternalWorkspaceRecord {
  let ws = workspaceStore.get(syncKey);
  if (!ws) {
    ws = createDefaultWorkspace(syncKey);
    workspaceStore.set(syncKey, ws);
    scheduleSaveWorkspaces();
  }
  return ws;
}

function getDeviceList(syncKey: string): ConnectedSystemInfo[] {
  const map = connectedDevices.get(syncKey);
  if (!map) return [];
  return Array.from(map.values()).map((entry) => ({
    deviceId: entry.deviceId,
    label: entry.label,
    connectedAt: entry.connectedAt,
    lastSeenAt: entry.lastSeenAt,
    userAgentSummary: entry.userAgentSummary,
  }));
}

function getCampaignState(syncKey: string): CampaignRuntimeState {
  let state = campaignStates.get(syncKey);
  if (!state) {
    state = createInitialCampaignState();
    campaignStates.set(syncKey, state);
  }
  return state;
}

function toPublicWorkspace(
  ws: InternalWorkspaceRecord,
  qrSession: QrSessionState,
): WorkspacePublicState {
  return {
    syncKey: ws.syncKey,
    createdAt: ws.createdAt,
    updatedAt: ws.updatedAt,
    whatsappMode: ws.whatsappMode,
    apiConfig: {
      endpointUrl: ws.apiConfig.endpointUrl,
      apiKeyMasked: maskSecret(ws.apiConfig.apiKey),
      hasApiKey: Boolean(ws.apiConfig.apiKey),
      instanceId: ws.apiConfig.instanceId,
      templateName: ws.apiConfig.templateName,
      verified: ws.apiConfig.verified,
      lastVerifiedAt: ws.apiConfig.lastVerifiedAt,
      lastVerifyNote: ws.apiConfig.lastVerifyNote,
    },
    promptsAndMedia: ws.promptsAndMedia,
    leads: ws.leads,
    campaignSettings: ws.campaignSettings,
    connectedSystems: getDeviceList(ws.syncKey),
    maxSystems: MAX_SYSTEMS_PER_WORKSPACE,
    qrSession,
    campaign: getCampaignState(ws.syncKey),
  };
}

function generateSyncKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) =>
    Array.from({ length: len }, () => chars[crypto.randomInt(0, chars.length)]).join('');
  return `UWS-${pick(4)}-${pick(4)}`;
}

function roomName(syncKey: string): string {
  return `ws:${syncKey}`;
}

function appendCampaignLog(
  syncKey: string,
  level: CampaignLogEntry['level'],
  message: string,
  leadName?: string,
  phone?: string,
): void {
  const state = getCampaignState(syncKey);
  const entry: CampaignLogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level,
    leadName,
    phone,
    message,
  };
  state.logs = [entry, ...state.logs].slice(0, 200);
}

async function sleepWithControl(
  syncKey: string,
  seconds: number,
  phasePrefix: string,
  io: SocketIOServer,
): Promise<boolean> {
  const state = getCampaignState(syncKey);
  const ctrl = campaignControls.get(syncKey);
  let remaining = Math.max(0, Math.round(seconds));

  while (remaining > 0) {
    if (!ctrl || ctrl.abortRequested) return false;
    while (ctrl.paused) {
      if (ctrl.abortRequested) return false;
      state.status = 'paused';
      state.phaseLabel = 'Paused by operator';
      io.to(roomName(syncKey)).emit('workspace:campaign', state);
      await new Promise((r) => setTimeout(r, 400));
    }

    state.countdownSec = remaining;
    state.phaseLabel = `${phasePrefix} (${remaining}s)`;
    io.to(roomName(syncKey)).emit('workspace:campaign', state);
    await new Promise((r) => setTimeout(r, 1000));
    remaining -= 1;
  }

  state.countdownSec = 0;
  return true;
}

async function runCampaignLoop(
  syncKey: string,
  io: SocketIOServer,
  qrManager: QrSessionManager,
  fallbackOrigin?: string,
  senderProfile?: SenderProfile,
) {
  const ws = getOrCreateWorkspace(syncKey);
  const state = getCampaignState(syncKey);
  const ctrl = campaignControls.get(syncKey);
  if (!ctrl) return;

  const queue = ws.leads.filter((l) => l.status !== 'sent');
  state.status = 'running';
  state.total = queue.length;
  state.sent = 0;
  state.failed = 0;
  state.countdownSec = 0;
  state.startedAt = new Date().toISOString();
  state.phaseLabel = `Starting dispatch for ${queue.length} leads`;
  appendCampaignLog(
    syncKey,
    'info',
    `Campaign started in ${ws.whatsappMode === 'api' ? 'Mode A (Bulk API)' : 'Mode B (QR Session)'} for ${queue.length} queued leads.`,
  );
  io.to(roomName(syncKey)).emit('workspace:campaign', state);

  let sentInBatch = 0;

  for (let idx = 0; idx < queue.length; idx++) {
    if (ctrl.abortRequested) break;

    while (ctrl.paused) {
      if (ctrl.abortRequested) break;
      state.status = 'paused';
      state.phaseLabel = 'Campaign paused';
      io.to(roomName(syncKey)).emit('workspace:campaign', state);
      await new Promise((r) => setTimeout(r, 400));
    }
    if (ctrl.abortRequested) break;

    const target = queue[idx];
    const leadRef = ws.leads.find((l) => l.id === target.id);
    if (!leadRef) continue;

    state.status = 'running';
    state.currentLeadId = leadRef.id;
    state.currentLeadName = leadRef.name;
    state.phaseLabel = `Sending ${idx + 1} of ${queue.length}: ${leadRef.name}`;
    leadRef.status = 'sending';
    leadRef.error = undefined;
    io.to(roomName(syncKey)).emit('workspace:leads', ws.leads);
    io.to(roomName(syncKey)).emit('workspace:campaign', state);

    const result =
      ws.whatsappMode === 'api'
        ? await sendViaWhatsappApi(
            ws.apiConfig,
            leadRef,
            ws.promptsAndMedia,
            ws.campaignSettings.includeOptOut,
            fallbackOrigin,
            senderProfile,
          )
        : await qrManager.sendViaQrSession(
            syncKey,
            leadRef,
            ws.promptsAndMedia,
            ws.campaignSettings.includeOptOut,
            senderProfile,
          );

    if (result.ok) {
      leadRef.status = 'sent';
      leadRef.sentAt = new Date().toISOString();
      state.sent += 1;
      sentInBatch += 1;
      appendCampaignLog(syncKey, 'success', result.detail, leadRef.name, leadRef.phone);
    } else {
      leadRef.status = 'failed';
      leadRef.error = result.detail;
      state.failed += 1;
      appendCampaignLog(syncKey, 'error', result.detail, leadRef.name, leadRef.phone);
    }

    ws.updatedAt = new Date().toISOString();
    scheduleSaveWorkspaces();
    io.to(roomName(syncKey)).emit('workspace:leads', ws.leads);
    io.to(roomName(syncKey)).emit('workspace:campaign', state);

    const hasMore = idx < queue.length - 1;
    if (!hasMore || ctrl.abortRequested) break;

    // Anti-block batch cooldown
    const batchSize = Math.max(1, ws.campaignSettings.batchSize || 25);
    if (sentInBatch >= batchSize) {
      sentInBatch = 0;
      const cooldownSec = Math.max(5, ws.campaignSettings.batchCooldownSec || 45);
      state.status = 'cooldown';
      appendCampaignLog(
        syncKey,
        'warning',
        `Batch limit (${batchSize}) reached. Cooling down for ${cooldownSec}s to prevent account flags.`,
      );
      io.to(roomName(syncKey)).emit('workspace:campaign', state);
      const ok = await sleepWithControl(syncKey, cooldownSec, 'Batch Cooldown', io);
      if (!ok) break;
    } else {
      // Randomized inter-message delay
      const minD = Math.max(2, ws.campaignSettings.minDelaySec || 8);
      const maxD = Math.max(minD, ws.campaignSettings.maxDelaySec || 15);
      const delaySec = minD + Math.floor(Math.random() * (maxD - minD + 1));
      const ok = await sleepWithControl(syncKey, delaySec, 'Anti-Block Delay', io);
      if (!ok) break;
    }
  }

  state.currentLeadId = null;
  state.currentLeadName = null;
  state.countdownSec = 0;

  if (ctrl.abortRequested) {
    state.status = 'stopped';
    state.phaseLabel = 'Campaign stopped by operator';
    appendCampaignLog(syncKey, 'warning', 'Campaign stopped manually.');
  } else {
    state.status = 'completed';
    state.phaseLabel = `Completed: ${state.sent} sent, ${state.failed} failed`;
    appendCampaignLog(
      syncKey,
      'info',
      `Campaign completed. Sent: ${state.sent}, Failed: ${state.failed}.`,
    );
  }

  campaignControls.delete(syncKey);
  io.to(roomName(syncKey)).emit('workspace:campaign', state);
}

async function bootstrapServer() {
  loadWorkspacesFromDisk();

  const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/uploads/:fileName', (req, res) => {
    const rawName = path.basename(String(req.params.fileName || ''));
    if (!/^[a-zA-Z0-9._-]+$/.test(rawName)) {
      res.status(400).send('Invalid file name');
      return;
    }
    const resolvedPath = path.resolve(UPLOADS_DIR, rawName);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).send('Forbidden');
      return;
    }
    if (!fs.existsSync(resolvedPath)) {
      res.status(404).send('Not found');
      return;
    }
    res.sendFile(resolvedPath);
  });

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: false,
    },
  });

  const qrManager = new QrSessionManager((syncKey, qrState) => {
    io.to(roomName(syncKey)).emit('wa:qr-state', qrState);
  });

  // Socket.io 10-System Real-Time Sync
  io.on('connection', (socket) => {
    let joinedSyncKey: string | null = null;
    let joinedDeviceId: string | null = null;

    socket.on(
      'workspace:join',
      (payload: { syncKey?: string; deviceId?: string; label?: string; userAgentSummary?: string }) => {
        const syncKey = sanitizeSyncKey(payload?.syncKey);
        if (!syncKey) {
          socket.emit('workspace:error', {
            code: 'INVALID_SYNC_KEY',
            message: 'Workspace Sync Key must be 4-40 alphanumeric characters (A-Z, 0-9, -).',
          });
          return;
        }

        const deviceId =
          typeof payload?.deviceId === 'string' && payload.deviceId.trim()
            ? payload.deviceId.trim().slice(0, 80)
            : socket.id;

        if (!connectedDevices.has(syncKey)) {
          connectedDevices.set(syncKey, new Map());
        }
        const roomDevices = connectedDevices.get(syncKey)!;

        // Enforce 10-system maximum
        if (!roomDevices.has(deviceId) && roomDevices.size >= MAX_SYSTEMS_PER_WORKSPACE) {
          socket.emit('workspace:error', {
            code: 'MAX_SYSTEMS_REACHED',
            message: `This Workspace Sync Key already has ${MAX_SYSTEMS_PER_WORKSPACE} / ${MAX_SYSTEMS_PER_WORKSPACE} Chrome systems connected. Disconnect an inactive device first.`,
          });
          return;
        }

        // Leave previous room if switching keys
        if (joinedSyncKey && joinedSyncKey !== syncKey && joinedDeviceId) {
          socket.leave(roomName(joinedSyncKey));
          const prevMap = connectedDevices.get(joinedSyncKey);
          const prevEntry = prevMap?.get(joinedDeviceId);
          if (prevEntry) {
            prevEntry.socketIds.delete(socket.id);
            if (prevEntry.socketIds.size === 0) {
              prevMap?.delete(joinedDeviceId);
            }
            io.to(roomName(joinedSyncKey)).emit('workspace:systems', getDeviceList(joinedSyncKey));
          }
        }

        joinedSyncKey = syncKey;
        joinedDeviceId = deviceId;
        socket.join(roomName(syncKey));

        const now = new Date().toISOString();
        const existingDevice = roomDevices.get(deviceId);
        const fallbackLabel = `System ${roomDevices.size + 1} - Chrome`;
        const cleanLabel =
          typeof payload?.label === 'string' && payload.label.trim()
            ? payload.label.trim().slice(0, 60)
            : existingDevice?.label || fallbackLabel;

        if (existingDevice) {
          existingDevice.socketIds.add(socket.id);
          existingDevice.lastSeenAt = now;
          existingDevice.label = cleanLabel;
        } else {
          roomDevices.set(deviceId, {
            deviceId,
            label: cleanLabel,
            connectedAt: now,
            lastSeenAt: now,
            userAgentSummary:
              typeof payload?.userAgentSummary === 'string'
                ? payload.userAgentSummary.slice(0, 60)
                : 'Chrome Browser',
            socketIds: new Set([socket.id]),
          });
        }

        const ws = getOrCreateWorkspace(syncKey);
        socket.emit('workspace:state', toPublicWorkspace(ws, qrManager.getState(syncKey)));
        io.to(roomName(syncKey)).emit('workspace:systems', getDeviceList(syncKey));
      },
    );

    socket.on('workspace:rename-device', (payload: { label?: string }) => {
      if (!joinedSyncKey || !joinedDeviceId) return;
      const cleanLabel = typeof payload?.label === 'string' ? payload.label.trim().slice(0, 60) : '';
      if (!cleanLabel) return;
      const entry = connectedDevices.get(joinedSyncKey)?.get(joinedDeviceId);
      if (entry) {
        entry.label = cleanLabel;
        entry.lastSeenAt = new Date().toISOString();
        io.to(roomName(joinedSyncKey)).emit('workspace:systems', getDeviceList(joinedSyncKey));
      }
    });

    socket.on('workspace:kick-device', (payload: { targetDeviceId?: string }) => {
      if (!joinedSyncKey || typeof payload?.targetDeviceId !== 'string') return;
      const roomDevices = connectedDevices.get(joinedSyncKey);
      const target = roomDevices?.get(payload.targetDeviceId);
      if (!target) return;
      for (const sid of target.socketIds) {
        io.to(sid).emit('workspace:error', {
          code: 'DEVICE_REMOVED',
          message: 'This Chrome session was disconnected from the Workspace Sync manager.',
        });
        io.sockets.sockets.get(sid)?.leave(roomName(joinedSyncKey));
      }
      roomDevices?.delete(payload.targetDeviceId);
      io.to(roomName(joinedSyncKey)).emit('workspace:systems', getDeviceList(joinedSyncKey));
    });

    socket.on('workspace:update-mode', (payload: { mode?: WhatsAppMode }) => {
      if (!joinedSyncKey) return;
      if (payload?.mode !== 'api' && payload?.mode !== 'qr') return;
      const ws = getOrCreateWorkspace(joinedSyncKey);
      ws.whatsappMode = payload.mode;
      ws.updatedAt = new Date().toISOString();
      scheduleSaveWorkspaces();
      io.to(roomName(joinedSyncKey)).emit('workspace:mode', ws.whatsappMode);
    });

    socket.on('workspace:update-prompts', (payload: Partial<PromptsAndMediaConfig>) => {
      if (!joinedSyncKey || !payload || typeof payload !== 'object') return;
      const ws = getOrCreateWorkspace(joinedSyncKey);
      ws.promptsAndMedia = {
        systemPrompt:
          typeof payload.systemPrompt === 'string'
            ? payload.systemPrompt.slice(0, 4000)
            : ws.promptsAndMedia.systemPrompt,
        brochurePdfUrl:
          typeof payload.brochurePdfUrl === 'string'
            ? sanitizePublicUrl(payload.brochurePdfUrl)
            : ws.promptsAndMedia.brochurePdfUrl,
        posterImageUrl:
          typeof payload.posterImageUrl === 'string'
            ? sanitizePublicUrl(payload.posterImageUrl)
            : ws.promptsAndMedia.posterImageUrl,
        mapsUrl:
          typeof payload.mapsUrl === 'string'
            ? sanitizePublicUrl(payload.mapsUrl)
            : ws.promptsAndMedia.mapsUrl,
        contactNumber:
          typeof payload.contactNumber === 'string'
            ? formatHelplineNumber(payload.contactNumber.trim().slice(0, 40))
            : ws.promptsAndMedia.contactNumber,
        websiteUrl:
          typeof payload.websiteUrl === 'string'
            ? sanitizePublicUrl(payload.websiteUrl)
            : ws.promptsAndMedia.websiteUrl,
      };
      ws.updatedAt = new Date().toISOString();
      scheduleSaveWorkspaces();
      io.to(roomName(joinedSyncKey)).emit('workspace:prompts', ws.promptsAndMedia);
    });

    socket.on('workspace:update-campaign-settings', (payload: Partial<CampaignSettings>) => {
      if (!joinedSyncKey || !payload || typeof payload !== 'object') return;
      const ws = getOrCreateWorkspace(joinedSyncKey);
      const minD = Math.max(2, Math.min(120, Number(payload.minDelaySec ?? ws.campaignSettings.minDelaySec)));
      const maxD = Math.max(minD, Math.min(180, Number(payload.maxDelaySec ?? ws.campaignSettings.maxDelaySec)));
      const batchSize = Math.max(5, Math.min(200, Number(payload.batchSize ?? ws.campaignSettings.batchSize)));
      const cooldown = Math.max(
        5,
        Math.min(600, Number(payload.batchCooldownSec ?? ws.campaignSettings.batchCooldownSec)),
      );
      ws.campaignSettings = {
        minDelaySec: minD,
        maxDelaySec: maxD,
        batchSize,
        batchCooldownSec: cooldown,
        includeOptOut:
          typeof payload.includeOptOut === 'boolean'
            ? payload.includeOptOut
            : ws.campaignSettings.includeOptOut,
      };
      ws.updatedAt = new Date().toISOString();
      scheduleSaveWorkspaces();
      io.to(roomName(joinedSyncKey)).emit('workspace:campaign-settings', ws.campaignSettings);
    });

    socket.on('workspace:leads-append', (payload: { leads?: Partial<LeadItem>[] }) => {
      if (!joinedSyncKey || !Array.isArray(payload?.leads)) return;
      const ws = getOrCreateWorkspace(joinedSyncKey);
      const existingPhones = new Set(ws.leads.map((l) => l.phone));
      const added: LeadItem[] = [];

      for (const item of payload.leads.slice(0, 2000)) {
        const phone = normalizePhoneNumber(item?.phone);
        const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 120) : '';
        if (!phone || !name || existingPhones.has(phone)) continue;
        existingPhones.add(phone);
        added.push({
          id: typeof item?.id === 'string' && item.id ? item.id : crypto.randomUUID(),
          name,
          phone,
          course: typeof item?.course === 'string' ? item.course.trim().slice(0, 120) : '',
          details: typeof item?.details === 'string' ? item.details.trim().slice(0, 500) : '',
          aiMessage: typeof item?.aiMessage === 'string' ? item.aiMessage.trim().slice(0, 1500) : '',
          status: item?.aiMessage ? 'ready' : 'pending',
        });
      }

      if (added.length > 0) {
        ws.leads = [...ws.leads, ...added];
        ws.updatedAt = new Date().toISOString();
        scheduleSaveWorkspaces();
        io.to(roomName(joinedSyncKey)).emit('workspace:leads', ws.leads);
      }
    });

    socket.on('workspace:lead-update', (payload: { id?: string; aiMessage?: string; course?: string; details?: string; name?: string }) => {
      if (!joinedSyncKey || typeof payload?.id !== 'string') return;
      const ws = getOrCreateWorkspace(joinedSyncKey);
      const lead = ws.leads.find((l) => l.id === payload.id);
      if (!lead) return;
      if (typeof payload.aiMessage === 'string') {
        lead.aiMessage = payload.aiMessage.slice(0, 2000);
        if (lead.status === 'pending' && lead.aiMessage.trim()) {
          lead.status = 'ready';
        }
      }
      if (typeof payload.course === 'string') lead.course = payload.course.slice(0, 120);
      if (typeof payload.details === 'string') lead.details = payload.details.slice(0, 500);
      if (typeof payload.name === 'string' && payload.name.trim()) lead.name = payload.name.trim().slice(0, 120);
      ws.updatedAt = new Date().toISOString();
      scheduleSaveWorkspaces();
      io.to(roomName(joinedSyncKey)).emit('workspace:leads', ws.leads);
    });

    socket.on('workspace:lead-delete', (payload: { id?: string }) => {
      if (!joinedSyncKey || typeof payload?.id !== 'string') return;
      const ws = getOrCreateWorkspace(joinedSyncKey);
      ws.leads = ws.leads.filter((l) => l.id !== payload.id);
      ws.updatedAt = new Date().toISOString();
      scheduleSaveWorkspaces();
      io.to(roomName(joinedSyncKey)).emit('workspace:leads', ws.leads);
    });

    socket.on('workspace:leads-clear', () => {
      if (!joinedSyncKey) return;
      const ws = getOrCreateWorkspace(joinedSyncKey);
      ws.leads = [];
      if (!campaignControls.has(joinedSyncKey)) {
        const freshCampaign = createInitialCampaignState();
        campaignStates.set(joinedSyncKey, freshCampaign);
        io.to(roomName(joinedSyncKey)).emit('workspace:campaign', freshCampaign);
      }
      ws.updatedAt = new Date().toISOString();
      scheduleSaveWorkspaces();
      io.to(roomName(joinedSyncKey)).emit('workspace:leads', ws.leads);
    });

    socket.on('disconnect', () => {
      if (!joinedSyncKey || !joinedDeviceId) return;
      const roomDevices = connectedDevices.get(joinedSyncKey);
      const entry = roomDevices?.get(joinedDeviceId);
      if (entry) {
        entry.socketIds.delete(socket.id);
        if (entry.socketIds.size === 0) {
          roomDevices?.delete(joinedDeviceId);
        }
        io.to(roomName(joinedSyncKey)).emit('workspace:systems', getDeviceList(joinedSyncKey));
      }
    });
  });

  // REST Endpoints
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'united-whatsapp-sender-center' });
  });

  app.post('/api/workspace/create', (_req, res) => {
    let key = generateSyncKey();
    while (workspaceStore.has(key)) {
      key = generateSyncKey();
    }
    const ws = getOrCreateWorkspace(key);
    res.json({ syncKey: ws.syncKey, workspace: toPublicWorkspace(ws, qrManager.getState(key)) });
  });

  app.get('/api/workspace/:syncKey', (req, res) => {
    const syncKey = sanitizeSyncKey(req.params.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key format.' });
      return;
    }
    const ws = getOrCreateWorkspace(syncKey);
    res.json({ workspace: toPublicWorkspace(ws, qrManager.getState(syncKey)) });
  });

  app.post('/api/workspace/:syncKey/verify-api', async (req, res) => {
    const syncKey = sanitizeSyncKey(req.params.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }

    const ws = getOrCreateWorkspace(syncKey);
    const endpointUrl = typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl.trim() : '';
    const submittedKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const effectiveKey = submittedKey || ws.apiConfig.apiKey;
    const instanceId = typeof req.body?.instanceId === 'string' ? req.body.instanceId.trim().slice(0, 120) : '';
    const templateName =
      typeof req.body?.templateName === 'string' ? req.body.templateName.trim().slice(0, 120) : '';

    const verification = await verifyWhatsappApiEndpoint(endpointUrl, effectiveKey);

    ws.apiConfig = {
      endpointUrl,
      apiKey: effectiveKey,
      instanceId,
      templateName,
      verified: verification.ok,
      lastVerifiedAt: new Date().toISOString(),
      lastVerifyNote: verification.note,
    };
    ws.whatsappMode = 'api';
    ws.updatedAt = new Date().toISOString();
    scheduleSaveWorkspaces();

    const publicState = toPublicWorkspace(ws, qrManager.getState(syncKey));
    io.to(roomName(syncKey)).emit('workspace:api-config', publicState.apiConfig);

    if (!verification.ok) {
      res.status(400).json({ ok: false, error: verification.note, apiConfig: publicState.apiConfig });
      return;
    }
    res.json({ ok: true, note: verification.note, apiConfig: publicState.apiConfig });
  });

  app.post('/api/workspace/:syncKey/upload-media', (req, res) => {
    const syncKey = sanitizeSyncKey(req.params.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const kind = req.body?.kind === 'pdf' ? 'pdf' : req.body?.kind === 'poster' ? 'poster' : null;
    const base64Data = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
    const origName = typeof req.body?.fileName === 'string' ? req.body.fileName : 'attachment';
    if (!kind || !base64Data) {
      res.status(400).json({ error: 'File payload is missing.' });
      return;
    }

    const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) {
      res.status(400).json({ error: 'File must be between 1 byte and 6 MB.' });
      return;
    }

    const extMatch = origName.toLowerCase().match(/\.(pdf|png|jpe?g|webp)$/);
    const ext = extMatch ? extMatch[1] : kind === 'pdf' ? 'pdf' : 'jpg';
    if (kind === 'pdf' && ext !== 'pdf') {
      res.status(400).json({ error: 'Course brochure must be a .pdf file.' });
      return;
    }
    if (kind === 'poster' && ext === 'pdf') {
      res.status(400).json({ error: 'Poster must be an image (.png, .jpg, .webp).' });
      return;
    }

    const savedName = `${syncKey.toLowerCase()}-${kind}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, savedName);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).send('Forbidden');
      return;
    }
    fs.writeFileSync(targetPath, buffer);

    const publicUrl = `/uploads/${savedName}`;
    const ws = getOrCreateWorkspace(syncKey);
    if (kind === 'pdf') {
      ws.promptsAndMedia.brochurePdfUrl = publicUrl;
    } else {
      ws.promptsAndMedia.posterImageUrl = publicUrl;
    }
    ws.updatedAt = new Date().toISOString();
    scheduleSaveWorkspaces();
    io.to(roomName(syncKey)).emit('workspace:prompts', ws.promptsAndMedia);

    res.json({ ok: true, url: publicUrl, promptsAndMedia: ws.promptsAndMedia });
  });

  // Mode B QR Routes
  app.post('/api/whatsapp/qr/init', async (req, res) => {
    const syncKey = sanitizeSyncKey(req.body?.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const ws = getOrCreateWorkspace(syncKey);
    ws.whatsappMode = 'qr';
    ws.updatedAt = new Date().toISOString();
    scheduleSaveWorkspaces();
    io.to(roomName(syncKey)).emit('workspace:mode', 'qr');

    const qrState = await qrManager.initializeSession(syncKey);
    res.json({ qrSession: qrState });
  });

  app.post('/api/whatsapp/qr/disconnect', async (req, res) => {
    const syncKey = sanitizeSyncKey(req.body?.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const qrState = await qrManager.disconnectSession(syncKey);
    res.json({ qrSession: qrState });
  });

  // AI Personalized Course Advice Engine
  app.post('/api/ai/generate-messages', async (req, res) => {
    const syncKey = sanitizeSyncKey(req.body?.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const ws = getOrCreateWorkspace(syncKey);
    const requestedIds = Array.isArray(req.body?.leadIds)
      ? new Set(req.body.leadIds.filter((id: unknown) => typeof id === 'string'))
      : null;

    const targetLeads = ws.leads.filter((l) => {
      if (requestedIds) return requestedIds.has(l.id);
      return l.status !== 'sent';
    });

    if (targetLeads.length === 0) {
      res.status(400).json({ error: 'No eligible leads in the queue to generate messages for.' });
      return;
    }

    const senderName =
      typeof req.body?.senderName === 'string' ? req.body.senderName.trim().slice(0, 80) : '';
    const institutionName =
      typeof req.body?.institutionName === 'string'
        ? req.body.institutionName.trim().slice(0, 100)
        : '';

    const BATCH_SIZE = 12;
    let generatedCount = 0;

    try {
      for (let i = 0; i < targetLeads.length; i += BATCH_SIZE) {
        const chunk = targetLeads.slice(i, i + BATCH_SIZE);
        for (const lead of chunk) {
          lead.status = 'generating';
        }
        io.to(roomName(syncKey)).emit('workspace:leads', ws.leads);

        const outputs = await generatePersonalizedBatch(
          chunk,
          ws.promptsAndMedia.systemPrompt,
          senderName,
          institutionName,
        );
        const outputMap = new Map(outputs.map((o) => [o.id, o.message]));

        for (const lead of chunk) {
          const msg = outputMap.get(lead.id);
          if (msg) {
            lead.aiMessage = msg;
            lead.status = 'ready';
            generatedCount += 1;
          } else {
            lead.status = lead.aiMessage ? 'ready' : 'pending';
          }
        }

        ws.updatedAt = new Date().toISOString();
        scheduleSaveWorkspaces();
        io.to(roomName(syncKey)).emit('workspace:leads', ws.leads);
      }

      res.json({ ok: true, generatedCount, leads: ws.leads });
    } catch (err: unknown) {
      // Revert any 'generating' statuses cleanly
      for (const lead of ws.leads) {
        if (lead.status === 'generating') {
          lead.status = lead.aiMessage ? 'ready' : 'pending';
        }
      }
      io.to(roomName(syncKey)).emit('workspace:leads', ws.leads);

      const message = err instanceof Error ? err.message : 'AI generation failed.';
      res.status(500).json({ error: message });
    }
  });

  // Bulk Campaign Controls
  app.post('/api/campaign/start', (req, res) => {
    const syncKey = sanitizeSyncKey(req.body?.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const ws = getOrCreateWorkspace(syncKey);

    const existingCtrl = campaignControls.get(syncKey);
    if (existingCtrl) {
      res.status(409).json({ error: 'A bulk campaign is already running in this workspace.' });
      return;
    }

    if (ws.whatsappMode === 'api') {
      if (!ws.apiConfig.endpointUrl || !ws.apiConfig.verified) {
        res.status(400).json({
          error: 'Verify and save your WhatsApp Bulk API endpoint in Mode A before starting the campaign.',
        });
        return;
      }
    } else {
      const qrState = qrManager.getState(syncKey);
      if (qrState.status !== 'ready') {
        res.status(400).json({
          error: 'Scan the WhatsApp Web QR code in Mode B until status shows Ready before starting.',
        });
        return;
      }
    }

    const pendingLeads = ws.leads.filter((l) => l.status !== 'sent');
    if (pendingLeads.length === 0) {
      res.status(400).json({ error: 'No unsent leads available in the queue.' });
      return;
    }

    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol;
    const host = req.get('host');
    const requestOrigin = host ? `${proto}://${host}` : undefined;

    const senderProfile: SenderProfile = {
      senderName:
        typeof req.body?.senderName === 'string' ? req.body.senderName.trim().slice(0, 80) : '',
      institutionName:
        typeof req.body?.institutionName === 'string'
          ? req.body.institutionName.trim().slice(0, 100)
          : '',
    };

    campaignControls.set(syncKey, { abortRequested: false, paused: false });
    void runCampaignLoop(syncKey, io, qrManager, requestOrigin, senderProfile);
    res.json({ ok: true, queued: pendingLeads.length });
  });

  app.post('/api/campaign/pause', (req, res) => {
    const syncKey = sanitizeSyncKey(req.body?.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const ctrl = campaignControls.get(syncKey);
    if (!ctrl) {
      res.status(404).json({ error: 'No active campaign.' });
      return;
    }
    ctrl.paused = true;
    const state = getCampaignState(syncKey);
    state.status = 'paused';
    state.phaseLabel = 'Paused by operator';
    appendCampaignLog(syncKey, 'warning', 'Campaign paused.');
    io.to(roomName(syncKey)).emit('workspace:campaign', state);
    res.json({ ok: true });
  });

  app.post('/api/campaign/resume', (req, res) => {
    const syncKey = sanitizeSyncKey(req.body?.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const ctrl = campaignControls.get(syncKey);
    if (!ctrl) {
      res.status(404).json({ error: 'No active campaign.' });
      return;
    }
    ctrl.paused = false;
    const state = getCampaignState(syncKey);
    state.status = 'running';
    state.phaseLabel = 'Resuming campaign...';
    appendCampaignLog(syncKey, 'info', 'Campaign resumed.');
    io.to(roomName(syncKey)).emit('workspace:campaign', state);
    res.json({ ok: true });
  });

  app.post('/api/campaign/stop', (req, res) => {
    const syncKey = sanitizeSyncKey(req.body?.syncKey);
    if (!syncKey) {
      res.status(400).json({ error: 'Invalid Workspace Sync Key.' });
      return;
    }
    const ctrl = campaignControls.get(syncKey);
    if (!ctrl) {
      res.status(404).json({ error: 'No active campaign.' });
      return;
    }
    ctrl.abortRequested = true;
    ctrl.paused = false;
    res.json({ ok: true });
  });

  // Vite dev middleware vs production static assets
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`United WhatsApp Sender Center listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrapServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});

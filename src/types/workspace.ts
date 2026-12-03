export type WhatsAppMode = 'api' | 'qr';

export type LeadStatus =
  | 'pending'
  | 'generating'
  | 'ready'
  | 'sending'
  | 'sent'
  | 'failed';

export interface LeadItem {
  id: string;
  name: string;
  phone: string;
  course: string;
  details: string;
  aiMessage: string;
  status: LeadStatus;
  error?: string;
  sentAt?: string;
}

export interface ApiConnectionConfig {
  endpointUrl: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  instanceId: string;
  templateName: string;
  verified: boolean;
  lastVerifiedAt: string | null;
  lastVerifyNote?: string;
}

export interface PromptsAndMediaConfig {
  systemPrompt: string;
  brochurePdfUrl: string;
  posterImageUrl: string;
  mapsUrl: string;
  contactNumber: string;
  websiteUrl: string;
}

export interface CampaignSettings {
  minDelaySec: number;
  maxDelaySec: number;
  batchSize: number;
  batchCooldownSec: number;
  includeOptOut: boolean;
}

export interface ConnectedSystemInfo {
  deviceId: string;
  label: string;
  connectedAt: string;
  lastSeenAt: string;
  userAgentSummary: string;
}

export type QrSessionStatus =
  | 'idle'
  | 'initializing'
  | 'qr_ready'
  | 'authenticated'
  | 'ready'
  | 'disconnected'
  | 'unavailable'
  | 'error';

export interface QrSessionState {
  status: QrSessionStatus;
  qrDataUrl: string | null;
  linkedPhone: string | null;
  linkedName: string | null;
  message: string;
}

export interface CampaignLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warning' | 'error';
  leadName?: string;
  phone?: string;
  message: string;
}

export type CampaignStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'cooldown'
  | 'completed'
  | 'stopped';

export interface CampaignRuntimeState {
  status: CampaignStatus;
  total: number;
  sent: number;
  failed: number;
  currentLeadId: string | null;
  currentLeadName: string | null;
  countdownSec: number;
  phaseLabel: string;
  startedAt: string | null;
  logs: CampaignLogEntry[];
}

export interface WorkspacePublicState {
  syncKey: string;
  createdAt: string;
  updatedAt: string;
  whatsappMode: WhatsAppMode;
  apiConfig: ApiConnectionConfig;
  promptsAndMedia: PromptsAndMediaConfig;
  leads: LeadItem[];
  campaignSettings: CampaignSettings;
  connectedSystems: ConnectedSystemInfo[];
  maxSystems: number;
  qrSession: QrSessionState;
  campaign: CampaignRuntimeState;
}

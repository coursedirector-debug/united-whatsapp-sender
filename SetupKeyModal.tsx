import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Monitor,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import type {
  ApiConnectionConfig,
  ConnectedSystemInfo,
  QrSessionState,
  WhatsAppMode,
} from '../types/workspace';

interface SetupKeyModalProps {
  open: boolean;
  onClose: () => void;
  syncKey: string;
  deviceId: string;
  deviceLabel: string;
  connectedSystems: ConnectedSystemInfo[];
  maxSystems: number;
  mode: WhatsAppMode;
  apiConfig: ApiConnectionConfig;
  qrSession: QrSessionState;
  onJoinSyncKey: (key: string) => void;
  onGenerateNewKey: () => Promise<void>;
  onRenameDevice: (label: string) => void;
  onKickDevice: (targetDeviceId: string) => void;
  onChangeMode: (mode: WhatsAppMode) => void;
  onVerifyApi: (payload: {
    endpointUrl: string;
    apiKey: string;
    instanceId: string;
    templateName: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onInitQr: () => Promise<void>;
  onDisconnectQr: () => Promise<void>;
}

export function SetupKeyModal({
  open,
  onClose,
  syncKey,
  deviceId,
  deviceLabel,
  connectedSystems,
  maxSystems,
  mode,
  apiConfig,
  qrSession,
  onJoinSyncKey,
  onGenerateNewKey,
  onRenameDevice,
  onKickDevice,
  onChangeMode,
  onVerifyApi,
  onInitQr,
  onDisconnectQr,
}: SetupKeyModalProps) {
  const [keyInput, setKeyInput] = useState(syncKey);
  const [labelInput, setLabelInput] = useState(deviceLabel);
  const [copiedLink, setCopiedLink] = useState(false);
  const [creatingKey, setCreatingKey] = useState(false);

  const [endpointUrl, setEndpointUrl] = useState(apiConfig.endpointUrl);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [instanceId, setInstanceId] = useState(apiConfig.instanceId);
  const [templateName, setTemplateName] = useState(apiConfig.templateName);
  const [showKey, setShowKey] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [qrBusy, setQrBusy] = useState(false);

  useEffect(() => {
    setKeyInput(syncKey);
  }, [syncKey]);

  useEffect(() => {
    setLabelInput(deviceLabel);
  }, [deviceLabel]);

  useEffect(() => {
    setEndpointUrl(apiConfig.endpointUrl);
    setInstanceId(apiConfig.instanceId);
    setTemplateName(apiConfig.templateName);
  }, [apiConfig.endpointUrl, apiConfig.instanceId, apiConfig.templateName]);

  if (!open) return null;

  const shareUrl = `${window.location.origin}/?sync=${encodeURIComponent(syncKey)}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSaveApi = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifying(true);
    setVerifyFeedback(null);
    try {
      const res = await onVerifyApi({
        endpointUrl: endpointUrl.trim(),
        apiKey: apiKeyInput.trim(),
        instanceId: instanceId.trim(),
        templateName: templateName.trim(),
      });
      setVerifyFeedback(res);
      if (res.ok) setApiKeyInput('');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-key-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="setup-key-title" className="text-lg font-bold text-slate-900">
              Setup & 10-System Sync Key
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Save your WhatsApp connection and Sync Key once—all 10 Chrome computers load it automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* 1. Workspace Sync Key (10 Systems) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                <span>1. Workspace Sync Key (10 Computers)</span>
              </h3>
              <span className="text-xs font-medium text-emerald-700 tabular-nums">
                Active Systems: {connectedSystems.length}/{maxSystems}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Workspace Sync Key"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value.toUpperCase())}
                placeholder="UNITED-DESK-2026"
                className="flex-1 min-w-[160px] px-3 py-2 text-sm font-mono font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={() => {
                  if (keyInput.trim()) onJoinSyncKey(keyInput.trim());
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap"
              >
                Save & Sync Key
              </button>
              <button
                type="button"
                disabled={creatingKey}
                onClick={async () => {
                  setCreatingKey(true);
                  try {
                    await onGenerateNewKey();
                  } finally {
                    setCreatingKey(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{creatingKey ? 'Creating...' : 'New Key'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Share Link</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label htmlFor="modal-device-label" className="text-xs text-slate-600">
                Computer Name:
              </label>
              <input
                id="modal-device-label"
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                onBlur={() => {
                  if (labelInput.trim()) onRenameDevice(labelInput.trim());
                }}
                placeholder="System 1 - Reception Desk"
                className="px-2.5 py-1 text-xs text-slate-900 bg-slate-50 border border-slate-300 rounded-md w-56 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {connectedSystems.length > 0 && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-36 overflow-y-auto">
                {connectedSystems.map((sys) => {
                  const isSelf = sys.deviceId === deviceId;
                  return (
                    <div
                      key={sys.deviceId}
                      className="px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 text-slate-800 truncate">
                        <Monitor className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span className="font-medium truncate">{sys.label}</span>
                        {isSelf && <span className="text-emerald-700 font-semibold">(This PC)</span>}
                      </div>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => onKickDevice(sys.deviceId)}
                          className="text-slate-400 hover:text-red-600 p-1"
                          title="Disconnect computer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. WhatsApp Connection */}
          <div className="pt-5 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                2. WhatsApp Connection
              </h3>

              <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => onChangeMode('api')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    mode === 'api'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 text-emerald-700" />
                  <span>WhatsApp API Key</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMode('qr')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    mode === 'qr'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5 text-slate-700" />
                  <span>Scan QR Code</span>
                </button>
              </div>
            </div>

            {mode === 'api' ? (
              <form onSubmit={handleSaveApi} className="space-y-3">
                <div>
                  <label htmlFor="modal-api-url" className="block text-xs font-medium text-slate-700 mb-1">
                    WhatsApp API Endpoint URL
                  </label>
                  <input
                    id="modal-api-url"
                    type="url"
                    required
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://graph.facebook.com/v20.0/PHONE_ID/messages"
                    className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label htmlFor="modal-api-key" className="block text-xs font-medium text-slate-700 mb-1">
                    WhatsApp API Key / Bearer Token
                  </label>
                  <div className="relative">
                    <input
                      id="modal-api-key"
                      type={showKey ? 'text' : 'password'}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder={
                        apiConfig.hasApiKey
                          ? `Saved (${apiConfig.apiKeyMasked}) — leave blank to keep`
                          : 'Paste your WhatsApp API Key'
                      }
                      className="w-full pl-3 pr-9 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label={showKey ? 'Hide key' : 'Show key'}
                    >
                      {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="modal-instance" className="block text-xs font-medium text-slate-700 mb-1">
                      Instance / Phone ID (optional)
                    </label>
                    <input
                      id="modal-instance"
                      type="text"
                      value={instanceId}
                      onChange={(e) => setInstanceId(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="modal-template" className="block text-xs font-medium text-slate-700 mb-1">
                      Template Name (optional)
                    </label>
                    <input
                      id="modal-template"
                      type="text"
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-slate-600">
                    {apiConfig.verified ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-4 h-4" />
                        Connected & Saved
                      </span>
                    ) : (
                      <span>Not verified yet</span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={verifying}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{verifying ? 'Checking...' : 'Verify & Save API'}</span>
                  </button>
                </div>

                {verifyFeedback && (
                  <div
                    className={`px-3 py-2 text-xs rounded-lg border flex items-center gap-2 ${
                      verifyFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    {verifyFeedback.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    )}
                    <span>{verifyFeedback.message}</span>
                  </div>
                )}
              </form>
            ) : (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-center gap-5">
                <div className="w-48 h-48 bg-white border border-slate-200 rounded-lg flex items-center justify-center shrink-0 p-2">
                  {qrSession.status === 'qr_ready' && qrSession.qrDataUrl ? (
                    <img
                      src={qrSession.qrDataUrl}
                      alt="WhatsApp Web QR Code"
                      className="w-full h-full object-contain"
                    />
                  ) : qrSession.status === 'ready' ? (
                    <div className="text-center space-y-1.5 p-2">
                      <Smartphone className="w-8 h-8 text-emerald-700 mx-auto" />
                      <div className="text-xs font-semibold text-slate-900">
                        {qrSession.linkedName || 'Connected'}
                      </div>
                      {qrSession.linkedPhone && (
                        <div className="text-[11px] font-mono text-slate-600">
                          {qrSession.linkedPhone}
                        </div>
                      )}
                    </div>
                  ) : qrSession.status === 'initializing' || qrSession.status === 'authenticated' ? (
                    <RefreshCw className="w-7 h-7 text-emerald-700 animate-spin" />
                  ) : (
                    <QrCode className="w-10 h-10 text-slate-300" />
                  )}
                </div>

                <div className="space-y-3 text-xs text-slate-600 flex-1">
                  <p className="text-slate-800 font-medium">{qrSession.message}</p>
                  <p>
                    Open WhatsApp on your phone → <strong>Linked Devices</strong> → <strong>Link a Device</strong> to scan.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={qrBusy || qrSession.status === 'initializing'}
                      onClick={async () => {
                        setQrBusy(true);
                        try {
                          await onInitQr();
                        } finally {
                          setQrBusy(false);
                        }
                      }}
                      className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60"
                    >
                      {qrSession.status === 'qr_ready' ? 'Refresh QR Code' : 'Show QR Code'}
                    </button>

                    {(qrSession.status === 'ready' || qrSession.status === 'qr_ready') && (
                      <button
                        type="button"
                        disabled={qrBusy}
                        onClick={async () => {
                          setQrBusy(true);
                          try {
                            await onDisconnectQr();
                          } finally {
                            setQrBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                      >
                        <Unplug className="w-3.5 h-3.5" />
                        <span>Disconnect</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Built-in AI & Chrome Shortcut Info */}
          <div className="pt-4 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
            <div>
              <strong className="text-slate-900">AI Course Advice Writer:</strong> Built-in and active automatically on the server.
            </div>
            <div>
              <strong className="text-slate-900">Install on 10 Office PCs:</strong> Open the Share Link in Google Chrome, click <strong>⋮ → Cast, save, and share → Install page as app</strong>.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

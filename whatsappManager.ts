import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import pkg from 'whatsapp-web.js';
import type {
  LeadItem,
  PromptsAndMediaConfig,
  QrSessionState,
} from '../src/types/workspace.ts';
import { sanitizePublicUrl, validateExternalUrl } from './security.ts';
import {
  composeWhatsAppCaption,
  type SenderProfile,
} from '../src/utils/messageFormatter.ts';

const { Client, LocalAuth, MessageMedia } = pkg as {
  Client: any;
  LocalAuth: any;
  MessageMedia: any;
};

export interface InternalApiConfig {
  endpointUrl: string;
  apiKey: string;
  instanceId: string;
  templateName: string;
  verified: boolean;
  lastVerifiedAt: string | null;
  lastVerifyNote?: string;
}

function detectChromiumExecutable(): string | undefined {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export function composeFullWhatsAppText(
  lead: LeadItem,
  media: PromptsAndMediaConfig,
  includeOptOut: boolean,
  senderProfile?: SenderProfile,
): string {
  return composeWhatsAppCaption(lead, media, includeOptOut, senderProfile);
}

export async function verifyWhatsappApiEndpoint(
  endpointUrl: string,
  apiKey: string,
): Promise<{ ok: boolean; status?: number; note: string }> {
  const check = await validateExternalUrl(endpointUrl);
  if (!check.ok || !check.url) {
    return { ok: false, note: check.error || 'Invalid API endpoint URL.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
      headers['x-api-key'] = apiKey;
    }

    const res = await fetch(check.url.toString(), {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: res.status,
        note: `Authentication rejected by gateway (HTTP ${res.status}). Check your Bearer Token / API Key.`,
      };
    }

    // Many POST-only message gateways (Meta Graph API, custom webhooks) return 400 or 405 on GET
    if (res.ok || res.status === 400 || res.status === 404 || res.status === 405) {
      return {
        ok: true,
        status: res.status,
        note: `Endpoint reachable (HTTP ${res.status}). Credentials saved to workspace.`,
      };
    }

    return {
      ok: false,
      status: res.status,
      note: `Gateway responded with HTTP ${res.status}. Verify endpoint URL.`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Connection failed';
    return {
      ok: false,
      note: `Unable to reach endpoint: ${message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendViaWhatsappApi(
  apiConfig: InternalApiConfig,
  lead: LeadItem,
  media: PromptsAndMediaConfig,
  includeOptOut: boolean,
  fallbackOrigin?: string,
  senderProfile?: SenderProfile,
): Promise<{ ok: boolean; detail: string }> {
  const check = await validateExternalUrl(apiConfig.endpointUrl);
  if (!check.ok || !check.url) {
    return { ok: false, detail: check.error || 'Invalid WhatsApp API endpoint URL.' };
  }

  const fullText = composeFullWhatsAppText(lead, media, includeOptOut, senderProfile);
  const cleanDigits = lead.phone.replace(/\D/g, '');
  const isMetaGraph = check.url.hostname.includes('graph.facebook.com');

  const envAppUrl =
    process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL' ? process.env.APP_URL : '';
  const publicBase = (envAppUrl || fallbackOrigin || '').replace(/\/$/, '');

  const resolveAttachmentUrl = (raw: string): string | undefined => {
    const sanitized = sanitizePublicUrl(raw);
    if (!sanitized) return undefined;
    if (sanitized.startsWith('/uploads/') && publicBase) {
      return `${publicBase}${sanitized}`;
    }
    return sanitized;
  };

  const posterUrl = resolveAttachmentUrl(media.posterImageUrl);
  const pdfUrl = resolveAttachmentUrl(media.brochurePdfUrl);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiConfig.apiKey) {
    headers.Authorization = `Bearer ${apiConfig.apiKey}`;
    headers['x-api-key'] = apiConfig.apiKey;
  }

  const postGatewayPayload = async (
    payload: Record<string, unknown>,
  ): Promise<{ ok: boolean; status: number; text: string }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(check.url!.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await res.text().catch(() => '');
      return { ok: res.ok, status: res.status, text };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    // STEP 1: Send Poster Image (with complete formatted caption) OR Text if no poster
    const primaryPayload: Record<string, unknown> = isMetaGraph
      ? apiConfig.templateName
        ? {
            messaging_product: 'whatsapp',
            to: cleanDigits,
            type: 'template',
            template: {
              name: apiConfig.templateName,
              language: { code: 'en' },
              components: [
                {
                  type: 'body',
                  parameters: [
                    { type: 'text', text: lead.name },
                    { type: 'text', text: fullText.slice(0, 900) },
                  ],
                },
              ],
            },
          }
        : posterUrl && posterUrl.startsWith('http')
          ? {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: cleanDigits,
              type: 'image',
              image: {
                link: posterUrl,
                caption: fullText,
              },
            }
          : {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: cleanDigits,
              type: 'text',
              text: { preview_url: false, body: fullText },
            }
      : posterUrl
        ? {
            messaging_product: 'whatsapp',
            to: lead.phone,
            phone: lead.phone,
            chatId: `${cleanDigits}@c.us`,
            instanceId: apiConfig.instanceId || undefined,
            studentName: lead.name,
            course: lead.course,
            details: lead.details,
            type: 'image',
            image: {
              link: posterUrl,
              caption: fullText,
            },
            caption: fullText,
            message: fullText,
          }
        : {
            messaging_product: 'whatsapp',
            to: lead.phone,
            phone: lead.phone,
            chatId: `${cleanDigits}@c.us`,
            instanceId: apiConfig.instanceId || undefined,
            templateName: apiConfig.templateName || undefined,
            studentName: lead.name,
            course: lead.course,
            details: lead.details,
            type: 'text',
            text: { preview_url: false, body: fullText },
            message: fullText,
          };

    const step1 = await postGatewayPayload(primaryPayload);
    if (!step1.ok) {
      return {
        ok: false,
        detail: `API HTTP ${step1.status}: ${step1.text.slice(0, 180) || 'Dispatch failed'}`,
      };
    }

    // STEP 2: Immediately send Course Brochure as a native PDF Document attachment
    let sentPdf = false;
    if (pdfUrl) {
      const pdfPayload: Record<string, unknown> = isMetaGraph
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: cleanDigits,
            type: 'document',
            document: {
              link: pdfUrl,
              filename: 'Course_Brochure.pdf',
            },
          }
        : {
            messaging_product: 'whatsapp',
            to: lead.phone,
            phone: lead.phone,
            chatId: `${cleanDigits}@c.us`,
            instanceId: apiConfig.instanceId || undefined,
            studentName: lead.name,
            type: 'document',
            document: {
              link: pdfUrl,
              filename: 'Course_Brochure.pdf',
            },
            filename: 'Course_Brochure.pdf',
          };

      const step2 = await postGatewayPayload(pdfPayload);
      if (!step2.ok) {
        return {
          ok: false,
          detail: `Caption sent, but PDF attachment failed (HTTP ${step2.status}): ${step2.text.slice(0, 140)}`,
        };
      }
      sentPdf = true;
    }

    return {
      ok: true,
      detail: `Delivered via WhatsApp API${posterUrl ? ' (Image + Caption)' : ' (Text)'}${sentPdf ? ' + Course_Brochure.pdf' : ''}`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Request error';
    return { ok: false, detail: `API delivery error: ${message}` };
  }
}

type QrStateListener = (syncKey: string, state: QrSessionState) => void;

interface ManagedQrClient {
  client: any;
  state: QrSessionState;
}

export class QrSessionManager {
  private sessions = new Map<string, ManagedQrClient>();
  private onStateChange: QrStateListener;
  private authBaseDir: string;

  constructor(onStateChange: QrStateListener) {
    this.onStateChange = onStateChange;
    this.authBaseDir = path.resolve(process.cwd(), '.wwebjs_auth');
  }

  getState(syncKey: string): QrSessionState {
    const existing = this.sessions.get(syncKey);
    if (existing) return existing.state;
    return {
      status: 'idle',
      qrDataUrl: null,
      linkedPhone: null,
      linkedName: null,
      message: 'Click "Initialize QR Scanner" to link a WhatsApp account.',
    };
  }

  private setState(syncKey: string, next: QrSessionState): void {
    const entry = this.sessions.get(syncKey);
    if (entry) {
      entry.state = next;
    }
    this.onStateChange(syncKey, next);
  }

  async initializeSession(syncKey: string): Promise<QrSessionState> {
    const existing = this.sessions.get(syncKey);
    if (
      existing &&
      (existing.state.status === 'initializing' ||
        existing.state.status === 'qr_ready' ||
        existing.state.status === 'ready' ||
        existing.state.status === 'authenticated')
    ) {
      return existing.state;
    }

    if (existing?.client) {
      try {
        await existing.client.destroy();
      } catch {
        // ignore cleanup errors
      }
      this.sessions.delete(syncKey);
    }

    const executablePath = detectChromiumExecutable();

    const initialState: QrSessionState = {
      status: 'initializing',
      qrDataUrl: null,
      linkedPhone: null,
      linkedName: null,
      message: 'Starting headless WhatsApp Web session...',
    };

    const puppeteerOptions: Record<string, unknown> = {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu',
      ],
    };

    if (executablePath) {
      puppeteerOptions.executablePath = executablePath;
    }

    const client = new Client({
      authStrategy: new LocalAuth({
        clientId: syncKey.toLowerCase(),
        dataPath: this.authBaseDir,
      }),
      puppeteer: puppeteerOptions,
    });

    this.sessions.set(syncKey, { client, state: initialState });
    this.onStateChange(syncKey, initialState);

    client.on('qr', async (qr: string) => {
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, {
          width: 280,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        this.setState(syncKey, {
          status: 'qr_ready',
          qrDataUrl,
          linkedPhone: null,
          linkedName: null,
          message: 'Open WhatsApp on your phone → Linked Devices → Link a Device and scan.',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'QR encoding error';
        this.setState(syncKey, {
          status: 'error',
          qrDataUrl: null,
          linkedPhone: null,
          linkedName: null,
          message: msg,
        });
      }
    });

    client.on('authenticated', () => {
      this.setState(syncKey, {
        status: 'authenticated',
        qrDataUrl: null,
        linkedPhone: null,
        linkedName: null,
        message: 'QR scanned successfully. Syncing WhatsApp chats...',
      });
    });

    client.on('ready', () => {
      const info = client.info;
      const linkedPhone = info?.wid?.user ? `+${info.wid.user}` : null;
      const linkedName = info?.pushname || 'Linked WhatsApp Account';
      this.setState(syncKey, {
        status: 'ready',
        qrDataUrl: null,
        linkedPhone,
        linkedName,
        message: `Connected as ${linkedName}${linkedPhone ? ` (${linkedPhone})` : ''}.`,
      });
    });

    client.on('auth_failure', (msg: string) => {
      this.setState(syncKey, {
        status: 'error',
        qrDataUrl: null,
        linkedPhone: null,
        linkedName: null,
        message: `WhatsApp authentication failed: ${msg}`,
      });
    });

    client.on('disconnected', (reason: string) => {
      this.setState(syncKey, {
        status: 'disconnected',
        qrDataUrl: null,
        linkedPhone: null,
        linkedName: null,
        message: `WhatsApp Web disconnected (${reason}).`,
      });
    });

    client.initialize().catch((err: unknown) => {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isMissingBrowser =
        rawMsg.includes('Could not find Chrome') ||
        rawMsg.includes('Failed to launch the browser') ||
        rawMsg.includes('ENOENT') ||
        rawMsg.includes('libnss3') ||
        rawMsg.includes('executablePath');

      this.setState(syncKey, {
        status: isMissingBrowser ? 'unavailable' : 'error',
        qrDataUrl: null,
        linkedPhone: null,
        linkedName: null,
        message: isMissingBrowser
          ? 'Headless Chromium is not installed on this preview container. Use Mode A (Bulk API URL & Key) here, or deploy with Docker/Chromium (see Setup & 10-System Guide) to run QR mode.'
          : `QR session failed to start: ${rawMsg.slice(0, 220)}`,
      });
    });

    return initialState;
  }

  async disconnectSession(syncKey: string): Promise<QrSessionState> {
    const entry = this.sessions.get(syncKey);
    if (entry?.client) {
      try {
        await entry.client.logout();
      } catch {
        // ignore if already logged out
      }
      try {
        await entry.client.destroy();
      } catch {
        // ignore
      }
    }
    this.sessions.delete(syncKey);
    const next: QrSessionState = {
      status: 'idle',
      qrDataUrl: null,
      linkedPhone: null,
      linkedName: null,
      message: 'Linked WhatsApp session disconnected.',
    };
    this.onStateChange(syncKey, next);
    return next;
  }

  async sendViaQrSession(
    syncKey: string,
    lead: LeadItem,
    media: PromptsAndMediaConfig,
    includeOptOut: boolean,
    senderProfile?: SenderProfile,
  ): Promise<{ ok: boolean; detail: string }> {
    const entry = this.sessions.get(syncKey);
    if (!entry || entry.state.status !== 'ready') {
      return {
        ok: false,
        detail: 'QR-linked WhatsApp session is not ready. Scan the QR code first.',
      };
    }

    const digits = lead.phone.replace(/\D/g, '');
    const chatId = `${digits}@c.us`;
    const client = entry.client;

    try {
      const isRegistered = await client.isRegisteredUser(chatId);
      if (!isRegistered) {
        return {
          ok: false,
          detail: `${lead.phone} is not registered on WhatsApp.`,
        };
      }

      // Anti-block typing simulation
      try {
        const chat = await client.getChatById(chatId);
        await chat.sendStateTyping();
        await new Promise((r) => setTimeout(r, 1500 + Math.floor(Math.random() * 1200)));
      } catch {
        // continue even if chat object wasn't cached yet
      }

      const fullText = composeFullWhatsAppText(lead, media, includeOptOut, senderProfile);
      const safePoster = sanitizePublicUrl(media.posterImageUrl);
      const safePdf = sanitizePublicUrl(media.brochurePdfUrl);
      const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');

      const loadMediaItem = async (urlOrPath: string): Promise<any | null> => {
        if (urlOrPath.startsWith('/uploads/')) {
          const fileName = path.basename(urlOrPath);
          const resolved = path.resolve(uploadsDir, fileName);
          if (resolved.startsWith(uploadsDir + path.sep) && fs.existsSync(resolved)) {
            return MessageMedia.fromFilePath(resolved);
          }
          return null;
        }
        const check = await validateExternalUrl(urlOrPath);
        if (!check.ok) return null;
        return MessageMedia.fromUrl(urlOrPath, { unsafeMime: true });
      };

      let sentPoster = false;
      if (safePoster) {
        try {
          const posterMedia = await loadMediaItem(safePoster);
          if (posterMedia) {
            await client.sendMessage(chatId, posterMedia, { caption: fullText });
            sentPoster = true;
          }
        } catch {
          // fallback to text message if poster fails
        }
      }

      if (!sentPoster) {
        await client.sendMessage(chatId, fullText);
      }

      let sentPdf = false;
      if (safePdf) {
        const pdfMedia = await loadMediaItem(safePdf);
        if (pdfMedia) {
          pdfMedia.filename = 'Course_Brochure.pdf';
          if (!pdfMedia.mimetype || pdfMedia.mimetype === 'application/octet-stream') {
            pdfMedia.mimetype = 'application/pdf';
          }
          await client.sendMessage(chatId, pdfMedia, {
            sendMediaAsDocument: true,
          });
          sentPdf = true;
        }
      }

      return {
        ok: true,
        detail: `Sent via QR session${sentPoster ? ' + Poster' : ''}${sentPdf ? ' + Course_Brochure.pdf' : ''}`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown QR send error';
      return { ok: false, detail: `QR send error: ${msg}` };
    }
  }
}

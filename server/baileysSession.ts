import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { formatPairingCode } from '../src/utils/botGenerator';
import { PAIRING_CODE_TTL_MS, QR_CODE_TTL_MS } from '../src/utils/constants';
import type { PairingSession } from '../src/types/bot';

const TEMP_BASE_DIR = path.resolve(process.cwd(), 'temp');
const MAX_CONCURRENT_SESSIONS = 15;
const REQUEST_TIMEOUT_MS = 25_000;
const SESSION_CLEANUP_MS = 180_000;
const activeSockets = new Map<string, { sock: WASocket; cleanupTimer: NodeJS.Timeout }>();

function ensureTempBase(): void {
  fs.mkdirSync(TEMP_BASE_DIR, { recursive: true });
}

function resolveSafeSessionDir(sessionId: string): string {
  const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new Error('Invalid session identifier.');
  }
  const resolved = path.resolve(TEMP_BASE_DIR, safeId);
  if (!resolved.startsWith(TEMP_BASE_DIR + path.sep)) {
    throw new Error('Unsafe session path rejected.');
  }
  return resolved;
}

function cleanupSession(sessionId: string): void {
  const entry = activeSockets.get(sessionId);
  if (entry) {
    clearTimeout(entry.cleanupTimer);
    activeSockets.delete(sessionId);
    try {
      entry.sock.ws.close();
    } catch {
      // Ignore already-closed WebSocket errors
    }
  }
  try {
    const dir = resolveSafeSessionDir(sessionId);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // Ignore filesystem cleanup errors
  }
}

function enforceCapacity(): void {
  if (activeSockets.size < MAX_CONCURRENT_SESSIONS) return;
  const oldestKey = activeSockets.keys().next().value;
  if (typeof oldestKey === 'string') {
    cleanupSession(oldestKey);
  }
}

async function deliverBase64Session(sock: WASocket, sessionDir: string, sessionId: string, botName: string): Promise<void> {
  const credsPath = path.join(sessionDir, 'creds.json');
  await new Promise((resolve) => setTimeout(resolve, 2500));
  if (!fs.existsSync(credsPath)) {
    cleanupSession(sessionId);
    return;
  }

  const rawCreds = fs.readFileSync(credsPath);
  const b64Session = `LORD-ULTRA:-${rawCreds.toString('base64')}`;
  const userJid = sock.user?.id;

  if (userJid) {
    const sent = await sock.sendMessage(userJid, { text: b64Session });
    await sock.sendMessage(
      userJid,
      {
        text: `${botName} session linked successfully.\nFormat: Base64 SESSION_ID\nKeep this session ID private and do not share it.`,
      },
      { quoted: sent },
    );
  }

  await new Promise((resolve) => setTimeout(resolve, 500));
  cleanupSession(sessionId);
}

function getStatusCode(lastDisconnect: unknown): number | undefined {
  const errObj = lastDisconnect as { error?: { output?: { statusCode?: number } } } | undefined;
  return errObj?.error?.output?.statusCode;
}

export async function createLivePairingCodeSession(
  fullDigits: string,
  botName: string,
): Promise<PairingSession> {
  ensureTempBase();
  enforceCapacity();

  const sessionId = `pair_${crypto.randomBytes(8).toString('hex')}`;
  const sessionDir = resolveSafeSessionDir(sessionId);
  fs.mkdirSync(sessionDir, { recursive: true });

  const silentLogger = pino({ level: 'silent' });

  return new Promise<PairingSession>((resolve, reject) => {
    let settled = false;
    let pairingRequested = false;

    const requestTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanupSession(sessionId);
        reject(new Error('WhatsApp server did not respond in time. Please try again.'));
      }
    }, REQUEST_TIMEOUT_MS);

    const start = async () => {
      try {
        const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
        const { version } = await fetchLatestBaileysVersion().catch(() => ({
          version: [2, 3000, 1025190524] as [number, number, number],
        }));

        const sock = makeWASocket({
          version,
          auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, silentLogger),
          },
          printQRInTerminal: false,
          logger: silentLogger,
          browser: Browsers.macOS('Chrome'),
          markOnlineOnConnect: false,
        });

        const prevEntry = activeSockets.get(sessionId);
        if (prevEntry) {
          clearTimeout(prevEntry.cleanupTimer);
        }
        const cleanupTimer = setTimeout(() => cleanupSession(sessionId), SESSION_CLEANUP_MS);
        activeSockets.set(sessionId, { sock, cleanupTimer });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update) => {
          if (activeSockets.get(sessionId)?.sock !== sock) return;
          const { connection, lastDisconnect } = update;
          if (connection === 'open') {
            try {
              await deliverBase64Session(sock, sessionDir, sessionId, botName);
            } catch (err) {
              console.error('Failed to send session ID:', err);
              cleanupSession(sessionId);
            }
          } else if (connection === 'close') {
            const code = getStatusCode(lastDisconnect);
            const shouldRetry = code === DisconnectReason.restartRequired || code === 515;
            if (shouldRetry && activeSockets.has(sessionId)) {
              try {
                await start();
              } catch {
                cleanupSession(sessionId);
              }
            } else if (!settled) {
              settled = true;
              clearTimeout(requestTimer);
              cleanupSession(sessionId);
              reject(new Error('Connection closed by WhatsApp before pairing code was issued.'));
            }
          }
        });

        if (!sock.authState.creds.registered && !pairingRequested) {
          pairingRequested = true;
          await new Promise((r) => setTimeout(r, 1500));
          const rawCode = await sock.requestPairingCode(fullDigits);
          const formatted = formatPairingCode(rawCode);
          if (!settled) {
            settled = true;
            clearTimeout(requestTimer);
            const now = Date.now();
            resolve({
              id: sessionId,
              method: 'code',
              phoneNumber: fullDigits,
              countryCode: '',
              nationalNumber: fullDigits,
              botName,
              code: formatted,
              createdAt: now,
              expiresAt: now + PAIRING_CODE_TTL_MS,
              mode: 'live',
            });
          }
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(requestTimer);
          cleanupSession(sessionId);
          reject(err instanceof Error ? err : new Error('Failed to request WhatsApp pairing code.'));
        }
      }
    };

    void start();
  });
}

export async function createLiveQrSession(botName: string): Promise<PairingSession> {
  ensureTempBase();
  enforceCapacity();

  const sessionId = `qr_${crypto.randomBytes(8).toString('hex')}`;
  const sessionDir = resolveSafeSessionDir(sessionId);
  fs.mkdirSync(sessionDir, { recursive: true });

  const silentLogger = pino({ level: 'silent' });

  return new Promise<PairingSession>((resolve, reject) => {
    let settled = false;

    const requestTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanupSession(sessionId);
        reject(new Error('WhatsApp did not return a QR code in time. Please try again.'));
      }
    }, REQUEST_TIMEOUT_MS);

    const start = async () => {
      try {
        const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
        const { version } = await fetchLatestBaileysVersion().catch(() => ({
          version: [2, 3000, 1025190524] as [number, number, number],
        }));

        const sock = makeWASocket({
          version,
          auth: state,
          printQRInTerminal: false,
          logger: silentLogger,
          browser: Browsers.macOS('Desktop'),
          markOnlineOnConnect: false,
        });

        const prevEntry = activeSockets.get(sessionId);
        if (prevEntry) {
          clearTimeout(prevEntry.cleanupTimer);
        }
        const cleanupTimer = setTimeout(() => cleanupSession(sessionId), SESSION_CLEANUP_MS);
        activeSockets.set(sessionId, { sock, cleanupTimer });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update) => {
          if (activeSockets.get(sessionId)?.sock !== sock) return;
          const { connection, lastDisconnect, qr } = update;
          if (qr && !settled) {
            settled = true;
            clearTimeout(requestTimer);
            const qrDataUrl = await QRCode.toDataURL(qr, {
              errorCorrectionLevel: 'M',
              margin: 2,
              width: 280,
              color: {
                dark: '#090b14',
                light: '#ffffff',
              },
            });
            const now = Date.now();
            resolve({
              id: sessionId,
              method: 'qr',
              phoneNumber: 'QR Device',
              countryCode: '',
              nationalNumber: '',
              botName,
              code: `QR-${sessionId.slice(3, 7).toUpperCase()}`,
              qrDataUrl,
              createdAt: now,
              expiresAt: now + QR_CODE_TTL_MS,
              mode: 'live',
            });
          } else if (connection === 'open') {
            try {
              await deliverBase64Session(sock, sessionDir, sessionId, botName);
            } catch (err) {
              console.error('Failed to send QR session ID:', err);
              cleanupSession(sessionId);
            }
          } else if (connection === 'close') {
            const code = getStatusCode(lastDisconnect);
            const shouldRetry = code === DisconnectReason.restartRequired || code === 515;
            if (shouldRetry && activeSockets.has(sessionId)) {
              try {
                await start();
              } catch {
                cleanupSession(sessionId);
              }
            } else if (!settled) {
              settled = true;
              clearTimeout(requestTimer);
              cleanupSession(sessionId);
              reject(new Error('Connection closed by WhatsApp before QR code was issued.'));
            }
          }
        });
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(requestTimer);
          cleanupSession(sessionId);
          reject(err instanceof Error ? err : new Error('Failed to generate WhatsApp QR code.'));
        }
      }
    };

    void start();
  });
}

export async function createLiveQrBuffer(botName: string): Promise<Buffer> {
  const session = await createLiveQrSession(botName);
  const dataUrl = session.qrDataUrl || '';
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  return Buffer.from(base64, 'base64');
}

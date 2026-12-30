import JSZip from 'jszip';
import type { BotConfig, BotPrefix, CustomCommand, DeployTarget, GeneratedRepoFile, LicenseType } from '../types/bot';
import { DEFAULT_BOT_CONFIG } from './constants';

const ALLOWED_PAIR_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_PREFIXES: BotPrefix[] = ['.', '!', '/', '#'];
const ALLOWED_LICENSES: LicenseType[] = ['MIT', 'Apache-2.0', 'ISC'];
const ALLOWED_DEPLOY_TARGETS: DeployTarget[] = ['render', 'railway', 'vps', 'local'];

export interface PhoneValidationResult {
  valid: boolean;
  fullDigits: string;
  countryCode: string;
  nationalNumber: string;
  formatted: string;
  error?: string;
}

export function stripDigits(value: string): string {
  return String(value ?? '').replace(/\D/g, '');
}

export function normalizePhoneNumber(countryCodeInput: string, nationalInput: string): PhoneValidationResult {
  const countryCode = stripDigits(countryCodeInput);
  let nationalNumber = stripDigits(nationalInput);

  if (!countryCode || countryCode.length < 1 || countryCode.length > 4) {
    return {
      valid: false,
      fullDigits: '',
      countryCode,
      nationalNumber,
      formatted: '',
      error: 'Select a valid country code (1 to 4 digits).',
    };
  }

  // Strip leading trunk zero common in local formats (e.g., 07700900123 -> 7700900123)
  if (nationalNumber.startsWith('0') && nationalNumber.length > 7) {
    nationalNumber = nationalNumber.replace(/^0+/, '');
  }

  // Avoid double-prefixing if user pasted full international number into national box
  if (nationalNumber.startsWith(countryCode) && nationalNumber.length > 10 && nationalNumber.length - countryCode.length >= 7) {
    nationalNumber = nationalNumber.slice(countryCode.length);
  }

  if (!nationalNumber) {
    return {
      valid: false,
      fullDigits: '',
      countryCode,
      nationalNumber: '',
      formatted: '',
      error: 'Enter your WhatsApp phone number without spaces or symbols.',
    };
  }

  const fullDigits = `${countryCode}${nationalNumber}`;

  if (fullDigits.length < 7) {
    return {
      valid: false,
      fullDigits,
      countryCode,
      nationalNumber,
      formatted: `+${fullDigits}`,
      error: 'Phone number is too short. Include at least 7 digits total.',
    };
  }

  if (fullDigits.length > 15) {
    return {
      valid: false,
      fullDigits,
      countryCode,
      nationalNumber,
      formatted: `+${fullDigits}`,
      error: 'Phone number exceeds the 15-digit international E.164 limit.',
    };
  }

  const groupedNational = nationalNumber.replace(/(\d{3,4})(?=\d)/g, '$1 ').trim();

  return {
    valid: true,
    fullDigits,
    countryCode,
    nationalNumber,
    formatted: `+${countryCode} ${groupedNational}`,
  };
}

export function formatPairingCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (cleaned.length <= 4) {
    return cleaned;
  }
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}`;
}

export function generatePairingCode(randomByteFn?: (max: number) => number): string {
  const pick = randomByteFn ?? ((max: number) => Math.floor(Math.random() * max));
  let raw = '';
  for (let i = 0; i < 8; i += 1) {
    const idx = Math.abs(pick(ALLOWED_PAIR_CHARS.length)) % ALLOWED_PAIR_CHARS.length;
    raw += ALLOWED_PAIR_CHARS[idx];
  }
  return formatPairingCode(raw);
}

export function sanitizeRepoName(input: string): string {
  const cleaned = String(input ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 64);

  return cleaned || 'lord-ultra-bot';
}

export function sanitizeFolderName(input: string): string {
  const cleaned = String(input ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 32);
  return cleaned || 'session';
}

export function sanitizeCommandTrigger(input: string): string {
  return String(input ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 24);
}

export function sanitizeBotConfig(input: Partial<BotConfig> | null | undefined): BotConfig {
  const src = input ?? {};
  const prefix = ALLOWED_PREFIXES.includes(src.prefix as BotPrefix) ? (src.prefix as BotPrefix) : DEFAULT_BOT_CONFIG.prefix;
  const license = ALLOWED_LICENSES.includes(src.license as LicenseType) ? (src.license as LicenseType) : DEFAULT_BOT_CONFIG.license;
  const deployTarget = ALLOWED_DEPLOY_TARGETS.includes(src.deployTarget as DeployTarget)
    ? (src.deployTarget as DeployTarget)
    : DEFAULT_BOT_CONFIG.deployTarget;

  const branchRaw = String(src.branch ?? 'main').trim().replace(/[^a-zA-Z0-9._/-]+/g, '').replace(/\.\./g, '');
  const branch = branchRaw && !branchRaw.startsWith('/') ? branchRaw.slice(0, 40) : 'main';

  const githubUsernameRaw = String(src.githubUsername ?? 'your-username').trim().replace(/[^a-zA-Z0-9-]+/g, '').slice(0, 39);
  const githubUsername = githubUsernameRaw || 'your-username';

  const botName = String(src.botName ?? DEFAULT_BOT_CONFIG.botName).trim().slice(0, 48) || DEFAULT_BOT_CONFIG.botName;
  const authorName = String(src.authorName ?? DEFAULT_BOT_CONFIG.authorName).trim().slice(0, 64) || DEFAULT_BOT_CONFIG.authorName;
  const ownerNumber = stripDigits(src.ownerNumber ?? DEFAULT_BOT_CONFIG.ownerNumber).slice(0, 15);
  const welcomeMessage = String(src.welcomeMessage ?? DEFAULT_BOT_CONFIG.welcomeMessage).trim().slice(0, 320);

  const moduleMap = new Map<string, boolean>();
  if (Array.isArray(src.modules)) {
    for (const mod of src.modules) {
      if (mod && typeof mod.id === 'string') {
        moduleMap.set(mod.id, Boolean(mod.enabled));
      }
    }
  }

  const modules = DEFAULT_BOT_CONFIG.modules.map((baseMod) => ({
    ...baseMod,
    enabled: moduleMap.has(baseMod.id) ? Boolean(moduleMap.get(baseMod.id)) : baseMod.enabled,
  }));

  const seenTriggers = new Set<string>();
  const customCommands: CustomCommand[] = [];
  if (Array.isArray(src.customCommands)) {
    for (const cmd of src.customCommands.slice(0, 25)) {
      const trigger = sanitizeCommandTrigger(cmd?.trigger ?? '');
      const response = String(cmd?.response ?? '').trim().slice(0, 500);
      if (trigger && response && !seenTriggers.has(trigger)) {
        seenTriggers.add(trigger);
        customCommands.push({
          id: typeof cmd.id === 'string' && cmd.id ? cmd.id.slice(0, 48) : `cmd-${trigger}`,
          trigger,
          response,
        });
      }
    }
  }

  return {
    botName,
    repoName: sanitizeRepoName(src.repoName ?? DEFAULT_BOT_CONFIG.repoName),
    githubUsername,
    branch,
    authorName,
    prefix,
    ownerNumber,
    sessionFolder: sanitizeFolderName(src.sessionFolder ?? DEFAULT_BOT_CONFIG.sessionFolder),
    license,
    deployTarget,
    autoReadMessages: Boolean(src.autoReadMessages),
    rejectCalls: Boolean(src.rejectCalls),
    welcomeMessage: welcomeMessage || DEFAULT_BOT_CONFIG.welcomeMessage,
    modules,
    customCommands,
  };
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function buildLicenseText(config: BotConfig): string {
  const year = new Date().getFullYear();
  if (config.license === 'ISC') {
    return `ISC License

Copyright (c) ${year} ${config.authorName}

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS.
`;
  }
  if (config.license === 'Apache-2.0') {
    return `Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

Copyright ${year} ${config.authorName}

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
`;
  }
  return `MIT License

Copyright (c) ${year} ${config.authorName}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
`;
}

export function buildGitPushSnippet(config: BotConfig): string {
  const repo = sanitizeRepoName(config.repoName);
  const user = config.githubUsername || 'your-username';
  const branch = config.branch || 'main';
  return [
    `unzip ${repo}.zip -d ${repo}`,
    `cd ${repo}`,
    `git init`,
    `git add .`,
    `git commit -m "Initial WhatsApp number-pair bot"`,
    `git branch -M ${branch}`,
    `git remote add origin https://github.com/${user}/${repo}.git`,
    `git push -u origin ${branch}`,
  ].join('\n');
}

export function buildGitHubProjectFiles(rawConfig: BotConfig): GeneratedRepoFile[] {
  const config = sanitizeBotConfig(rawConfig);
  const enabledModules = config.modules.filter((m) => m.enabled);
  const enabledIds = enabledModules.map((m) => m.id);

  const packageJson = JSON.stringify(
    {
      name: config.repoName,
      version: '1.0.0',
      description: `${config.botName} — WhatsApp bot supporting both phone-number pairing codes and QR scan linking.`,
      type: 'module',
      main: 'server.js',
      scripts: {
        start: 'node server.js',
        bot: 'node bot.js',
        check: 'node --check server.js && node --check bot.js && node --check commands/index.js && node --check commands/custom.js',
      },
      keywords: ['whatsapp-bot', 'baileys', 'pairing-code', 'qr-code'],
      author: config.authorName,
      license: config.license,
      engines: {
        node: '>=20.0.0',
      },
      dependencies: {
        '@whiskeysockets/baileys': '^6.7.9',
        dotenv: '^16.4.5',
        express: '^4.21.2',
        pino: '^9.5.0',
        qrcode: '^1.5.4',
      },
    },
    null,
    2,
  );

  const configJson = JSON.stringify(
    {
      botName: config.botName,
      prefix: config.prefix,
      ownerNumber: config.ownerNumber,
      sessionFolder: config.sessionFolder,
      pairingMode: 'both',
      printQRInTerminal: false,
      autoReadMessages: config.autoReadMessages,
      rejectCalls: config.rejectCalls,
      welcomeMessage: config.welcomeMessage,
      enabledModules: enabledIds,
      customCommandsCount: config.customCommands.length,
    },
    null,
    2,
  );

  const customCommandsObjectLiteral = JSON.stringify(
    Object.fromEntries(config.customCommands.map((c) => [c.trigger, c.response])),
    null,
    2,
  );

  const customCommandsJs = `// Custom text commands generated from LORD ULTRA.
// Keys are lowercase triggers matched after the configured prefix.
export const customCommands = ${customCommandsObjectLiteral};

export async function handleCustomCommand({ sock, jid, command, msg }) {
  if (!Object.prototype.hasOwnProperty.call(customCommands, command)) {
    return false;
  }
  await sock.sendMessage(jid, { text: customCommands[command] }, { quoted: msg });
  return true;
}
`;

  const commandsIndexJs = `import os from 'os';
import { handleCustomCommand, customCommands } from './custom.js';

export function formatUptime(seconds) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return \`\${hrs}h \${mins}m \${secs}s\`;
}

export async function dispatchCommand({ sock, msg, text, config, startedAt }) {
  const jid = msg.key.remoteJid;
  if (!jid || !text.startsWith(config.prefix)) {
    return;
  }

  const rawBody = text.slice(config.prefix.length).trim();
  if (!rawBody) {
    return;
  }

  const [rawCmd, ...args] = rawBody.split(/\\s+/);
  const command = rawCmd.toLowerCase();
  const argText = args.join(' ').trim();
  const enabled = new Set(config.enabledModules || []);

  if (enabled.has('antilink') && jid.endsWith('@g.us') && /(https?:\\/\\/chat\\.whatsapp\\.com\\/)/i.test(text)) {
    await sock.sendMessage(jid, { text: 'External WhatsApp group links are blocked in this chat.' }, { quoted: msg });
    return;
  }

  if (command === 'menu' && enabled.has('menu')) {
    const builtIns = [
      enabled.has('menu') ? \`\${config.prefix}menu\` : null,
      enabled.has('ping') ? \`\${config.prefix}ping\` : null,
      enabled.has('alive') ? \`\${config.prefix}alive\` : null,
      enabled.has('info') ? \`\${config.prefix}info\` : null,
      enabled.has('owner') ? \`\${config.prefix}owner\` : null,
      enabled.has('echo') ? \`\${config.prefix}echo <text>\` : null,
    ].filter(Boolean);

    const customList = Object.keys(customCommands).map((k) => \`\${config.prefix}\${k}\`);
    const lines = [
      \`*\${config.botName} — Commands*\`,
      '',
      ...builtIns.map((item) => \`- \${item}\`),
      ...(customList.length ? ['', '*Custom Commands*', ...customList.map((item) => \`- \${item}\`)] : []),
    ];
    await sock.sendMessage(jid, { text: lines.join('\\n') }, { quoted: msg });
    return;
  }

  if (command === 'ping' && enabled.has('ping')) {
    const sent = Date.now();
    await sock.sendMessage(jid, { text: \`Pong! \${Date.now() - sent}ms\` }, { quoted: msg });
    return;
  }

  if (command === 'alive' && enabled.has('alive')) {
    const uptime = formatUptime((Date.now() - startedAt) / 1000);
    await sock.sendMessage(jid, { text: \`\${config.botName} is connected. Uptime: \${uptime}\` }, { quoted: msg });
    return;
  }

  if (command === 'info' && enabled.has('info')) {
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    const lines = [
      \`Bot: \${config.botName}\`,
      \`Prefix: \${config.prefix}\`,
      \`Pairing: Pair Code & QR Scan\`,
      \`Node: \${process.version}\`,
      \`Platform: \${os.platform()}\`,
      \`Memory: \${memMb} MB\`,
    ];
    await sock.sendMessage(jid, { text: lines.join('\\n') }, { quoted: msg });
    return;
  }

  if (command === 'owner' && enabled.has('owner')) {
    const owner = config.ownerNumber ? \`+\${config.ownerNumber}\` : 'Not configured';
    await sock.sendMessage(jid, { text: \`Owner WhatsApp: \${owner}\` }, { quoted: msg });
    return;
  }

  if (command === 'echo' && enabled.has('echo')) {
    const reply = argText || \`Usage: \${config.prefix}echo your message\`;
    await sock.sendMessage(jid, { text: reply }, { quoted: msg });
    return;
  }

  await handleCustomCommand({ sock, jid, command, msg });
}
`;

  const botJs = `import fs from 'fs';
import path from 'path';
import readline from 'readline';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import 'dotenv/config';
import { dispatchCommand } from './commands/index.js';

const configPath = path.resolve(process.cwd(), 'config.json');
export function loadConfig() {
  const fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  return {
    ...fileConfig,
    botName: process.env.BOT_NAME || fileConfig.botName,
    prefix: process.env.PREFIX || fileConfig.prefix,
    ownerNumber: (process.env.OWNER_NUMBER || fileConfig.ownerNumber || '').replace(/\\D/g, ''),
    sessionFolder: process.env.SESSION_DIR || fileConfig.sessionFolder || 'session',
  };
}

export function cleanPhoneNumber(input) {
  return String(input || '').replace(/\\D/g, '');
}

let activeSocket = null;
let connectionStatus = 'disconnected';
const startedAt = Date.now();

export function getBotStatus() {
  return { status: connectionStatus, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) };
}

export async function startWhatsAppBot({ phoneNumber, onPairingCode, onQrCode } = {}) {
  const config = loadConfig();
  const sessionDir = path.resolve(process.cwd(), config.sessionFolder);
  fs.mkdirSync(sessionDir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    auth: state,
    browser: ['Ubuntu', 'Chrome', '128.0.0'],
    markOnlineOnConnect: true,
  });

  activeSocket = sock;
  sock.ev.on('creds.update', saveCreds);

  // Request phone-number pairing code only when session is not yet registered
  const cleanNumber = cleanPhoneNumber(phoneNumber || process.env.PAIR_PHONE_NUMBER);
  if (!sock.authState.creds.registered && cleanNumber) {
    setTimeout(async () => {
      try {
        const rawCode = await sock.requestPairingCode(cleanNumber);
        const formatted = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;
        connectionStatus = 'awaiting_pair';
        console.log(\`Pairing code for +\${cleanNumber}: \${formatted}\`);
        if (typeof onPairingCode === 'function') {
          onPairingCode(formatted);
        }
      } catch (err) {
        console.error('Failed to request pairing code:', err?.message || err);
      }
    }, 1500);
  }

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr && typeof onQrCode === 'function') {
      try {
        const dataUrl = await QRCode.toDataURL(qr, { errorCorrectionLevel: 'M', margin: 2, width: 280 });
        connectionStatus = 'awaiting_qr';
        onQrCode(dataUrl);
      } catch (err) {
        console.error('Failed to render QR code:', err?.message || err);
      }
    }
    if (connection === 'open') {
      connectionStatus = 'connected';
      console.log(\`\${config.botName} connected to WhatsApp.\`);
    } else if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      connectionStatus = shouldReconnect ? 'reconnecting' : 'logged_out';
      console.log('Connection closed. Reconnect:', shouldReconnect);
      if (shouldReconnect) {
        setTimeout(() => startWhatsAppBot({ phoneNumber: cleanNumber }), 3000);
      }
    }
  });

  sock.ev.on('call', async (calls) => {
    if (!config.rejectCalls) return;
    for (const call of calls) {
      if (call.status === 'offer') {
        await sock.rejectCall(call.id, call.from);
      }
    }
  });

  sock.ev.on('group-participants.update', async (event) => {
    if (!(config.enabledModules || []).includes('welcome')) return;
    if (event.action === 'add') {
      const msgText = (config.welcomeMessage || 'Welcome!').replace(/\\{prefix\\}/g, config.prefix);
      for (const participant of event.participants) {
        await sock.sendMessage(event.id, {
          text: \`@\${participant.split('@')[0]} \${msgText}\`,
          mentions: [participant],
        });
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;
      if (config.autoReadMessages) {
        await sock.readMessages([msg.key]);
      }
      const text =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        msg.message.imageMessage?.caption ||
        msg.message.videoMessage?.caption ||
        '';
      if (text) {
        await dispatchCommand({ sock, msg, text, config, startedAt });
      }
    }
  });

  return sock;
}

export async function requestLivePairingCode(phoneNumber) {
  const digits = cleanPhoneNumber(phoneNumber);
  if (digits.length < 7 || digits.length > 15) {
    throw new Error('Provide a valid international phone number (7-15 digits, country code included).');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Pairing code request timed out. Confirm network access and try again.'));
      }
    }, 30000);

    startWhatsAppBot({
      phoneNumber: digits,
      onPairingCode: (code) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ phoneNumber: digits, code });
        }
      },
    }).catch((err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

export async function requestLiveQRCode() {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('QR code request timed out. Confirm network access and try again.'));
      }
    }, 30000);

    startWhatsAppBot({
      onQrCode: (qrDataUrl) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ qrDataUrl });
        }
      },
    }).catch((err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

// Allow running directly from CLI: npm run bot
if (import.meta.url === \`file://\${process.argv[1]}\`) {
  const envNum = cleanPhoneNumber(process.env.PAIR_PHONE_NUMBER);
  if (envNum) {
    startWhatsAppBot({ phoneNumber: envNum });
  } else {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question('Enter WhatsApp number with country code (digits only): ', (answer) => {
      rl.close();
      startWhatsAppBot({ phoneNumber: cleanPhoneNumber(answer) });
    });
  }
}

export { activeSocket };
`;

  const serverJs = `import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';
import { getBotStatus, loadConfig, requestLivePairingCode, requestLiveQRCode } from './bot.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/status', (_req, res) => {
  const config = loadConfig();
  res.json({
    botName: config.botName,
    prefix: config.prefix,
    pairingMode: 'both',
    ...getBotStatus(),
  });
});

app.post('/api/pair', async (req, res) => {
  try {
    const rawNumber = String(req.body?.phoneNumber || '').replace(/\\D/g, '');
    if (rawNumber.length < 7 || rawNumber.length > 15) {
      res.status(400).json({ error: 'Enter a valid international phone number (7 to 15 digits).' });
      return;
    }

    const result = await requestLivePairingCode(rawNumber);
    res.json({
      success: true,
      phoneNumber: result.phoneNumber,
      code: result.code,
      expiresInSeconds: 120,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Unable to generate pairing code.' });
  }
});

app.post('/api/qr', async (_req, res) => {
  try {
    const result = await requestLiveQRCode();
    res.json({
      success: true,
      qrDataUrl: result.qrDataUrl,
      expiresInSeconds: 60,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Unable to generate QR code.' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(\`WhatsApp pairing server running on http://localhost:\${PORT}\`);
});
`;

  const publicHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(config.botName)} — Phone Number Pairing</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background-color: #090b14;
        background-image:
          radial-gradient(640px circle at 18% 36%, rgba(109, 40, 217, 0.28), transparent 62%),
          radial-gradient(580px circle at 84% 62%, rgba(14, 116, 144, 0.22), transparent 60%);
        color: #f1f5f9;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        padding: 24px;
      }
      .card {
        position: relative;
        width: 100%;
        max-width: 440px;
        background: rgba(18, 22, 36, 0.92);
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 20px;
        padding: 36px 28px 28px;
        text-align: center;
        backdrop-filter: blur(12px);
      }
      .corner {
        position: absolute;
        width: 28px;
        height: 28px;
        pointer-events: none;
        border: 2px solid transparent;
      }
      .tl { top: -1px; left: -1px; border-top-color: #7c3aed; border-left-color: #7c3aed; border-top-left-radius: 20px; }
      .tr { top: -1px; right: -1px; border-top-color: #38bdf8; border-right-color: #38bdf8; border-top-right-radius: 20px; }
      .bl { bottom: -1px; left: -1px; border-bottom-color: #7c3aed; border-left-color: #7c3aed; border-bottom-left-radius: 20px; }
      .br { bottom: -1px; right: -1px; border-bottom-color: #38bdf8; border-right-color: #38bdf8; border-bottom-right-radius: 20px; }
      .badge {
        width: 52px;
        height: 52px;
        margin: 0 auto 14px;
        border-radius: 999px;
        display: grid;
        place-items: center;
        background: linear-gradient(135deg, #4f46e5, #2563eb);
        color: #ffffff;
        text-decoration: none;
        font-weight: 700;
        font-size: 13px;
      }
      h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: 0.02em; color: #f8fafc; }
      .subtitle { margin: 0 0 22px; font-size: 14px; color: #94a3b8; line-height: 1.5; }
      .mode-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4px;
        padding: 4px;
        border-radius: 10px;
        background: rgba(15, 23, 42, 0.9);
        border: 1px solid rgba(148, 163, 184, 0.14);
        margin-bottom: 20px;
        width: 100%;
      }
      .tab-btn {
        margin: 0;
        padding: 9px 12px;
        border-radius: 7px;
        background: transparent;
        color: #cbd5e1;
        font-size: 13px;
        font-weight: 500;
        border: 0;
        cursor: pointer;
      }
      .tab-btn.active {
        background: linear-gradient(90deg, #6d28d9, #2563eb);
        color: #fff;
        font-weight: 600;
      }
      label { display: block; text-align: left; font-size: 12px; font-weight: 500; color: #94a3b8; margin-bottom: 6px; }
      input {
        width: 100%;
        padding: 12px 14px;
        background: rgba(15, 23, 42, 0.85);
        border: 1px solid rgba(148, 163, 184, 0.22);
        border-radius: 10px;
        font-size: 15px;
        color: #f8fafc;
        font-family: ui-monospace, SFMono-Regular, monospace;
      }
      input::placeholder { color: #64748b; }
      input:focus { outline: none; border-color: #60a5fa; }
      button.primary {
        margin-top: 12px;
        width: 100%;
        padding: 12px 16px;
        background: linear-gradient(90deg, #6d28d9, #2563eb);
        color: #ffffff;
        border: 0;
        border-radius: 10px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
      }
      button.primary:disabled { opacity: 0.6; cursor: wait; }
      .code-box {
        margin-top: 16px;
        padding: 16px;
        border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 10px;
        background: rgba(15, 23, 42, 0.72);
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 18px;
        font-weight: 700;
        color: #94a3b8;
        letter-spacing: 0.06em;
      }
      .code-box.ready { color: #f8fafc; font-size: 26px; letter-spacing: 0.16em; }
      .qr-wrap {
        margin: 0 auto;
        width: 220px;
        padding: 8px;
        background: #ffffff;
        border-radius: 12px;
      }
      .qr-wrap img { display: block; width: 204px; height: 204px; }
      .hint { margin: 14px 0 0; font-size: 12px; color: #94a3b8; line-height: 1.5; }
      .error { color: #fca5a5; font-size: 13px; margin-top: 10px; text-align: left; }
      .footer { margin-top: 22px; font-size: 12px; color: #64748b; }
    </style>
  </head>
  <body>
    <main class="card">
      <span class="corner tl" aria-hidden="true"></span>
      <span class="corner tr" aria-hidden="true"></span>
      <span class="corner bl" aria-hidden="true"></span>
      <span class="corner br" aria-hidden="true"></span>
      <a class="badge" href="https://github.com/${escapeHtml(config.githubUsername)}/${escapeHtml(config.repoName)}" target="_blank" rel="noreferrer" aria-label="View GitHub repository">GH</a>
      <h1>${escapeHtml(config.botName)}</h1>
      <p class="subtitle">Link your WhatsApp account</p>
      <div class="mode-row">
        <button id="tab-code" class="tab-btn active" type="button">Pair Code</button>
        <button id="tab-qr" class="tab-btn" type="button">QR Scan</button>
      </div>
      <section id="panel-code">
        <form id="pair-form">
          <label for="phone">Phone number with country code (default +91)</label>
          <input id="phone" name="phone" type="tel" value="91" placeholder="919876543210" required />
          <button id="submit-btn" class="primary" type="submit">Get Pairing Code</button>
        </form>
        <div id="code" class="code-box">Your code will appear here</div>
        <p id="hint" class="hint" hidden>Open WhatsApp &rarr; Linked Devices &rarr; Link with phone number instead.</p>
      </section>
      <section id="panel-qr" hidden>
        <div id="qr-container" class="code-box">Click below to generate a live QR code</div>
        <button id="qr-btn" class="primary" type="button">Generate QR Code</button>
        <p class="hint">Open WhatsApp &rarr; Linked Devices &rarr; Link a device and scan.</p>
      </section>
      <div id="error" class="error" hidden></div>
      <p class="footer">${escapeHtml(config.botName)} · Powered by Baileys</p>
    </main>
    <script>
      const tabCode = document.getElementById('tab-code');
      const tabQr = document.getElementById('tab-qr');
      const panelCode = document.getElementById('panel-code');
      const panelQr = document.getElementById('panel-qr');
      const form = document.getElementById('pair-form');
      const input = document.getElementById('phone');
      const btn = document.getElementById('submit-btn');
      const qrBtn = document.getElementById('qr-btn');
      const qrContainer = document.getElementById('qr-container');
      const codeEl = document.getElementById('code');
      const hintEl = document.getElementById('hint');
      const errEl = document.getElementById('error');

      tabCode.addEventListener('click', () => {
        tabCode.classList.add('active');
        tabQr.classList.remove('active');
        panelCode.hidden = false;
        panelQr.hidden = true;
        errEl.hidden = true;
      });

      tabQr.addEventListener('click', () => {
        tabQr.classList.add('active');
        tabCode.classList.remove('active');
        panelQr.hidden = false;
        panelCode.hidden = true;
        errEl.hidden = true;
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errEl.hidden = true;
        btn.disabled = true;
        btn.textContent = 'Requesting code...';
        try {
          const res = await fetch('/api/pair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phoneNumber: input.value.replace(/\\D/g, '') }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Pairing failed');
          codeEl.textContent = data.code;
          codeEl.classList.add('ready');
          hintEl.hidden = false;
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Get Pairing Code';
        }
      });

      qrBtn.addEventListener('click', async () => {
        errEl.hidden = true;
        qrBtn.disabled = true;
        qrBtn.textContent = 'Generating QR...';
        try {
          const res = await fetch('/api/qr', { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'QR generation failed');
          qrContainer.innerHTML = '';
          const wrap = document.createElement('div');
          wrap.className = 'qr-wrap';
          const img = document.createElement('img');
          img.src = data.qrDataUrl;
          img.alt = 'WhatsApp Pairing QR Code';
          wrap.appendChild(img);
          qrContainer.appendChild(wrap);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        } finally {
          qrBtn.disabled = false;
          qrBtn.textContent = 'Refresh QR Code';
        }
      });
    </script>
  </body>
</html>
`;

  const envExample = `PORT=3000
BOT_NAME="${config.botName.replace(/"/g, '\\"')}"
PREFIX="${config.prefix}"
OWNER_NUMBER="${config.ownerNumber}"
SESSION_DIR="${config.sessionFolder}"
# Optional: pre-set phone number for headless CLI pairing (npm run bot)
PAIR_PHONE_NUMBER=
`;

  const gitignore = `node_modules/
${config.sessionFolder}/
.env
*.log
.DS_Store
`;

  const ciWorkflow = `name: Node.js Syntax Check

on:
  push:
    branches: ["${config.branch}"]
  pull_request:
    branches: ["${config.branch}"]

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
      - run: npm run check
`;

  const renderYaml = `services:
  - type: web
    name: ${config.repoName}
    runtime: node
    buildCommand: npm install
    startCommand: npm start
    envVars:
      - key: BOT_NAME
        value: "${config.botName.replace(/"/g, '\\"')}"
      - key: PREFIX
        value: "${config.prefix}"
      - key: OWNER_NUMBER
        value: "${config.ownerNumber}"
      - key: SESSION_DIR
        value: "${config.sessionFolder}"
`;

  const procfile = `web: node server.js\n`;

  const deployInstructions: Record<DeployTarget, string> = {
    render: `1. Push this repo to GitHub.\n2. Create a new Web Service on Render connected to \`${config.githubUsername}/${config.repoName}\`.\n3. Render auto-detects \`render.yaml\` and runs \`npm start\`.`,
    railway: `1. Push this repo to GitHub.\n2. Create a new project on Railway and deploy from GitHub repo \`${config.githubUsername}/${config.repoName}\`.\n3. Railway detects Node.js and launches \`npm start\`.`,
    vps: `1. Clone your repo on a Linux VPS with Node.js 20+.\n2. Run \`npm install && cp .env.example .env\`.\n3. Start with PM2: \`pm2 start server.js --name ${config.repoName}\`.`,
    local: `1. Install dependencies with \`npm install\`.\n2. Copy \`.env.example\` to \`.env\`.\n3. Run \`npm start\` and open \`http://localhost:3000\`.`,
  };

  const readmeMd = `# ${config.botName}

WhatsApp bot repository supporting **both Phone Number Pairing Codes and QR Scan** linking. Built and exported with LORD ULTRA.

## Features Enabled

${enabledModules.map((m) => `- \`${config.prefix}${m.command}\` — ${m.description}`).join('\n') || '- Core pairing server only'}
${config.customCommands.length ? `\n### Custom Commands\n\n${config.customCommands.map((c) => `- \`${config.prefix}${c.trigger}\` — ${c.response}`).join('\n')}` : ''}

## Quick Start

\`\`\`bash
npm install
cp .env.example .env
npm start
\`\`\`

Open \`http://localhost:3000\`, enter your phone number with country code (digits only), and enter the 8-character code inside **WhatsApp > Linked Devices > Link with phone number instead**.

For CLI-only pairing:

\`\`\`bash
npm run bot
\`\`\`

## Upload to GitHub

\`\`\`bash
${buildGitPushSnippet(config)}
\`\`\`

## Deployment (${config.deployTarget.toUpperCase()})

${deployInstructions[config.deployTarget]}

## Security Notes

- The \`${config.sessionFolder}/\` folder and \`.env\` are excluded via \`.gitignore\`. Never commit WhatsApp session credentials to a public repository.
`;

  const files: Omit<GeneratedRepoFile, 'sizeBytes'>[] = [
    { path: 'package.json', content: packageJson, language: 'json' },
    { path: 'config.json', content: configJson, language: 'json' },
    { path: 'server.js', content: serverJs, language: 'javascript' },
    { path: 'bot.js', content: botJs, language: 'javascript' },
    { path: 'commands/index.js', content: commandsIndexJs, language: 'javascript' },
    { path: 'commands/custom.js', content: customCommandsJs, language: 'javascript' },
    { path: 'public/index.html', content: publicHtml, language: 'html' },
    { path: '.github/workflows/ci.yml', content: ciWorkflow, language: 'yaml' },
    { path: '.env.example', content: envExample, language: 'env' },
    { path: '.gitignore', content: gitignore, language: 'text' },
    { path: 'Procfile', content: procfile, language: 'text' },
    { path: 'render.yaml', content: renderYaml, language: 'yaml' },
    { path: 'README.md', content: readmeMd, language: 'markdown' },
    { path: 'LICENSE', content: buildLicenseText(config), language: 'text' },
    { path: `${config.sessionFolder}/.gitkeep`, content: '', language: 'text' },
  ];

  return files.map((file) => ({
    ...file,
    sizeBytes: byteLength(file.content),
  }));
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export async function buildProjectZipBuffer(config: BotConfig): Promise<Buffer> {
  const clean = sanitizeBotConfig(config);
  const files = buildGitHubProjectFiles(clean);
  const zip = new JSZip();
  const rootFolder = zip.folder(clean.repoName);

  if (!rootFolder) {
    throw new Error('Failed to create repository folder in ZIP archive.');
  }

  for (const file of files) {
    rootFolder.file(file.path, file.content);
  }

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

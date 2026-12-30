import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response } from 'express';
import {
  buildProjectZipBuffer,
  normalizePhoneNumber,
  sanitizeBotConfig,
  stripDigits,
} from './src/utils/botGenerator';
import {
  createLivePairingCodeSession,
  createLiveQrBuffer,
  createLiveQrSession,
} from './server/baileysSession';
import type { BotConfig } from './src/types/bot';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, pairingMode: 'both', engine: 'baileys' });
  });

  // Compatibility endpoint matching Vinpink2/sessions: GET /code?number=919876543210
  app.get('/code', async (req: Request, res: Response) => {
    const raw = typeof req.query.number === 'string' ? req.query.number : '';
    const digits = stripDigits(raw);
    if (digits.length < 7 || digits.length > 15) {
      res.status(400).json({ error: 'Provide a valid international phone number (7 to 15 digits).' });
      return;
    }

    try {
      const session = await createLivePairingCodeSession(digits, 'LORD ULTRA');
      res.json({ code: session.code, phoneNumber: session.phoneNumber, expiresAt: session.expiresAt });
    } catch (error) {
      console.error('GET /code pairing failed:', error);
      res.status(503).json({
        error: error instanceof Error ? error.message : 'Service currently unavailable.',
      });
    }
  });

  // Compatibility endpoint matching Vinpink2/sessions: GET /qr (returns live PNG buffer)
  app.get('/qr', async (_req: Request, res: Response) => {
    try {
      const pngBuffer = await createLiveQrBuffer('LORD ULTRA');
      res.type('png').set('Cache-Control', 'no-store, private').send(pngBuffer);
    } catch (error) {
      console.error('GET /qr generation failed:', error);
      res.status(503).json({
        error: error instanceof Error ? error.message : 'Service currently unavailable.',
      });
    }
  });

  app.post('/api/pair', async (req: Request, res: Response) => {
    const body = req.body as {
      countryCode?: unknown;
      nationalNumber?: unknown;
      botName?: unknown;
    } | undefined;

    const countryCode = typeof body?.countryCode === 'string' ? body.countryCode : '';
    const nationalNumber = typeof body?.nationalNumber === 'string' ? body.nationalNumber : '';
    const botNameRaw = typeof body?.botName === 'string' ? body.botName.trim() : 'LORD ULTRA';
    const botName = botNameRaw.slice(0, 48) || 'LORD ULTRA';

    const validation = normalizePhoneNumber(countryCode, nationalNumber);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error || 'Enter a valid international phone number.' });
      return;
    }

    try {
      const session = await createLivePairingCodeSession(validation.fullDigits, botName);
      res.status(201).json({
        session: {
          ...session,
          countryCode: validation.countryCode,
          nationalNumber: validation.nationalNumber,
        },
      });
    } catch (error) {
      console.error('POST /api/pair failed:', error);
      res.status(503).json({
        error: error instanceof Error ? error.message : 'Unable to reach WhatsApp pairing service.',
      });
    }
  });

  app.post('/api/qr', async (req: Request, res: Response) => {
    const body = req.body as { botName?: unknown } | undefined;
    const botNameRaw = typeof body?.botName === 'string' ? body.botName.trim() : 'LORD ULTRA';
    const botName = botNameRaw.slice(0, 48) || 'LORD ULTRA';

    try {
      const session = await createLiveQrSession(botName);
      res.status(201).json({ session });
    } catch (error) {
      console.error('POST /api/qr failed:', error);
      res.status(503).json({
        error: error instanceof Error ? error.message : 'Unable to generate WhatsApp QR code.',
      });
    }
  });

  app.post('/api/export-zip', async (req: Request, res: Response) => {
    try {
      const rawConfig = (req.body?.config ?? req.body) as Partial<BotConfig> | undefined;
      const cleanConfig = sanitizeBotConfig(rawConfig);
      const zipBuffer = await buildProjectZipBuffer(cleanConfig);
      const filename = `${cleanConfig.repoName}.zip`;

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(zipBuffer);
    } catch (error) {
      console.error('ZIP export failed:', error);
      res.status(500).json({ error: 'Could not generate the GitHub ZIP archive. Please try again.' });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(indexHtml);
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LORD ULTRA server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

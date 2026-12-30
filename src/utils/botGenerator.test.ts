import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  buildGitHubProjectFiles,
  buildProjectZipBuffer,
  formatCountdown,
  formatPairingCode,
  generatePairingCode,
  normalizePhoneNumber,
  sanitizeBotConfig,
  sanitizeRepoName,
} from './botGenerator';
import { COUNTRY_CODES, DEFAULT_BOT_CONFIG } from './constants';

test('normalizePhoneNumber validates and formats international numbers', () => {
  const valid = normalizePhoneNumber('91', '98765 43210');
  assert.equal(valid.valid, true);
  assert.equal(valid.fullDigits, '919876543210');
  assert.equal(valid.formatted, '+91 9876 5432 10');

  const leadingZero = normalizePhoneNumber('44', '07700900123');
  assert.equal(leadingZero.valid, true);
  assert.equal(leadingZero.fullDigits, '447700900123');

  const duplicatePrefix = normalizePhoneNumber('91', '+919876543210');
  assert.equal(duplicatePrefix.valid, true);
  assert.equal(duplicatePrefix.fullDigits, '919876543210');
});

test('normalizePhoneNumber rejects empty, short, and oversized inputs', () => {
  assert.equal(normalizePhoneNumber('91', '').valid, false);
  assert.equal(normalizePhoneNumber('91', '1234').valid, false);
  assert.equal(normalizePhoneNumber('91', '12345678901234567').valid, false);
  assert.equal(normalizePhoneNumber('', '9876543210').valid, false);
});

test('generatePairingCode produces unambiguous 8-character XXXX-XXXX format', () => {
  let step = 0;
  const code = generatePairingCode((max) => (step++ * 5) % max);
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(formatPairingCode('ab12cd34extra'), 'AB12-CD34');
});

test('sanitizeRepoName blocks traversal and unsafe characters', () => {
  assert.equal(sanitizeRepoName('../../etc/passwd'), 'etc-passwd');
  assert.equal(sanitizeRepoName('My Awesome Bot!!'), 'my-awesome-bot');
  assert.equal(sanitizeRepoName('   '), 'lord-ultra-bot');
});

test('buildGitHubProjectFiles enforces number-only pairing and safely escapes custom input', () => {
  const maliciousConfig = sanitizeBotConfig({
    ...DEFAULT_BOT_CONFIG,
    botName: 'Bot "Quotes" & <Script>',
    repoName: '../Evil Repo Name/',
    prefix: '!',
    customCommands: [
      {
        id: 'c1',
        trigger: 'HI!!',
        response: 'hello"; process.exit(1); //',
      },
    ],
  });

  const files = buildGitHubProjectFiles(maliciousConfig);
  const byPath = new Map(files.map((f) => [f.path, f.content]));

  assert.ok(byPath.has('package.json'));
  assert.ok(byPath.has('bot.js'));
  assert.ok(byPath.has('server.js'));
  assert.ok(byPath.has('config.json'));
  assert.ok(byPath.has('commands/custom.js'));
  assert.ok(byPath.has('.github/workflows/ci.yml'));
  assert.ok(byPath.has('public/index.html'));

  const pkg = JSON.parse(byPath.get('package.json')!);
  assert.equal(pkg.name, 'evil-repo-name');

  const cfg = JSON.parse(byPath.get('config.json')!);
  assert.equal(cfg.prefix, '!');
  assert.equal(cfg.pairingMode, 'both');
  assert.equal(cfg.printQRInTerminal, false);

  const botCode = byPath.get('bot.js')!;
  assert.ok(botCode.includes('requestPairingCode'));
  assert.ok(botCode.includes('requestLiveQRCode'));

  const serverCode = byPath.get('server.js')!;
  assert.ok(serverCode.includes("app.post('/api/pair'"));
  assert.ok(serverCode.includes("app.post('/api/qr'"));

  const html = byPath.get('public/index.html')!;
  assert.ok(!html.includes('<Script>'));
  assert.ok(html.includes('&lt;Script&gt;'));

  const customJs = byPath.get('commands/custom.js')!;
  assert.ok(customJs.includes('"hi": "hello\\"; process.exit(1); //"'));
});

test('buildProjectZipBuffer creates a valid extractable GitHub ZIP archive', async () => {
  const buf = await buildProjectZipBuffer({
    ...DEFAULT_BOT_CONFIG,
    repoName: 'my-number-bot',
  });
  assert.ok(buf.byteLength > 2000);

  const zip = await JSZip.loadAsync(buf);
  const entryNames = Object.keys(zip.files);
  assert.ok(entryNames.includes('my-number-bot/package.json'));
  assert.ok(entryNames.includes('my-number-bot/bot.js'));
  assert.ok(entryNames.includes('my-number-bot/server.js'));
  assert.ok(entryNames.includes('my-number-bot/.github/workflows/ci.yml'));
  assert.ok(entryNames.includes('my-number-bot/README.md'));
});

test('formatCountdown renders zero-padded mm:ss values', () => {
  assert.equal(formatCountdown(120_000), '02:00');
  assert.equal(formatCountdown(65_100), '01:06');
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(-5000), '00:00');
});

test('COUNTRY_CODES defaults to India (+91) and covers all countries worldwide', () => {
  assert.ok(COUNTRY_CODES.length >= 200);
  assert.equal(COUNTRY_CODES[0].iso, 'IN');
  assert.equal(COUNTRY_CODES[0].code, '91');
  const isoSet = new Set(COUNTRY_CODES.map((c) => c.iso));
  assert.equal(isoSet.size, COUNTRY_CODES.length);
  for (const country of COUNTRY_CODES) {
    assert.match(country.code, /^\d{1,4}$/);
  }
});

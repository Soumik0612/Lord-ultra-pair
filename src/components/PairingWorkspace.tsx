import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Loader2, MessageSquareCode, QrCode, RefreshCw, Send, Smartphone } from 'lucide-react';
import type { PairingSession } from '../types/bot';
import { COUNTRY_CODES } from '../utils/constants';
import { formatCountdown, normalizePhoneNumber } from '../utils/botGenerator';

type PairTab = 'code' | 'qr';

interface PairingWorkspaceProps {
  botName: string;
}

export function PairingWorkspace({ botName }: PairingWorkspaceProps) {
  const [pairTab, setPairTab] = useState<PairTab>('code');
  const [selectedIso, setSelectedIso] = useState('IN');
  const [nationalNumber, setNationalNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [codeSession, setCodeSession] = useState<PairingSession | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [qrSession, setQrSession] = useState<PairingSession | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!codeSession && !qrSession) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [codeSession, qrSession]);

  const selectedCountry = useMemo(
    () => COUNTRY_CODES.find((c) => c.iso === selectedIso) ?? COUNTRY_CODES[0],
    [selectedIso],
  );

  const countryCode = selectedCountry.code;

  const livePreview = useMemo(() => {
    if (!nationalNumber.trim()) return null;
    return normalizePhoneNumber(countryCode, nationalNumber);
  }, [countryCode, nationalNumber]);

  const codeRemainingMs = codeSession ? Math.max(0, codeSession.expiresAt - now) : 0;
  const isCodeExpired = codeSession ? codeRemainingMs === 0 : false;

  const qrRemainingMs = qrSession ? Math.max(0, qrSession.expiresAt - now) : 0;
  const isQrExpired = qrSession ? qrRemainingMs === 0 : false;

  async function requestPairingCode(targetCountry: string, targetNational: string) {
    setError(null);
    const validation = normalizePhoneNumber(targetCountry, targetNational);
    if (!validation.valid) {
      setError(validation.error || 'Enter a valid WhatsApp phone number.');
      return;
    }

    setIsSubmitting(true);
    setCopiedCode(false);
    try {
      const response = await fetch('/api/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: targetCountry,
          nationalNumber: targetNational,
          botName,
        }),
      });
      const payload = (await response.json()) as { session?: PairingSession; error?: string };
      if (!response.ok || !payload.session) {
        throw new Error(payload.error || 'Could not generate pairing code.');
      }
      setNow(Date.now());
      setCodeSession(payload.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error while generating pairing code.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function requestQrSession() {
    setQrError(null);
    setIsGeneratingQr(true);
    try {
      const response = await fetch('/api/qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botName }),
      });
      const payload = (await response.json()) as { session?: PairingSession; error?: string };
      if (!response.ok || !payload.session) {
        throw new Error(payload.error || 'Could not generate QR code.');
      }
      setNow(Date.now());
      setQrSession(payload.session);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Network error while generating QR code.');
    } finally {
      setIsGeneratingQr(false);
    }
  }

  function handleSwitchTab(nextTab: PairTab) {
    setPairTab(nextTab);
    if (nextTab === 'qr' && !qrSession && !isGeneratingQr) {
      void requestQrSession();
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void requestPairingCode(countryCode, nationalNumber);
  }

  async function handleCopyCode() {
    if (!codeSession) return;
    try {
      await navigator.clipboard.writeText(codeSession.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setError('Clipboard access was blocked. Highlight and copy the code manually.');
    }
  }

  return (
    <main className="relative w-full max-w-[440px] rounded-[22px] border border-white/10 bg-[#131726]/92 px-6 pt-9 pb-8 shadow-2xl shadow-black/50 backdrop-blur-md sm:px-8">
      {/* Corner accent brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-px -left-px h-8 w-8 rounded-tl-[22px] border-t-2 border-l-2 border-violet-500/85"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-px -right-px h-8 w-8 rounded-tr-[22px] border-t-2 border-r-2 border-sky-400/85"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-px -left-px h-8 w-8 rounded-bl-[22px] border-b-2 border-l-2 border-violet-500/85"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-px -bottom-px h-8 w-8 rounded-br-[22px] border-r-2 border-b-2 border-sky-400/85"
      />

      {/* Centered Card Header */}
      <div className="flex flex-col items-center text-center">
        <div
          aria-hidden="true"
          className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-lg shadow-indigo-950/60"
        >
          <MessageSquareCode className="h-6 w-6" />
        </div>

        <h1 className="font-display text-3xl font-bold tracking-wide text-amber-300 text-balance">
          {botName.toUpperCase()}
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Link your WhatsApp account
        </p>
      </div>

      {/* Two-Tab Switcher: Pair Code & QR Scan ONLY */}
      <div
        role="tablist"
        aria-label="Pairing method"
        className="mt-6 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#0d101c] p-1"
      >
        <button
          type="button"
          role="tab"
          id="tab-pair-code"
          aria-selected={pairTab === 'code'}
          aria-controls="panel-pair-code"
          onClick={() => handleSwitchTab('code')}
          className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm whitespace-nowrap cursor-pointer ${
            pairTab === 'code'
              ? 'bg-gradient-to-r from-violet-600 to-blue-600 font-semibold text-white'
              : 'font-medium text-slate-300 hover:bg-white/5 hover:text-white'
          }`}
        >
          <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Pair Code</span>
        </button>
        <button
          type="button"
          role="tab"
          id="tab-qr-scan"
          aria-selected={pairTab === 'qr'}
          aria-controls="panel-qr-scan"
          onClick={() => handleSwitchTab('qr')}
          className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm whitespace-nowrap cursor-pointer ${
            pairTab === 'qr'
              ? 'bg-gradient-to-r from-violet-600 to-blue-600 font-semibold text-white'
              : 'font-medium text-slate-300 hover:bg-white/5 hover:text-white'
          }`}
        >
          <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>QR Scan</span>
        </button>
      </div>

      {/* Tab 1: Pair Code */}
      {pairTab === 'code' && (
        <div role="tabpanel" id="panel-pair-code" aria-labelledby="tab-pair-code">
          <form onSubmit={handleSubmit} className="mt-6 space-y-3.5" noValidate>
            <div className="space-y-2">
              <label htmlFor="country-code" className="sr-only">
                Country code
              </label>
              <select
                id="country-code"
                value={selectedIso}
                onChange={(e) => {
                  setSelectedIso(e.target.value);
                  if (error) setError(null);
                }}
                className="h-10 w-full rounded-lg border border-white/12 bg-[#0d101c] px-3 text-sm text-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 focus:outline-none"
              >
                {COUNTRY_CODES.map((opt) => (
                  <option key={opt.iso} value={opt.iso} className="bg-[#0d101c] text-slate-100">
                    {opt.label}
                  </option>
                ))}
              </select>

              <label htmlFor="phone-number" className="sr-only">
                WhatsApp phone number
              </label>
              <div className="flex items-stretch overflow-hidden rounded-lg border border-white/12 bg-[#0d101c] focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-400/20">
                <span className="inline-flex items-center border-r border-white/10 bg-white/[0.03] px-3 font-mono text-sm font-medium text-slate-300 tabular-nums select-none">
                  +{countryCode}
                </span>
                <input
                  id="phone-number"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder={selectedCountry.example}
                  value={nationalNumber}
                  onChange={(e) => {
                    setNationalNumber(e.target.value);
                    if (error) setError(null);
                  }}
                  aria-invalid={error ? 'true' : 'false'}
                  aria-describedby={error ? 'phone-error' : livePreview?.valid ? 'phone-hint' : undefined}
                  className="h-12 w-full bg-transparent px-3.5 font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none tabular-nums"
                />
              </div>

              {error ? (
                <p id="phone-error" role="alert" className="text-xs font-medium text-rose-300">
                  {error}
                </p>
              ) : livePreview?.valid ? (
                <p id="phone-hint" className="text-xs text-slate-400 tabular-nums">
                  {livePreview.formatted}
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-blue-500 px-4 text-sm font-semibold text-white cursor-pointer transition-opacity hover:opacity-95 disabled:cursor-wait disabled:opacity-65"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Generating Code...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Get Pairing Code</span>
                </>
              )}
            </button>
          </form>

          <div
            data-testid="pairing-code-panel"
            className="mt-4 rounded-xl border border-white/10 bg-[#0d101c]/90 px-4 py-4 text-center"
          >
            {codeSession ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                  <span>+{codeSession.phoneNumber}</span>
                  {isCodeExpired ? (
                    <span className="font-medium text-amber-300">Expired</span>
                  ) : (
                    <span>
                      Expires in{' '}
                      <span className="font-mono font-semibold text-slate-100">
                        {formatCountdown(codeRemainingMs)}
                      </span>
                    </span>
                  )}
                </div>

                <div
                  role="status"
                  aria-live="polite"
                  aria-label={`Pairing code ${codeSession.code}`}
                  className={`font-mono text-3xl font-bold tracking-[0.18em] tabular-nums ${
                    isCodeExpired ? 'text-slate-500 line-through' : 'text-white'
                  }`}
                >
                  {codeSession.code}
                </div>

                <div className="flex items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-white/10 px-3.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer transition-colors hover:bg-white/18"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void requestPairingCode(
                        codeSession.countryCode || countryCode,
                        codeSession.nationalNumber || nationalNumber,
                      )
                    }
                    disabled={isSubmitting}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-white/12 px-3.5 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer transition-colors hover:bg-white/5 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isSubmitting ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>Regenerate</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="py-1 text-sm text-slate-400">
                Your code will appear here
              </p>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: QR Scan */}
      {pairTab === 'qr' && (
        <div
          role="tabpanel"
          id="panel-qr-scan"
          aria-labelledby="tab-qr-scan"
          className="mt-6 space-y-4"
        >
          <div
            data-testid="qr-code-panel"
            className="flex flex-col items-center rounded-xl border border-white/10 bg-[#0d101c]/90 p-5 text-center"
          >
            {isGeneratingQr && !qrSession ? (
              <div className="flex h-[220px] w-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-white/5 text-slate-300">
                <Loader2 className="h-7 w-7 animate-spin text-sky-400" aria-hidden="true" />
                <span className="text-xs">Generating QR code...</span>
              </div>
            ) : qrSession?.qrDataUrl ? (
              <div className="space-y-3">
                <div className="relative mx-auto w-[220px] overflow-hidden rounded-xl bg-white p-2 shadow-lg">
                  <img
                    src={qrSession.qrDataUrl}
                    alt={`WhatsApp pairing QR code for ${botName}`}
                    className={`h-[204px] w-[204px] object-contain ${isQrExpired ? 'opacity-25 blur-[2px]' : ''}`}
                  />
                  {isQrExpired && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/60 px-3 text-center">
                      <p className="text-xs font-semibold text-white">QR expired</p>
                      <button
                        type="button"
                        onClick={() => void requestQrSession()}
                        className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-blue-500 px-3 text-xs font-semibold text-white cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Refresh</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-center gap-2 text-xs text-slate-400 tabular-nums">
                  {isQrExpired ? (
                    <span className="font-medium text-amber-300">Expired</span>
                  ) : (
                    <span>
                      Refreshes in{' '}
                      <span className="font-mono font-semibold text-slate-100">
                        {formatCountdown(qrRemainingMs)}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex h-[220px] w-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 text-slate-400">
                <QrCode className="h-8 w-8" aria-hidden="true" />
                <span className="text-xs">QR code ready</span>
              </div>
            )}

            {qrError && (
              <p role="alert" className="mt-3 text-xs font-medium text-rose-300">
                {qrError}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => void requestQrSession()}
            disabled={isGeneratingQr}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-blue-500 px-4 text-sm font-semibold text-white cursor-pointer transition-opacity hover:opacity-95 disabled:cursor-wait disabled:opacity-65"
          >
            <RefreshCw className={`h-4 w-4 ${isGeneratingQr ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isGeneratingQr ? 'Generating QR...' : 'Refresh QR Code'}</span>
          </button>
        </div>
      )}
    </main>
  );
}

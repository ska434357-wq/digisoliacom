import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CreditCard,
  Link2,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { motion } from 'motion/react';
import { formatXof } from '../types/digisolia';
import {
  isPosSoundEnabled,
  playScanBeep,
  setPosSoundEnabled,
  unlockPosAudio,
} from '../lib/posAudio';

export interface BarcodeScanOutcome {
  ok: boolean;
  message: string;
  productName?: string;
  unitLabel?: string;
  priceXof?: number;
  detailText?: string;
  alreadyExists?: boolean;
  existingProductId?: string;
}

interface BarcodeScannerModalProps {
  mode?: 'pos' | 'capture';
  title?: string;
  subtitle?: string;
  cartCount?: number;
  cartTotalXof?: number;
  summaryLabel?: string;
  summaryValue?: string;
  proceedLabel?: string;
  proceedDisabled?: boolean;
  submitButtonLabel?: string;
  onScanCode?: (code: string) => BarcodeScanOutcome;
  onCaptureCode?: (code: string) => void;
  onCreateProductFromCode?: (code: string) => void;
  onLinkCodeToProduct?: (code: string) => void;
  onProceedToCheckout?: () => void;
  onSearchFallback?: (code: string) => void;
  onSoundChange?: (enabled: boolean) => void;
  onClose: () => void;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

const PREFERRED_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'itf',
  'codabar',
  'qr_code',
  'data_matrix',
];

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  mode = 'pos',
  title,
  subtitle,
  cartCount = 0,
  cartTotalXof = 0,
  summaryLabel,
  summaryValue,
  proceedLabel,
  proceedDisabled,
  submitButtonLabel,
  onScanCode,
  onCaptureCode,
  onCreateProductFromCode,
  onLinkCodeToProduct,
  onProceedToCheckout,
  onSearchFallback,
  onSoundChange,
  onClose,
}) => {
  const isCaptureMode = mode === 'capture';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastDetectedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onScanCodeRef = useRef(onScanCode);
  onScanCodeRef.current = onScanCode;
  const onCaptureCodeRef = useRef(onCaptureCode);
  onCaptureCodeRef.current = onCaptureCode;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [retryKey, setRetryKey] = useState(0);
  const [continuousMode, setContinuousMode] = useState(!isCaptureMode);
  const continuousModeRef = useRef(continuousMode);
  continuousModeRef.current = continuousMode;
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isPosSoundEnabled());
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [lastOutcome, setLastOutcome] = useState<
    (BarcodeScanOutcome & { code: string; at: number }) | null
  >(null);

  useEffect(() => {
    unlockPosAudio();
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop error
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setCameraReady(false);
  }, []);

  const handleDetectedRawCode = useCallback(
    (raw: string, forceImmediate = false) => {
      const code = raw.trim();
      if (!code) return;

      const now = Date.now();
      if (
        !forceImmediate &&
        lastDetectedRef.current.code === code &&
        now - lastDetectedRef.current.at < 1700
      ) {
        return;
      }
      lastDetectedRef.current = { code, at: now };

      if (isCaptureMode && onCaptureCodeRef.current) {
        playScanBeep('success');
        try {
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(60);
          }
        } catch {
          // ignore vibration unsupported
        }
        stopStream();
        onCaptureCodeRef.current(code);
        return;
      }

      if (!onScanCodeRef.current) {
        playScanBeep('success');
        return;
      }
      const outcome = onScanCodeRef.current(code);
      playScanBeep(outcome.ok ? 'success' : 'alert');
      setLastOutcome({ ...outcome, code, at: now });

      try {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate(outcome.ok ? 60 : [35, 45, 35]);
        }
      } catch {
        // ignore vibration unsupported
      }

      if (outcome.ok && !continuousModeRef.current) {
        stopStream();
        onCloseRef.current();
      }
    },
    [isCaptureMode, stopStream]
  );

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let lastDecodeTick = 0;
    let zxingReader: BrowserMultiFormatReader | null = null;
    let captureCanvas: HTMLCanvasElement | null = null;
    let nativeDetector: NativeBarcodeDetector | null = null;

    async function startCameraAndScanner() {
      stopStream();
      setCameraError(null);
      setCameraReady(false);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          "L'accès caméra n'est pas disponible sur ce navigateur ou nécessite une connexion HTTPS."
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          });
        } catch {
          // Fallback to any available video device
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        if (cancelled) return;
        setCameraReady(true);

        // Detect torch capability on active video track
        const [videoTrack] = stream.getVideoTracks();
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
              torch?: boolean;
            };
            setTorchSupported(Boolean(caps.torch));
          } catch {
            setTorchSupported(false);
          }
        }

        // Prefer native BarcodeDetector (hardware-accelerated on Android Chrome), else fallback to ZXing
        const BarcodeDetectorCtor = (
          window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }
        ).BarcodeDetector;

        if (BarcodeDetectorCtor) {
          try {
            if (typeof BarcodeDetectorCtor.getSupportedFormats === 'function') {
              const supported = await BarcodeDetectorCtor.getSupportedFormats();
              const formats = PREFERRED_FORMATS.filter((f) => supported.includes(f));
              nativeDetector = new BarcodeDetectorCtor(
                formats.length > 0 ? { formats } : undefined
              );
            } else {
              nativeDetector = new BarcodeDetectorCtor();
            }
          } catch {
            nativeDetector = null;
          }
        }

        if (!nativeDetector) {
          zxingReader = new BrowserMultiFormatReader();
          captureCanvas = document.createElement('canvas');
        }

        const scanLoop = async (ts: number) => {
          if (cancelled) return;
          const v = videoRef.current;
          if (v && v.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA && ts - lastDecodeTick >= 140) {
            lastDecodeTick = ts;
            if (nativeDetector) {
              try {
                const hits = await nativeDetector.detect(v);
                if (!cancelled && hits.length > 0 && hits[0].rawValue) {
                  handleDetectedRawCode(hits[0].rawValue);
                }
              } catch {
                // Frame decode error; continue loop
              }
            } else if (zxingReader && captureCanvas) {
              try {
                const vw = v.videoWidth;
                const vh = v.videoHeight;
                if (vw > 0 && vh > 0) {
                  // Downscale gently for crisp mobile frame throughput
                  const scale = vw > 960 ? 960 / vw : 1;
                  const cw = Math.round(vw * scale);
                  const ch = Math.round(vh * scale);
                  if (captureCanvas.width !== cw || captureCanvas.height !== ch) {
                    captureCanvas.width = cw;
                    captureCanvas.height = ch;
                  }
                  const ctx = captureCanvas.getContext('2d', { willReadFrequently: true });
                  if (ctx) {
                    ctx.drawImage(v, 0, 0, cw, ch);
                    const result = zxingReader.decodeFromCanvas(captureCanvas);
                    const text = result?.getText();
                    if (!cancelled && text) {
                      handleDetectedRawCode(text);
                    }
                  }
                }
              } catch {
                // NotFoundException on frames without barcode — expected
              }
            }
          }
          if (!cancelled) {
            rafId = requestAnimationFrame(scanLoop);
          }
        };

        rafId = requestAnimationFrame(scanLoop);
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            "Permission caméra refusée. Autorisez l'accès à la caméra dans les paramètres de votre navigateur puis réessayez."
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('Aucune caméra détectée sur cet appareil.');
        } else {
          setCameraError(
            err instanceof Error
              ? err.message
              : "Impossible d'ouvrir la caméra du téléphone."
          );
        }
      }
    }

    startCameraAndScanner();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stopStream();
    };
  }, [facingMode, retryKey, handleDetectedRawCode, stopStream]);

  const toggleTorch = async () => {
    const stream = streamRef.current;
    if (!stream) return;
    const [track] = stream.getVideoTracks();
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleDetectedRawCode(manualCode.trim(), true);
    setManualCode('');
  };

  return (
    <div
      onPointerDown={() => unlockPosAudio()}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/75 p-0 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[94vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-200 bg-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <ScanBarcode className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-display font-bold text-slate-900 truncate">
                {title || (isCaptureMode ? 'Scanner un code-barres' : 'Scanner un article (Caméra)')}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {subtitle || 'EAN-13, Code 128, QR code ou SKU multi-unités'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                unlockPosAudio();
                const next = !soundEnabled;
                setSoundEnabled(next);
                setPosSoundEnabled(next);
                onSoundChange?.(next);
                if (next) playScanBeep('success');
              }}
              title={soundEnabled ? 'Bip sonore activé (cliquer pour couper)' : 'Bip sonore coupé'}
              aria-label={soundEnabled ? 'Couper le bip de scan' : 'Activer le bip de scan'}
              className={`p-2 rounded-lg border cursor-pointer transition-colors ${
                soundEnabled
                  ? 'border-slate-300 bg-white text-teal-700 hover:bg-slate-100'
                  : 'border-slate-200 bg-slate-100 text-slate-400 hover:text-slate-600'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            {!isCaptureMode && (
              <button
                type="button"
                onClick={() => setContinuousMode((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                  continuousMode
                    ? 'border-teal-300 bg-teal-50 text-teal-800'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {continuousMode ? 'Scan continu' : 'Scan unique'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                stopStream();
                onClose();
              }}
              aria-label="Fermer le scanner"
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Camera viewport */}
          <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border border-slate-800">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />

            {/* Viewfinder reticle */}
            {cameraReady && !cameraError && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
                <div className="w-full max-w-[260px] aspect-[16/10] relative">
                  <span className="absolute top-0 left-0 w-6 h-6 border-t-3 border-l-3 border-teal-400 rounded-tl-md" />
                  <span className="absolute top-0 right-0 w-6 h-6 border-t-3 border-r-3 border-teal-400 rounded-tr-md" />
                  <span className="absolute bottom-0 left-0 w-6 h-6 border-b-3 border-l-3 border-teal-400 rounded-bl-md" />
                  <span className="absolute bottom-0 right-0 w-6 h-6 border-b-3 border-r-3 border-teal-400 rounded-br-md" />
                  <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-teal-400/80 shadow-[0_0_8px_rgba(45,212,191,0.9)]" />
                </div>
                <span className="mt-3 px-2.5 py-1 rounded-md bg-slate-950/75 text-[11px] font-medium text-white">
                  Alignez le code-barres dans le viseur
                </span>
              </div>
            )}

            {/* Camera loading state */}
            {!cameraReady && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-2 bg-slate-950/85 p-4 text-center">
                <Camera className="w-7 h-7 text-teal-400 animate-pulse" />
                <span className="text-xs font-medium text-slate-200">
                  Activation de la caméra...
                </span>
              </div>
            )}

            {/* Camera error state */}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center bg-slate-900 text-white p-5 gap-3">
                <AlertTriangle className="w-8 h-8 text-amber-400 shrink-0" />
                <p className="text-xs text-slate-200 leading-relaxed max-w-xs">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => setRetryKey((k) => k + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Réessayer
                </button>
              </div>
            )}

            {/* Overlay camera controls (torch + flip) */}
            {cameraReady && !cameraError && (
              <div className="absolute top-3 right-3 flex items-center gap-2">
                {torchSupported && (
                  <button
                    type="button"
                    onClick={toggleTorch}
                    aria-label={torchOn ? 'Éteindre la torche' : 'Allumer la torche'}
                    className={`p-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      torchOn
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-slate-950/70 text-white border-white/20 hover:bg-slate-900'
                    }`}
                  >
                    {torchOn ? <Zap className="w-4 h-4" /> : <ZapOff className="w-4 h-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                  }
                  title="Changer de caméra (avant / arrière)"
                  aria-label="Changer de caméra"
                  className="p-2 rounded-lg bg-slate-950/70 text-white border border-white/20 hover:bg-slate-900 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Scan feedback banner */}
          {lastOutcome && (
            <div
              className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                lastOutcome.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {lastOutcome.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold truncate">
                    {lastOutcome.ok
                      ? lastOutcome.productName || lastOutcome.message
                      : lastOutcome.message}
                  </div>
                  <div className="text-[11px] font-mono opacity-80 mt-0.5 truncate">
                    Code : {lastOutcome.code}
                    {lastOutcome.ok && lastOutcome.detailText
                      ? ` · ${lastOutcome.detailText}`
                      : lastOutcome.ok && typeof lastOutcome.priceXof === 'number'
                      ? ` · ${formatXof(lastOutcome.priceXof)} / ${lastOutcome.unitLabel || 'u.'}`
                      : ''}
                  </div>
                </div>
              </div>

              {lastOutcome.ok ? (
                <button
                  type="button"
                  onClick={() => handleDetectedRawCode(lastOutcome.code, true)}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800 shrink-0 cursor-pointer self-end sm:self-auto"
                >
                  <Plus className="w-3 h-3" />1
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0 justify-end">
                  {onCreateProductFromCode && (
                    <button
                      type="button"
                      onClick={() => {
                        stopStream();
                        onCreateProductFromCode(lastOutcome.code);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold hover:bg-teal-800 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Créer
                    </button>
                  )}
                  {onLinkCodeToProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        stopStream();
                        onLinkCodeToProduct(lastOutcome.code);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-slate-900 border border-amber-300 text-[11px] font-semibold hover:bg-amber-100 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" />
                      Lier
                    </button>
                  )}
                  {onSearchFallback && (
                    <button
                      type="button"
                      onClick={() => {
                        stopStream();
                        onSearchFallback(lastOutcome.code);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 cursor-pointer"
                    >
                      <Search className="w-3 h-3" />
                      Chercher
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Manual fallback input inside scanner */}
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Ou saisir le code-barres / SKU manuellement..."
              className="flex-1 px-3 py-2 text-xs sm:text-sm font-mono border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {submitButtonLabel || (isCaptureMode ? 'Utiliser' : 'Ajouter')}
            </button>
          </form>
        </div>

        {/* Sticky Footer: Direct Checkout in POS mode, or Cancel hint in capture mode */}
        {isCaptureMode ? (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-slate-600">
              Visez le code-barres du produit pour le capturer automatiquement.
            </span>
            <button
              type="button"
              onClick={() => {
                stopStream();
                onClose();
              }}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
            >
              Annuler
            </button>
          </div>
        ) : (
          <div className="px-4 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0 tabular-nums">
              <div className="text-[11px] text-slate-500">
                {summaryLabel ||
                  `Panier actuel (${cartCount} ligne${cartCount > 1 ? 's' : ''})`}
              </div>
              <div className="text-sm sm:text-base font-mono font-bold text-slate-900 truncate">
                {summaryValue || formatXof(cartTotalXof)}
              </div>
            </div>

            <button
              type="button"
              disabled={proceedDisabled !== undefined ? proceedDisabled : cartCount === 0}
              onClick={() => {
                stopStream();
                if (onProceedToCheckout) {
                  onProceedToCheckout();
                } else {
                  onClose();
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {proceedLabel ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <CreditCard className="w-4 h-4" />
              )}
              <span>{proceedLabel || 'Valider la vente'}</span>
            </button>
          </div>
        )}
      </motion.div>
    </div>
  );
};

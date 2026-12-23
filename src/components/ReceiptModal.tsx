import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Pencil,
  Printer,
  QrCode,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  Customer,
  PAYMENT_METHOD_LABELS,
  Sale,
  Tenant,
  formatXof,
} from '../types/digisolia';
import {
  BluetoothPrinterStatus,
  ThermalPaperWidth,
  connectBluetoothPrinter,
  getBluetoothPrinterStatus,
  printSaleViaBluetooth,
  setBluetoothPaperWidth,
  subscribeBluetoothPrinter,
} from '../lib/bluetoothPrinter';
import {
  DEFAULT_FISCAL_PROFILE,
  StoreFiscalProfile,
  buildReceiptUssdCode,
  loadStoreFiscalProfile,
  numberToFrenchXofWords,
  optimizeReceiptLogoFile,
  saveStoreFiscalProfile,
} from '../lib/fiscalSettings';
import { ReceiptQrCode } from './ReceiptQrCode';

interface ReceiptModalProps {
  sale: Sale;
  tenant: Tenant;
  customer?: Customer | null;
  initialView?: 'ticket' | 'invoice';
  onProfileUpdated?: (profile: StoreFiscalProfile) => void;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  tenant,
  customer,
  initialView = 'ticket',
  onProfileUpdated,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<'ticket' | 'invoice'>(initialView);
  const [btStatus, setBtStatus] = useState<BluetoothPrinterStatus>(() =>
    getBluetoothPrinterStatus()
  );
  const [btMessage, setBtMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [fiscalProfile, setFiscalProfile] = useState<StoreFiscalProfile>(() =>
    loadStoreFiscalProfile(tenant.tenantId)
  );
  const [showTicketEditor, setShowTicketEditor] = useState(false);
  const [showInvoiceMetaEditor, setShowInvoiceMetaEditor] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const sellerIfu = fiscalProfile.ifu;
  const sellerRccm = fiscalProfile.rccm;
  const sellerRegime = fiscalProfile.regime;
  const invoiceFooter = fiscalProfile.invoiceFooter;

  const [clientName, setClientName] = useState(
    customer?.name || sale.customerName || 'Client comptoir'
  );
  const [clientPhone, setClientPhone] = useState(customer?.phone || '');
  const [clientCity, setClientCity] = useState(customer?.city || '');
  const [invoiceNote, setInvoiceNote] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  useEffect(() => {
    setViewMode(initialView);
  }, [initialView]);

  useEffect(() => {
    setFiscalProfile(loadStoreFiscalProfile(tenant.tenantId));
  }, [tenant.tenantId]);

  useEffect(() => {
    return subscribeBluetoothPrinter(setBtStatus);
  }, []);

  const updateFiscalProfile = (patch: Partial<StoreFiscalProfile>) => {
    setFiscalProfile((prev) => {
      const next = { ...prev, ...patch };
      const saved = saveStoreFiscalProfile(tenant.tenantId, next);
      if (!saved) {
        setBtMessage({
          type: 'err',
          text: 'Impossible de sauvegarder localement (espace navigateur plein). Essayez un logo plus léger.',
        });
      }
      onProfileUpdated?.(next);
      return next;
    });
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);
    try {
      const dataUrl = await optimizeReceiptLogoFile(file);
      updateFiscalProfile({ receiptLogoDataUrl: dataUrl });
    } catch (error) {
      setLogoError(
        error instanceof Error ? error.message : 'Impossible de charger ce logo.'
      );
    }
  };

  const ussdQrInfo = useMemo(
    () => buildReceiptUssdCode(fiscalProfile, sale.totalXof),
    [fiscalProfile, sale.totalXof]
  );

  const invoiceNumber = `FAC-${sale.clientTxId.slice(-8).toUpperCase()}`;
  const parsedDate = sale.localCreatedAt ? new Date(sale.localCreatedAt) : null;
  const hasValidDate = Boolean(parsedDate && !Number.isNaN(parsedDate.getTime()));
  const dateDisplay = hasValidDate
    ? parsedDate!.toLocaleString('fr-FR', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : 'Date inconnue';
  const dateLong = hasValidDate
    ? parsedDate!.toLocaleDateString('fr-FR', {
        dateStyle: 'long',
      })
    : 'Date inconnue';

  const handleBluetoothPrint = async () => {
    setBtMessage(null);
    try {
      await printSaleViaBluetooth(sale, tenant, btStatus.paperWidth, fiscalProfile);
      setBtMessage({
        type: 'ok',
        text: `Ticket envoyé vers ${btStatus.deviceName || 'l’imprimante Bluetooth'} (${btStatus.paperWidth}).`,
      });
    } catch (error) {
      setBtMessage({
        type: 'err',
        text:
          error instanceof Error
            ? error.message
            : 'Échec de l’impression Bluetooth.',
      });
    }
  };

  const handleConnectOnly = async () => {
    setBtMessage(null);
    try {
      const next = await connectBluetoothPrinter();
      setBtMessage({
        type: 'ok',
        text: `Imprimante connectée : ${next.deviceName || 'Périphérique BLE'}.`,
      });
    } catch (error) {
      setBtMessage({
        type: 'err',
        text: error instanceof Error ? error.message : 'Connexion Bluetooth annulée.',
      });
    }
  };

  const shareText = useMemo(() => {
    const lines = [
      `*FACTURE ${invoiceNumber}* — ${tenant.name}`,
      `Date : ${dateDisplay}`,
      `Client : ${clientName || 'Client comptoir'}`,
      '--------------------------------',
      ...sale.items.map(
        (it) =>
          `• ${it.name} (${it.quantity} ${it.unitName || 'u.'} × ${formatXof(
            it.unitPriceXof
          )}) = ${formatXof(it.lineTotalXof)}`
      ),
      '--------------------------------',
      ...(sale.discountXof > 0 ? [`Remise : -${formatXof(sale.discountXof)}`] : []),
      `*NET À PAYER : ${formatXof(sale.totalXof)}*`,
      `Mode de règlement : ${PAYMENT_METHOD_LABELS[sale.paymentMethod]}`,
      ...(sellerIfu ? [`IFU : ${sellerIfu}`] : []),
    ];
    return lines.join('\n');
  }, [clientName, dateDisplay, invoiceNumber, sale, sellerIfu, tenant.name]);

  const whatsappHref = useMemo(() => {
    const digits = clientPhone.replace(/[^\d]/g, '');
    const encoded = encodeURIComponent(shareText);
    return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  }, [clientPhone, shareText]);

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className={`bg-white border border-slate-200 rounded-xl w-full max-h-[94vh] flex flex-col overflow-hidden transition-[max-width] ${
          viewMode === 'invoice' ? 'max-w-3xl' : 'max-w-md'
        }`}
      >
        {/* Top Header + Mode Switcher */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-display font-bold text-slate-900 truncate">
              {viewMode === 'invoice' ? `Facture ${invoiceNumber}` : 'Ticket de caisse'}
            </h3>
            <p className="text-[11px] text-slate-500 truncate">
              {viewMode === 'invoice'
                ? 'Format A4 prêt pour impression PDF ou partage client'
                : btStatus.connected
                ? `Bluetooth connecté · ${btStatus.deviceName}`
                : btStatus.supported
                ? 'Impression Bluetooth ESC/POS ou navigateur'
                : 'Impression navigateur / PDF'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('ticket')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'ticket'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ticket 58/80mm
              </button>
              <button
                type="button"
                onClick={() => setViewMode('invoice')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'invoice'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Facture A4
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le document"
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-toolbar */}
        {viewMode === 'ticket' ? (
          <div className="no-print px-4 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {(['58mm', '80mm'] as ThermalPaperWidth[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setBluetoothPaperWidth(w)}
                  className={`px-2.5 py-1 text-[11px] font-mono font-medium rounded-md transition-colors cursor-pointer ${
                    btStatus.paperWidth === w
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowTicketEditor((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium border rounded-lg cursor-pointer ${
                  showTicketEditor
                    ? 'border-teal-300 bg-teal-50 text-teal-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Pencil className="w-3.5 h-3.5 text-teal-700" />
                En-tête / Pied
              </button>
              <button
                type="button"
                disabled={!btStatus.supported || btStatus.busy}
                onClick={handleConnectOnly}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Bluetooth className="w-3.5 h-3.5 text-teal-700" />
                {btStatus.connected ? 'Changer BLE' : 'Bluetooth'}
              </button>
            </div>
          </div>
        ) : (
          <div className="no-print px-4 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600">
              {sellerIfu ? `IFU : ${sellerIfu}` : 'IFU vendeur non renseigné'}
              {sellerRccm ? ` · RCCM : ${sellerRccm}` : ''}
            </span>
            <button
              type="button"
              onClick={() => setShowInvoiceMetaEditor((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-teal-700 border border-teal-200 rounded-lg hover:bg-teal-50 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              {showInvoiceMetaEditor
                ? 'Masquer l’éditeur client / IFU'
                : 'Compléter infos client / IFU'}
            </button>
          </div>
        )}

        {btMessage && viewMode === 'ticket' && (
          <div
            className={`no-print px-4 py-2 text-xs border-b flex items-center gap-2 ${
              btMessage.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {btMessage.type === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
            <span>{btMessage.text}</span>
          </div>
        )}

        {/* Inline Receipt Header, Logo, Footer & USSD QR Editor (hidden when printing) */}
        {viewMode === 'ticket' && showTicketEditor && (
          <div className="no-print px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 space-y-3 text-xs max-h-[42vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">
                Personnaliser le reçu (Logo, en-tête, pied & QR USSD)
              </span>
              <button
                type="button"
                onClick={() =>
                  updateFiscalProfile({
                    receiptHeaderTitle: DEFAULT_FISCAL_PROFILE.receiptHeaderTitle,
                    receiptHeaderSubtitle: DEFAULT_FISCAL_PROFILE.receiptHeaderSubtitle,
                    receiptShowAddress: DEFAULT_FISCAL_PROFILE.receiptShowAddress,
                    receiptShowDomain: DEFAULT_FISCAL_PROFILE.receiptShowDomain,
                    receiptShowIfuInHeader: DEFAULT_FISCAL_PROFILE.receiptShowIfuInHeader,
                    receiptFooterLine1: DEFAULT_FISCAL_PROFILE.receiptFooterLine1,
                    receiptFooterLine2: DEFAULT_FISCAL_PROFILE.receiptFooterLine2,
                    receiptLogoDataUrl: DEFAULT_FISCAL_PROFILE.receiptLogoDataUrl,
                    receiptQrEnabled: DEFAULT_FISCAL_PROFILE.receiptQrEnabled,
                    receiptQrUssdMode: DEFAULT_FISCAL_PROFILE.receiptQrUssdMode,
                    receiptQrPhoneOrCode: DEFAULT_FISCAL_PROFILE.receiptQrPhoneOrCode,
                    receiptQrLabel: DEFAULT_FISCAL_PROFILE.receiptQrLabel,
                    receiptQrIncludeAmount: DEFAULT_FISCAL_PROFILE.receiptQrIncludeAmount,
                    receiptQrUseTelPrefix: DEFAULT_FISCAL_PROFILE.receiptQrUseTelPrefix,
                  })
                }
                className="text-[11px] font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer shrink-0"
              >
                Réinitialiser
              </button>
            </div>

            {/* Logo Upload */}
            <div className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <ImageIcon className="w-3.5 h-3.5 text-teal-700" />
                  Logo de la boutique
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    {fiscalProfile.receiptLogoDataUrl ? 'Changer' : 'Importer'}
                  </button>
                  {fiscalProfile.receiptLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() => updateFiscalProfile({ receiptLogoDataUrl: '' })}
                      aria-label="Supprimer le logo"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-md hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
              {fiscalProfile.receiptLogoDataUrl && (
                <div className="flex items-center gap-3 pt-1">
                  <img
                    src={fiscalProfile.receiptLogoDataUrl}
                    alt="Aperçu du logo"
                    className="h-10 max-w-[120px] object-contain bg-white border border-slate-200 rounded p-0.5"
                  />
                  <span className="text-[11px] text-slate-500">
                    Affiché en haut du ticket, de la facture A4 et en Bluetooth.
                  </span>
                </div>
              )}
              {logoError && (
                <p className="text-[11px] text-rose-700 font-medium">{logoError}</p>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Titre en-tête (vide = {tenant.name})
              </label>
              <input
                type="text"
                maxLength={80}
                placeholder={tenant.name}
                value={fiscalProfile.receiptHeaderTitle}
                onChange={(e) =>
                  updateFiscalProfile({ receiptHeaderTitle: e.target.value })
                }
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Sous-titre / activité / horaires (1 ou 2 lignes)
              </label>
              <textarea
                rows={2}
                maxLength={160}
                placeholder="Ex: Commerce général · Horaires..."
                value={fiscalProfile.receiptHeaderSubtitle}
                onChange={(e) =>
                  updateFiscalProfile({ receiptHeaderSubtitle: e.target.value })
                }
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg resize-none"
              />
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-700">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fiscalProfile.receiptShowAddress}
                  onChange={(e) =>
                    updateFiscalProfile({ receiptShowAddress: e.target.checked })
                  }
                  className="w-3.5 h-3.5 accent-teal-700"
                />
                <span>Adresse & Tél</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fiscalProfile.receiptShowDomain}
                  onChange={(e) =>
                    updateFiscalProfile({ receiptShowDomain: e.target.checked })
                  }
                  className="w-3.5 h-3.5 accent-teal-700"
                />
                <span>Lien boutique</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fiscalProfile.receiptShowIfuInHeader}
                  onChange={(e) =>
                    updateFiscalProfile({ receiptShowIfuInHeader: e.target.checked })
                  }
                  className="w-3.5 h-3.5 accent-teal-700"
                />
                <span>IFU / RCCM</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Pied de reçu (ligne 1)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  placeholder="Merci de votre visite"
                  value={fiscalProfile.receiptFooterLine1}
                  onChange={(e) =>
                    updateFiscalProfile({ receiptFooterLine1: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Pied de reçu (ligne 2 / conditions)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  placeholder="Ni repris ni échangé après 48h..."
                  value={fiscalProfile.receiptFooterLine2}
                  onChange={(e) =>
                    updateFiscalProfile({ receiptFooterLine2: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {/* Orange Money USSD QR Code Editor */}
            <div className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fiscalProfile.receiptQrEnabled}
                    onChange={(e) =>
                      updateFiscalProfile({ receiptQrEnabled: e.target.checked })
                    }
                    className="w-3.5 h-3.5 accent-teal-700"
                  />
                  <QrCode className="w-3.5 h-3.5 text-teal-700" />
                  <span>QR Code Orange Money (USSD)</span>
                </label>
                {ussdQrInfo && (
                  <span className="font-mono text-[11px] font-bold text-teal-800">
                    {ussdQrInfo.displayText}
                  </span>
                )}
              </div>

              {fiscalProfile.receiptQrEnabled && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateFiscalProfile({ receiptQrUssdMode: 'transfer' })
                      }
                      className={`px-2 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer ${
                        fiscalProfile.receiptQrUssdMode === 'transfer'
                          ? 'bg-teal-50 border-teal-400 text-teal-900'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      *144*2*1*Numéro#
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateFiscalProfile({ receiptQrUssdMode: 'merchant' })
                      }
                      className={`px-2 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer ${
                        fiscalProfile.receiptQrUssdMode === 'merchant'
                          ? 'bg-teal-50 border-teal-400 text-teal-900'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      *144*10*Code agence#
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="tel"
                      placeholder={
                        fiscalProfile.receiptQrUssdMode === 'merchant'
                          ? 'Code marchand / agence'
                          : 'Numéro Orange Money (ex: 70123456)'
                      }
                      value={fiscalProfile.receiptQrPhoneOrCode}
                      onChange={(e) =>
                        updateFiscalProfile({ receiptQrPhoneOrCode: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 font-mono bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      maxLength={80}
                      placeholder="Libellé au-dessus du QR"
                      value={fiscalProfile.receiptQrLabel}
                      onChange={(e) =>
                        updateFiscalProfile({ receiptQrLabel: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fiscalProfile.receiptQrIncludeAmount}
                        onChange={(e) =>
                          updateFiscalProfile({
                            receiptQrIncludeAmount: e.target.checked,
                          })
                        }
                        className="w-3.5 h-3.5 accent-teal-700"
                      />
                      <span>Inclure le montant du ticket</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fiscalProfile.receiptQrUseTelPrefix}
                        onChange={(e) =>
                          updateFiscalProfile({
                            receiptQrUseTelPrefix: e.target.checked,
                          })
                        }
                        className="w-3.5 h-3.5 accent-teal-700"
                      />
                      <span>Lancement appel direct (tel:)</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Inline Invoice Metadata Editor (hidden when printing) */}
        {viewMode === 'invoice' && showInvoiceMetaEditor && (
          <div className="no-print px-4 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Client (Nom / Entreprise)
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Téléphone client (WhatsApp)
              </label>
              <input
                type="text"
                placeholder="+226 70..."
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Ville / Adresse / IFU client
              </label>
              <input
                type="text"
                placeholder="Ouagadougou · IFU client..."
                value={clientCity}
                onChange={(e) => setClientCity(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                IFU Boutique (sauvegardé)
              </label>
              <input
                type="text"
                placeholder="Ex: 00123456A"
                value={sellerIfu}
                onChange={(e) => updateFiscalProfile({ ifu: e.target.value })}
                className="w-full px-2.5 py-1.5 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                RCCM Boutique (sauvegardé)
              </label>
              <input
                type="text"
                placeholder="Ex: BF-OUA-2026-B-0123"
                value={sellerRccm}
                onChange={(e) => updateFiscalProfile({ rccm: e.target.value })}
                className="w-full px-2.5 py-1.5 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Observation / Réf. chantier
              </label>
              <input
                type="text"
                placeholder="Livraison chantier, garantie..."
                value={invoiceNote}
                onChange={(e) => setInvoiceNote(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        )}

        {/* Document Preview Canvas */}
        <div className="p-3 sm:p-5 bg-slate-100 flex-1 overflow-y-auto">
          {viewMode === 'ticket' ? (
            <div
              id="thermal-receipt-print"
              data-paper={btStatus.paperWidth}
              className={`receipt-text bg-white border border-slate-300 rounded-lg p-4 sm:p-5 text-black font-semibold leading-snug mx-auto ${
                btStatus.paperWidth === '58mm'
                  ? 'max-w-[252px] text-[11.5px]'
                  : 'max-w-[336px] text-[13px]'
              }`}
            >
              <div className="text-center border-b-2 border-dashed border-black pb-3 space-y-1">
                {fiscalProfile.receiptLogoDataUrl && (
                  <img
                    src={fiscalProfile.receiptLogoDataUrl}
                    alt={fiscalProfile.receiptHeaderTitle || tenant.name}
                    className="receipt-logo-img mx-auto mb-1.5 max-h-16 max-w-[78%] object-contain"
                  />
                )}
                <div className="text-[15px] font-bold uppercase tracking-wide text-black leading-tight">
                  {fiscalProfile.receiptHeaderTitle || tenant.name}
                </div>
                {fiscalProfile.receiptHeaderSubtitle &&
                  fiscalProfile.receiptHeaderSubtitle
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean)
                    .map((line, i) => (
                      <div key={i} className="text-[11.5px] font-semibold text-black leading-snug">
                        {line}
                      </div>
                    ))}
                {fiscalProfile.receiptShowDomain && (
                  <div className="text-[11.5px] font-semibold text-black">
                    {tenant.slug}.digisolia.com
                  </div>
                )}
                {fiscalProfile.receiptShowAddress &&
                  (tenant.address || tenant.city || tenant.phone) && (
                    <div className="text-[11.5px] font-semibold text-black">
                      {[tenant.address, tenant.city, tenant.phone].filter(Boolean).join(' · ')}
                    </div>
                  )}
                {fiscalProfile.receiptShowIfuInHeader && (sellerIfu || sellerRccm) && (
                  <div className="text-[11px] font-bold text-black">
                    {[
                      sellerIfu ? `IFU : ${sellerIfu}` : '',
                      sellerRccm ? `RCCM : ${sellerRccm}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>

              <div className="py-2.5 border-b border-dashed border-black space-y-1 text-[12px]">
                <div className="flex justify-between gap-2">
                  <span className="font-bold">Ticket :</span>
                  <span className="font-bold truncate">{sale.clientTxId.slice(0, 18)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-bold">Date :</span>
                  <span className="font-semibold">{dateDisplay}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-bold">Caissier :</span>
                  <span className="font-semibold truncate">{sale.cashierName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-bold">Client :</span>
                  <span className="font-semibold truncate">{clientName || 'Client comptoir'}</span>
                </div>
              </div>

              <div className="py-2.5 border-b border-dashed border-black space-y-2">
                {sale.items.map((item, idx) => (
                  <div
                    key={`${item.productId}_${item.unitName || 'base'}_${idx}`}
                    className="space-y-0.5"
                  >
                    <div className="font-bold text-black leading-tight">{item.name}</div>
                    <div className="flex justify-between gap-2 text-[12px] text-black tabular-nums">
                      <span className="font-semibold">
                        {item.quantity} {item.unitName || ''} × {formatXof(item.unitPriceXof)}
                      </span>
                      <span className="font-bold text-black whitespace-nowrap">
                        {formatXof(item.lineTotalXof)}
                      </span>
                    </div>
                    {item.conversionFactor && item.conversionFactor > 1 && item.baseQuantityDeducted && (
                      <div className="text-[11px] font-semibold text-black tabular-nums">
                        Équivalent stock : {item.baseQuantityDeducted} {item.baseUnitName || 'u.'}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="py-2.5 border-b-2 border-black space-y-1 tabular-nums">
                <div className="flex justify-between text-[12px]">
                  <span className="font-bold">Sous-total</span>
                  <span className="font-bold">{formatXof(sale.subtotalXof)}</span>
                </div>
                {sale.discountXof > 0 && (
                  <div className="flex justify-between text-[12px]">
                    <span className="font-bold">Remise</span>
                    <span className="font-bold">-{formatXof(sale.discountXof)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[15px] font-bold pt-1.5 border-t border-black text-black">
                  <span>TOTAL À PAYER</span>
                  <span>{formatXof(sale.totalXof)}</span>
                </div>
              </div>

              <div className="py-2.5 space-y-1 text-[12px] tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="font-bold">Mode :</span>
                  <span className="font-bold">{PAYMENT_METHOD_LABELS[sale.paymentMethod]}</span>
                </div>
                {sale.paymentReference && (
                  <div className="flex justify-between gap-2">
                    <span className="font-bold">Réf. :</span>
                    <span className="font-semibold truncate">{sale.paymentReference}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="font-bold">Reçu :</span>
                  <span className="font-semibold">{formatXof(sale.amountTenderedXof)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold">Monnaie :</span>
                  <span className="font-bold">{formatXof(sale.changeXof)}</span>
                </div>
                <div className="flex justify-between pt-0.5 text-[11px]">
                  <span className="font-semibold">État sync :</span>
                  <span className="font-semibold">
                    {sale.syncOrigin === 'offline_queue' ? 'File locale / Sync' : 'Cloud synchronisé'}
                  </span>
                </div>
              </div>

              {(fiscalProfile.receiptFooterLine1 ||
                fiscalProfile.receiptFooterLine2 ||
                ussdQrInfo) && (
                <div className="text-center pt-2.5 border-t border-dashed border-black text-[11.5px] text-black space-y-1">
                  {fiscalProfile.receiptFooterLine1 &&
                    fiscalProfile.receiptFooterLine1
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean)
                      .map((line, i) => (
                        <div key={`f1_${i}`} className="font-bold text-black">
                          {line}
                        </div>
                      ))}
                  {fiscalProfile.receiptFooterLine2 &&
                    fiscalProfile.receiptFooterLine2
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean)
                      .map((line, i) => (
                        <div key={`f2_${i}`} className="font-semibold text-black">
                          {line}
                        </div>
                      ))}

                  {ussdQrInfo && (
                    <div className="pt-2.5 mt-2 border-t border-dashed border-black space-y-1.5">
                      {fiscalProfile.receiptQrLabel && (
                        <div className="text-[11px] font-bold uppercase text-black leading-tight">
                          {fiscalProfile.receiptQrLabel}
                        </div>
                      )}
                      <ReceiptQrCode
                        value={ussdQrInfo.qrPayload}
                        size={btStatus.paperWidth === '58mm' ? 112 : 128}
                      />
                      <div className="text-[12.5px] font-bold tracking-tight text-black">
                        {ussdQrInfo.displayText}
                      </div>
                      <div className="text-[10px] font-semibold text-black leading-tight">
                        Scannez pour lancer l’opération USSD
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div
              id="invoice-a4-print"
              className="bg-white border border-slate-300 rounded-lg p-5 sm:p-8 text-black mx-auto max-w-[760px] space-y-6"
            >
              {/* Invoice Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
                <div className="flex items-start gap-4">
                  {fiscalProfile.receiptLogoDataUrl && (
                    <img
                      src={fiscalProfile.receiptLogoDataUrl}
                      alt={fiscalProfile.receiptHeaderTitle || tenant.name}
                      className="receipt-logo-img h-16 max-w-[140px] object-contain shrink-0"
                    />
                  )}
                  <div className="space-y-1">
                    <div className="text-xl font-display font-bold text-black">
                      {fiscalProfile.receiptHeaderTitle || tenant.name}
                    </div>
                    {fiscalProfile.receiptHeaderSubtitle && (
                      <div className="text-xs font-semibold text-slate-900">
                        {fiscalProfile.receiptHeaderSubtitle.split(/\r?\n/).join(' · ')}
                      </div>
                    )}
                    <div className="text-xs font-medium text-slate-800 space-y-0.5">
                      {(tenant.address || tenant.city) && (
                        <div>
                          {[tenant.address, tenant.city].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {tenant.phone && (
                        <div className="font-mono font-semibold">Tél : {tenant.phone}</div>
                      )}
                      {(sellerIfu || sellerRccm || sellerRegime) && (
                        <div className="font-mono text-[11px] font-semibold text-slate-900 pt-0.5">
                          {[
                            sellerIfu ? `IFU : ${sellerIfu}` : '',
                            sellerRccm ? `RCCM : ${sellerRccm}` : '',
                            sellerRegime || '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="sm:text-right space-y-1 shrink-0">
                  <div className="inline-flex items-center gap-1.5 text-lg font-display font-bold text-teal-900 tracking-tight">
                    <FileText className="w-4 h-4 no-print" />
                    FACTURE
                  </div>
                  <div className="font-mono text-xs font-bold text-black">
                    N° {invoiceNumber}
                  </div>
                  <div className="text-xs font-medium text-slate-800 tabular-nums">
                    Émise le {dateLong}
                  </div>
                  <div className="text-[11px] font-medium text-slate-700">
                    Caissier : {sale.cashierName} · Réf. {sale.clientTxId.slice(0, 14)}
                  </div>
                </div>
              </div>

              {/* Client Box */}
              <div className="border border-slate-300 rounded-lg p-4 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-semibold text-slate-700">Facturé à</div>
                  <div className="text-sm font-bold text-black mt-0.5">
                    {clientName || 'Client comptoir'}
                  </div>
                  {(clientPhone || clientCity) && (
                    <div className="text-xs font-medium text-slate-800 mt-0.5 space-x-2">
                      {clientPhone && <span className="font-mono">{clientPhone}</span>}
                      {clientCity && <span>· {clientCity}</span>}
                    </div>
                  )}
                </div>
                <div className="sm:text-right text-xs font-medium text-slate-800 tabular-nums">
                  <div>
                    Règlement :{' '}
                    <span className="font-bold text-black">
                      {PAYMENT_METHOD_LABELS[sale.paymentMethod]}
                    </span>
                  </div>
                  {sale.paymentReference && (
                    <div className="font-mono text-[11px] font-semibold text-slate-700">
                      Réf. : {sale.paymentReference}
                    </div>
                  )}
                </div>
              </div>

              {/* Line Items Table */}
              <div className="overflow-x-auto border border-slate-300 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 border-b border-slate-300 text-black">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">Désignation</th>
                      <th className="py-2.5 px-3 font-bold">Unité</th>
                      <th className="py-2.5 px-3 font-bold text-right">Qté</th>
                      <th className="py-2.5 px-3 font-bold text-right">Prix unit.</th>
                      <th className="py-2.5 px-3 font-bold text-right">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300">
                    {sale.items.map((item, idx) => (
                      <tr key={`${item.productId}_${item.unitName || 'base'}_${idx}`}>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-black">{item.name}</div>
                          <div className="text-[11px] font-mono text-slate-700">
                            {item.sku}
                            {item.conversionFactor &&
                            item.conversionFactor > 1 &&
                            item.baseQuantityDeducted
                              ? ` · Éq. ${item.baseQuantityDeducted} ${item.baseUnitName || 'u.'}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-medium text-black">
                          {item.unitName || item.baseUnitName || 'u.'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-black tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-black tabular-nums">
                          {formatXof(item.unitPriceXof)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-black tabular-nums">
                          {formatXof(item.lineTotalXof)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals & Amount in words */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start pt-1">
                <div className="text-xs font-medium text-slate-800 space-y-2">
                  <div>
                    Arrêtée la présente facture à la somme de :
                    <div className="font-bold text-black mt-0.5">
                      {numberToFrenchXofWords(sale.totalXof)}.
                    </div>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-800 tabular-nums">
                    Montant reçu : {formatXof(sale.amountTenderedXof)} · Monnaie rendue :{' '}
                    {formatXof(sale.changeXof)}
                  </div>
                  {invoiceNote && (
                    <div className="text-[11px] font-semibold text-black pt-1">
                      Note : {invoiceNote}
                    </div>
                  )}
                </div>

                <div className="border border-slate-300 rounded-lg p-3.5 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between font-semibold text-slate-800">
                    <span>Sous-total</span>
                    <span className="font-mono text-black">{formatXof(sale.subtotalXof)}</span>
                  </div>
                  {sale.discountXof > 0 && (
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>Remise accordée</span>
                      <span className="font-mono text-black">
                        -{formatXof(sale.discountXof)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-baseline pt-2 border-t-2 border-slate-900 text-sm font-bold text-black">
                    <span>NET À PAYER</span>
                    <span className="font-mono text-base text-teal-900">
                      {formatXof(sale.totalXof)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Signatures & optional USSD QR */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 pt-4 border-t border-slate-300 text-xs text-slate-800 items-start">
                <div>
                  <div className="font-bold text-black">Signature & Cachet Client</div>
                  <div className="h-16" />
                </div>
                {ussdQrInfo && (
                  <div className="hidden sm:flex flex-col items-center text-center space-y-1">
                    {fiscalProfile.receiptQrLabel && (
                      <div className="text-[10px] font-bold uppercase text-black">
                        {fiscalProfile.receiptQrLabel}
                      </div>
                    )}
                    <ReceiptQrCode value={ussdQrInfo.qrPayload} size={96} />
                    <div className="font-mono text-[11px] font-bold text-black">
                      {ussdQrInfo.displayText}
                    </div>
                  </div>
                )}
                <div className="text-right">
                  <div className="font-bold text-black">Cachet & Signature Vendeur</div>
                  <div className="h-16" />
                </div>
              </div>

              {ussdQrInfo && (
                <div className="sm:hidden flex flex-col items-center text-center space-y-1 pt-2 border-t border-slate-200">
                  {fiscalProfile.receiptQrLabel && (
                    <div className="text-[10px] font-bold uppercase text-black">
                      {fiscalProfile.receiptQrLabel}
                    </div>
                  )}
                  <ReceiptQrCode value={ussdQrInfo.qrPayload} size={104} />
                  <div className="font-mono text-[11px] font-bold text-black">
                    {ussdQrInfo.displayText}
                  </div>
                </div>
              )}

              <div className="text-center text-[11px] font-semibold text-slate-800 pt-2 border-t border-slate-200">
                {invoiceFooter || 'Merci de votre confiance.'}
              </div>
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="no-print flex flex-wrap items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Fermer
          </button>

          {viewMode === 'invoice' ? (
            <>
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {copiedSummary ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedSummary ? 'Copié' : 'Copier'}
              </button>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp
              </a>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimer / PDF A4
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                PDF / Système
              </button>
              <button
                type="button"
                disabled={!btStatus.supported || btStatus.busy}
                onClick={handleBluetoothPrint}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                {btStatus.busy ? 'Envoi BLE...' : `Imprimer Bluetooth (${btStatus.paperWidth})`}
              </button>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
};

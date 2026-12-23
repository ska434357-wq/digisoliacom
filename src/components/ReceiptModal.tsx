import React, { useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  MessageCircle,
  Pencil,
  Printer,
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
  loadStoreFiscalProfile,
  numberToFrenchXofWords,
  saveStoreFiscalProfile,
} from '../lib/fiscalSettings';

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
      saveStoreFiscalProfile(tenant.tenantId, next);
      onProfileUpdated?.(next);
      return next;
    });
  };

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

        {/* Inline Receipt Header & Footer Editor (hidden when printing) */}
        {viewMode === 'ticket' && showTicketEditor && (
          <div className="no-print px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">
                Personnaliser l’en-tête et le pied du reçu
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
                  })
                }
                className="text-[11px] font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
              >
                Réinitialiser
              </button>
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
                placeholder="Ex: Quincaillerie générale · Plomberie · Électricité"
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
              className={`bg-white border border-slate-200 rounded-lg p-4 sm:p-5 font-mono text-xs text-slate-900 mx-auto ${
                btStatus.paperWidth === '58mm' ? 'max-w-[240px]' : 'max-w-[320px]'
              }`}
            >
              <div className="text-center border-b border-dashed border-slate-300 pb-3 space-y-0.5">
                <div className="text-sm font-bold uppercase tracking-wide">
                  {fiscalProfile.receiptHeaderTitle || tenant.name}
                </div>
                {fiscalProfile.receiptHeaderSubtitle &&
                  fiscalProfile.receiptHeaderSubtitle
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean)
                    .map((line, i) => (
                      <div key={i} className="text-[11px] text-slate-700 leading-snug">
                        {line}
                      </div>
                    ))}
                {fiscalProfile.receiptShowDomain && (
                  <div className="text-[11px] text-slate-600">
                    {tenant.slug}.digisolia.com
                  </div>
                )}
                {fiscalProfile.receiptShowAddress &&
                  (tenant.address || tenant.city || tenant.phone) && (
                    <div className="text-[11px] text-slate-600">
                      {[tenant.address, tenant.city, tenant.phone].filter(Boolean).join(' · ')}
                    </div>
                  )}
                {fiscalProfile.receiptShowIfuInHeader && (sellerIfu || sellerRccm) && (
                  <div className="text-[10px] text-slate-600">
                    {[
                      sellerIfu ? `IFU : ${sellerIfu}` : '',
                      sellerRccm ? `RCCM : ${sellerRccm}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>

              <div className="py-3 border-b border-dashed border-slate-300 space-y-1 text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Ticket :</span>
                  <span className="font-semibold truncate">{sale.clientTxId.slice(0, 18)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Date :</span>
                  <span>{dateDisplay}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Caissier :</span>
                  <span className="truncate">{sale.cashierName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Client :</span>
                  <span className="truncate">{clientName || 'Client comptoir'}</span>
                </div>
              </div>

              <div className="py-3 border-b border-dashed border-slate-300 space-y-2">
                {sale.items.map((item, idx) => (
                  <div
                    key={`${item.productId}_${item.unitName || 'base'}_${idx}`}
                    className="space-y-0.5"
                  >
                    <div className="font-medium text-slate-900">{item.name}</div>
                    <div className="flex justify-between text-[11px] text-slate-600 tabular-nums">
                      <span>
                        {item.quantity} {item.unitName || ''} × {formatXof(item.unitPriceXof)}
                      </span>
                      <span className="font-semibold text-slate-900">
                        {formatXof(item.lineTotalXof)}
                      </span>
                    </div>
                    {item.conversionFactor && item.conversionFactor > 1 && item.baseQuantityDeducted && (
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        Équivalent stock : {item.baseQuantityDeducted} {item.baseUnitName || 'u.'}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="py-3 border-b border-dashed border-slate-300 space-y-1 tabular-nums">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-500">Sous-total</span>
                  <span>{formatXof(sale.subtotalXof)}</span>
                </div>
                {sale.discountXof > 0 && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500">Remise</span>
                    <span>-{formatXof(sale.discountXof)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold pt-1">
                  <span>TOTAL À PAYER</span>
                  <span>{formatXof(sale.totalXof)}</span>
                </div>
              </div>

              <div className="py-3 space-y-1 text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-500">Mode :</span>
                  <span className="font-medium">{PAYMENT_METHOD_LABELS[sale.paymentMethod]}</span>
                </div>
                {sale.paymentReference && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Réf. :</span>
                    <span className="truncate">{sale.paymentReference}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Reçu :</span>
                  <span>{formatXof(sale.amountTenderedXof)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Monnaie :</span>
                  <span>{formatXof(sale.changeXof)}</span>
                </div>
                <div className="flex justify-between pt-1">
                  <span className="text-slate-500">État sync :</span>
                  <span>
                    {sale.syncOrigin === 'offline_queue' ? 'File locale / Sync' : 'Cloud synchronisé'}
                  </span>
                </div>
              </div>

              {(fiscalProfile.receiptFooterLine1 || fiscalProfile.receiptFooterLine2) && (
                <div className="text-center pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-600 space-y-0.5">
                  {fiscalProfile.receiptFooterLine1 &&
                    fiscalProfile.receiptFooterLine1
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean)
                      .map((line, i) => (
                        <div key={`f1_${i}`} className="font-semibold text-slate-700">
                          {line}
                        </div>
                      ))}
                  {fiscalProfile.receiptFooterLine2 &&
                    fiscalProfile.receiptFooterLine2
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean)
                      .map((line, i) => (
                        <div key={`f2_${i}`} className="text-slate-500">
                          {line}
                        </div>
                      ))}
                </div>
              )}
            </div>
          ) : (
            <div
              id="invoice-a4-print"
              className="bg-white border border-slate-200 rounded-lg p-5 sm:p-8 text-slate-900 mx-auto max-w-[760px] space-y-6"
            >
              {/* Invoice Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-5">
                <div className="space-y-1">
                  <div className="text-xl font-display font-bold text-slate-900">
                    {fiscalProfile.receiptHeaderTitle || tenant.name}
                  </div>
                  {fiscalProfile.receiptHeaderSubtitle && (
                    <div className="text-xs font-medium text-slate-700">
                      {fiscalProfile.receiptHeaderSubtitle.split(/\r?\n/).join(' · ')}
                    </div>
                  )}
                  <div className="text-xs text-slate-600 space-y-0.5">
                    {(tenant.address || tenant.city) && (
                      <div>
                        {[tenant.address, tenant.city].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {tenant.phone && <div className="font-mono">Tél : {tenant.phone}</div>}
                    {(sellerIfu || sellerRccm || sellerRegime) && (
                      <div className="font-mono text-[11px] text-slate-700 pt-0.5">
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

                <div className="sm:text-right space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-lg font-display font-bold text-teal-800 tracking-tight">
                    <FileText className="w-4 h-4 no-print" />
                    FACTURE
                  </div>
                  <div className="font-mono text-xs font-semibold text-slate-900">
                    N° {invoiceNumber}
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    Émise le {dateLong}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Caissier : {sale.cashierName} · Réf. {sale.clientTxId.slice(0, 14)}
                  </div>
                </div>
              </div>

              {/* Client Box */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Facturé à</div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">
                    {clientName || 'Client comptoir'}
                  </div>
                  {(clientPhone || clientCity) && (
                    <div className="text-xs text-slate-600 mt-0.5 space-x-2">
                      {clientPhone && <span className="font-mono">{clientPhone}</span>}
                      {clientCity && <span>· {clientCity}</span>}
                    </div>
                  )}
                </div>
                <div className="sm:text-right text-xs text-slate-600 tabular-nums">
                  <div>
                    Règlement :{' '}
                    <span className="font-semibold text-slate-900">
                      {PAYMENT_METHOD_LABELS[sale.paymentMethod]}
                    </span>
                  </div>
                  {sale.paymentReference && (
                    <div className="font-mono text-[11px] text-slate-500">
                      Réf. : {sale.paymentReference}
                    </div>
                  )}
                </div>
              </div>

              {/* Line Items Table */}
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Désignation</th>
                      <th className="py-2.5 px-3 font-semibold">Unité</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Qté</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Prix unit.</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sale.items.map((item, idx) => (
                      <tr key={`${item.productId}_${item.unitName || 'base'}_${idx}`}>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{item.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {item.sku}
                            {item.conversionFactor &&
                            item.conversionFactor > 1 &&
                            item.baseQuantityDeducted
                              ? ` · Éq. ${item.baseQuantityDeducted} ${item.baseUnitName || 'u.'}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          {item.unitName || item.baseUnitName || 'u.'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatXof(item.unitPriceXof)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatXof(item.lineTotalXof)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals & Amount in words */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start pt-1">
                <div className="text-xs text-slate-600 space-y-2">
                  <div>
                    Arrêtée la présente facture à la somme de :
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {numberToFrenchXofWords(sale.totalXof)}.
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Montant reçu : {formatXof(sale.amountTenderedXof)} · Monnaie rendue :{' '}
                    {formatXof(sale.changeXof)}
                  </div>
                  {invoiceNote && (
                    <div className="text-[11px] text-slate-700 pt-1">
                      Note : {invoiceNote}
                    </div>
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <span>Sous-total</span>
                    <span className="font-mono">{formatXof(sale.subtotalXof)}</span>
                  </div>
                  {sale.discountXof > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Remise accordée</span>
                      <span className="font-mono">-{formatXof(sale.discountXof)}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-sm font-bold text-slate-900">
                    <span>NET À PAYER</span>
                    <span className="font-mono text-base text-teal-800">
                      {formatXof(sale.totalXof)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Signatures & Footer */}
              <div className="grid grid-cols-2 gap-6 pt-4 border-t border-slate-200 text-xs text-slate-600">
                <div>
                  <div className="font-medium text-slate-700">Signature & Cachet Client</div>
                  <div className="h-14" />
                </div>
                <div className="text-right">
                  <div className="font-medium text-slate-700">Cachet & Signature Vendeur</div>
                  <div className="h-14" />
                </div>
              </div>

              <div className="text-center text-[11px] text-slate-500 pt-2 border-t border-slate-100">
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

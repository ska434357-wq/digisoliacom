import React, { useEffect, useState } from 'react';
import { Bluetooth, CheckCircle2, Printer, X } from 'lucide-react';
import { motion } from 'motion/react';
import { PAYMENT_METHOD_LABELS, Sale, Tenant, formatXof } from '../types/digisolia';
import {
  BluetoothPrinterStatus,
  ThermalPaperWidth,
  connectBluetoothPrinter,
  getBluetoothPrinterStatus,
  printSaleViaBluetooth,
  setBluetoothPaperWidth,
  subscribeBluetoothPrinter,
} from '../lib/bluetoothPrinter';

interface ReceiptModalProps {
  sale: Sale;
  tenant: Tenant;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ sale, tenant, onClose }) => {
  const [btStatus, setBtStatus] = useState<BluetoothPrinterStatus>(() =>
    getBluetoothPrinterStatus()
  );
  const [btMessage, setBtMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    return subscribeBluetoothPrinter(setBtStatus);
  }, []);

  const dateDisplay = new Date(sale.localCreatedAt).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const handleBluetoothPrint = async () => {
    setBtMessage(null);
    try {
      await printSaleViaBluetooth(sale, tenant, btStatus.paperWidth);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900">Ticket de caisse</h3>
            <p className="text-[11px] text-slate-500 truncate">
              {btStatus.connected
                ? `Bluetooth connecté · ${btStatus.deviceName}`
                : btStatus.supported
                ? 'Impression Bluetooth ESC/POS ou navigateur'
                : 'Impression navigateur / PDF'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le ticket"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Bluetooth toolbar */}
        <div className="px-4 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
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

          <button
            type="button"
            disabled={!btStatus.supported || btStatus.busy}
            onClick={handleConnectOnly}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Bluetooth className="w-3.5 h-3.5 text-teal-700" />
            {btStatus.connected ? 'Changer d’imprimante' : 'Appairer Bluetooth'}
          </button>
        </div>

        {btMessage && (
          <div
            className={`px-4 py-2 text-xs border-b flex items-center gap-2 ${
              btMessage.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {btMessage.type === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
            <span>{btMessage.text}</span>
          </div>
        )}

        <div className="p-4 sm:p-5 bg-slate-50 flex-1 overflow-y-auto">
          <div
            id="thermal-receipt-print"
            className={`bg-white border border-slate-200 rounded-lg p-4 sm:p-5 font-mono text-xs text-slate-900 mx-auto ${
              btStatus.paperWidth === '58mm' ? 'max-w-[240px]' : 'max-w-[320px]'
            }`}
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <div className="text-sm font-bold uppercase tracking-wide">{tenant.name}</div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                {tenant.slug}.digisolia.com
              </div>
              {tenant.city && (
                <div className="text-[11px] text-slate-600">
                  {tenant.city} {tenant.phone ? `· ${tenant.phone}` : ''}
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
                <span className="truncate">{sale.customerName || 'Client comptoir'}</span>
              </div>
            </div>

            <div className="py-3 border-b border-dashed border-slate-300 space-y-2">
              {sale.items.map((item, idx) => (
                <div key={`${item.productId}_${item.unitName || 'base'}_${idx}`} className="space-y-0.5">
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

            <div className="text-center pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-500">
              Merci de votre visite · Propulsé par DIGISOLIA CLOUD
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Fermer
          </button>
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
        </div>
      </motion.div>
    </div>
  );
};

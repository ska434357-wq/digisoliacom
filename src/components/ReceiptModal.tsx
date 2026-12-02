import React from 'react';
import { Printer, X } from 'lucide-react';
import { motion } from 'motion/react';
import { PAYMENT_METHOD_LABELS, Sale, Tenant, formatXof } from '../types/digisolia';

interface ReceiptModalProps {
  sale: Sale;
  tenant: Tenant;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ sale, tenant, onClose }) => {
  const dateDisplay = new Date(sale.localCreatedAt).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 shrink-0">
          <h3 className="text-base font-semibold text-slate-900">Ticket de caisse</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le ticket"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 bg-slate-50 flex-1 overflow-y-auto">
          <div
            id="thermal-receipt-print"
            className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 font-mono text-xs text-slate-900 mx-auto max-w-[320px]"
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
              {sale.items.map((item) => (
                <div key={item.productId} className="space-y-0.5">
                  <div className="font-medium text-slate-900">{item.name}</div>
                  <div className="flex justify-between text-[11px] text-slate-600 tabular-nums">
                    <span>
                      {item.quantity} × {formatXof(item.unitPriceXof)}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {formatXof(item.lineTotalXof)}
                    </span>
                  </div>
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

        <div className="flex items-center justify-end gap-3 px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Fermer
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer (80mm)
          </button>
        </div>
      </motion.div>
    </div>
  );
};


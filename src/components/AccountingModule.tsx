import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Download,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  AccountingEntry,
  AccountingEntryType,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  Product,
  Sale,
  Tenant,
  TenantRole,
  formatXof,
} from '../types/digisolia';
import { createAccountingEntry, removeAccountingEntry } from '../services/digisoliaService';

interface AccountingModuleProps {
  tenant: Tenant;
  user: User;
  role: TenantRole;
  isSuspended: boolean;
  sales: Sale[];
  products: Product[];
  entries: AccountingEntry[];
  onNotice: (msg: string) => void;
}

type PeriodFilter = 'month' | 'today' | '7days' | 'all';
type LedgerFilter = 'all' | 'income' | 'expense' | 'sales';

export const AccountingModule: React.FC<AccountingModuleProps> = ({
  tenant,
  user,
  role,
  isSuspended,
  sales,
  products,
  entries,
  onNotice,
}) => {
  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');
  const [includePosInLedger, setIncludePosInLedger] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    entryType: 'expense' as AccountingEntryType,
    category: EXPENSE_CATEGORIES[0],
    label: '',
    amountXof: 5000,
    paymentMethod: 'cash' as PaymentMethod,
    reference: '',
    entryDate: new Date().toISOString().slice(0, 10),
  });

  const inPeriod = (isoDate: string): boolean => {
    if (period === 'all') return true;
    const dateKey = (isoDate || '').slice(0, 10);
    if (!dateKey) return true;
    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    if (period === 'today') return dateKey === todayKey;
    if (period === 'month') return dateKey.slice(0, 7) === todayKey.slice(0, 7);
    const cutoff = new Date(now);
    cutoff.setDate(now.getDate() - 6);
    return dateKey >= cutoff.toISOString().slice(0, 10);
  };

  const filteredSales = useMemo(
    () => sales.filter((s) => inPeriod(s.localCreatedAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sales, period]
  );

  const filteredEntries = useMemo(
    () => entries.filter((e) => inPeriod(e.entryDate)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, period]
  );

  const metrics = useMemo(() => {
    const costByProductId = new Map(products.map((p) => [p.productId, p.purchasePriceXof]));
    let salesRevenue = 0;
    let estimatedCogs = 0;

    const channelFlows: Record<
      PaymentMethod,
      { inflows: number; outflows: number; net: number }
    > = {
      cash: { inflows: 0, outflows: 0, net: 0 },
      orange_money: { inflows: 0, outflows: 0, net: 0 },
      moov_money: { inflows: 0, outflows: 0, net: 0 },
      wave: { inflows: 0, outflows: 0, net: 0 },
      card: { inflows: 0, outflows: 0, net: 0 },
    };

    for (const sale of filteredSales) {
      salesRevenue += sale.totalXof;
      channelFlows[sale.paymentMethod].inflows += sale.totalXof;
      for (const item of sale.items || []) {
        const baseQty =
          item.baseQuantityDeducted ?? item.quantity * (item.conversionFactor || 1);
        estimatedCogs += (costByProductId.get(item.productId) || 0) * baseQty;
      }
    }

    let otherIncome = 0;
    let totalExpenses = 0;
    const expensesByCategory = new Map<string, number>();

    for (const entry of filteredEntries) {
      if (entry.entryType === 'income') {
        otherIncome += entry.amountXof;
        channelFlows[entry.paymentMethod].inflows += entry.amountXof;
      } else {
        totalExpenses += entry.amountXof;
        channelFlows[entry.paymentMethod].outflows += entry.amountXof;
        expensesByCategory.set(
          entry.category,
          (expensesByCategory.get(entry.category) || 0) + entry.amountXof
        );
      }
    }

    (Object.keys(channelFlows) as PaymentMethod[]).forEach((m) => {
      channelFlows[m].net = channelFlows[m].inflows - channelFlows[m].outflows;
    });

    const totalInflows = salesRevenue + otherIncome;
    const grossMargin = salesRevenue - estimatedCogs;
    const netResult = totalInflows - totalExpenses;
    const expenseBreakdown = Array.from(expensesByCategory.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);

    return {
      salesRevenue,
      otherIncome,
      totalInflows,
      totalExpenses,
      estimatedCogs,
      grossMargin,
      netResult,
      channelFlows,
      expenseBreakdown,
    };
  }, [filteredSales, filteredEntries, products]);

  const unifiedLedger = useMemo(() => {
    const rows: Array<{
      id: string;
      date: string;
      kind: 'sale' | 'income' | 'expense';
      category: string;
      label: string;
      paymentMethod: PaymentMethod;
      reference: string;
      amountXof: number;
      actorName: string;
      manualEntry?: AccountingEntry;
    }> = [];

    if (ledgerFilter !== 'sales') {
      for (const e of filteredEntries) {
        if (ledgerFilter === 'income' && e.entryType !== 'income') continue;
        if (ledgerFilter === 'expense' && e.entryType !== 'expense') continue;
        rows.push({
          id: e.entryId,
          date: e.entryDate,
          kind: e.entryType,
          category: e.category,
          label: e.label,
          paymentMethod: e.paymentMethod,
          reference: e.reference,
          amountXof: e.amountXof,
          actorName: e.actorName,
          manualEntry: e,
        });
      }
    }

    if ((includePosInLedger && ledgerFilter !== 'expense') || ledgerFilter === 'sales') {
      for (const s of filteredSales) {
        rows.push({
          id: s.clientTxId,
          date: (s.localCreatedAt || '').slice(0, 10),
          kind: 'sale',
          category: 'Vente POS',
          label: `Ticket ${s.clientTxId.slice(0, 16)} · ${s.customerName || 'Comptoir'}`,
          paymentMethod: s.paymentMethod,
          reference: s.paymentReference || s.clientTxId,
          amountXof: s.totalXof,
          actorName: s.cashierName,
        });
      }
    }

    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredEntries, filteredSales, includePosInLedger, ledgerFilter]);

  const handleExportAccountingCsv = () => {
    const header = [
      'Date',
      'Type',
      'Catégorie',
      'Libellé',
      'Mode de paiement',
      'Référence',
      'Entrée XOF',
      'Sortie XOF',
      'Opérateur',
    ].join(';');

    const lines = unifiedLedger.map((r) =>
      [
        r.date,
        r.kind === 'expense' ? 'Dépense' : r.kind === 'income' ? 'Recette diverse' : 'Vente POS',
        `"${r.category}"`,
        `"${r.label.replace(/"/g, '""')}"`,
        PAYMENT_METHOD_LABELS[r.paymentMethod],
        `"${r.reference}"`,
        r.kind === 'expense' ? 0 : r.amountXof,
        r.kind === 'expense' ? r.amountXof : 0,
        `"${r.actorName}"`,
      ].join(';')
    );

    const blob = new Blob([[header, ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `digisolia-comptabilite-${tenant.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openNewEntry = (type: AccountingEntryType) => {
    setForm({
      entryType: type,
      category: type === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0],
      label: '',
      amountXof: 5000,
      paymentMethod: 'cash',
      reference: '',
      entryDate: new Date().toISOString().slice(0, 10),
    });
    setShowModal(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            Comptabilité simplifiée
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Journal des recettes, dépenses d’exploitation et trésorerie nette par canal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportAccountingCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exporter CSV
          </button>
          <button
            type="button"
            disabled={isSuspended}
            onClick={() => openNewEntry('income')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Recette diverse
          </button>
          <button
            type="button"
            disabled={isSuspended}
            onClick={() => openNewEntry('expense')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouvelle dépense
          </button>
        </div>
      </div>

      {/* Period segmented filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'today', label: 'Aujourd’hui' },
              { id: '7days', label: '7 jours' },
              { id: 'month', label: 'Ce mois' },
              { id: 'all', label: 'Tout l’historique' },
            ] as Array<{ id: PeriodFilter; label: string }>
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                period === p.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-500 tabular-nums">
          {filteredSales.length} vente(s) POS · {filteredEntries.length} écriture(s) manuelle(s)
        </div>
      </div>

      {/* 4 Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Entrées & Recettes</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatXof(metrics.totalInflows)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Ventes {formatXof(metrics.salesRevenue)} · Divers {formatXof(metrics.otherIncome)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Dépenses & Charges</span>
            <ArrowDownRight className="w-4 h-4 text-rose-700" />
          </div>
          <div className="mt-2 text-2xl font-display font-bold text-rose-700 tabular-nums">
            {formatXof(metrics.totalExpenses)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {filteredEntries.filter((e) => e.entryType === 'expense').length} décaissement(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Marge brute sur ventes</span>
            <Calculator className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-2 text-2xl font-display font-bold text-teal-700 tabular-nums">
            {formatXof(metrics.grossMargin)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Coût d’achat estimé : {formatXof(metrics.estimatedCogs)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Résultat net / Trésorerie</span>
            <Wallet className="w-4 h-4 text-slate-700" />
          </div>
          <div
            className={`mt-2 text-2xl font-display font-bold tabular-nums ${
              metrics.netResult >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {metrics.netResult >= 0 ? '+' : ''}
            {formatXof(metrics.netResult)}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            {metrics.netResult >= 0 ? 'Solde excédentaire' : 'Solde déficitaire'}
          </div>
        </div>
      </div>

      {/* Trésorerie par canal + Charges par catégorie */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Soldes de trésorerie par canal (Caisse & Mobile Money)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Canal</th>
                  <th className="py-2.5 px-4 font-medium text-right">Entrées</th>
                  <th className="py-2.5 px-4 font-medium text-right">Sorties</th>
                  <th className="py-2.5 px-4 font-medium text-right">Solde net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => {
                  const row = metrics.channelFlows[method];
                  return (
                    <tr key={method} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900 text-xs">
                        {PAYMENT_METHOD_LABELS[method]}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-emerald-700 tabular-nums">
                        +{formatXof(row.inflows)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-rose-700 tabular-nums">
                        -{formatXof(row.outflows)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums ${
                          row.net >= 0 ? 'text-slate-900' : 'text-rose-700'
                        }`}
                      >
                        {formatXof(row.net)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Répartition des dépenses par poste
          </h2>
          {metrics.expenseBreakdown.length > 0 ? (
            <div className="space-y-3">
              {metrics.expenseBreakdown.map((item) => {
                const pct =
                  metrics.totalExpenses > 0
                    ? Math.round((item.amount / metrics.totalExpenses) * 100)
                    : 0;
                return (
                  <div key={item.category} className="space-y-1">
                    <div className="flex justify-between gap-2 text-xs">
                      <span className="text-slate-700 font-medium truncate">
                        {item.category}
                      </span>
                      <span className="font-mono text-slate-900 tabular-nums shrink-0">
                        {formatXof(item.amount)} · {pct}%
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-slate-900"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              Aucune charge enregistrée sur cette période.
            </div>
          )}
        </div>
      </div>

      {/* Grand livre chronologique */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Journal comptable ({unifiedLedger.length})
            </h2>
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'Tout' },
                  { id: 'expense', label: 'Dépenses' },
                  { id: 'income', label: 'Recettes diverses' },
                  { id: 'sales', label: 'Ventes POS' },
                ] as Array<{ id: LedgerFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLedgerFilter(f.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                    ledgerFilter === f.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {ledgerFilter === 'all' && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={includePosInLedger}
                onChange={(e) => setIncludePosInLedger(e.target.checked)}
                className="w-3.5 h-3.5 accent-teal-700"
              />
              <span>Inclure les ventes POS automatiques</span>
            </label>
          )}
        </div>

        {/* Mobile ledger */}
        <div className="sm:hidden divide-y divide-slate-200">
          {unifiedLedger.map((row) => (
            <div key={`${row.kind}-${row.id}`} className="p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{row.label}</div>
                  <div className="text-xs text-slate-500">
                    {row.date} · {row.category} · {PAYMENT_METHOD_LABELS[row.paymentMethod]}
                  </div>
                </div>
                <span
                  className={`font-mono text-xs font-bold shrink-0 tabular-nums ${
                    row.kind === 'expense' ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {row.kind === 'expense' ? '-' : '+'}
                  {formatXof(row.amountXof)}
                </span>
              </div>
              {row.manualEntry && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isSuspended}
                    onClick={async () => {
                      try {
                        await removeAccountingEntry(tenant.tenantId, user, role, row.manualEntry!);
                        onNotice('Écriture comptable supprimée.');
                      } catch (err) {
                        onNotice(
                          err instanceof Error
                            ? err.message
                            : 'Impossible de supprimer cette écriture.'
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs text-rose-700 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Supprimer
                  </button>
                </div>
              )}
            </div>
          ))}
          {unifiedLedger.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-500">
              Aucune écriture comptable sur cette période.
            </div>
          )}
        </div>

        {/* Desktop ledger table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Catégorie</th>
                <th className="py-3 px-4 font-medium">Libellé & Référence</th>
                <th className="py-3 px-4 font-medium">Canal</th>
                <th className="py-3 px-4 font-medium text-right">Montant</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {unifiedLedger.map((row) => (
                <tr key={`${row.kind}-${row.id}`} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {row.date}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700">{row.category}</td>
                  <td className="py-3 px-4 text-xs">
                    <div className="font-medium text-slate-900">{row.label}</div>
                    {row.reference && (
                      <div className="font-mono text-[11px] text-slate-500">{row.reference}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {PAYMENT_METHOD_LABELS[row.paymentMethod]}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums ${
                      row.kind === 'expense' ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {row.kind === 'expense' ? '-' : '+'}
                    {formatXof(row.amountXof)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {row.manualEntry ? (
                      <button
                        type="button"
                        disabled={isSuspended}
                        onClick={async () => {
                          try {
                            await removeAccountingEntry(tenant.tenantId, user, role, row.manualEntry!);
                            onNotice('Écriture comptable supprimée.');
                          } catch (err) {
                            onNotice(
                              err instanceof Error
                                ? err.message
                                : 'Impossible de supprimer cette écriture.'
                            );
                          }
                        }}
                        className="text-rose-700 hover:text-rose-900 cursor-pointer"
                        title="Supprimer cette écriture"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Auto POS</span>
                    )}
                  </td>
                </tr>
              ))}
              {unifiedLedger.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    Aucune écriture comptable sur cette période.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal nouvelle écriture */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {form.entryType === 'expense'
                  ? 'Enregistrer une dépense / charge'
                  : 'Enregistrer une recette diverse'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!form.label.trim() || form.amountXof <= 0) return;
                setBusy(true);
                try {
                  await createAccountingEntry(tenant.tenantId, user, role, form);
                  onNotice(
                    `${form.entryType === 'expense' ? 'Dépense' : 'Recette'} de ${formatXof(
                      form.amountXof
                    )} enregistrée en comptabilité.`
                  );
                  setShowModal(false);
                } catch (err) {
                  onNotice(
                    err instanceof Error
                      ? err.message
                      : 'Erreur lors de l’enregistrement de l’écriture comptable.'
                  );
                } finally {
                  setBusy(false);
                }
              }}
              className="mt-4 space-y-3"
            >
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      entryType: 'expense',
                      category: EXPENSE_CATEGORIES[0],
                    })
                  }
                  className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    form.entryType === 'expense'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Dépense (-)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      entryType: 'income',
                      category: INCOME_CATEGORIES[0],
                    })
                  }
                  className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    form.entryType === 'income'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Recette (+)
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Catégorie comptable
                </label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {(form.entryType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map(
                    (c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Libellé / Objet
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  placeholder="Ex: Facture SONABEL boutique Ouaga"
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Montant (FCFA)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.amountXof}
                    onChange={(e) => setForm({ ...form, amountXof: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={form.entryDate}
                    onChange={(e) => setForm({ ...form, entryDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Canal de paiement
                  </label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) =>
                      setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    N° Pièce / Réf.
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="Optionnel"
                    value={form.reference}
                    onChange={(e) => setForm({ ...form, reference: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Enregistrement...' : 'Valider l’écriture'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

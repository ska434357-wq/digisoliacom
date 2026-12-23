import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calculator,
  PackageCheck,
  Receipt,
  ShoppingCart,
  Store,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  AccountingEntry,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  Product,
  Register,
  Sale,
  Tenant,
  formatXof,
} from '../types/digisolia';

type AccountingPeriod = 'today' | '7days' | 'month';

export interface DashboardPermissions {
  pos: boolean;
  stock: boolean;
  sales: boolean;
  accounting: boolean;
}

interface DashboardViewProps {
  tenant: Tenant;
  perms: DashboardPermissions;
  isTenantSuspended: boolean;
  products: Product[];
  lowStockProducts: Product[];
  registers: Register[];
  allCombinedSales: Sale[];
  accountingEntries: AccountingEntry[];
  offlinePendingCount: number;
  dashboardStats: {
    totalRevenue: number;
    todayRevenue: number;
    todayCount: number;
    avgBasket: number;
    byMethod: Record<PaymentMethod, number>;
  };
  last7DaysSales: Array<{ key: string; label: string; totalXof: number; count: number }>;
  onOpenTab: (tab: 'pos' | 'stock' | 'sales' | 'accounting') => void;
  onQuickRestock: (product: Product) => void;
}

function isIsoInPeriod(isoDate: string, period: AccountingPeriod): boolean {
  const dateKey = (isoDate || '').slice(0, 10);
  if (!dateKey) return false;
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  if (period === 'today') return dateKey === todayKey;
  if (period === 'month') return dateKey.slice(0, 7) === todayKey.slice(0, 7);
  const cutoff = new Date(now);
  cutoff.setDate(now.getDate() - 6);
  return dateKey >= cutoff.toISOString().slice(0, 10);
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  tenant,
  perms,
  isTenantSuspended,
  products,
  lowStockProducts,
  registers,
  allCombinedSales,
  accountingEntries,
  offlinePendingCount,
  dashboardStats,
  last7DaysSales,
  onOpenTab,
  onQuickRestock,
}) => {
  const [accPeriod, setAccPeriod] = useState<AccountingPeriod>('month');
  const [activeDayKey, setActiveDayKey] = useState<string | null>(null);

  const activeProductsCount = useMemo(
    () => products.filter((p) => p.active).length,
    [products]
  );

  const costByProductId = useMemo(
    () => new Map(products.map((p) => [p.productId, p.purchasePriceXof])),
    [products]
  );

  const computeAccountingSnapshot = (period: AccountingPeriod) => {
    const periodSales = allCombinedSales.filter((s) => isIsoInPeriod(s.localCreatedAt, period));
    const periodEntries = accountingEntries.filter((e) => isIsoInPeriod(e.entryDate, period));

    let salesRevenue = 0;
    let estimatedCogs = 0;
    let cashNet = 0;
    let mobileNet = 0;

    for (const s of periodSales) {
      salesRevenue += s.totalXof;
      if (s.paymentMethod === 'cash') cashNet += s.totalXof;
      else if (s.paymentMethod !== 'card') mobileNet += s.totalXof;

      for (const item of s.items || []) {
        const baseQty =
          item.baseQuantityDeducted ?? item.quantity * (item.conversionFactor || 1);
        estimatedCogs += (costByProductId.get(item.productId) || 0) * baseQty;
      }
    }

    let otherIncome = 0;
    let totalExpenses = 0;
    let expenseCount = 0;
    const byExpenseCategory = new Map<string, number>();

    for (const e of periodEntries) {
      if (e.entryType === 'income') {
        otherIncome += e.amountXof;
        if (e.paymentMethod === 'cash') cashNet += e.amountXof;
        else if (e.paymentMethod !== 'card') mobileNet += e.amountXof;
      } else {
        totalExpenses += e.amountXof;
        expenseCount += 1;
        if (e.paymentMethod === 'cash') cashNet -= e.amountXof;
        else if (e.paymentMethod !== 'card') mobileNet -= e.amountXof;

        byExpenseCategory.set(
          e.category,
          (byExpenseCategory.get(e.category) || 0) + e.amountXof
        );
      }
    }

    const totalInflows = salesRevenue + otherIncome;
    const grossMargin = salesRevenue - estimatedCogs;
    const marginPct = salesRevenue > 0 ? Math.round((grossMargin / salesRevenue) * 100) : 0;
    const netResult = totalInflows - totalExpenses;

    const topExpenses = Array.from(byExpenseCategory.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3);

    return {
      salesRevenue,
      otherIncome,
      totalInflows,
      totalExpenses,
      expenseCount,
      grossMargin,
      marginPct,
      netResult,
      topExpenses,
      cashNet,
      mobileNet,
    };
  };

  const monthAccounting = useMemo(
    () => computeAccountingSnapshot('month'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allCombinedSales, accountingEntries, costByProductId]
  );

  const accMetrics = useMemo(
    () => (accPeriod === 'month' ? monthAccounting : computeAccountingSnapshot(accPeriod)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accPeriod, monthAccounting, allCombinedSales, accountingEntries, costByProductId]
  );

  // 7-day cashflow (inflows vs outflows)
  const cashflow7Days = useMemo(() => {
    const days: Array<{
      key: string;
      label: string;
      inflows: number;
      outflows: number;
    }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      days.push({
        key: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit' }),
        inflows: 0,
        outflows: 0,
      });
    }
    const dayMap = new Map(days.map((d) => [d.key, d]));

    for (const s of allCombinedSales) {
      const key = (s.localCreatedAt || '').slice(0, 10);
      const bucket = dayMap.get(key);
      if (bucket) bucket.inflows += s.totalXof;
    }

    for (const e of accountingEntries) {
      const key = (e.entryDate || '').slice(0, 10);
      const bucket = dayMap.get(key);
      if (!bucket) continue;
      if (e.entryType === 'income') bucket.inflows += e.amountXof;
      else bucket.outflows += e.amountXof;
    }

    return days;
  }, [allCombinedSales, accountingEntries]);

  const maxCashflowDay = useMemo(
    () =>
      Math.max(
        ...cashflow7Days.map((d) => Math.max(d.inflows, d.outflows)),
        1
      ),
    [cashflow7Days]
  );

  const inspectedDay = useMemo(
    () =>
      cashflow7Days.find((d) => d.key === activeDayKey) ||
      cashflow7Days[cashflow7Days.length - 1],
    [cashflow7Days, activeDayKey]
  );

  const flowVolume = accMetrics.totalInflows + accMetrics.totalExpenses;
  const inflowSharePct =
    flowVolume > 0 ? Math.round((accMetrics.totalInflows / flowVolume) * 100) : 0;
  const outflowSharePct = flowVolume > 0 ? 100 - inflowSharePct : 0;

  const periodLabel =
    accPeriod === 'today' ? "aujourd'hui" : accPeriod === '7days' ? '7 derniers jours' : 'ce mois';

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-display font-bold tracking-tight text-slate-900">
            Tableau de bord
          </h1>
          <p className="mt-1 text-sm text-slate-600 truncate">
            {tenant.name} · {tenant.city} · Échéance {tenant.subscriptionEndAt}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {perms.accounting && (
            <button
              type="button"
              onClick={() => onOpenTab('accounting')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <Calculator className="w-3.5 h-3.5 text-teal-700" />
              <span>Comptabilité</span>
            </button>
          )}
          {perms.pos && (
            <button
              type="button"
              onClick={() => onOpenTab('pos')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Ouvrir la caisse</span>
            </button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Ventes du jour */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Ventes du jour</span>
            <Receipt className="w-4 h-4 text-teal-700 shrink-0" />
          </div>
          <div className="mt-3 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatXof(dashboardStats.todayRevenue)}
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {dashboardStats.todayCount} ticket(s) · Moy. {formatXof(dashboardStats.avgBasket)}
          </div>
        </div>

        {/* KPI 2: Chiffre d'affaires total */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Chiffre d’affaires total</span>
            <BarChart3 className="w-4 h-4 text-slate-600 shrink-0" />
          </div>
          <div className="mt-3 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatXof(dashboardStats.totalRevenue)}
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {allCombinedSales.length} vente(s)
            {offlinePendingCount > 0 ? (
              <span className="text-amber-700 font-medium">
                {' '}
                · {offlinePendingCount} en attente
              </span>
            ) : (
              ' · Synchronisé'
            )}
          </div>
        </div>

        {/* KPI 3: Trésorerie nette (Mois) or Panier moyen */}
        {perms.accounting ? (
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Trésorerie nette (Mois)</span>
              {monthAccounting.netResult >= 0 ? (
                <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <TrendingDown className="w-4 h-4 text-rose-700 shrink-0" />
              )}
            </div>
            <div
              className={`mt-3 text-2xl font-display font-bold tabular-nums ${
                monthAccounting.netResult >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatXof(monthAccounting.netResult)}
            </div>
            <div className="mt-2 text-xs text-slate-500 tabular-nums truncate">
              <span
                className={
                  monthAccounting.netResult >= 0
                    ? 'font-medium text-emerald-700'
                    : 'font-medium text-rose-700'
                }
              >
                {monthAccounting.netResult >= 0 ? 'Excédent' : 'Déficit'}
              </span>{' '}
              · Entrées {formatXof(monthAccounting.totalInflows)}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Panier moyen</span>
              <Wallet className="w-4 h-4 text-slate-600 shrink-0" />
            </div>
            <div className="mt-3 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {formatXof(dashboardStats.avgBasket)}
            </div>
            <div className="mt-2 text-xs text-slate-500 tabular-nums">
              Sur {allCombinedSales.length} vente(s)
            </div>
          </div>
        )}

        {/* KPI 4: Alertes stock */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Alertes stock</span>
            {lowStockProducts.length > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : (
              <PackageCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            )}
          </div>
          <div className="mt-3 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {lowStockProducts.length}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
            <span>Sur {activeProductsCount} article(s) actif(s)</span>
            {perms.stock && lowStockProducts.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenTab('stock')}
                className="font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Voir stocks
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Simplified Accounting Visual Section */}
      {perms.accounting && (
        <section
          aria-label="Comptabilité simplifiée"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-bold text-slate-900">
                Comptabilité simplifiée
              </h2>
              <p className="text-xs text-slate-500">
                Essentiel entrées, dépenses, marge brute et trésorerie ({periodLabel})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'today', label: "Aujourd'hui" },
                    { id: '7days', label: '7 jours' },
                    { id: 'month', label: 'Ce mois' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAccPeriod(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      accPeriod === item.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => onOpenTab('accounting')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Gérer le journal</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 4 Essential Accounting Figures */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/50">
            <div className="p-4 sm:px-5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>Entrées (Encaissements)</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              </div>
              <div className="mt-1.5 text-lg sm:text-xl font-mono font-bold text-slate-900 tabular-nums">
                {formatXof(accMetrics.totalInflows)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Ventes {formatXof(accMetrics.salesRevenue)}
                {accMetrics.otherIncome > 0 && ` · Autres ${formatXof(accMetrics.otherIncome)}`}
              </div>
            </div>

            <div className="p-4 sm:px-5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>Sorties (Dépenses)</span>
                <ArrowDownRight className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              </div>
              <div className="mt-1.5 text-lg sm:text-xl font-mono font-bold text-rose-700 tabular-nums">
                {formatXof(accMetrics.totalExpenses)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {accMetrics.expenseCount} dépense(s) enregistrée(s)
              </div>
            </div>

            <div className="p-4 sm:px-5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>Marge brute sur ventes</span>
                <BarChart3 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              </div>
              <div className="mt-1.5 text-lg sm:text-xl font-mono font-bold text-slate-900 tabular-nums">
                {formatXof(accMetrics.grossMargin)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Taux de marge {accMetrics.marginPct}%
              </div>
            </div>

            <div className="p-4 sm:px-5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>Résultat net</span>
                {accMetrics.netResult >= 0 ? (
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                )}
              </div>
              <div
                className={`mt-1.5 text-lg sm:text-xl font-mono font-bold tabular-nums ${
                  accMetrics.netResult >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatXof(accMetrics.netResult)}
              </div>
              <div className="mt-1 text-[11px] font-medium tabular-nums">
                {accMetrics.netResult > 0 ? (
                  <span className="text-emerald-700">Solde positif · Excédent</span>
                ) : accMetrics.netResult < 0 ? (
                  <span className="text-rose-700">Solde négatif · Déficit</span>
                ) : (
                  <span className="text-slate-500">Équilibre</span>
                )}
              </div>
            </div>
          </div>

          {/* Visual Cashflow Chart + Balance & Top Expense Categories */}
          <div className="grid lg:grid-cols-12">
            {/* Left: 7-Day Visual Entrées vs Sorties SVG Chart */}
            <div className="lg:col-span-7 p-5 flex flex-col justify-between gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Flux des 7 derniers jours (Entrées vs Sorties)
                  </h3>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {inspectedDay && (
                      <>
                        <span className="capitalize font-medium text-slate-700">
                          {inspectedDay.label}
                        </span>
                        {' · '}
                        <span className="text-teal-700 font-mono">
                          +{formatXof(inspectedDay.inflows)}
                        </span>
                        {' · '}
                        <span className="text-rose-700 font-mono">
                          -{formatXof(inspectedDay.outflows)}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-teal-700 inline-block" />
                    Entrées
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                    Sorties
                  </span>
                </div>
              </div>

              <div className="pt-2">
                <svg
                  viewBox="0 0 560 150"
                  className="w-full h-40 overflow-visible"
                  role="img"
                  aria-label="Graphique des entrées et sorties sur 7 jours"
                >
                  {/* Reference horizontal lines */}
                  <line x1="0" y1="14" x2="560" y2="14" stroke="#f1f5f9" strokeWidth="1" />
                  <line
                    x1="0"
                    y1="78"
                    x2="560"
                    y2="78"
                    stroke="#f1f5f9"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                  <line x1="0" y1="142" x2="560" y2="142" stroke="#e2e8f0" strokeWidth="1" />

                  {cashflow7Days.map((day, idx) => {
                    const slotWidth = 560 / 7;
                    const baseX = idx * slotWidth;
                    const barWidth = 18;
                    const maxBarHeight = 124;

                    const inH =
                      day.inflows > 0
                        ? Math.max(8, Math.round((day.inflows / maxCashflowDay) * maxBarHeight))
                        : 3;
                    const outH =
                      day.outflows > 0
                        ? Math.max(8, Math.round((day.outflows / maxCashflowDay) * maxBarHeight))
                        : 3;

                    const centerX = baseX + slotWidth / 2;
                    const isSelected = inspectedDay?.key === day.key;

                    return (
                      <g
                        key={day.key}
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveDayKey(day.key)}
                        onClick={() => setActiveDayKey(day.key)}
                      >
                        <rect
                          x={baseX + 4}
                          y={8}
                          width={slotWidth - 8}
                          height={136}
                          rx={6}
                          fill={isSelected ? '#f8fafc' : 'transparent'}
                        />
                        <rect
                          x={centerX - barWidth - 2}
                          y={142 - inH}
                          width={barWidth}
                          height={inH}
                          rx={3}
                          fill={day.inflows > 0 ? '#0f766e' : '#e2e8f0'}
                        />
                        <rect
                          x={centerX + 2}
                          y={142 - outH}
                          width={barWidth}
                          height={outH}
                          rx={3}
                          fill={day.outflows > 0 ? '#f43f5e' : '#e2e8f0'}
                        />
                      </g>
                    );
                  })}
                </svg>

                <div className="grid grid-cols-7 gap-1 pt-1.5">
                  {cashflow7Days.map((day) => (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => setActiveDayKey(day.key)}
                      className={`text-[11px] capitalize truncate text-center cursor-pointer ${
                        inspectedDay?.key === day.key
                          ? 'font-semibold text-slate-900'
                          : 'font-medium text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {day.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Balance Visual + Top Expense Categories + Channels */}
            <div className="lg:col-span-5 p-5 border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col justify-between gap-5">
              {/* Visual Ratio Bar */}
              <div>
                <div className="flex items-center justify-between text-xs mb-2 gap-2">
                  <span className="font-semibold text-slate-900">Équilibre des flux</span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {inflowSharePct}% entrées · {outflowSharePct}% sorties
                  </span>
                </div>
                <svg
                  viewBox="0 0 100 6"
                  preserveAspectRatio="none"
                  className="w-full h-2.5 rounded-md bg-slate-100 overflow-hidden"
                  aria-hidden="true"
                >
                  {flowVolume > 0 && (
                    <>
                      <rect x="0" y="0" width={inflowSharePct} height="6" fill="#0f766e" />
                      <rect
                        x={inflowSharePct}
                        y="0"
                        width={outflowSharePct}
                        height="6"
                        fill="#f43f5e"
                      />
                    </>
                  )}
                </svg>
              </div>

              {/* Top 3 Expense Categories */}
              <div>
                <div className="flex items-center justify-between mb-2.5 gap-2">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Principaux postes de dépenses
                  </h3>
                  <button
                    type="button"
                    onClick={() => onOpenTab('accounting')}
                    className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    + Saisir dépense
                  </button>
                </div>

                {accMetrics.topExpenses.length > 0 ? (
                  <div className="space-y-2.5">
                    {accMetrics.topExpenses.map((item) => {
                      const pct =
                        accMetrics.totalExpenses > 0
                          ? Math.round((item.amount / accMetrics.totalExpenses) * 100)
                          : 0;
                      return (
                        <div key={item.category} className="space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="text-slate-700 truncate">{item.category}</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                              {formatXof(item.amount)} · {pct}%
                            </span>
                          </div>
                          <svg
                            viewBox="0 0 100 4"
                            preserveAspectRatio="none"
                            className="w-full h-1.5 rounded-sm bg-slate-100 overflow-hidden"
                            aria-hidden="true"
                          >
                            <rect x="0" y="0" width={pct} height="4" fill="#f43f5e" />
                          </svg>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-3 text-xs text-slate-500">
                    Aucune dépense enregistrée sur cette période.
                  </div>
                )}
              </div>

              {/* Net Cash vs Mobile Money */}
              <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Solde Espèces</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {formatXof(accMetrics.cashNet)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Solde Mobile Money</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {formatXof(accMetrics.mobileNet)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 7-Day Sales Chart for roles without Accounting module */}
      {!perms.accounting && perms.sales && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Activité des 7 derniers jours
              </h2>
              <p className="text-xs text-slate-500">
                Chiffre d’affaires quotidien consolidé (Cloud + file locale)
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-teal-700 tabular-nums">
              {formatXof(last7DaysSales.reduce((acc, d) => acc + d.totalXof, 0))}
            </span>
          </div>

          {(() => {
            const maxVal = Math.max(...last7DaysSales.map((d) => d.totalXof), 1);
            return (
              <div>
                <svg
                  viewBox="0 0 560 136"
                  className="w-full h-36 overflow-visible"
                  role="img"
                  aria-label="Ventes des 7 derniers jours"
                >
                  <line x1="0" y1="130" x2="560" y2="130" stroke="#e2e8f0" strokeWidth="1" />
                  {last7DaysSales.map((d, idx) => {
                    const slotWidth = 560 / 7;
                    const barWidth = 34;
                    const h =
                      d.totalXof > 0 ? Math.max(8, Math.round((d.totalXof / maxVal) * 116)) : 4;
                    const x = idx * slotWidth + (slotWidth - barWidth) / 2;
                    return (
                      <g key={d.key}>
                        <title>{`${d.label} : ${formatXof(d.totalXof)} (${d.count} vente(s))`}</title>
                        <rect
                          x={x}
                          y={130 - h}
                          width={barWidth}
                          height={h}
                          rx={4}
                          fill={d.totalXof > 0 ? '#0f766e' : '#f1f5f9'}
                        />
                      </g>
                    );
                  })}
                </svg>
                <div className="grid grid-cols-7 gap-1 pt-1.5">
                  {last7DaysSales.map((d) => (
                    <span
                      key={d.key}
                      className="text-[11px] text-slate-600 font-medium capitalize truncate text-center"
                    >
                      {d.label}
                    </span>
                  ))}
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* Bottom Operational Split: Recent Sales + Stock Alerts & Payment Channels */}
      <div className="grid lg:grid-cols-12 gap-6">
        {perms.sales && (
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Dernières ventes</h2>
              <button
                type="button"
                onClick={() => onOpenTab('sales')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Tout consulter
              </button>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Ticket</th>
                    <th className="py-2.5 px-4 font-medium">Moyen</th>
                    <th className="py-2.5 px-4 font-medium">Statut</th>
                    <th className="py-2.5 px-4 font-medium text-right">Montant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {allCombinedSales.slice(0, 6).map((s) => (
                    <tr key={s.clientTxId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {s.clientTxId.slice(0, 14)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {PAYMENT_METHOD_LABELS[s.paymentMethod]}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            s.syncOrigin === 'offline_queue'
                              ? 'text-amber-700 font-medium'
                              : 'text-emerald-700 font-medium'
                          }
                        >
                          {s.syncOrigin === 'offline_queue' ? 'Hors-ligne' : 'Cloud'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatXof(s.totalXof)}
                      </td>
                    </tr>
                  ))}
                  {allCombinedSales.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-sm text-slate-500">
                        Aucune vente enregistrée. Ouvrez la caisse pour encaisser votre premier
                        ticket.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div
          className={`${
            perms.sales ? 'lg:col-span-5' : 'lg:col-span-12'
          } bg-white border border-slate-200 rounded-xl p-5 space-y-5`}
        >
          {perms.stock && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Alertes stock critique
                </h2>
                <button
                  type="button"
                  onClick={() => onOpenTab('stock')}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Gérer les stocks
                </button>
              </div>

              {lowStockProducts.length > 0 ? (
                <div className="divide-y divide-slate-100">
                  {lowStockProducts.slice(0, 4).map((p) => (
                    <div
                      key={p.productId}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {p.name}
                        </div>
                        <div className="text-[11px] font-mono text-amber-700 tabular-nums">
                          Stock {p.stockQuantity} · Seuil {p.minStockAlert}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isTenantSuspended}
                        onClick={() => onQuickRestock(p)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-teal-700 border border-teal-200 bg-teal-50/50 rounded-md hover:bg-teal-100 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        + Réappro
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-3 text-xs text-slate-500">
                  Tous les produits actifs sont au-dessus de leur seuil d’alerte.
                </div>
              )}
            </div>
          )}

          <div className={perms.stock ? 'pt-4 border-t border-slate-200 space-y-4' : 'space-y-4'}>
            {perms.sales && (
              <div>
                <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
                  Répartition des encaissements
                </h3>
                <div className="space-y-2">
                  {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => {
                    const val = dashboardStats.byMethod[method] || 0;
                    const pct =
                      dashboardStats.totalRevenue > 0
                        ? Math.round((val / dashboardStats.totalRevenue) * 100)
                        : 0;
                    return (
                      <div key={method} className="space-y-1">
                        <div className="flex justify-between text-xs gap-2">
                          <span className="text-slate-600">{PAYMENT_METHOD_LABELS[method]}</span>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatXof(val)} · {pct}%
                          </span>
                        </div>
                        <svg
                          viewBox="0 0 100 4"
                          preserveAspectRatio="none"
                          className="w-full h-1.5 rounded-sm bg-slate-100 overflow-hidden"
                          aria-hidden="true"
                        >
                          <rect x="0" y="0" width={pct} height="4" fill="#0f766e" />
                        </svg>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className={perms.sales ? 'pt-3 border-t border-slate-100' : ''}>
              <h3 className="text-xs font-semibold text-slate-700 mb-2">
                Caisses actives ({registers.length})
              </h3>
              <div className="divide-y divide-slate-100">
                {registers.map((r) => (
                  <div
                    key={r.registerId}
                    className="flex items-center justify-between text-xs py-2 gap-2"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 truncate">
                      <Store className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">
                        {r.name} ({r.code})
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap shrink-0">
                      {formatXof(r.currentBalanceXof)} ·{' '}
                      <span className={r.status === 'open' ? 'text-emerald-700' : 'text-slate-500'}>
                        {r.status === 'open' ? 'Ouverte' : 'Fermée'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

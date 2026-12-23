import React, { useMemo, useState } from 'react';
import { Download, PackageX, TrendingUp } from 'lucide-react';
import {
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  Product,
  Sale,
  formatXof,
} from '../types/digisolia';
import { formatQty } from '../lib/quincaillerieEngine';

interface ReportsProViewProps {
  products: Product[];
  allCombinedSales: Sale[];
  dashboardStats: {
    totalRevenue: number;
    byMethod: Record<PaymentMethod, number>;
  };
  onExportSalesCsv: () => void;
}

export const ReportsProView: React.FC<ReportsProViewProps> = ({
  products,
  allCombinedSales,
  dashboardStats,
  onExportSalesCsv,
}) => {
  const [dormantWindowDays, setDormantWindowDays] = useState<30 | 60>(30);

  const analytics = useMemo(() => {
    const costByProductId = new Map(products.map((p) => [p.productId, p.purchasePriceXof]));
    const productStats = new Map<
      string,
      {
        productId: string;
        name: string;
        sku: string;
        baseUnit: string;
        qtySoldBase: number;
        revenueXof: number;
        lastSoldAt: string;
      }
    >();

    let totalEstimatedCost = 0;

    for (const sale of allCombinedSales) {
      const saleDate = sale.localCreatedAt || '';
      for (const item of sale.items || []) {
        const baseQty =
          item.baseQuantityDeducted ?? item.quantity * (item.conversionFactor || 1);
        const unitCost = costByProductId.get(item.productId) || 0;
        totalEstimatedCost += unitCost * baseQty;

        const existing = productStats.get(item.productId) || {
          productId: item.productId,
          name: item.name,
          sku: item.sku,
          baseUnit: item.baseUnitName || 'u.',
          qtySoldBase: 0,
          revenueXof: 0,
          lastSoldAt: saleDate,
        };
        existing.qtySoldBase += baseQty;
        existing.revenueXof += item.lineTotalXof;
        if (saleDate > existing.lastSoldAt) existing.lastSoldAt = saleDate;
        productStats.set(item.productId, existing);
      }
    }

    const estimatedMarginXof = Math.max(0, dashboardStats.totalRevenue - totalEstimatedCost);
    const marginRatePct =
      dashboardStats.totalRevenue > 0
        ? Math.round((estimatedMarginXof / dashboardStats.totalRevenue) * 100)
        : 0;

    const topProducts = Array.from(productStats.values())
      .sort((a, b) => b.revenueXof - a.revenueXof)
      .slice(0, 10);

    // Stock valuation & Category breakdown
    let stockPurchaseValueXof = 0;
    let stockRetailValueXof = 0;
    const byCategory = new Map<
      string,
      { category: string; skuCount: number; purchaseVal: number; retailVal: number }
    >();

    const cutoffMs = Date.now() - dormantWindowDays * 24 * 60 * 60 * 1000;
    const dormantProducts: Array<{
      product: Product;
      immobilizedXof: number;
      lastSoldAt: string | null;
    }> = [];

    for (const p of products) {
      const pVal = Math.round(p.purchasePriceXof * p.stockQuantity);
      const rVal = Math.round(p.sellingPriceXof * p.stockQuantity);
      stockPurchaseValueXof += pVal;
      stockRetailValueXof += rVal;

      const catEntry = byCategory.get(p.category) || {
        category: p.category,
        skuCount: 0,
        purchaseVal: 0,
        retailVal: 0,
      };
      catEntry.skuCount += 1;
      catEntry.purchaseVal += pVal;
      catEntry.retailVal += rVal;
      byCategory.set(p.category, catEntry);

      if (p.stockQuantity > 0) {
        const stat = productStats.get(p.productId);
        const lastSoldMs = stat?.lastSoldAt ? Date.parse(stat.lastSoldAt) : 0;
        if (!lastSoldMs || lastSoldMs < cutoffMs) {
          dormantProducts.push({
            product: p,
            immobilizedXof: pVal,
            lastSoldAt: stat?.lastSoldAt || null,
          });
        }
      }
    }

    dormantProducts.sort((a, b) => b.immobilizedXof - a.immobilizedXof);
    const categoryBreakdown = Array.from(byCategory.values()).sort(
      (a, b) => b.purchaseVal - a.purchaseVal
    );

    return {
      estimatedMarginXof,
      marginRatePct,
      topProducts,
      stockPurchaseValueXof,
      stockRetailValueXof,
      potentialStockMarginXof: Math.max(0, stockRetailValueXof - stockPurchaseValueXof),
      categoryBreakdown,
      dormantProducts,
      dormantCapitalXof: dormantProducts.reduce((acc, d) => acc + d.immobilizedXof, 0),
    };
  }, [products, allCombinedSales, dashboardStats.totalRevenue, dormantWindowDays]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            Rapports, Valorisation & Dormants
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Marges commerciales, valeur financière du stock au CMP et détection des articles à faible rotation.
          </p>
        </div>
        <button
          type="button"
          onClick={onExportSalesCsv}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Exporter les ventes (CSV)
        </button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Volume brut encaissé</div>
          <div className="mt-2 text-2xl font-display font-bold tabular-nums">
            {formatXof(dashboardStats.totalRevenue)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Marge brute : {formatXof(analytics.estimatedMarginXof)} ({analytics.marginRatePct}%)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Valorisation stock (coût CMP)</div>
          <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {formatXof(analytics.stockPurchaseValueXof)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Sur {products.length} référence(s)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Valorisation stock (prix vente)</div>
          <div className="mt-2 text-2xl font-display font-bold text-teal-700 tabular-nums">
            {formatXof(analytics.stockRetailValueXof)}
          </div>
          <div className="mt-1 text-xs text-emerald-700 tabular-nums">
            Marge latente : +{formatXof(analytics.potentialStockMarginXof)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Capital dormant ({dormantWindowDays} j)</div>
          <div className="mt-2 text-2xl font-display font-bold text-amber-700 tabular-nums">
            {formatXof(analytics.dormantCapitalXof)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {analytics.dormantProducts.length} article(s) sans vente
          </div>
        </div>
      </div>

      {/* Category valuation + Payment breakdown */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Valorisation du stock par rayon / catégorie
              </h2>
            </div>
            <span className="text-xs text-slate-500">{analytics.categoryBreakdown.length} rayons</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Rayon</th>
                  <th className="py-2.5 px-4 font-medium text-right">Réf.</th>
                  <th className="py-2.5 px-4 font-medium text-right">Valeur achat CMP</th>
                  <th className="py-2.5 px-4 font-medium text-right">Valeur vente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {analytics.categoryBreakdown.map((cat) => (
                  <tr key={cat.category} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{cat.category}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{cat.skuCount}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatXof(cat.purchaseVal)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-teal-700 tabular-nums">
                      {formatXof(cat.retailVal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Ventilation par mode d’encaissement
          </h2>
          <div className="space-y-3">
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => {
              const val = dashboardStats.byMethod[method] || 0;
              const pct =
                dashboardStats.totalRevenue > 0
                  ? Math.round((val / dashboardStats.totalRevenue) * 100)
                  : 0;
              return (
                <div key={method} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {PAYMENT_METHOD_LABELS[method]}
                    </span>
                    <span className="font-mono text-slate-900 tabular-nums">
                      {formatXof(val)} · {pct}%
                    </span>
                  </div>
                  <svg className="w-full h-2 rounded-full overflow-hidden" viewBox="0 0 100 4" preserveAspectRatio="none">
                    <rect x="0" y="0" width="100" height="4" className="fill-slate-100" />
                    <rect x="0" y="0" width={pct} height="4" className="fill-teal-700" />
                  </svg>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top products + Dormant Stock */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Top articles vendus (quantité de référence)
            </h2>
            <span className="text-xs text-slate-500">Top {analytics.topProducts.length}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Produit</th>
                  <th className="py-2.5 px-4 font-medium text-right">Volume sorti</th>
                  <th className="py-2.5 px-4 font-medium text-right">CA généré</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {analytics.topProducts.map((tp) => (
                  <tr key={tp.productId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{tp.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{tp.sku}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatQty(tp.qtySoldBase, tp.baseUnit)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                      {formatXof(tp.revenueXof)}
                    </td>
                  </tr>
                ))}
                {analytics.topProducts.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      Aucune vente enregistrée pour le moment.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageX className="w-4 h-4 text-amber-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Stock dormant (aucune vente récente)
              </h2>
            </div>
            <select
              value={dormantWindowDays}
              onChange={(e) => setDormantWindowDays(Number(e.target.value) as 30 | 60)}
              className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value={30}>30 derniers jours</option>
              <option value={60}>60 derniers jours</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Article</th>
                  <th className="py-2.5 px-4 font-medium text-right">Stock en rayon</th>
                  <th className="py-2.5 px-4 font-medium text-right">Capital immobilisé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {analytics.dormantProducts.slice(0, 12).map(({ product, immobilizedXof }) => (
                  <tr key={product.productId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{product.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{product.sku}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatQty(product.stockQuantity, product.unit)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-amber-700 tabular-nums">
                      {formatXof(immobilizedXof)}
                    </td>
                  </tr>
                ))}
                {analytics.dormantProducts.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      Tous les articles en stock ont enregistré une rotation récente.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

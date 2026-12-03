import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  Minus,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  InventoryCountItem,
  InventorySession,
  Product,
  Tenant,
  TenantRole,
  formatXof,
} from '../types/digisolia';
import { commitInventorySession } from '../services/digisoliaService';

interface InventoryModuleProps {
  tenant: Tenant;
  user: User;
  role: TenantRole;
  isSuspended: boolean;
  products: Product[];
  sessions: InventorySession[];
  onNotice: (msg: string) => void;
}

export const InventoryModule: React.FC<InventoryModuleProps> = ({
  tenant,
  user,
  role,
  isSuspended,
  products,
  sessions,
  onNotice,
}) => {
  const canReconcile = role !== 'accountant' && !isSuspended;

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlyDiscrepancies, setOnlyDiscrepancies] = useState(false);

  // Map of productId -> real physical quantity counted by operator
  const [countedMap, setCountedMap] = useState<Record<string, number>>({});
  const [title, setTitle] = useState(
    `Inventaire du ${new Date().toLocaleDateString('fr-FR', { dateStyle: 'medium' })}`
  );
  const [notes, setNotes] = useState('');
  const [applyToStock, setApplyToStock] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedSession, setSelectedSession] = useState<InventorySession | null>(null);

  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['all', ...Array.from(set)];
  }, [products]);

  const comparisonRows = useMemo(() => {
    return products.map((p) => {
      const theoreticalQty = p.stockQuantity;
      const realQty =
        typeof countedMap[p.productId] === 'number' ? countedMap[p.productId] : theoreticalQty;
      const varianceQty = realQty - theoreticalQty;
      const varianceValueXof = Math.round(varianceQty * p.purchasePriceXof);
      const isModified = typeof countedMap[p.productId] === 'number';
      return {
        product: p,
        theoreticalQty,
        realQty,
        varianceQty,
        varianceValueXof,
        isModified,
      };
    });
  }, [products, countedMap]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comparisonRows.filter((row) => {
      if (categoryFilter !== 'all' && row.product.category !== categoryFilter) return false;
      if (onlyDiscrepancies && row.varianceQty === 0) return false;
      if (!q) return true;
      return (
        row.product.name.toLowerCase().includes(q) ||
        row.product.sku.toLowerCase().includes(q)
      );
    });
  }, [comparisonRows, search, categoryFilter, onlyDiscrepancies]);

  const summary = useMemo(() => {
    let theoreticalTotalQty = 0;
    let realTotalQty = 0;
    let discrepancyCount = 0;
    let shortageCount = 0;
    let surplusCount = 0;
    let varianceValueXof = 0;

    for (const r of comparisonRows) {
      theoreticalTotalQty += r.theoreticalQty;
      realTotalQty += r.realQty;
      varianceValueXof += r.varianceValueXof;
      if (r.varianceQty !== 0) {
        discrepancyCount += 1;
        if (r.varianceQty < 0) shortageCount += 1;
        else surplusCount += 1;
      }
    }

    return {
      totalProducts: comparisonRows.length,
      theoreticalTotalQty,
      realTotalQty,
      varianceQty: realTotalQty - theoreticalTotalQty,
      discrepancyCount,
      shortageCount,
      surplusCount,
      varianceValueXof,
    };
  }, [comparisonRows]);

  const setProductRealQty = (productId: string, val: number) => {
    const safe = Math.max(0, Number.isFinite(val) ? Math.round(val) : 0);
    setCountedMap((prev) => ({ ...prev, [productId]: safe }));
  };

  const resetAllCounts = () => {
    setCountedMap({});
  };

  const handleValidateInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReconcile || comparisonRows.length === 0) return;

    setSubmitting(true);
    try {
      const items: InventoryCountItem[] = comparisonRows.map((r) => ({
        productId: r.product.productId,
        name: r.product.name,
        sku: r.product.sku,
        unit: r.product.unit,
        theoreticalQty: r.theoreticalQty,
        realQty: r.realQty,
        varianceQty: r.varianceQty,
        unitCostXof: r.product.purchasePriceXof,
        varianceValueXof: r.varianceValueXof,
      }));

      const saved = await commitInventorySession(tenant.tenantId, user, role, {
        title,
        notes,
        appliedToStock: applyToStock,
        items,
      });

      setCountedMap({});
      setNotes('');
      onNotice(
        applyToStock
          ? `Inventaire « ${saved.title} » clôturé et ${saved.discrepancyCount} stock(s) ajusté(s).`
          : `Inventaire « ${saved.title} » archivé sans modification de stock.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const exportSessionCsv = (session: InventorySession) => {
    const header = [
      'SKU',
      'Produit',
      'Unité',
      'Stock Théorique',
      'Stock Réel',
      'Écart Qté',
      'Prix Achat Unitaire XOF',
      'Écart Valorisé XOF',
    ].join(';');
    const lines = session.items.map((it) =>
      [
        it.sku,
        `"${it.name.replace(/"/g, '""')}"`,
        it.unit,
        it.theoreticalQty,
        it.realQty,
        it.varianceQty,
        it.unitCostXof,
        it.varianceValueXof,
      ].join(';')
    );
    const blob = new Blob([[header, ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `digisolia-inventaire-${tenant.slug}-${session.sessionId.slice(0, 12)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            Inventaire physique (Réel vs Théorique)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Comparez les quantités réelles comptées en rayon au stock théorique système et validez les écarts.
          </p>
        </div>
        {Object.keys(countedMap).length > 0 && (
          <button
            type="button"
            onClick={resetAllCounts}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Réinitialiser les comptages
          </button>
        )}
      </div>

      {/* Live Comparison Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Stock théorique total</div>
          <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
            {summary.theoreticalTotalQty} u.
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Sur {summary.totalProducts} référence(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Stock réel compté</div>
          <div className="mt-2 text-2xl font-display font-bold text-teal-700 tabular-nums">
            {summary.realTotalQty} u.
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Écart net : {summary.varianceQty >= 0 ? `+${summary.varianceQty}` : summary.varianceQty} u.
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Articles en écart</div>
          <div
            className={`mt-2 text-2xl font-display font-bold tabular-nums ${
              summary.discrepancyCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {summary.discrepancyCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.shortageCount} manquant(s) · {summary.surplusCount} surplus
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Impact financier (coût d’achat)
          </div>
          <div
            className={`mt-2 text-2xl font-display font-bold tabular-nums ${
              summary.varianceValueXof < 0
                ? 'text-rose-700'
                : summary.varianceValueXof > 0
                ? 'text-emerald-700'
                : 'text-slate-900'
            }`}
          >
            {summary.varianceValueXof > 0 ? '+' : ''}
            {formatXof(summary.varianceValueXof)}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            {summary.varianceValueXof < 0
              ? 'Démarque / perte constatée'
              : summary.varianceValueXof > 0
              ? 'Surplus valorisé'
              : 'Stock conforme'}
          </div>
        </div>
      </div>

      {/* Filters + Count Sheet */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Rechercher produit ou SKU..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'all' ? 'Toutes catégories' : c}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyDiscrepancies}
                onChange={(e) => setOnlyDiscrepancies(e.target.checked)}
                className="w-3.5 h-3.5 accent-teal-700"
              />
              <span>Écarts uniquement</span>
            </label>
          </div>

          <span className="text-xs text-slate-500 tabular-nums">
            {filteredRows.length} ligne(s) affichée(s)
          </span>
        </div>

        {/* Mobile physical count cards */}
        <div className="sm:hidden divide-y divide-slate-200">
          {filteredRows.map(({ product, theoreticalQty, realQty, varianceQty, varianceValueXof }) => (
            <div key={product.productId} className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {product.name}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    {product.sku} · Théorique : {theoreticalQty} {product.unit}
                  </div>
                </div>
                <span
                  className={`text-xs font-mono font-semibold shrink-0 tabular-nums ${
                    varianceQty < 0
                      ? 'text-rose-700'
                      : varianceQty > 0
                      ? 'text-emerald-700'
                      : 'text-slate-500'
                  }`}
                >
                  {varianceQty === 0
                    ? 'Conforme'
                    : `${varianceQty > 0 ? `+${varianceQty}` : varianceQty} (${formatXof(
                        varianceValueXof
                      )})`}
                </span>
              </div>

              {canReconcile && (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-slate-600">Quantité réelle comptée :</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setProductRealQty(product.productId, realQty - 1)}
                      className="p-1.5 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      aria-label="Diminuer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      value={realQty}
                      onChange={(e) =>
                        setProductRealQty(product.productId, Number(e.target.value))
                      }
                      className="w-20 px-2 py-1 text-center font-mono text-sm font-semibold border border-slate-300 rounded-lg tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setProductRealQty(product.productId, realQty + 1)}
                      className="p-1.5 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      aria-label="Augmenter"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {filteredRows.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-500">
              Aucun article correspondant au filtre.
            </div>
          )}
        </div>

        {/* Desktop physical count table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">Produit</th>
                <th className="py-3 px-4 font-medium">SKU</th>
                <th className="py-3 px-4 font-medium text-right">Théorique</th>
                <th className="py-3 px-4 font-medium text-right">Réel compté</th>
                <th className="py-3 px-4 font-medium text-right">Écart</th>
                <th className="py-3 px-4 font-medium text-right">Valeur écart (achat)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRows.map(({ product, theoreticalQty, realQty, varianceQty, varianceValueXof }) => (
                <tr key={product.productId} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{product.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {product.category} · {formatXof(product.purchasePriceXof)} / {product.unit}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{product.sku}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {theoreticalQty} {product.unit}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {canReconcile ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setProductRealQty(product.productId, realQty - 1)}
                          className="p-1 text-slate-600 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          aria-label="Diminuer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={realQty}
                          onChange={(e) =>
                            setProductRealQty(product.productId, Number(e.target.value))
                          }
                          className="w-20 px-2 py-1 text-right font-mono text-xs font-semibold border border-slate-300 rounded tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setProductRealQty(product.productId, realQty + 1)}
                          className="p-1 text-slate-600 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          aria-label="Augmenter"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="font-mono text-xs font-semibold tabular-nums">
                        {realQty} {product.unit}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                    {varianceQty === 0 ? (
                      <span className="text-slate-500 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                        0 Conforme
                      </span>
                    ) : varianceQty < 0 ? (
                      <span className="text-rose-700 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {varianceQty} Manquant
                      </span>
                    ) : (
                      <span className="text-emerald-700">+{varianceQty} Surplus</span>
                    )}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums ${
                      varianceValueXof < 0
                        ? 'text-rose-700'
                        : varianceValueXof > 0
                        ? 'text-emerald-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {varianceValueXof > 0 ? '+' : ''}
                    {formatXof(varianceValueXof)}
                  </td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    Aucun article correspondant au filtre.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Reconciliation footer form */}
        {canReconcile && products.length > 0 && (
          <form
            onSubmit={handleValidateInventory}
            className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Intitulé de la session d’inventaire
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Observations / Motif des écarts
                </label>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="Ex: Casse rayon boissons, erreur réception fournisseur..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToStock}
                  onChange={(e) => setApplyToStock(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>
                  Mettre à jour les quantités en stock avec le comptage réel ({summary.discrepancyCount} ajustement(s))
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4" />
                {submitting ? 'Validation en cours...' : 'Clôturer et enregistrer l’inventaire'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Historique des inventaires clôturés */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Historique des inventaires clôturés ({sessions.length})
          </h2>
        </div>

        <div className="divide-y divide-slate-200">
          {sessions.map((s) => (
            <div
              key={s.sessionId}
              className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900">{s.title}</div>
                <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Par {s.actorName} · {s.totalProductsCount} réf. · {s.discrepancyCount} écart(s) ·{' '}
                  {s.appliedToStock ? 'Stocks synchronisés' : 'Audit seul'}
                </div>
                {s.notes && <div className="text-xs text-slate-600 mt-1">{s.notes}</div>}
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right font-mono text-xs tabular-nums">
                  <div
                    className={`font-semibold ${
                      s.varianceValueXof < 0
                        ? 'text-rose-700'
                        : s.varianceValueXof > 0
                        ? 'text-emerald-700'
                        : 'text-slate-700'
                    }`}
                  >
                    {s.varianceValueXof > 0 ? '+' : ''}
                    {formatXof(s.varianceValueXof)}
                  </div>
                  <div className="text-slate-500">
                    Écart : {s.varianceQty > 0 ? `+${s.varianceQty}` : s.varianceQty} u.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSession(s)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 border border-teal-200 rounded-lg hover:bg-teal-50 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Détails
                </button>
              </div>
            </div>
          ))}
          {sessions.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-500">
              Aucun inventaire physique clôturé pour le moment.
            </div>
          )}
        </div>
      </div>

      {/* Modal détail inventaire */}
      {selectedSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  {selectedSession.title}
                </h3>
                <p className="text-xs text-slate-500 tabular-nums">
                  {selectedSession.actorName} · {selectedSession.discrepancyCount} écart(s) sur{' '}
                  {selectedSession.totalProductsCount} article(s)
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => exportSessionCsv(selectedSession)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSession(null)}
                  aria-label="Fermer"
                  className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Produit</th>
                    <th className="py-2.5 px-4 font-medium text-right">Théorique</th>
                    <th className="py-2.5 px-4 font-medium text-right">Réel</th>
                    <th className="py-2.5 px-4 font-medium text-right">Écart</th>
                    <th className="py-2.5 px-4 font-medium text-right">Impact FCFA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {selectedSession.items.map((it) => (
                    <tr key={it.productId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{it.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{it.sku}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {it.theoreticalQty} {it.unit}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                        {it.realQty} {it.unit}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums ${
                          it.varianceQty < 0
                            ? 'text-rose-700'
                            : it.varianceQty > 0
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {it.varianceQty > 0 ? `+${it.varianceQty}` : it.varianceQty}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums ${
                          it.varianceValueXof < 0
                            ? 'text-rose-700'
                            : it.varianceValueXof > 0
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {it.varianceValueXof > 0 ? '+' : ''}
                        {formatXof(it.varianceValueXof)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

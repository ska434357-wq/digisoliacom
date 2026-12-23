import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  Eye,
  Link2,
  Minus,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  X,
} from 'lucide-react';
import {
  InventoryCountItem,
  InventorySession,
  Product,
  Tenant,
  TenantRole,
  Warehouse,
  formatXof,
} from '../types/digisolia';
import {
  formatPackagingSummary,
  formatQty,
  getWarehouseProductStock,
  roundQty,
} from '../lib/quincaillerieEngine';
import { commitInventorySession } from '../services/digisoliaService';
import { playScanBeep, unlockPosAudio } from '../lib/posAudio';
import { BarcodeScanOutcome, BarcodeScannerModal } from './BarcodeScannerModal';
import { LinkBarcodeModal } from './LinkBarcodeModal';

interface InventoryModuleProps {
  tenant: Tenant;
  user: User;
  role: TenantRole;
  isSuspended: boolean;
  canManageProducts?: boolean;
  products: Product[];
  warehouses?: Warehouse[];
  sessions: InventorySession[];
  onCreateProductFromCode?: (code: string) => void;
  onNotice: (msg: string) => void;
}

export const InventoryModule: React.FC<InventoryModuleProps> = ({
  tenant,
  user,
  role,
  isSuspended,
  canManageProducts,
  products,
  warehouses = [],
  sessions,
  onCreateProductFromCode,
  onNotice,
}) => {
  const canReconcile = role !== 'accountant' && !isSuspended;
  const allowBarcodeManage =
    canManageProducts !== undefined
      ? canManageProducts && !isSuspended
      : (role === 'admin' || role === 'manager' || role === 'stock_manager') && !isSuspended;
  const PAGE_SIZE = 50;

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [onlyDiscrepancies, setOnlyDiscrepancies] = useState(false);
  const [page, setPage] = useState(1);

  // Map of productId -> real physical quantity counted by operator
  const [countedMap, setCountedMap] = useState<Record<string, number>>({});
  const [title, setTitle] = useState(
    `Inventaire tournant du ${new Date().toLocaleDateString('fr-FR', { dateStyle: 'medium' })}`
  );
  const [notes, setNotes] = useState('');
  const [applyToStock, setApplyToStock] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedSession, setSelectedSession] = useState<InventorySession | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [linkingBarcode, setLinkingBarcode] = useState<string | null>(null);
  const countedMapRef = React.useRef(countedMap);
  countedMapRef.current = countedMap;

  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.active),
    [warehouses]
  );

  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['all', ...Array.from(set)];
  }, [products]);

  const comparisonRows = useMemo(() => {
    return products.map((p) => {
      const theoreticalQty =
        warehouseFilter === 'all'
          ? p.stockQuantity
          : getWarehouseProductStock(p, warehouseFilter);
      const realQty =
        typeof countedMap[p.productId] === 'number' ? countedMap[p.productId] : theoreticalQty;
      const varianceQty = roundQty(realQty - theoreticalQty, Boolean(p.allowDecimal));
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
  }, [products, countedMap, warehouseFilter]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comparisonRows.filter((row) => {
      if (categoryFilter !== 'all' && row.product.category !== categoryFilter) return false;
      if (onlyDiscrepancies && row.varianceQty === 0) return false;
      if (!q) return true;
      return (
        row.product.name.toLowerCase().includes(q) ||
        row.product.sku.toLowerCase().includes(q) ||
        (row.product.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [comparisonRows, search, categoryFilter, onlyDiscrepancies]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, safePage]);

  const summary = useMemo(() => {
    let theoreticalTotalQty = 0;
    let realTotalQty = 0;
    let discrepancyCount = 0;
    let shortageCount = 0;
    let surplusCount = 0;
    let varianceValueXof = 0;

    for (const r of filteredRows) {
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
      totalProducts: filteredRows.length,
      theoreticalTotalQty: roundQty(theoreticalTotalQty, true),
      realTotalQty: roundQty(realTotalQty, true),
      varianceQty: roundQty(realTotalQty - theoreticalTotalQty, true),
      discrepancyCount,
      shortageCount,
      surplusCount,
      varianceValueXof,
    };
  }, [filteredRows]);

  const setProductRealQty = (product: Product, val: number) => {
    const safe = Math.max(0, Number.isFinite(val) ? roundQty(val, Boolean(product.allowDecimal)) : 0);
    setCountedMap((prev) => ({ ...prev, [product.productId]: safe }));
  };

  const resetAllCounts = () => {
    setCountedMap({});
  };

  const handleInventoryScan = (rawCode: string): BarcodeScanOutcome => {
    const q = rawCode.trim().toLowerCase();
    if (!q) {
      return { ok: false, message: 'Code-barres vide.' };
    }

    let matchedProduct: Product | undefined;
    let incrementBase = 1;
    let unitLabel = '';

    for (const p of products) {
      const pack = (p.packUnits || []).find(
        (u) => (u.barcode || '').trim().toLowerCase() === q
      );
      if (pack) {
        matchedProduct = p;
        incrementBase = pack.factor > 0 ? pack.factor : 1;
        unitLabel = pack.unitName;
        break;
      }
    }

    if (!matchedProduct) {
      matchedProduct = products.find(
        (p) =>
          p.sku.trim().toLowerCase() === q ||
          (p.barcode || '').trim().toLowerCase() === q
      );
      if (matchedProduct) {
        unitLabel = matchedProduct.unit;
      }
    }

    if (!matchedProduct) {
      return {
        ok: false,
        message: `Aucun article trouvé pour « ${rawCode.trim()} ».`,
      };
    }

    const baseCurrent =
      typeof countedMapRef.current[matchedProduct.productId] === 'number'
        ? countedMapRef.current[matchedProduct.productId]
        : 0;
    const nextRealQty = roundQty(
      baseCurrent + incrementBase,
      Boolean(matchedProduct.allowDecimal)
    );

    countedMapRef.current = {
      ...countedMapRef.current,
      [matchedProduct.productId]: nextRealQty,
    };
    setCountedMap((prev) => {
      const prevVal = typeof prev[matchedProduct!.productId] === 'number' ? prev[matchedProduct!.productId] : 0;
      return {
        ...prev,
        [matchedProduct!.productId]: roundQty(
          prevVal + incrementBase,
          Boolean(matchedProduct!.allowDecimal)
        ),
      };
    });

    const theoreticalQty =
      warehouseFilter === 'all'
        ? matchedProduct.stockQuantity
        : getWarehouseProductStock(matchedProduct, warehouseFilter);

    return {
      ok: true,
      message: `+${unitLabel} compté`,
      productName: matchedProduct.name,
      unitLabel,
      detailText: `Compté : ${formatQty(nextRealQty, matchedProduct.unit)} · Théorique : ${formatQty(
        theoreticalQty,
        matchedProduct.unit
      )}`,
    };
  };

  const handleValidateInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReconcile || filteredRows.length === 0) return;

    const targetRows = filteredRows.slice(0, 200);
    const targetWh = activeWarehouses.find((w) => w.warehouseId === warehouseFilter);

    setSubmitting(true);
    try {
      const items: InventoryCountItem[] = targetRows.map((r) => ({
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
        warehouseId: targetWh?.warehouseId,
        warehouseName: targetWh?.name,
        productsSnapshot: products,
      });

      setCountedMap({});
      setNotes('');
      onNotice(
        applyToStock
          ? `Inventaire « ${saved.title} » clôturé (${saved.totalProductsCount} réf., ${saved.discrepancyCount} ajustement(s)).`
          : `Inventaire « ${saved.title} » archivé sans modification de stock.`
      );
    } catch (err) {
      onNotice(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la validation de l’inventaire.'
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
        <div className="flex flex-wrap items-center gap-2">
          {canReconcile && products.length > 0 && (
            <button
              type="button"
              onClick={() => {
                unlockPosAudio();
                setShowScanner(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              <ScanBarcode className="w-4 h-4" />
              Scanner en rayon
            </button>
          )}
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
                placeholder="Rechercher ou scanner SKU / EAN..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim() && canReconcile) {
                    e.preventDefault();
                    const res = handleInventoryScan(search);
                    if (res.ok) {
                      playScanBeep('success');
                      setSearch('');
                      setPage(1);
                    }
                  }
                }}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'all' ? 'Tous rayons (inventaire tournant)' : c}
                </option>
              ))}
            </select>
            {activeWarehouses.length > 0 && (
              <select
                value={warehouseFilter}
                onChange={(e) => {
                  setWarehouseFilter(e.target.value);
                  setCountedMap({});
                  setPage(1);
                }}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">Stock global</option>
                {activeWarehouses.map((w) => (
                  <option key={w.warehouseId} value={w.warehouseId}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
            )}
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyDiscrepancies}
                onChange={(e) => {
                  setOnlyDiscrepancies(e.target.checked);
                  setPage(1);
                }}
                className="w-3.5 h-3.5 accent-teal-700"
              />
              <span>Écarts uniquement</span>
            </label>
          </div>

          <span className="text-xs text-slate-500 tabular-nums">
            {filteredRows.length} réf. · Page {safePage}/{totalPages}
          </span>
        </div>

        {filteredRows.length > 200 && (
          <div className="px-4 sm:px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900">
            Inventaire tournant recommandé : plus de 200 articles dans le filtre actuel. Filtrez par rayon ou dépôt (max 200 réf. par session validée).
          </div>
        )}

        {search.trim() && filteredRows.length === 0 && allowBarcodeManage && (
          <div className="px-4 sm:px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
            <span className="truncate">
              Aucun article trouvé pour « <strong className="font-mono">{search.trim()}</strong> ».
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {onCreateProductFromCode && (
                <button
                  type="button"
                  onClick={() => {
                    const code = search.trim();
                    setSearch('');
                    onCreateProductFromCode(code);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Créer
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const code = search.trim();
                  setSearch('');
                  setLinkingBarcode(code);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-slate-900 border border-amber-300 text-[11px] font-semibold hover:bg-amber-100 cursor-pointer"
              >
                <Link2 className="w-3 h-3" />
                Lier à un article
              </button>
            </div>
          </div>
        )}

        {/* Mobile physical count cards */}
        <div className="sm:hidden divide-y divide-slate-200">
          {pagedRows.map(({ product, theoreticalQty, realQty, varianceQty, varianceValueXof, isModified }) => (
            <div key={product.productId} className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {product.name}
                    {isModified && (
                      <span className="ml-1.5 text-[11px] font-medium text-teal-700">
                        · Compté
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    {product.sku} · Théorique : {formatQty(theoreticalQty, product.unit)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatPackagingSummary(product, theoreticalQty)}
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
                  <span className="text-xs text-slate-600">Quantité réelle ({product.unit}) :</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setProductRealQty(product, realQty - 1)}
                      className="p-1.5 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      aria-label="Diminuer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      step={product.allowDecimal ? 'any' : 1}
                      value={realQty}
                      onChange={(e) =>
                        setProductRealQty(product, Number(e.target.value))
                      }
                      className="w-20 px-2 py-1 text-center font-mono text-sm font-semibold border border-slate-300 rounded-lg tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setProductRealQty(product, realQty + 1)}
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
          {pagedRows.length === 0 && (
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
              {pagedRows.map(({ product, theoreticalQty, realQty, varianceQty, varianceValueXof, isModified }) => (
                <tr key={product.productId} className={isModified ? 'bg-teal-50/35 hover:bg-teal-50/60' : 'hover:bg-slate-50'}>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">
                      {product.name}
                      {isModified && (
                        <span className="ml-2 text-[11px] font-medium text-teal-700">
                          · Compté
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {product.category} · {formatPackagingSummary(product, theoreticalQty)}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{product.sku}</td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {formatQty(theoreticalQty, product.unit)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {canReconcile ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setProductRealQty(product, realQty - 1)}
                          className="p-1 text-slate-600 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          aria-label="Diminuer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          step={product.allowDecimal ? 'any' : 1}
                          value={realQty}
                          onChange={(e) =>
                            setProductRealQty(product, Number(e.target.value))
                          }
                          className="w-20 px-2 py-1 text-right font-mono text-xs font-semibold border border-slate-300 rounded tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setProductRealQty(product, realQty + 1)}
                          className="p-1 text-slate-600 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          aria-label="Augmenter"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="font-mono text-xs font-semibold tabular-nums">
                        {formatQty(realQty, product.unit)}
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
              {pagedRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    Aucun article correspondant au filtre.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page {safePage}/{totalPages} ({filteredRows.length} articles)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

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

      {/* Modal Scanner Caméra Inventaire */}
      {showScanner && (
        <BarcodeScannerModal
          title="Scanner pour l’inventaire"
          subtitle="Chaque scan ajoute +1 unité (ou le facteur du carton) au stock réel"
          summaryLabel="Références comptées"
          summaryValue={`${Object.keys(countedMap).length} article(s)`}
          proceedLabel="Voir le récapitulatif"
          proceedDisabled={false}
          submitButtonLabel="Compter"
          onScanCode={handleInventoryScan}
          onCreateProductFromCode={
            allowBarcodeManage && onCreateProductFromCode
              ? (code) => {
                  setShowScanner(false);
                  onCreateProductFromCode(code);
                }
              : undefined
          }
          onLinkCodeToProduct={
            allowBarcodeManage
              ? (code) => {
                  setShowScanner(false);
                  setLinkingBarcode(code);
                }
              : undefined
          }
          onProceedToCheckout={() => setShowScanner(false)}
          onSearchFallback={(code) => {
            setShowScanner(false);
            setSearch(code);
            setPage(1);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Modal liaison code-barres inconnu -> article existant */}
      {linkingBarcode && (
        <LinkBarcodeModal
          tenantId={tenant.tenantId}
          barcode={linkingBarcode}
          products={products}
          onCreateNew={
            onCreateProductFromCode
              ? (code) => {
                  setLinkingBarcode(null);
                  onCreateProductFromCode(code);
                }
              : undefined
          }
          onLinked={(updated, code, targetUnitId) => {
            setLinkingBarcode(null);
            const packUnit = targetUnitId
              ? (updated.packUnits || []).find((u) => u.unitId === targetUnitId)
              : undefined;
            const incBase = packUnit && packUnit.factor > 0 ? packUnit.factor : 1;
            const prevVal =
              typeof countedMapRef.current[updated.productId] === 'number'
                ? countedMapRef.current[updated.productId]
                : 0;
            const nextRealQty = roundQty(
              prevVal + incBase,
              Boolean(updated.allowDecimal)
            );
            countedMapRef.current = {
              ...countedMapRef.current,
              [updated.productId]: nextRealQty,
            };
            setCountedMap((prev) => {
              const cur =
                typeof prev[updated.productId] === 'number' ? prev[updated.productId] : 0;
              return {
                ...prev,
                [updated.productId]: roundQty(
                  cur + incBase,
                  Boolean(updated.allowDecimal)
                ),
              };
            });
            onNotice(
              `Code « ${code} » lié à « ${updated.name} » (+${packUnit?.unitName || updated.unit} compté).`
            );
          }}
          onClose={() => setLinkingBarcode(null)}
        />
      )}
    </div>
  );
};

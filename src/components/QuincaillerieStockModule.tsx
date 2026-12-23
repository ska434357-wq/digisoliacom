import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Link2,
  PackagePlus,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  Trash2,
  Undo2,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import {
  Product,
  StockMovement,
  StockReception,
  Supplier,
  Tenant,
  TenantRole,
  Warehouse,
  formatXof,
  sanitizeId,
} from '../types/digisolia';
import {
  computeWeightedAverageCost,
  formatPackagingSummary,
  formatQty,
  getProductUnitOptions,
  getWarehouseProductStock,
  roundQty,
} from '../lib/quincaillerieEngine';
import {
  ReceptionLineDraft,
  cancelStockReception,
  commitStockReception,
  reverseStockMovement,
  saveWarehouse,
  transferStockBetweenWarehouses,
} from '../services/digisoliaService';
import { playScanBeep, unlockPosAudio } from '../lib/posAudio';
import { BarcodeScanOutcome, BarcodeScannerModal } from './BarcodeScannerModal';
import { LinkBarcodeModal } from './LinkBarcodeModal';

interface QuincaillerieStockModuleProps {
  tenant: Tenant;
  user: User;
  role: TenantRole;
  isSuspended: boolean;
  canManageProducts?: boolean;
  products: Product[];
  warehouses: Warehouse[];
  suppliers: Supplier[];
  movements: StockMovement[];
  receptions: StockReception[];
  onQuickAdjust: (product: Product) => void;
  onCreateProductFromCode?: (code: string) => void;
  onNotice: (msg: string) => void;
}

type StockSubTab = 'levels' | 'receptions' | 'warehouses' | 'ledger';

const PAGE_SIZE = 50;

export const QuincaillerieStockModule: React.FC<QuincaillerieStockModuleProps> = ({
  tenant,
  user,
  role,
  isSuspended,
  canManageProducts,
  products,
  warehouses,
  suppliers,
  movements,
  receptions,
  onQuickAdjust,
  onCreateProductFromCode,
  onNotice,
}) => {
  const canMutate = role !== 'accountant' && !isSuspended;
  const allowBarcodeManage =
    canManageProducts !== undefined
      ? canManageProducts && !isSuspended
      : (role === 'admin' || role === 'manager' || role === 'stock_manager') && !isSuspended;
  const [subTab, setSubTab] = useState<StockSubTab>('levels');

  // Niveaux & Dépôts state
  const [search, setSearch] = useState('');
  const [selectedWhId, setSelectedWhId] = useState<string>('all');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [page, setPage] = useState(1);

  // Réception fournisseur state
  const [recSupplierId, setRecSupplierId] = useState('');
  const [recWarehouseId, setRecWarehouseId] = useState('');
  const [recRefDoc, setRecRefDoc] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recSearch, setRecSearch] = useState('');
  const [recLines, setRecLines] = useState<ReceptionLineDraft[]>([]);
  const [recBusy, setRecBusy] = useState(false);
  const [showRecScanner, setShowRecScanner] = useState(false);
  const [linkingBarcode, setLinkingBarcode] = useState<string | null>(null);
  const recLinesRef = React.useRef(recLines);
  recLinesRef.current = recLines;

  // Dépôts & Transferts state
  const [whForm, setWhForm] = useState({ name: '', code: 'DEP-02', location: '' });
  const [whBusy, setWhBusy] = useState(false);
  const [trfProductId, setTrfProductId] = useState('');
  const [trfFromId, setTrfFromId] = useState('');
  const [trfToId, setTrfToId] = useState('');
  const [trfQty, setTrfQty] = useState(1);
  const [trfReason, setTrfReason] = useState('Réapprovisionnement rayon');
  const [trfBusy, setTrfBusy] = useState(false);

  // Ledger state
  const [ledgerFilter, setLedgerFilter] = useState('');
  const [revBusyId, setRevBusyId] = useState<string | null>(null);

  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.active),
    [warehouses]
  );

  const defaultWarehouse = useMemo(
    () => activeWarehouses.find((w) => w.isDefault) || activeWarehouses[0] || null,
    [activeWarehouses]
  );

  const effectiveRecWarehouse =
    activeWarehouses.find((w) => w.warehouseId === recWarehouseId) || defaultWarehouse;

  // Filtered & paginated products
  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const stockVal =
        selectedWhId === 'all'
          ? p.stockQuantity
          : getWarehouseProductStock(p, selectedWhId);
      if (onlyLowStock && stockVal > p.minStockAlert) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedWhId, onlyLowStock]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  // Reception candidate products search
  const recSearchResults = useMemo(() => {
    const q = recSearch.trim().toLowerCase();
    const list = q
      ? products.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            (p.barcode || '').toLowerCase().includes(q)
        )
      : products;
    return list.slice(0, 8);
  }, [products, recSearch]);

  const addProductToReception = (product: Product, forcedUnitId?: string) => {
    const purchaseUnits = getProductUnitOptions(product, 'purchase');
    const forcedUnit = forcedUnitId
      ? purchaseUnits.find((u) => u.unitId === forcedUnitId)
      : undefined;
    const preferredUnit =
      forcedUnit ||
      (purchaseUnits.length > 1 ? purchaseUnits[purchaseUnits.length - 1] : purchaseUnits[0]);
    setRecLines((prev) => {
      const next = prev.some(
        (l) =>
          l.product.productId === product.productId &&
          l.purchaseUnitName === preferredUnit.unitName
      )
        ? prev
        : [
            ...prev,
            {
              product,
              purchaseUnitName: preferredUnit.unitName,
              conversionFactor: preferredUnit.factor,
              inputQuantity: 1,
              purchaseUnitCostXof: Math.round(product.purchasePriceXof * preferredUnit.factor),
            },
          ];
      recLinesRef.current = next;
      return next;
    });
    setRecSearch('');
  };

  const handleReceptionScan = (rawCode: string): BarcodeScanOutcome => {
    const q = rawCode.trim().toLowerCase();
    if (!q) {
      return { ok: false, message: 'Code-barres vide.' };
    }

    let matchedProduct: Product | undefined;
    let chosenUnitName = '';
    let chosenFactor = 1;

    for (const p of products) {
      const pack = (p.packUnits || []).find(
        (u) => u.purchaseAllowed !== false && (u.barcode || '').trim().toLowerCase() === q
      );
      if (pack) {
        matchedProduct = p;
        chosenUnitName = pack.unitName;
        chosenFactor = pack.factor > 0 ? pack.factor : 1;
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
        const purchaseUnits = getProductUnitOptions(matchedProduct, 'purchase');
        const preferredUnit =
          purchaseUnits.length > 1 ? purchaseUnits[purchaseUnits.length - 1] : purchaseUnits[0];
        chosenUnitName = preferredUnit.unitName;
        chosenFactor = preferredUnit.factor;
      }
    }

    if (!matchedProduct) {
      return {
        ok: false,
        message: `Aucun article trouvé pour « ${rawCode.trim()} ».`,
      };
    }

    const currentLines = recLinesRef.current;
    const existingIdx = currentLines.findIndex(
      (l) =>
        l.product.productId === matchedProduct!.productId &&
        l.purchaseUnitName === chosenUnitName
    );

    let nextQty = 1;
    let unitCost = Math.round(matchedProduct.purchasePriceXof * chosenFactor);
    let nextLines: ReceptionLineDraft[];

    if (existingIdx >= 0) {
      const existing = currentLines[existingIdx];
      nextQty = roundQty(existing.inputQuantity + 1, Boolean(matchedProduct.allowDecimal));
      unitCost = existing.purchaseUnitCostXof;
      nextLines = currentLines.map((row, idx) =>
        idx === existingIdx ? { ...row, inputQuantity: nextQty } : row
      );
    } else {
      nextLines = [
        ...currentLines,
        {
          product: matchedProduct,
          purchaseUnitName: chosenUnitName,
          conversionFactor: chosenFactor,
          inputQuantity: 1,
          purchaseUnitCostXof: unitCost,
        },
      ];
    }

    recLinesRef.current = nextLines;
    setRecLines(nextLines);

    return {
      ok: true,
      message: `+1 ${chosenUnitName} ajouté`,
      productName: matchedProduct.name,
      unitLabel: chosenUnitName,
      detailText: `Qté BL : ${nextQty} ${chosenUnitName} · ${formatXof(unitCost)}/u.`,
    };
  };

  const receptionTotalXof = useMemo(
    () =>
      recLines.reduce(
        (acc, l) => acc + Math.round(l.inputQuantity * l.purchaseUnitCostXof),
        0
      ),
    [recLines]
  );

  const handleCommitReception = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutate || recLines.length === 0) return;

    const invalidLine = recLines.find(
      (l) => !Number.isFinite(l.inputQuantity) || l.inputQuantity <= 0
    );
    if (invalidLine) {
      onNotice(
        `Quantité invalide pour « ${invalidLine.product.name} » (${invalidLine.purchaseUnitName}). Veuillez saisir une quantité supérieure à 0.`
      );
      return;
    }

    const sup = suppliers.find((s) => s.supplierId === recSupplierId);
    setRecBusy(true);
    try {
      let targetWh = effectiveRecWarehouse;
      if (!targetWh) {
        targetWh = {
          warehouseId: 'wh_main',
          tenantId: tenant.tenantId,
          name: 'Dépôt Principal',
          code: 'DEP-01',
          location: tenant.city || 'Magasin',
          isDefault: true,
          active: true,
        };
        await saveWarehouse(tenant.tenantId, targetWh, false);
      }

      const saved = await commitStockReception(tenant.tenantId, user, role, {
        supplierId: sup?.supplierId || '',
        supplierName: sup?.name || 'Fournisseur comptoir',
        warehouse: targetWh,
        referenceDocument: recRefDoc,
        notes: recNotes,
        lines: recLines,
      });
      setRecLines([]);
      setRecRefDoc('');
      setRecNotes('');
      onNotice(
        `Réception ${saved.referenceDocument} validée (${saved.itemCount} article(s), CMP mis à jour).`
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Erreur lors de la réception.');
    } finally {
      setRecBusy(false);
    }
  };

  const handleCancelReception = async (rec: StockReception) => {
    if (!canMutate || rec.status !== 'validated') return;
    try {
      await cancelStockReception(tenant.tenantId, user, role, rec, products);
      onNotice(`Réception ${rec.referenceDocument} annulée avec contre-passation traçable.`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Impossible d’annuler cette réception.');
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutate || !whForm.name.trim()) return;
    setWhBusy(true);
    try {
      const id =
        warehouses.length === 0 ? 'wh_main' : sanitizeId('wh', whForm.code || whForm.name);
      await saveWarehouse(
        tenant.tenantId,
        {
          warehouseId: id,
          name: whForm.name.trim(),
          code: whForm.code.trim() || 'DEP',
          location: whForm.location.trim(),
          isDefault: warehouses.length === 0,
          active: true,
        },
        false
      );
      setWhForm({
        name: '',
        code: `DEP-${String(warehouses.length + 2).padStart(2, '0')}`,
        location: '',
      });
      onNotice(`Dépôt « ${whForm.name.trim()} » créé.`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Erreur lors de la création du dépôt.');
    } finally {
      setWhBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutate) return;
    const prod = products.find((p) => p.productId === trfProductId) || products[0];
    const fromWh = activeWarehouses.find((w) => w.warehouseId === trfFromId) || activeWarehouses[0];
    const toWh = activeWarehouses.find((w) => w.warehouseId === trfToId) || activeWarehouses[1];
    if (!prod || !fromWh || !toWh) return;

    setTrfBusy(true);
    try {
      await transferStockBetweenWarehouses(
        tenant.tenantId,
        user,
        role,
        prod,
        fromWh,
        toWh,
        trfQty,
        trfReason
      );
      onNotice(
        `Transfert effectué : ${trfQty} ${prod.unit} de ${prod.name} (${fromWh.name} → ${toWh.name}).`
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Échec du transfert.');
    } finally {
      setTrfBusy(false);
    }
  };

  const filteredMovements = useMemo(() => {
    const q = ledgerFilter.trim().toLowerCase();
    if (!q) return movements.slice(0, 100);
    return movements
      .filter(
        (m) =>
          m.productName.toLowerCase().includes(q) ||
          m.reason.toLowerCase().includes(q) ||
          (m.referenceDocument || '').toLowerCase().includes(q) ||
          (m.warehouseName || '').toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [movements, ledgerFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900">
            Stocks Pro, Dépôts & Réceptions CMP
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Suivi multi-unités, réceptions fournisseurs avec coût moyen pondéré, transferts et mouvements traçables.
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-2">
        {(
          [
            { id: 'levels', label: 'Niveaux & Dépôts', icon: <WarehouseIcon className="w-3.5 h-3.5" /> },
            { id: 'receptions', label: 'Réceptions fournisseur (CMP)', icon: <PackagePlus className="w-3.5 h-3.5" /> },
            { id: 'warehouses', label: `Dépôts & Transferts (${activeWarehouses.length})`, icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
            { id: 'ledger', label: `Journal & Annulations (${movements.length})`, icon: <ClipboardList className="w-3.5 h-3.5" /> },
          ] as Array<{ id: StockSubTab; label: string; icon: React.ReactNode }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              subTab === t.id
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. NIVEAUX & DEPOTS */}
      {subTab === 'levels' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Nom, SKU, code-barres, marque..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              {activeWarehouses.length > 0 && (
                <select
                  value={selectedWhId}
                  onChange={(e) => {
                    setSelectedWhId(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="all">Tous les dépôts (Global)</option>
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
                  checked={onlyLowStock}
                  onChange={(e) => {
                    setOnlyLowStock(e.target.checked);
                    setPage(1);
                  }}
                  className="w-3.5 h-3.5 accent-teal-700"
                />
                <span>Ruptures / Alertes uniquement</span>
              </label>
            </div>

            <span className="text-xs text-slate-500 tabular-nums">
              {filteredProducts.length} référence(s) · Page {safePage}/{totalPages}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Article</th>
                  <th className="py-3 px-4 font-medium">SKU</th>
                  <th className="py-3 px-4 font-medium text-right">Stock base</th>
                  <th className="py-3 px-4 font-medium">Équivalence conditionnement</th>
                  <th className="py-3 px-4 font-medium text-right">CMP Achat</th>
                  <th className="py-3 px-4 font-medium text-right">Opération</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {pagedProducts.map((p) => {
                  const qty =
                    selectedWhId === 'all'
                      ? p.stockQuantity
                      : getWarehouseProductStock(p, selectedWhId);
                  const isLow = qty <= p.minStockAlert;
                  return (
                    <tr key={p.productId} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{p.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.category}
                          {p.brand ? ` · ${p.brand}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{p.sku}</td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                        <span className={isLow ? 'text-amber-700' : 'text-slate-900'}>
                          {formatQty(qty, p.unit)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                        {formatPackagingSummary(p, qty)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {formatXof(p.purchasePriceXof)} / {p.unit}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={!canMutate}
                          onClick={() => onQuickAdjust(p)}
                          className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                        >
                          Ajuster
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {pagedProducts.length === 0 && (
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
                Affichage {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredProducts.length)} sur{' '}
                {filteredProducts.length}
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
        </div>
      )}

      {/* 2. RECEPTIONS FOURNISSEUR (CMP) */}
      {subTab === 'receptions' && (
        <div className="space-y-6">
          {canMutate && (
            <form
              onSubmit={handleCommitReception}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Nouveau bon de réception fournisseur (multi-unités + calcul CMP)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Saisissez en unité d’achat (rouleau, carton, sac 50 kg…) : le stock de référence et le Coût Moyen Pondéré se recalculent automatiquement.
                  </p>
                </div>
                <div className="text-right font-mono text-sm font-bold text-teal-700 tabular-nums">
                  Total BL : {formatXof(receptionTotalXof)}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Fournisseur
                  </label>
                  <select
                    value={recSupplierId}
                    onChange={(e) => setRecSupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Fournisseur comptoir</option>
                    {suppliers.map((s) => (
                      <option key={s.supplierId} value={s.supplierId}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Dépôt de destination
                  </label>
                  <select
                    value={effectiveRecWarehouse?.warehouseId || ''}
                    onChange={(e) => setRecWarehouseId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {activeWarehouses.length === 0 && (
                      <option value="">Dépôt Principal (auto)</option>
                    )}
                    {activeWarehouses.map((w) => (
                      <option key={w.warehouseId} value={w.warehouseId}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    N° Bon de Livraison / Facture
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    placeholder="Ex: BL-2026-0412"
                    value={recRefDoc}
                    onChange={(e) => setRecRefDoc(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Observation
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Livraison complète..."
                    value={recNotes}
                    onChange={(e) => setRecNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Add article search + camera scan */}
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={recSearch}
                      onChange={(e) => setRecSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && recSearch.trim()) {
                          e.preventDefault();
                          const res = handleReceptionScan(recSearch);
                          if (res.ok) {
                            playScanBeep('success');
                            setRecSearch('');
                          } else if (recSearchResults.length === 1) {
                            addProductToReception(recSearchResults[0]);
                            playScanBeep('success');
                          }
                        }
                      }}
                      placeholder="Rechercher un article à réceptionner (nom, SKU, code-barres)..."
                      className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      unlockPosAudio();
                      setShowRecScanner(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    Scanner
                  </button>
                </div>
                {recSearch.trim() && recSearchResults.length > 0 && (
                  <div className="mt-1 border border-slate-200 rounded-lg divide-y divide-slate-100 bg-white">
                    {recSearchResults.map((p) => (
                      <button
                        key={p.productId}
                        type="button"
                        onClick={() => addProductToReception(p)}
                        className="w-full px-3.5 py-2 text-left text-xs hover:bg-teal-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span>
                          <span className="font-mono text-slate-500 mr-2">{p.sku}</span>
                          <span className="font-medium text-slate-900">{p.name}</span>
                        </span>
                        <span className="text-teal-700 font-medium">+ Ajouter</span>
                      </button>
                    ))}
                  </div>
                )}
                {recSearch.trim() && recSearchResults.length === 0 && allowBarcodeManage && (
                  <div className="mt-1 px-3.5 py-2.5 border border-amber-200 bg-amber-50 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                    <span className="truncate">
                      Aucun article trouvé pour « <strong className="font-mono">{recSearch.trim()}</strong> ».
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onCreateProductFromCode && (
                        <button
                          type="button"
                          onClick={() => {
                            const code = recSearch.trim();
                            setRecSearch('');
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
                          const code = recSearch.trim();
                          setRecSearch('');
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
              </div>

              {recLines.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Article</th>
                        <th className="py-2.5 px-3 font-medium">Unité d’achat</th>
                        <th className="py-2.5 px-3 font-medium text-right">Qté reçue</th>
                        <th className="py-2.5 px-3 font-medium text-right">Prix achat / unité</th>
                        <th className="py-2.5 px-3 font-medium text-right">Entrée base & Nouveau CMP</th>
                        <th className="py-2.5 px-3 font-medium text-right">Total</th>
                        <th className="py-2.5 px-3 font-medium"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(() => {
                        const runningByProduct = new Map<
                          string,
                          { stock: number; cmp: number }
                        >();
                        return recLines.map((line, idx) => {
                          const unitOptions = getProductUnitOptions(line.product, 'purchase');
                          const baseAdded = roundQty(
                            line.inputQuantity * line.conversionFactor,
                            Boolean(line.product.allowDecimal)
                          );
                          const baseUnitCost = Math.round(
                            line.purchaseUnitCostXof / (line.conversionFactor || 1)
                          );
                          const prevState = runningByProduct.get(line.product.productId) || {
                            stock: line.product.stockQuantity,
                            cmp: line.product.purchasePriceXof,
                          };
                          const nextCmp = computeWeightedAverageCost(
                            prevState.stock,
                            prevState.cmp,
                            baseAdded,
                            baseUnitCost
                          );
                          runningByProduct.set(line.product.productId, {
                            stock: roundQty(
                              prevState.stock + baseAdded,
                              Boolean(line.product.allowDecimal)
                            ),
                            cmp: nextCmp,
                          });
                          return (
                            <tr
                              key={`${line.product.productId}_${line.purchaseUnitName}_${idx}`}
                            >
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-slate-900">{line.product.name}</div>
                              <div className="text-[11px] font-mono text-slate-500">
                                CMP actuel : {formatXof(line.product.purchasePriceXof)} /{' '}
                                {line.product.unit}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <select
                                value={line.purchaseUnitName}
                                onChange={(e) => {
                                  const opt = unitOptions.find(
                                    (u) => u.unitName === e.target.value
                                  );
                                  if (!opt) return;
                                  setRecLines((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            purchaseUnitName: opt.unitName,
                                            conversionFactor: opt.factor,
                                            purchaseUnitCostXof: Math.round(
                                              row.product.purchasePriceXof * opt.factor
                                            ),
                                          }
                                        : row
                                    )
                                  );
                                }}
                                className="px-2 py-1 border border-slate-300 rounded bg-white"
                              >
                                {unitOptions.map((u) => (
                                  <option key={u.unitId} value={u.unitName}>
                                    {u.unitName} (×{u.factor})
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <input
                                type="number"
                                min={0.01}
                                step={line.product.allowDecimal ? 'any' : 1}
                                value={line.inputQuantity}
                                onChange={(e) =>
                                  setRecLines((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            inputQuantity: Math.max(0, Number(e.target.value)),
                                          }
                                        : row
                                    )
                                  )
                                }
                                className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded tabular-nums"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <input
                                type="number"
                                min={0}
                                value={line.purchaseUnitCostXof}
                                onChange={(e) =>
                                  setRecLines((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            purchaseUnitCostXof: Math.max(
                                              0,
                                              Number(e.target.value)
                                            ),
                                          }
                                        : row
                                    )
                                  )
                                }
                                className="w-24 px-2 py-1 text-right font-mono border border-slate-300 rounded tabular-nums"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="text-emerald-700 font-semibold">
                                +{formatQty(baseAdded, line.product.unit)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                CMP → {formatXof(nextCmp)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                              {formatXof(line.inputQuantity * line.purchaseUnitCostXof)}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setRecLines((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-1 text-rose-700 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={recLines.length === 0 || recBusy}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {recBusy ? 'Validation en cours...' : 'Valider la réception & mettre à jour le stock'}
                </button>
              </div>
            </form>
          )}

          {/* Historique des réceptions */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Historique des réceptions fournisseurs ({receptions.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-200">
              {receptions.map((rec) => (
                <div
                  key={rec.receptionId}
                  className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">
                        {rec.referenceDocument}
                      </span>
                      <span className="text-xs text-slate-600">
                        · {rec.supplierName} → {rec.warehouseName}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          rec.status === 'validated' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        ({rec.status === 'validated' ? 'Validée' : 'Annulée'})
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {rec.itemCount} ligne(s) · Par {rec.actorName}
                      {rec.notes ? ` · ${rec.notes}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatXof(rec.totalCostXof)}
                    </span>
                    {canMutate && rec.status === 'validated' && (
                      <button
                        type="button"
                        onClick={() => handleCancelReception(rec)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        Annuler
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {receptions.length === 0 && (
                <div className="py-10 text-center text-sm text-slate-500">
                  Aucune réception enregistrée pour le moment.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. DEPOTS & TRANSFERTS */}
      {subTab === 'warehouses' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Dépôts & entrepôts ({activeWarehouses.length})
                </h2>
              </div>

              <div className="divide-y divide-slate-200">
                {warehouses.map((w) => (
                  <div key={w.warehouseId} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {w.name}{' '}
                        {w.isDefault && (
                          <span className="text-teal-700 font-normal">(Principal)</span>
                        )}
                      </div>
                      <div className="text-slate-500 font-mono">
                        {w.code} {w.location ? `· ${w.location}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
                {warehouses.length === 0 && (
                  <p className="py-3 text-xs text-slate-500">
                    Aucun dépôt configuré. Créez votre Dépôt Principal et vos annexes (chantier, magasin B…).
                  </p>
                )}
              </div>

              {canMutate && (
                <form
                  onSubmit={handleCreateWarehouse}
                  className="pt-3 border-t border-slate-200 space-y-2.5"
                >
                  <div className="text-xs font-medium text-slate-700">Ajouter un dépôt</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Nom (ex: Dépôt Chantier)"
                      value={whForm.name}
                      onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Code (DEP-02)"
                      value={whForm.code}
                      onChange={(e) => setWhForm({ ...whForm, code: e.target.value })}
                      className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Emplacement / Quartier"
                    value={whForm.location}
                    onChange={(e) => setWhForm({ ...whForm, location: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={whBusy}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Créer le dépôt
                  </button>
                </form>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Transfert de stock entre dépôts
              </h2>
            </div>

            {activeWarehouses.length < 2 ? (
              <div className="p-4 bg-slate-50 border border-dashed border-slate-200 rounded-lg text-xs text-slate-600">
                Créez au moins 2 dépôts actifs (ex : Dépôt Principal et Magasin Vitrine) pour transférer du stock entre emplacements.
              </div>
            ) : (
              <form onSubmit={handleTransfer} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Article à transférer
                  </label>
                  <select
                    value={trfProductId || products[0]?.productId || ''}
                    onChange={(e) => setTrfProductId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {products.map((p) => (
                      <option key={p.productId} value={p.productId}>
                        {p.sku} · {p.name} (Global : {p.stockQuantity} {p.unit})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Dépôt source (sortie)
                    </label>
                    <select
                      value={trfFromId || activeWarehouses[0]?.warehouseId || ''}
                      onChange={(e) => setTrfFromId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {activeWarehouses.map((w) => (
                        <option key={w.warehouseId} value={w.warehouseId}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Dépôt destination (entrée)
                    </label>
                    <select
                      value={trfToId || activeWarehouses[1]?.warehouseId || ''}
                      onChange={(e) => setTrfToId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {activeWarehouses.map((w) => (
                        <option key={w.warehouseId} value={w.warehouseId}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Quantité en unité de base
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      required
                      value={trfQty}
                      onChange={(e) => setTrfQty(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Motif
                    </label>
                    <input
                      type="text"
                      value={trfReason}
                      onChange={(e) => setTrfReason(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={trfBusy || !canMutate}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {trfBusy ? 'Transfert...' : 'Exécuter le transfert lié'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* 4. JOURNAL & ANNULATIONS TRACABLES */}
      {subTab === 'ledger' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filtrer par article, motif, BL, dépôt..."
                value={ledgerFilter}
                onChange={(e) => setLedgerFilter(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <span className="text-xs text-slate-500">
              Historique immuable — toute annulation génère une contre-passation.
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Article & Dépôt</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium text-right">Variation</th>
                  <th className="py-2.5 px-4 font-medium text-right">Nouveau stock</th>
                  <th className="py-2.5 px-4 font-medium">Motif / Référence / Opérateur</th>
                  <th className="py-2.5 px-4 font-medium text-right">Contre-passation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredMovements.map((m) => {
                  const prod = products.find((p) => p.productId === m.productId);
                  const canReverse =
                    canMutate &&
                    Boolean(prod) &&
                    m.type !== 'reversal' &&
                    m.type !== 'transfer';
                  return (
                    <tr key={m.movementId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{m.productName}</div>
                        {m.warehouseName && (
                          <div className="text-[11px] text-slate-500">{m.warehouseName}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono uppercase text-[11px] text-slate-600">
                        {m.type}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums ${
                          m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {m.newStock}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        <div>{m.reason}</div>
                        <div className="text-[11px] text-slate-400">
                          {m.actorName}
                          {m.referenceDocument ? ` · Réf ${m.referenceDocument}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {canReverse && prod ? (
                          <button
                            type="button"
                            disabled={revBusyId === m.movementId}
                            onClick={async () => {
                              setRevBusyId(m.movementId);
                              try {
                                await reverseStockMovement(
                                  tenant.tenantId,
                                  user,
                                  role,
                                  prod,
                                  m,
                                  'Annulation opérateur'
                                );
                                onNotice(`Contre-passation enregistrée pour ${m.productName}.`);
                              } catch (err) {
                                onNotice(
                                  err instanceof Error
                                    ? err.message
                                    : 'Impossible d’annuler ce mouvement de stock.'
                                );
                              } finally {
                                setRevBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-amber-800 border border-amber-200 rounded hover:bg-amber-50 disabled:opacity-50 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Annuler
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredMovements.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                      <AlertTriangle className="w-4 h-4 inline mr-1.5 text-slate-400" />
                      Aucun mouvement enregistré.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Scanner Caméra Réception Fournisseur */}
      {showRecScanner && (
        <BarcodeScannerModal
          title="Scanner une réception fournisseur"
          subtitle="Scannez les cartons ou articles livrés pour les ajouter au bon"
          summaryLabel={`Bon de réception (${recLines.length} ligne${recLines.length > 1 ? 's' : ''})`}
          summaryValue={formatXof(receptionTotalXof)}
          proceedLabel="Voir le bon"
          proceedDisabled={recLines.length === 0}
          onScanCode={handleReceptionScan}
          onCreateProductFromCode={
            allowBarcodeManage && onCreateProductFromCode
              ? (code) => {
                  setShowRecScanner(false);
                  onCreateProductFromCode(code);
                }
              : undefined
          }
          onLinkCodeToProduct={
            allowBarcodeManage
              ? (code) => {
                  setShowRecScanner(false);
                  setLinkingBarcode(code);
                }
              : undefined
          }
          onProceedToCheckout={() => setShowRecScanner(false)}
          onSearchFallback={(code) => {
            setShowRecScanner(false);
            setRecSearch(code);
          }}
          onClose={() => setShowRecScanner(false)}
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
            addProductToReception(updated, targetUnitId);
            onNotice(
              `Code « ${code} » lié à « ${updated.name} » et ajouté au bon de réception.`
            );
          }}
          onClose={() => setLinkingBarcode(null)}
        />
      )}
    </div>
  );
};

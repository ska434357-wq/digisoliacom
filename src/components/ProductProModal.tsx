import React, { useState } from 'react';
import { Layers, Plus, ScanBarcode, Tag, Trash2, X } from 'lucide-react';
import {
  PriceTier,
  Product,
  ProductUnitConversion,
  Warehouse,
  formatXof,
  sanitizeId,
} from '../types/digisolia';
import {
  HARDWARE_BASE_UNITS,
  HARDWARE_CATEGORIES,
  formatQty,
} from '../lib/quincaillerieEngine';
import { saveProduct } from '../services/digisoliaService';
import { unlockPosAudio } from '../lib/posAudio';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface ProductProModalProps {
  tenantId: string;
  initialProduct: Product | null;
  initialBarcode?: string;
  warehouses: Warehouse[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

export const ProductProModal: React.FC<ProductProModalProps> = ({
  tenantId,
  initialProduct,
  initialBarcode,
  warehouses,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(initialProduct);
  const cleanedInitialBarcode = (initialBarcode || '').trim();
  const suggestedSkuFromBarcode = cleanedInitialBarcode
    ? `ART-${cleanedInitialBarcode.slice(-6).toUpperCase().replace(/[^A-Z0-9-]/g, '')}`
    : '';

  const [name, setName] = useState(initialProduct?.name || '');
  const [sku, setSku] = useState(initialProduct?.sku || suggestedSkuFromBarcode);
  const [barcode, setBarcode] = useState(initialProduct?.barcode || cleanedInitialBarcode);
  const [scannerTarget, setScannerTarget] = useState<
    null | { kind: 'main' } | { kind: 'pack'; idx: number }
  >(null);
  const [brand, setBrand] = useState(initialProduct?.brand || '');
  const [category, setCategory] = useState(
    initialProduct?.category || HARDWARE_CATEGORIES[0]
  );
  const [unit, setUnit] = useState(initialProduct?.unit || HARDWARE_BASE_UNITS[0]);
  const [allowDecimal, setAllowDecimal] = useState(Boolean(initialProduct?.allowDecimal));
  const [purchasePriceXof, setPurchasePriceXof] = useState(
    initialProduct?.purchasePriceXof ?? 500
  );
  const [sellingPriceXof, setSellingPriceXof] = useState(
    initialProduct?.sellingPriceXof ?? 750
  );
  const [stockQuantity, setStockQuantity] = useState(initialProduct?.stockQuantity ?? 0);
  const [minStockAlert, setMinStockAlert] = useState(initialProduct?.minStockAlert ?? 10);
  const [active, setActive] = useState(initialProduct ? initialProduct.active : true);

  const [packUnits, setPackUnits] = useState<ProductUnitConversion[]>(
    initialProduct?.packUnits ? [...initialProduct.packUnits] : []
  );
  const [priceTiers, setPriceTiers] = useState<PriceTier[]>(
    initialProduct?.priceTiers ? [...initialProduct.priceTiers] : []
  );
  const [warehouseStocks, setWarehouseStocks] = useState<Record<string, number>>(
    initialProduct?.warehouseStocks ? { ...initialProduct.warehouseStocks } : {}
  );

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const marginXof = sellingPriceXof - purchasePriceXof;
  const marginPct =
    sellingPriceXof > 0 ? Math.round((marginXof / sellingPriceXof) * 100) : 0;

  const addPackUnit = () => {
    if (packUnits.length >= 8) return;
    setPackUnits((prev) => [
      ...prev,
      {
        unitId: sanitizeId('u', `pack_${prev.length + 1}`),
        unitName: prev.length === 0 ? 'Paquet' : 'Carton',
        factor: prev.length === 0 ? 10 : 100,
        barcode: '',
        sellingPriceXof: undefined,
        purchaseAllowed: true,
        saleAllowed: true,
      },
    ]);
  };

  const updatePackUnit = (
    idx: number,
    patch: Partial<ProductUnitConversion>
  ) => {
    setPackUnits((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    );
  };

  const addPriceTier = () => {
    if (priceTiers.length >= 6) return;
    const lastMin = priceTiers[priceTiers.length - 1]?.minQtyBase || 10;
    setPriceTiers((prev) => [
      ...prev,
      {
        minQtyBase: lastMin * 5,
        unitPriceXof: Math.max(0, Math.round(sellingPriceXof * 0.9)),
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    for (const pu of packUnits) {
      if (!pu.unitName.trim()) {
        setErrorMsg('Chaque conditionnement doit avoir un nom d’unité.');
        return;
      }
      if (!Number.isFinite(Number(pu.factor)) || Number(pu.factor) <= 0) {
        setErrorMsg(
          `Le facteur de conversion pour « ${pu.unitName} » doit être strictement positif.`
        );
        return;
      }
    }

    for (const pt of priceTiers) {
      if (!Number.isFinite(Number(pt.minQtyBase)) || Number(pt.minQtyBase) <= 0) {
        setErrorMsg('Chaque palier de prix doit avoir une quantité minimale > 0.');
        return;
      }
    }

    const safePurchase = Number(purchasePriceXof);
    const safeSelling = Number(sellingPriceXof);
    const safeStock = Number(stockQuantity);
    const safeMinStock = Number(minStockAlert);
    if (
      !Number.isFinite(safePurchase) ||
      safePurchase < 0 ||
      !Number.isFinite(safeSelling) ||
      safeSelling < 0 ||
      !Number.isFinite(safeStock) ||
      safeStock < 0 ||
      !Number.isFinite(safeMinStock) ||
      safeMinStock < 0
    ) {
      setErrorMsg('Les prix et quantités doivent être des nombres valides positifs ou nuls.');
      return;
    }

    setSaving(true);
    try {
      const productId = isEdit
        ? initialProduct!.productId
        : sanitizeId('prod', sku || name);

      // Si des dépôts existent : affecter au dépôt par défaut en création,
      // ou reporter l'écart de stock global sur le dépôt par défaut en édition.
      let finalWhStocks = { ...warehouseStocks };
      const defaultWh = warehouses.find((w) => w.isDefault) || warehouses[0];
      if (!isEdit && defaultWh && Object.keys(finalWhStocks).length === 0 && safeStock > 0) {
        finalWhStocks = { [defaultWh.warehouseId]: safeStock };
      } else if (
        isEdit &&
        initialProduct &&
        defaultWh &&
        Object.keys(finalWhStocks).length > 0 &&
        safeStock !== initialProduct.stockQuantity
      ) {
        const delta = safeStock - initialProduct.stockQuantity;
        const currentDefaultStock = Number(finalWhStocks[defaultWh.warehouseId] || 0);
        finalWhStocks[defaultWh.warehouseId] = Math.max(0, currentDefaultStock + delta);
      }

      await saveProduct(
        tenantId,
        {
          productId,
          name: name.trim(),
          sku: sku.trim(),
          barcode: barcode.trim(),
          brand: brand.trim(),
          category: category.trim(),
          unit: unit.trim(),
          allowDecimal,
          purchasePriceXof: safePurchase,
          sellingPriceXof: safeSelling,
          stockQuantity: safeStock,
          minStockAlert: safeMinStock,
          packUnits,
          priceTiers,
          warehouseStocks: finalWhStocks,
          active,
        },
        isEdit
      );
      onSaved(
        isEdit
          ? `Fiche « ${name.trim()} » mise à jour.`
          : `Article « ${name.trim()} » ajouté au catalogue.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h3 className="text-base font-display font-bold text-slate-900">
              {isEdit ? `Modifier · ${initialProduct?.name}` : 'Nouvelle fiche article'}
            </h3>
            <p className="text-xs text-slate-500">
              Unité de stock de référence, conditionnements gros/détail et paliers tarifaires.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-6">
          {errorMsg && (
            <div className="p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {errorMsg}
            </div>
          )}

          {/* Section 1: Identification & Unité de référence */}
          <div className="space-y-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              1. Identification & unité de référence
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Désignation de l’article
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  placeholder="Ex: Vis à bois 5×50 mm acier zingué"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Référence SKU
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  placeholder="VIS-5X50"
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Code-barres principal (EAN)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={64}
                    placeholder="Scanner ou saisir..."
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      unlockPosAudio();
                      setScannerTarget({ kind: 'main' });
                    }}
                    title="Scanner le code-barres avec la caméra du téléphone"
                    aria-label="Scanner le code-barres principal"
                    className="p-2 text-teal-700 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer shrink-0"
                  >
                    <ScanBarcode className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Marque / Fabricant
                </label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="INGCO, CIMAF, Sika..."
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catégorie / Rayon
                </label>
                <select
                  value={
                    HARDWARE_CATEGORIES.includes(category as (typeof HARDWARE_CATEGORIES)[number])
                      ? category
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') setCategory(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {HARDWARE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  {!HARDWARE_CATEGORIES.includes(
                    category as (typeof HARDWARE_CATEGORIES)[number]
                  ) && <option value="__custom__">{category}</option>}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unité de stock de référence (la plus petite)
                </label>
                <select
                  value={
                    HARDWARE_BASE_UNITS.includes(unit as (typeof HARDWARE_BASE_UNITS)[number])
                      ? unit
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') setUnit(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {HARDWARE_BASE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                  {!HARDWARE_BASE_UNITS.includes(
                    unit as (typeof HARDWARE_BASE_UNITS)[number]
                  ) && <option value="__custom__">{unit}</option>}
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowDecimal}
                  onChange={(e) => setAllowDecimal(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Autoriser quantités décimales (coupe / poids : 1,5 m, 0,75 kg)</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Article actif en caisse</span>
              </label>
            </div>
          </div>

          {/* Section 2: Prix & Stock de référence */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                2. Tarifs & stock (par {unit})
              </div>
              <span className="text-xs font-mono text-slate-600 tabular-nums">
                Marge unitaire :{' '}
                <strong className={marginXof >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                  {formatXof(marginXof)} ({marginPct}%)
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Coût d’achat ({unit})
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={purchasePriceXof}
                  onChange={(e) => setPurchasePriceXof(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Prix vente détail ({unit})
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={sellingPriceXof}
                  onChange={(e) => setSellingPriceXof(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Stock total ({unit})
                </label>
                <input
                  type="number"
                  min={0}
                  step={allowDecimal ? 'any' : 1}
                  required
                  value={stockQuantity}
                  onChange={(e) => setStockQuantity(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Seuil alerte ({unit})
                </label>
                <input
                  type="number"
                  min={0}
                  step={allowDecimal ? 'any' : 1}
                  required
                  value={minStockAlert}
                  onChange={(e) => setMinStockAlert(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Multi-unités & Conversions */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-teal-700" />
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    3. Conditionnements & conversions multi-unités
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Ex : 1 Paquet = 100 {unit}, 1 Carton = 1 000 {unit}, 1 Rouleau = 100 {unit}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={packUnits.length >= 8}
                onClick={addPackUnit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter une unité
              </button>
            </div>

            {packUnits.length > 0 ? (
              <div className="space-y-2.5">
                {packUnits.map((pu, idx) => (
                  <div
                    key={pu.unitId || idx}
                    className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Nom conditionnement
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={24}
                          placeholder="Paquet, Carton, Sac 50kg..."
                          value={pu.unitName}
                          onChange={(e) => updatePackUnit(idx, { unitName: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Contient ({unit})
                        </label>
                        <input
                          type="number"
                          required
                          min={0.001}
                          step="any"
                          value={pu.factor}
                          onChange={(e) =>
                            updatePackUnit(idx, { factor: Number(e.target.value) })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Prix vente pack (XOF)
                        </label>
                        <input
                          type="number"
                          min={0}
                          placeholder={String(Math.round(sellingPriceXof * (pu.factor || 1)))}
                          value={pu.sellingPriceXof ?? ''}
                          onChange={(e) =>
                            updatePackUnit(idx, {
                              sellingPriceXof:
                                e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Code-barres unité
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            maxLength={64}
                            placeholder="EAN pack"
                            value={pu.barcode || ''}
                            onChange={(e) => updatePackUnit(idx, { barcode: e.target.value })}
                            className="flex-1 min-w-0 px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              unlockPosAudio();
                              setScannerTarget({ kind: 'pack', idx });
                            }}
                            title="Scanner le code-barres de ce conditionnement"
                            aria-label="Scanner le code-barres du conditionnement"
                            className="p-1.5 text-teal-700 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer shrink-0"
                          >
                            <ScanBarcode className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setPackUnits((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Retirer ce conditionnement"
                          className="p-1.5 text-rose-700 hover:bg-rose-50 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span className="font-mono">
                        1 {pu.unitName || 'Unité'} = {formatQty(pu.factor || 0, unit)}
                      </span>
                      <div className="flex items-center gap-4">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pu.purchaseAllowed}
                            onChange={(e) =>
                              updatePackUnit(idx, { purchaseAllowed: e.target.checked })
                            }
                            className="w-3.5 h-3.5 accent-teal-700"
                          />
                          <span>Achat fournisseur</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pu.saleAllowed}
                            onChange={(e) =>
                              updatePackUnit(idx, { saleAllowed: e.target.checked })
                            }
                            className="w-3.5 h-3.5 accent-teal-700"
                          />
                          <span>Vente caisse</span>
                        </label>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-3">
                Aucun conditionnement configuré. Vente et achat uniquement en « {unit} ».
              </div>
            )}
          </div>

          {/* Section 4: Paliers de prix par quantité (Gros / Demi-gros) */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-teal-700" />
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    4. Paliers de prix par quantité (gros / demi-gros)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Prix unitaire en {unit} appliqué automatiquement en caisse selon le volume commandé.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={priceTiers.length >= 6}
                onClick={addPriceTier}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter un palier
              </button>
            </div>

            {priceTiers.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {priceTiers.map((tier, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <div className="flex-1">
                      <label className="block text-[10px] text-slate-500">
                        À partir de ({unit})
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="any"
                        value={tier.minQtyBase}
                        onChange={(e) =>
                          setPriceTiers((prev) =>
                            prev.map((t, i) =>
                              i === idx ? { ...t, minQtyBase: Number(e.target.value) } : t
                            )
                          )
                        }
                        className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded tabular-nums"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="block text-[10px] text-slate-500">
                        Prix / {unit} (XOF)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={tier.unitPriceXof}
                        onChange={(e) =>
                          setPriceTiers((prev) =>
                            prev.map((t, i) =>
                              i === idx ? { ...t, unitPriceXof: Number(e.target.value) } : t
                            )
                          )
                        }
                        className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPriceTiers((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 text-rose-700 hover:bg-rose-50 rounded cursor-pointer mt-3"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Enregistrement...' : isEdit ? 'Mettre à jour la fiche' : 'Créer l’article'}
            </button>
          </div>
        </form>
      </div>

      {scannerTarget && (
        <BarcodeScannerModal
          mode="capture"
          title={
            scannerTarget.kind === 'main'
              ? 'Scanner le code-barres produit'
              : 'Scanner le code-barres du pack'
          }
          subtitle="Le code capturé remplira automatiquement la fiche article"
          onCaptureCode={(code) => {
            const cleaned = code.trim().slice(0, 64);
            if (scannerTarget.kind === 'main') {
              setBarcode(cleaned);
              if (!sku.trim()) {
                const suffix = cleaned
                  .slice(-6)
                  .toUpperCase()
                  .replace(/[^A-Z0-9-]/g, '');
                if (suffix) setSku(`ART-${suffix}`);
              }
            } else {
              updatePackUnit(scannerTarget.idx, { barcode: cleaned });
            }
            setScannerTarget(null);
          }}
          onClose={() => setScannerTarget(null)}
        />
      )}
    </div>
  );
};

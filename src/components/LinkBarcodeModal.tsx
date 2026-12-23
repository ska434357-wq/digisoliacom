import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Link2,
  Plus,
  ScanBarcode,
  Search,
  X,
} from 'lucide-react';
import { Product, formatXof } from '../types/digisolia';
import { linkBarcodeToProduct } from '../services/digisoliaService';

interface LinkBarcodeModalProps {
  tenantId: string;
  barcode: string;
  products: Product[];
  title?: string;
  subtitle?: string;
  /** Si fourni, affiche un bouton rapide pour créer un nouvel article avec ce code */
  onCreateNew?: (barcode: string) => void;
  /** Appelé une fois le code lié en base de données */
  onLinked: (updatedProduct: Product, barcode: string, targetUnitId?: string) => void;
  onClose: () => void;
}

export const LinkBarcodeModal: React.FC<LinkBarcodeModalProps> = ({
  tenantId,
  barcode,
  products,
  title,
  subtitle,
  onCreateNew,
  onLinked,
  onClose,
}) => {
  const cleanedCode = barcode.trim();
  const [search, setSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [targetUnitId, setTargetUnitId] = useState<string>('base');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const codeOwner = useMemo(() => {
    const q = cleanedCode.toLowerCase();
    if (!q) return null;
    for (const p of products) {
      if ((p.barcode || '').trim().toLowerCase() === q) {
        return { product: p, unitLabel: p.unit };
      }
      const pack = (p.packUnits || []).find(
        (u) => (u.barcode || '').trim().toLowerCase() === q
      );
      if (pack) {
        return { product: p, unitLabel: pack.unitName };
      }
    }
    return null;
  }, [cleanedCode, products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? products.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            (p.barcode || '').toLowerCase().includes(q) ||
            (p.brand || '').toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
        )
      : products;
    return list.slice(0, 40);
  }, [products, search]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.productId === selectedProductId) || null,
    [products, selectedProductId]
  );

  const selectedPackUnit = useMemo(() => {
    if (!selectedProduct || targetUnitId === 'base') return null;
    return (selectedProduct.packUnits || []).find((u) => u.unitId === targetUnitId) || null;
  }, [selectedProduct, targetUnitId]);

  const existingBarcodeOnTarget = selectedProduct
    ? targetUnitId === 'base'
      ? (selectedProduct.barcode || '').trim()
      : (selectedPackUnit?.barcode || '').trim()
    : '';

  const handleSelectProduct = (product: Product) => {
    setSelectedProductId(product.productId);
    setTargetUnitId('base');
    setErrorMsg(null);
  };

  const handleConfirmLink = async () => {
    if (!selectedProduct || !cleanedCode) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const updated = await linkBarcodeToProduct(
        tenantId,
        selectedProduct,
        cleanedCode,
        targetUnitId === 'base' ? undefined : targetUnitId
      );
      onLinked(updated, cleanedCode, targetUnitId === 'base' ? undefined : targetUnitId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de lier ce code-barres à l’article sélectionné.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/65 p-0 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-display font-bold text-slate-900 truncate">
                {title || 'Code-barres non reconnu'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {subtitle || 'Créez un nouvel article ou liez ce code à un produit existant'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Scanned code banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 min-w-0">
              <ScanBarcode className="w-4 h-4 text-slate-500 shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide font-medium text-slate-500">
                  Code scanné
                </div>
                <div className="text-sm font-mono font-bold text-slate-900 truncate">
                  {cleanedCode}
                </div>
              </div>
            </div>
            {onCreateNew && (
              <button
                type="button"
                onClick={() => onCreateNew(cleanedCode)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Nouvel article
              </button>
            )}
          </div>

          {codeOwner && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Ce code est déjà rattaché à <strong>{codeOwner.product.name}</strong> (
                {codeOwner.unitLabel}).
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
              {errorMsg}
            </div>
          )}

          {/* Search existing product */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Lier à un article existant
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher par nom, SKU, marque ou rayon..."
                className="w-full pl-8 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto bg-white">
              {filteredProducts.map((p) => {
                const isSelected = p.productId === selectedProductId;
                return (
                  <button
                    key={p.productId}
                    type="button"
                    onClick={() => handleSelectProduct(p)}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected ? 'bg-teal-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {p.name}
                        {!p.active && (
                          <span className="ml-1.5 text-[10px] font-medium text-amber-700">
                            (Inactif)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">
                        {p.sku} · {formatXof(p.sellingPriceXof)}/{p.unit}
                        {p.barcode ? ` · Code : ${p.barcode}` : ' · Sans code-barres'}
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
              {filteredProducts.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  Aucun article ne correspond à « {search} ».
                </div>
              )}
            </div>
          </div>

          {/* Target unit selector if selected product has packUnits */}
          {selectedProduct && (selectedProduct.packUnits || []).length > 0 && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                Unité à associer à ce code-barres
              </label>
              <select
                value={targetUnitId}
                onChange={(e) => setTargetUnitId(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="base">
                  Unité de base : {selectedProduct.unit}
                  {selectedProduct.barcode ? ` (actuel : ${selectedProduct.barcode})` : ''}
                </option>
                {(selectedProduct.packUnits || []).map((pu) => (
                  <option key={pu.unitId} value={pu.unitId}>
                    Conditionnement : {pu.unitName} (×{pu.factor} {selectedProduct.unit})
                    {pu.barcode ? ` (actuel : ${pu.barcode})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedProduct &&
            existingBarcodeOnTarget &&
            existingBarcodeOnTarget.toLowerCase() !== cleanedCode.toLowerCase() && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  L’ancien code <strong className="font-mono">{existingBarcodeOnTarget}</strong>{' '}
                  sera remplacé par <strong className="font-mono">{cleanedCode}</strong>.
                </span>
              </div>
            )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={!selectedProduct || saving}
            onClick={handleConfirmLink}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            {saving ? 'Liaison...' : 'Lier ce code'}
          </button>
        </div>
      </div>
    </div>
  );
};

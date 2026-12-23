import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { Product, TenantRole, Warehouse, sanitizeId } from '../types/digisolia';
import { bulkImportProducts } from '../services/digisoliaService';

interface CsvImportModalProps {
  tenantId: string;
  tenantSlug: string;
  user: User;
  role: TenantRole;
  existingProducts: Product[];
  warehouses: Warehouse[];
  onClose: () => void;
  onImported: (message: string) => void;
}

interface ParsedCsvRow {
  sku: string;
  name: string;
  category: string;
  unit: string;
  purchasePriceXof: number;
  sellingPriceXof: number;
  stockQuantity: number;
  minStockAlert: number;
  barcode: string;
  brand: string;
  allowDecimal: boolean;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseCsvNum(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const cleaned = raw.replace(/[\s\u00A0\u202F]+/g, '').replace(',', '.');
  if (!cleaned) return fallback;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  tenantId,
  tenantSlug,
  user,
  role,
  existingProducts,
  warehouses,
  onClose,
  onImported,
}) => {
  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedRows = useMemo<ParsedCsvRow[]>(() => {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];

    const firstLine = lines[0];
    const delimiter = firstLine.includes(';') ? ';' : ',';
    const hasHeader =
      firstLine.toLowerCase().includes('sku') ||
      firstLine.toLowerCase().includes('nom') ||
      firstLine.toLowerCase().includes('name');
    const dataLines = hasHeader ? lines.slice(1) : lines;

    const rows: ParsedCsvRow[] = [];
    for (const line of dataLines) {
      const cols = splitCsvLine(line, delimiter);
      if (cols.length < 2) continue;
      const sku = (cols[0] || '').trim().slice(0, 40);
      const name = (cols[1] || '').trim().slice(0, 120);
      if (!sku || !name) continue;
      const category = (cols[2] || 'Autre').trim().slice(0, 60);
      const unit = (cols[3] || 'Pièce').trim().slice(0, 24);
      const purchasePriceXof = Math.max(0, parseCsvNum(cols[4], 0));
      const sellingPriceXof = Math.max(0, parseCsvNum(cols[5], 0));
      const stockQuantity = Math.max(0, parseCsvNum(cols[6], 0));
      const minStockAlert = Math.max(0, parseCsvNum(cols[7], 5));
      const barcode = (cols[8] || '').trim().slice(0, 64);
      const brand = (cols[9] || '').trim().slice(0, 80);
      const decRaw = (cols[10] || '').toLowerCase();
      const allowDecimal = decRaw === '1' || decRaw === 'true' || decRaw === 'oui';

      rows.push({
        sku,
        name,
        category,
        unit,
        purchasePriceXof,
        sellingPriceXof,
        stockQuantity,
        minStockAlert,
        barcode,
        brand,
        allowDecimal,
      });
    }
    return rows;
  }, [rawText]);

  const skuToExistingId = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of existingProducts) {
      map.set(p.sku.trim().toLowerCase(), p.productId);
    }
    return map;
  }, [existingProducts]);

  const downloadTemplate = () => {
    const header =
      'sku;name;category;unit;purchasePrice;sellingPrice;stock;minStock;barcode;brand;allowDecimal';
    const samples = [
      'VIS-6X60;Vis bois 6x60mm acier;Visserie & Fixation;Pièce;18;35;2500;200;6180001000991;INGCO;non',
      'CAB-3X15;Câble souple 3x1,5mm2;Câbles & Électricité;Mètre;550;750;300;40;6180002000881;Nexans;oui',
      'DIS-230;Disque diamant 230mm;Outillage & Machines;Pièce;3500;5000;25;5;6180003000771;Bosch;non',
    ];
    const blob = new Blob([[header, ...samples].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modele-catalogue-${tenantSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  };

  const handleImport = async () => {
    if (parsedRows.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const existingIds = new Set(existingProducts.map((p) => p.productId));
      const defaultWhId =
        warehouses.find((w) => w.isDefault)?.warehouseId || warehouses[0]?.warehouseId;

      const payload = parsedRows.map((row) => {
        const existingId = skuToExistingId.get(row.sku.toLowerCase());
        const productId = existingId || sanitizeId('prod', row.sku);
        return {
          productId,
          name: row.name,
          sku: row.sku,
          barcode: row.barcode,
          brand: row.brand,
          category: row.category,
          unit: row.unit,
          allowDecimal: row.allowDecimal,
          purchasePriceXof: row.purchasePriceXof,
          sellingPriceXof: row.sellingPriceXof,
          stockQuantity: row.stockQuantity,
          minStockAlert: row.minStockAlert,
          warehouseStocks: defaultWhId ? { [defaultWhId]: row.stockQuantity } : {},
          active: true,
        };
      });

      const res = await bulkImportProducts(tenantId, user, role, payload, existingIds);
      onImported(
        `Import CSV terminé : ${res.createdCount} article(s) créé(s), ${res.updatedCount} mis à jour.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Échec de l’import CSV.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-teal-700" />
            <div>
              <h3 className="text-base font-display font-bold text-slate-900">
                Import massif de catalogue (CSV)
              </h3>
              <p className="text-xs text-slate-500">
                Importez jusqu’à 20 000 références par lots sécurisés (séparateur « ; » ou « , »).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Charger un fichier .csv</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-white border border-teal-200 rounded-lg hover:bg-teal-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Télécharger modèle CSV
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Aperçu / Collage direct CSV (sku;nom;catégorie;unité;achat;vente;stock;seuil;code-barres;marque;décimal)
            </label>
            <textarea
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="VIS-6X60;Vis bois 6x60mm;Visserie & Fixation;Pièce;18;35;2500;200;6180001000991;INGCO;non"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>

          {parsedRows.length > 0 && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-700 tabular-nums">
                {parsedRows.length} ligne(s) prête(s) à importer (affichage des 5 premières)
              </div>
              <div className="divide-y divide-slate-200 text-xs">
                {parsedRows.slice(0, 5).map((r, i) => (
                  <div key={`${r.sku}_${i}`} className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-slate-500 mr-2">{r.sku}</span>
                      <span className="font-medium text-slate-900">{r.name}</span>
                    </div>
                    <span className="font-mono text-slate-600 shrink-0 tabular-nums">
                      {r.stockQuantity} {r.unit} · {r.sellingPriceXof} F
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={parsedRows.length === 0 || busy}
            onClick={handleImport}
            className="px-5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer tabular-nums"
          >
            {busy ? 'Import en cours...' : `Importer ${parsedRows.length} référence(s)`}
          </button>
        </div>
      </div>
    </div>
  );
};

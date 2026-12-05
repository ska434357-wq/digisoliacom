import { PriceTier, Product, ProductUnitConversion } from '../types/digisolia';

export const HARDWARE_BASE_UNITS = [
  'Pièce',
  'Mètre',
  'Kg',
  'Litre',
  'M²',
  'Boîte',
  'Paquet',
  'Sac',
  'Carton',
  'Rouleau',
  'Bidon',
  'Barre',
] as const;

export const HARDWARE_CATEGORIES = [
  'Visserie & Fixation',
  'Câbles & Électricité',
  'Plomberie & PVC',
  'Ciment & Gros œuvre',
  'Peinture & Finitions',
  'Outillage & Machines',
  'Carrelage & Revêtements',
  'Serrurerie & Ferronnerie',
  'Alimentation',
  'Épicerie',
  'Boissons',
  'Hygiène',
  'Autre',
] as const;

export interface ResolvedUnitOption {
  unitId: string;
  unitName: string;
  factor: number;
  isBase: boolean;
  barcode?: string;
  explicitSellingPriceXof?: number;
  purchaseAllowed: boolean;
  saleAllowed: boolean;
}

export function roundQty(value: number, allowDecimal = false): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (!allowDecimal) return Math.round(value);
  return Math.round(value * 1000) / 1000;
}

export function convertToBaseQuantity(
  quantity: number,
  factor: number,
  allowDecimal = false
): number {
  if (!Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(factor) || factor <= 0) {
    throw new Error('Quantité ou facteur de conversion invalide');
  }
  return roundQty(quantity * factor, allowDecimal || factor % 1 !== 0);
}

export function getProductUnitOptions(
  product: Product,
  mode: 'sale' | 'purchase' | 'all' = 'all'
): ResolvedUnitOption[] {
  const baseUnitName = (product.unit || 'Pièce').trim() || 'Pièce';
  const baseOption: ResolvedUnitOption = {
    unitId: 'base',
    unitName: baseUnitName,
    factor: 1,
    isBase: true,
    barcode: product.barcode,
    explicitSellingPriceXof: product.sellingPriceXof,
    purchaseAllowed: true,
    saleAllowed: true,
  };

  const packs = (product.packUnits || [])
    .filter((u) => u && u.unitName && Number(u.factor) > 0)
    .filter((u) => {
      if (mode === 'sale') return u.saleAllowed !== false;
      if (mode === 'purchase') return u.purchaseAllowed !== false;
      return true;
    })
    .map((u) => ({
      unitId: u.unitId,
      unitName: u.unitName,
      factor: Number(u.factor),
      isBase: false,
      barcode: u.barcode,
      explicitSellingPriceXof:
        typeof u.sellingPriceXof === 'number' && u.sellingPriceXof > 0
          ? u.sellingPriceXof
          : undefined,
      purchaseAllowed: u.purchaseAllowed !== false,
      saleAllowed: u.saleAllowed !== false,
    }));

  return [baseOption, ...packs];
}

export function resolveTieredBaseUnitPrice(
  baseSellingPriceXof: number,
  totalBaseQty: number,
  priceTiers?: PriceTier[]
): number {
  if (!priceTiers || priceTiers.length === 0) return baseSellingPriceXof;
  const eligible = priceTiers
    .filter((t) => Number(t.minQtyBase) > 0 && Number(t.unitPriceXof) >= 0 && totalBaseQty >= t.minQtyBase)
    .sort((a, b) => b.minQtyBase - a.minQtyBase);
  return eligible.length > 0 ? eligible[0].unitPriceXof : baseSellingPriceXof;
}

export function resolveEffectiveSaleUnitPrice(
  product: Product,
  unitOption: ResolvedUnitOption,
  quantityInUnit: number
): { unitPriceXof: number; tierApplied: boolean; baseEquivalentPriceXof: number } {
  const totalBaseQty = roundQty(quantityInUnit * unitOption.factor, true);
  const tieredBasePrice = resolveTieredBaseUnitPrice(
    product.sellingPriceXof,
    totalBaseQty,
    product.priceTiers
  );
  const tierApplied = tieredBasePrice < product.sellingPriceXof;

  if (
    !unitOption.isBase &&
    typeof unitOption.explicitSellingPriceXof === 'number' &&
    unitOption.explicitSellingPriceXof > 0
  ) {
    // If wholesale quantity tier beats explicit package price, pick whichever gives consistent volume discount only if lower
    const tierPackPrice = Math.round(tieredBasePrice * unitOption.factor);
    const chosen = tierApplied && tierPackPrice < unitOption.explicitSellingPriceXof
      ? tierPackPrice
      : unitOption.explicitSellingPriceXof;
    return {
      unitPriceXof: Math.round(chosen),
      tierApplied: tierApplied && tierPackPrice < unitOption.explicitSellingPriceXof,
      baseEquivalentPriceXof: Math.round(chosen / unitOption.factor),
    };
  }

  const computed = Math.round(tieredBasePrice * unitOption.factor);
  return {
    unitPriceXof: computed,
    tierApplied,
    baseEquivalentPriceXof: tieredBasePrice,
  };
}

export function computeWeightedAverageCost(
  currentBaseQty: number,
  currentBaseCostXof: number,
  receivedBaseQty: number,
  receivedBaseUnitCostXof: number
): number {
  const safeCurQty = Math.max(0, currentBaseQty);
  const safeRecQty = Math.max(0, receivedBaseQty);
  const totalQty = safeCurQty + safeRecQty;
  if (totalQty <= 0) return Math.max(0, Math.round(receivedBaseUnitCostXof));
  const totalVal = safeCurQty * Math.max(0, currentBaseCostXof) + safeRecQty * Math.max(0, receivedBaseUnitCostXof);
  return Math.round(totalVal / totalQty);
}

export function formatQty(val: number, unitName?: string): string {
  const safe = Number.isFinite(val) ? val : 0;
  const formatted = new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 3,
  }).format(safe);
  return unitName ? `${formatted} ${unitName}` : formatted;
}

/**
 * Formats base stock cleanly with largest packaging equivalent for hardware store staff.
 * Example: 5500 Pièce with Carton (1000) & Paquet (100) -> "5 Carton + 5 Paquet"
 */
export function formatPackagingSummary(product: Product, qtyOverride?: number): string {
  const qty = typeof qtyOverride === 'number' ? qtyOverride : product.stockQuantity;
  const packs = (product.packUnits || [])
    .filter((u) => u.factor > 1)
    .sort((a, b) => b.factor - a.factor);

  if (packs.length === 0 || qty <= 0) {
    return formatQty(qty, product.unit);
  }

  let rem = qty;
  const parts: string[] = [];
  for (const p of packs) {
    const count = Math.floor(rem / p.factor);
    if (count > 0) {
      parts.push(`${count} ${p.unitName}`);
      rem = roundQty(rem - count * p.factor, Boolean(product.allowDecimal));
    }
  }
  if (rem > 0) {
    parts.push(formatQty(rem, product.unit));
  }
  return parts.join(' + ');
}

export function getWarehouseProductStock(product: Product, warehouseId?: string): number {
  if (!warehouseId || !product.warehouseStocks) {
    return product.stockQuantity;
  }
  if (typeof product.warehouseStocks[warehouseId] === 'number') {
    return product.warehouseStocks[warehouseId];
  }
  // If warehouseStocks map exists for other depots, missing depot has 0
  return Object.keys(product.warehouseStocks).length > 0 ? 0 : product.stockQuantity;
}

export interface HardwareStarterTemplate {
  productId: string;
  name: string;
  sku: string;
  barcode: string;
  brand: string;
  category: string;
  unit: string;
  allowDecimal: boolean;
  purchasePriceXof: number;
  sellingPriceXof: number;
  stockQuantity: number;
  minStockAlert: number;
  packUnits: ProductUnitConversion[];
  priceTiers: PriceTier[];
}

export function getHardwareStarterTemplates(): HardwareStarterTemplate[] {
  return [
    {
      productId: 'hw_vis_5x50',
      name: 'Vis à bois 5×50 mm acier zingué',
      sku: 'VIS-5X50',
      barcode: '6180001000011',
      brand: 'INGCO',
      category: 'Visserie & Fixation',
      unit: 'Pièce',
      allowDecimal: false,
      purchasePriceXof: 12,
      sellingPriceXof: 25,
      stockQuantity: 5500,
      minStockAlert: 500,
      packUnits: [
        {
          unitId: 'paquet',
          unitName: 'Paquet',
          factor: 100,
          barcode: '6180001000028',
          sellingPriceXof: 2000,
          purchaseAllowed: true,
          saleAllowed: true,
        },
        {
          unitId: 'carton',
          unitName: 'Carton',
          factor: 1000,
          barcode: '6180001000035',
          sellingPriceXof: 17500,
          purchaseAllowed: true,
          saleAllowed: true,
        },
      ],
      priceTiers: [
        { minQtyBase: 100, unitPriceXof: 20 },
        { minQtyBase: 1000, unitPriceXof: 17 },
      ],
    },
    {
      productId: 'hw_cable_2x25',
      name: 'Câble électrique souple 2×2,5 mm²',
      sku: 'CAB-2X25',
      barcode: '6180002000018',
      brand: 'Nexans',
      category: 'Câbles & Électricité',
      unit: 'Mètre',
      allowDecimal: true,
      purchasePriceXof: 480,
      sellingPriceXof: 650,
      stockQuantity: 465,
      minStockAlert: 50,
      packUnits: [
        {
          unitId: 'rouleau',
          unitName: 'Rouleau',
          factor: 100,
          barcode: '6180002000025',
          sellingPriceXof: 58000,
          purchaseAllowed: true,
          saleAllowed: true,
        },
      ],
      priceTiers: [{ minQtyBase: 50, unitPriceXof: 600 }],
    },
    {
      productId: 'hw_ciment_425',
      name: 'Ciment CIMAF CPJ 42.5',
      sku: 'CIM-425',
      barcode: '6180003000015',
      brand: 'CIMAF',
      category: 'Ciment & Gros œuvre',
      unit: 'Kg',
      allowDecimal: true,
      purchasePriceXof: 105,
      sellingPriceXof: 130,
      stockQuantity: 4500,
      minStockAlert: 500,
      packUnits: [
        {
          unitId: 'sac_50kg',
          unitName: 'Sac 50 kg',
          factor: 50,
          barcode: '6180003000022',
          sellingPriceXof: 5600,
          purchaseAllowed: true,
          saleAllowed: true,
        },
        {
          unitId: 'tonne',
          unitName: 'Tonne (20 sacs)',
          factor: 1000,
          sellingPriceXof: 108000,
          purchaseAllowed: true,
          saleAllowed: true,
        },
      ],
      priceTiers: [{ minQtyBase: 500, unitPriceXof: 110 }],
    },
    {
      productId: 'hw_pvc_100',
      name: 'Tuyau PVC évacuation Ø100 mm',
      sku: 'PVC-100',
      barcode: '6180004000012',
      brand: 'FasoPlast',
      category: 'Plomberie & PVC',
      unit: 'Mètre',
      allowDecimal: true,
      purchasePriceXof: 850,
      sellingPriceXof: 1200,
      stockQuantity: 180,
      minStockAlert: 24,
      packUnits: [
        {
          unitId: 'barre_4m',
          unitName: 'Barre 4m',
          factor: 4,
          barcode: '6180004000029',
          sellingPriceXof: 4400,
          purchaseAllowed: true,
          saleAllowed: true,
        },
      ],
      priceTiers: [{ minQtyBase: 40, unitPriceXof: 1050 }],
    },
    {
      productId: 'hw_peinture_blc',
      name: 'Peinture acrylique façade Blanc Mat',
      sku: 'PEI-BLC',
      barcode: '6180005000019',
      brand: 'Sika / Astral',
      category: 'Peinture & Finitions',
      unit: 'Litre',
      allowDecimal: true,
      purchasePriceXof: 1300,
      sellingPriceXof: 1800,
      stockQuantity: 240,
      minStockAlert: 40,
      packUnits: [
        {
          unitId: 'seau_20l',
          unitName: 'Seau 20L',
          factor: 20,
          barcode: '6180005000026',
          sellingPriceXof: 32000,
          purchaseAllowed: true,
          saleAllowed: true,
        },
      ],
      priceTiers: [],
    },
    {
      productId: 'hw_clou_70',
      name: 'Pointes / Clous 7 cm charpente',
      sku: 'CLO-070',
      barcode: '6180006000016',
      brand: 'Standard',
      category: 'Visserie & Fixation',
      unit: 'Pièce',
      allowDecimal: false,
      purchasePriceXof: 8,
      sellingPriceXof: 15,
      stockQuantity: 8000,
      minStockAlert: 1000,
      packUnits: [
        {
          unitId: 'paquet_200',
          unitName: 'Paquet 200',
          factor: 200,
          sellingPriceXof: 2500,
          purchaseAllowed: true,
          saleAllowed: true,
        },
        {
          unitId: 'carton_2000',
          unitName: 'Carton 2000',
          factor: 2000,
          sellingPriceXof: 22000,
          purchaseAllowed: true,
          saleAllowed: true,
        },
      ],
      priceTiers: [{ minQtyBase: 500, unitPriceXof: 12 }],
    },
  ];
}

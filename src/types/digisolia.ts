export type TenantRole = 'admin' | 'manager' | 'cashier' | 'stock_manager' | 'accountant';

export type PaymentMethod = 'cash' | 'orange_money' | 'moov_money' | 'wave' | 'card';

export type SubscriptionPaymentMethod = 'orange_money' | 'moov_money' | 'wave' | 'bank_transfer';

export type TenantStatus = 'active' | 'suspended' | 'trial';

export type SubscriptionStatus = 'active' | 'trial' | 'expired' | 'suspended';

export interface Plan {
  planId: string;
  name: string;
  targetAudience: string;
  priceXof: number;
  billingCycle: 'monthly' | 'annual';
  maxRegisters: number;
  maxUsers: number;
  maxProducts: number;
  features: string[];
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  activeTenantId: string;
  preferredSubdomain: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Tenant {
  tenantId: string;
  name: string;
  slug: string;
  ownerUid: string;
  ownerEmail: string;
  status: TenantStatus;
  planId: string;
  subscriptionStatus: SubscriptionStatus;
  subscriptionEndAt: string;
  country: string;
  currency: string;
  timezone: string;
  phone: string;
  city: string;
  address: string;
  syncEnabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TenantMember {
  uid: string;
  tenantId: string;
  tenantOwnerUid: string;
  email: string;
  name: string;
  role: TenantRole;
  status: 'active' | 'suspended';
  assignedRegisterId: string;
  inviteId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TenantInvite {
  inviteId: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  tenantOwnerUid: string;
  email: string;
  name: string;
  role: TenantRole;
  assignedRegisterId: string;
  status: 'pending' | 'claimed' | 'revoked';
  invitedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TenantAccessCode {
  code: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  tenantOwnerUid: string;
  role: TenantRole;
  label: string;
  status: 'active' | 'used' | 'revoked';
  maxUses: number;
  usesCount: number;
  createdByUid: string;
  lastUsedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Register {
  registerId: string;
  tenantId: string;
  name: string;
  code: string;
  branchName: string;
  status: 'open' | 'closed';
  openingFloatXof: number;
  currentBalanceXof: number;
  activeCashierUid: string;
  lastSyncAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductUnitConversion {
  unitId: string;
  unitName: string;
  factor: number;
  barcode?: string;
  sellingPriceXof?: number;
  purchaseAllowed: boolean;
  saleAllowed: boolean;
}

export interface PriceTier {
  minQtyBase: number;
  unitPriceXof: number;
}

export interface Product {
  productId: string;
  tenantId: string;
  name: string;
  sku: string;
  barcode?: string;
  brand?: string;
  category: string;
  unit: string;
  allowDecimal?: boolean;
  purchasePriceXof: number;
  sellingPriceXof: number;
  stockQuantity: number;
  minStockAlert: number;
  packUnits?: ProductUnitConversion[];
  priceTiers?: PriceTier[];
  warehouseStocks?: Record<string, number>;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Warehouse {
  warehouseId: string;
  tenantId: string;
  name: string;
  code: string;
  location: string;
  isDefault: boolean;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Customer {
  customerId: string;
  tenantId: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  creditBalanceXof: number;
  totalSpentXof: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Supplier {
  supplierId: string;
  tenantId: string;
  name: string;
  phone: string;
  email: string;
  category: string;
  city: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SaleLineItem {
  productId: string;
  name: string;
  sku: string;
  quantity: number;
  unitPriceXof: number;
  lineTotalXof: number;
  unitName?: string;
  baseUnitName?: string;
  conversionFactor?: number;
  baseQuantityDeducted?: number;
  warehouseId?: string;
}

export interface Sale {
  saleId: string;
  clientTxId: string;
  tenantId: string;
  registerId: string;
  cashierUid: string;
  cashierName: string;
  customerId: string;
  customerName: string;
  paymentMethod: PaymentMethod;
  paymentReference: string;
  subtotalXof: number;
  discountXof: number;
  totalXof: number;
  amountTenderedXof: number;
  changeXof: number;
  itemCount: number;
  items: SaleLineItem[];
  syncOrigin: 'online' | 'offline_queue';
  localCreatedAt: string;
  createdAt?: unknown;
}

export type StockMovementType =
  | 'in'
  | 'out'
  | 'adjustment'
  | 'sale'
  | 'transfer'
  | 'reversal';

export interface StockMovement {
  movementId: string;
  tenantId: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  quantityDelta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  warehouseId?: string;
  warehouseName?: string;
  unitName?: string;
  conversionFactor?: number;
  inputQuantity?: number;
  unitCostXof?: number;
  referenceDocument?: string;
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
}

export interface StockReceptionItem {
  productId: string;
  name: string;
  sku: string;
  purchaseUnitName: string;
  baseUnitName: string;
  conversionFactor: number;
  inputQuantity: number;
  baseQuantityAdded: number;
  purchaseUnitCostXof: number;
  baseUnitCostXof: number;
  lineTotalXof: number;
}

export interface StockReception {
  receptionId: string;
  tenantId: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  referenceDocument: string;
  notes: string;
  totalCostXof: number;
  itemCount: number;
  items: StockReceptionItem[];
  status: 'validated' | 'cancelled';
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AccountingEntryType = 'income' | 'expense';

export interface AccountingEntry {
  entryId: string;
  tenantId: string;
  entryType: AccountingEntryType;
  category: string;
  label: string;
  amountXof: number;
  paymentMethod: PaymentMethod;
  reference: string;
  entryDate: string;
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryCountItem {
  productId: string;
  name: string;
  sku: string;
  unit: string;
  theoreticalQty: number;
  realQty: number;
  varianceQty: number;
  unitCostXof: number;
  varianceValueXof: number;
}

export interface InventorySession {
  sessionId: string;
  tenantId: string;
  title: string;
  notes: string;
  totalProductsCount: number;
  discrepancyCount: number;
  theoreticalTotalQty: number;
  realTotalQty: number;
  varianceQty: number;
  varianceValueXof: number;
  appliedToStock: boolean;
  items: InventoryCountItem[];
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
}

export interface AuditLog {
  logId: string;
  tenantId: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface SupportTicket {
  ticketId: string;
  tenantId: string;
  tenantName: string;
  requesterUid: string;
  requesterEmail: string;
  subject: string;
  description: string;
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'resolved';
  supportAccessGranted: boolean;
  assignedAdminNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionPayment {
  txId: string;
  tenantId: string;
  tenantName: string;
  planId: string;
  amountXof: number;
  method: SubscriptionPaymentMethod;
  reference: string;
  status: 'paid' | 'pending';
  createdByUid: string;
  createdAt?: unknown;
}

export const SUPER_ADMIN_EMAIL = 'ska434357@gmail.com';

export const BURKINA_CITIES = [
  'Ouagadougou',
  'Bobo-Dioulasso',
  'Koudougou',
  'Ouahigouya',
  'Banfora',
  'Dédougou',
  'Kaya',
  'Fada N’Gourma',
  'Tenkodogo',
  'Ziniaré',
];

export const ROLE_LABELS: Record<TenantRole, string> = {
  admin: 'Administrateur Commerce',
  manager: 'Responsable',
  cashier: 'Caissier',
  stock_manager: 'Magasinier',
  accountant: 'Comptable',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces (FCFA)',
  orange_money: 'Orange Money BF',
  moov_money: 'Moov Money BF',
  wave: 'Wave',
  card: 'Carte Bancaire',
};

export const EXPENSE_CATEGORIES = [
  'Achat marchandise / Stock',
  'Loyer boutique',
  'Électricité / Eau (SONABEL / ONEA)',
  'Salaires & Primes',
  'Transport & Livraison',
  'Téléphone & Internet',
  'Impôts & Taxes (Patente / TVA)',
  'Frais Mobile Money / Banque',
  'Entretien & Fournitures',
  'Autre charge',
];

export const INCOME_CATEGORIES = [
  'Apport en caisse',
  'Recouvrement créance client',
  'Ristourne fournisseur',
  'Prestation annexe',
  'Autre recette',
];

export const ROLE_MODULES: Record<
  TenantRole,
  {
    dashboard: boolean;
    pos: boolean;
    products: boolean;
    stock: boolean;
    inventory: boolean;
    sales: boolean;
    customers: boolean;
    suppliers: boolean;
    accounting: boolean;
    reports: boolean;
    team: boolean;
    settings: boolean;
  }
> = {
  admin: {
    dashboard: true,
    pos: true,
    products: true,
    stock: true,
    inventory: true,
    sales: true,
    customers: true,
    suppliers: true,
    accounting: true,
    reports: true,
    team: true,
    settings: true,
  },
  manager: {
    dashboard: true,
    pos: true,
    products: true,
    stock: true,
    inventory: true,
    sales: true,
    customers: true,
    suppliers: true,
    accounting: true,
    reports: true,
    team: false,
    settings: false,
  },
  cashier: {
    dashboard: true,
    pos: true,
    products: false,
    stock: false,
    inventory: false,
    sales: true,
    customers: true,
    suppliers: false,
    accounting: false,
    reports: false,
    team: false,
    settings: false,
  },
  stock_manager: {
    dashboard: true,
    pos: false,
    products: true,
    stock: true,
    inventory: true,
    sales: false,
    customers: false,
    suppliers: true,
    accounting: false,
    reports: false,
    team: false,
    settings: false,
  },
  accountant: {
    dashboard: true,
    pos: false,
    products: false,
    stock: true,
    inventory: true,
    sales: true,
    customers: true,
    suppliers: true,
    accounting: true,
    reports: true,
    team: false,
    settings: false,
  },
};

export function formatXof(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('fr-FR').format(safe)} FCFA`;
}

export function sanitizeId(prefix: string, raw?: string): string {
  const base = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
  const rand = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36);
  return base ? `${prefix}_${base}_${rand}`.slice(0, 64) : `${prefix}_${stamp}_${rand}`.slice(0, 64);
}

export function sanitizeSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

const ACCESS_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateAccessCode(): string {
  const bytes = new Uint8Array(8);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let chars = '';
  for (let i = 0; i < bytes.length; i++) {
    chars += ACCESS_CODE_ALPHABET[bytes[i] % ACCESS_CODE_ALPHABET.length];
  }
  return `DGS-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function normalizeAccessCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

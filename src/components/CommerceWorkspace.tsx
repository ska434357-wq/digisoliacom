import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bluetooth,
  Boxes,
  Calculator,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CloudUpload,
  Copy,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Headphones,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Minus,
  Package,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AccountingEntry,
  AuditLog,
  BURKINA_CITIES,
  Customer,
  InventorySession,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  Product,
  ROLE_LABELS,
  ROLE_MODULES,
  Register,
  Sale,
  SaleLineItem,
  StockMovement,
  StockReception,
  Supplier,
  SupportTicket,
  Tenant,
  TenantAccessCode,
  TenantInvite,
  TenantMember,
  TenantRole,
  Warehouse,
  formatXof,
  sanitizeId,
} from '../types/digisolia';
import {
  adjustProductStock,
  commitOnlineSale,
  createRegister,
  createSupportTicket,
  createTenantAccessCode,
  inviteTenantMember,
  removeProduct,
  revokeTenantAccessCode,
  revokeTenantInvite,
  saveCustomer,
  saveSupplier,
  seedHardwareStarterCatalog,
  subscribeSupportTickets,
  subscribeTenantAccessCodesByCreator,
  subscribeTenantAccountingEntries,
  subscribeTenantAuditLogs,
  subscribeTenantCustomers,
  subscribeTenantInventorySessions,
  subscribeTenantInvites,
  subscribeTenantMembers,
  subscribeTenantProducts,
  subscribeTenantRegisters,
  subscribeTenantSales,
  subscribeTenantStockMovements,
  subscribeTenantStockReceptions,
  subscribeTenantSuppliers,
  subscribeTenantWarehouses,
  toggleRegisterStatus,
  toggleTicketSupportAccess,
  updateMemberRoleOrStatus,
  updateTenantSettings,
} from '../services/digisoliaService';
import {
  OfflineQueuedSale,
  cacheTenantCustomers,
  cacheTenantProducts,
  enqueueOfflineSale,
  getCachedTenantCustomers,
  getCachedTenantProducts,
  listPendingOfflineSales,
  syncOfflineSalesToFirestore,
} from '../lib/indexedDbSync';
import {
  BluetoothPrinterStatus,
  ThermalPaperWidth,
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  getBluetoothPrinterStatus,
  printTestTicketViaBluetooth,
  setBluetoothPaperWidth,
  subscribeBluetoothPrinter,
} from '../lib/bluetoothPrinter';
import {
  isPosSoundEnabled,
  playAddToCartBeep,
  playScanBeep,
  setPosSoundEnabled,
  unlockPosAudio,
} from '../lib/posAudio';
import {
  DEFAULT_FISCAL_PROFILE,
  buildReceiptUssdCode,
  loadStoreFiscalProfile,
  optimizeReceiptLogoFile,
  saveStoreFiscalProfile,
} from '../lib/fiscalSettings';
import { ReceiptQrCode } from './ReceiptQrCode';
import {
  ResolvedUnitOption,
  formatPackagingSummary,
  formatQty,
  getProductUnitOptions,
  getWarehouseProductStock,
  resolveEffectiveSaleUnitPrice,
  roundQty,
} from '../lib/quincaillerieEngine';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { signOutUser } from '../lib/firebase';
import { AccountingModule } from './AccountingModule';
import { BarcodeScanOutcome, BarcodeScannerModal } from './BarcodeScannerModal';
import { CsvImportModal } from './CsvImportModal';
import { DashboardView } from './DashboardView';
import { InventoryModule } from './InventoryModule';
import { LinkBarcodeModal } from './LinkBarcodeModal';
import { ProductProModal } from './ProductProModal';
import { PWAInstallButton } from './PWAInstallButton';
import { QuincaillerieStockModule } from './QuincaillerieStockModule';
import { ReceiptModal } from './ReceiptModal';
import { ReportsProView } from './ReportsProView';

interface CommerceWorkspaceProps {
  user: User;
  tenant: Tenant;
  membership: TenantMember;
  isPlatformAdmin: boolean;
  onSwitchWorkspace: () => void;
  onOpenSuperAdmin: () => void;
}

type ModuleTab =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'stock'
  | 'inventory'
  | 'sales'
  | 'customers'
  | 'suppliers'
  | 'accounting'
  | 'reports'
  | 'team'
  | 'settings';

export const CommerceWorkspace: React.FC<CommerceWorkspaceProps> = ({
  user,
  tenant,
  membership,
  isPlatformAdmin,
  onSwitchWorkspace,
  onOpenSuperAdmin,
}) => {
  const perms = ROLE_MODULES[membership.role] || ROLE_MODULES.cashier;
  const { isOnline, simulatedOffline, setSimulatedOffline } = useOnlineStatus();

  const defaultTab: ModuleTab = perms.pos && membership.role === 'cashier' ? 'pos' : 'dashboard';
  const [tab, setTab] = useState<ModuleTab>(defaultTab);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [posMobilePane, setPosMobilePane] = useState<'catalog' | 'cart'>('catalog');

  // Live Firestore states
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockReceptions, setStockReceptions] = useState<StockReception[]>([]);
  const [members, setMembers] = useState<TenantMember[]>([]);
  const [invites, setInvites] = useState<TenantInvite[]>([]);
  const [accessCodes, setAccessCodes] = useState<TenantAccessCode[]>([]);
  const [accountingEntries, setAccountingEntries] = useState<AccountingEntry[]>([]);
  const [inventorySessions, setInventorySessions] = useState<InventorySession[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);

  // Bluetooth printer live state
  const [btStatus, setBtStatus] = useState<BluetoothPrinterStatus>(() =>
    getBluetoothPrinterStatus()
  );
  useEffect(() => {
    return subscribeBluetoothPrinter(setBtStatus);
  }, []);

  // POS sound preference
  const [posSound, setPosSound] = useState<boolean>(() => isPosSoundEnabled());

  // Offline IndexedDB states
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedSale[]>([]);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // POS states (Multi-unit, tiered pricing, warehouse & pagination)
  const [selectedRegisterId, setSelectedRegisterId] = useState(
    membership.assignedRegisterId || 'reg_main'
  );
  const [selectedPosWarehouseId, setSelectedPosWarehouseId] = useState('');
  const [posSearch, setPosSearch] = useState('');
  const [posCategory, setPosCategory] = useState('all');
  const [posPage, setPosPage] = useState(1);
  const [cart, setCart] = useState<
    Array<{
      key: string;
      product: Product;
      unitOption: ResolvedUnitOption;
      quantity: number;
    }>
  >([]);
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const [discountXof, setDiscountXof] = useState(0);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [tenderedXof, setTenderedXof] = useState(0);
  const [posBusy, setPosBusy] = useState(false);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [receiptViewMode, setReceiptViewMode] = useState<'ticket' | 'invoice'>('ticket');
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const checkoutPanelRef = useRef<HTMLDivElement | null>(null);

  // Catalog search/pagination & modals
  const [prodSearch, setProdSearch] = useState('');
  const [prodCategory, setProdCategory] = useState('all');
  const [prodPage, setProdPage] = useState(1);
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prefillBarcode, setPrefillBarcode] = useState('');
  const [showCatalogScanner, setShowCatalogScanner] = useState(false);
  const [linkBarcodeState, setLinkBarcodeState] = useState<{
    code: string;
    context: 'pos' | 'catalog';
  } | null>(null);
  const [showCsvImportModal, setShowCsvImportModal] = useState(false);
  const [seedBusy, setSeedBusy] = useState(false);

  // Stock adjustment modal
  const [stockTarget, setStockTarget] = useState<Product | null>(null);
  const [stockType, setStockType] = useState<'in' | 'out' | 'adjustment'>('in');
  const [stockQty, setStockQty] = useState(10);
  const [stockReason, setStockReason] = useState('Approvisionnement fournisseur');
  const [stockWhId, setStockWhId] = useState('');

  // Customer & Supplier modals
  const [showCustModal, setShowCustModal] = useState(false);
  const [custForm, setCustForm] = useState({
    customerId: '',
    name: '',
    phone: '+226 ',
    email: '',
    city: tenant.city || 'Ouagadougou',
    creditBalanceXof: 0,
    totalSpentXof: 0,
    isEdit: false,
  });

  const [showSupModal, setShowSupModal] = useState(false);
  const [supForm, setSupForm] = useState({
    supplierId: '',
    name: '',
    phone: '+226 ',
    email: '',
    category: 'Grossiste',
    city: tenant.city || 'Ouagadougou',
    isEdit: false,
  });

  // Team & Register & Support states
  const [inviteForm, setInviteForm] = useState({
    email: '',
    name: '',
    role: 'cashier' as TenantRole,
    assignedRegisterId: 'reg_main',
  });
  const [codeForm, setCodeForm] = useState({
    role: 'cashier' as TenantRole,
    label: 'Accès Caisse / Équipe',
    maxUses: 3,
  });
  const [codeBusy, setCodeBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [regForm, setRegForm] = useState({
    name: '',
    code: 'CAISSE-02',
    branchName: 'Annexe',
    openingFloatXof: 25000,
  });
  const [ticketForm, setTicketForm] = useState({
    subject: '',
    description: '',
    priority: 'medium' as 'low' | 'medium' | 'high',
    supportAccessGranted: false,
  });

  // Store settings form
  const [storeForm, setStoreForm] = useState({
    name: tenant.name,
    phone: tenant.phone,
    city: tenant.city,
    address: tenant.address,
    syncEnabled: tenant.syncEnabled,
  });
  const [fiscalForm, setFiscalForm] = useState(() =>
    loadStoreFiscalProfile(tenant.tenantId)
  );
  const receiptLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [receiptLogoError, setReceiptLogoError] = useState<string | null>(null);
  const previewUssdQrInfo = useMemo(
    () => buildReceiptUssdCode(fiscalForm, 5000),
    [fiscalForm]
  );

  const handleSettingsLogoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReceiptLogoError(null);
    try {
      const dataUrl = await optimizeReceiptLogoFile(file);
      const next = { ...fiscalForm, receiptLogoDataUrl: dataUrl };
      setFiscalForm(next);
      const saved = saveStoreFiscalProfile(tenant.tenantId, next);
      if (!saved) {
        setReceiptLogoError(
          'Impossible de sauvegarder (espace navigateur plein). Essayez une image plus légère.'
        );
      } else {
        setSyncNotice('Logo du reçu enregistré.');
      }
    } catch (error) {
      setReceiptLogoError(
        error instanceof Error ? error.message : 'Impossible de charger ce logo.'
      );
    }
  };

  useEffect(() => {
    setStoreForm({
      name: tenant.name,
      phone: tenant.phone,
      city: tenant.city,
      address: tenant.address,
      syncEnabled: tenant.syncEnabled,
    });
    setFiscalForm(loadStoreFiscalProfile(tenant.tenantId));
  }, [tenant]);

  const isTenantSuspended = tenant.status === 'suspended' || membership.status === 'suspended';

  // Load IndexedDB cached catalog + pending queue
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cachedProds, cachedCusts, queued] = await Promise.all([
          getCachedTenantProducts(tenant.tenantId).catch(() => []),
          getCachedTenantCustomers(tenant.tenantId).catch(() => []),
          listPendingOfflineSales(tenant.tenantId).catch(() => []),
        ]);
        if (!active) return;
        if (cachedProds.length > 0) setProducts((prev) => (prev.length === 0 ? cachedProds : prev));
        if (cachedCusts.length > 0) setCustomers((prev) => (prev.length === 0 ? cachedCusts : prev));
        setOfflineQueue(queued);
      } catch {
        // Ignore IndexedDB unavailability in restricted environments
      }
    })();
    return () => {
      active = false;
    };
  }, [tenant.tenantId]);

  // Firestore real-time subscriptions gated by RBAC & active membership
  useEffect(() => {
    if (
      !tenant?.tenantId ||
      !user?.uid ||
      membership.status !== 'active' ||
      (!user.emailVerified && !user.isAnonymous)
    ) {
      return;
    }

    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribeTenantProducts(tenant.tenantId, (rows) => {
        setProducts(rows);
        cacheTenantProducts(tenant.tenantId, rows).catch(() => {});
      })
    );
    unsubs.push(subscribeTenantRegisters(tenant.tenantId, setRegisters));
    unsubs.push(subscribeTenantWarehouses(tenant.tenantId, setWarehouses));

    if (perms.sales) {
      unsubs.push(subscribeTenantSales(tenant.tenantId, setSales));
    }
    if (perms.customers) {
      unsubs.push(
        subscribeTenantCustomers(tenant.tenantId, (rows) => {
          setCustomers(rows);
          cacheTenantCustomers(tenant.tenantId, rows).catch(() => {});
        })
      );
    }
    if (perms.suppliers) {
      unsubs.push(subscribeTenantSuppliers(tenant.tenantId, setSuppliers));
    }
    if (perms.stock) {
      unsubs.push(subscribeTenantStockMovements(tenant.tenantId, setMovements));
      unsubs.push(subscribeTenantStockReceptions(tenant.tenantId, setStockReceptions));
    }
    if (perms.inventory) {
      unsubs.push(subscribeTenantInventorySessions(tenant.tenantId, setInventorySessions));
    }
    if (perms.accounting) {
      unsubs.push(subscribeTenantAccountingEntries(tenant.tenantId, setAccountingEntries));
    }
    if (perms.team) {
      unsubs.push(subscribeTenantMembers(tenant.tenantId, setMembers));
      if (!user.isAnonymous) {
        unsubs.push(subscribeTenantInvites(tenant.tenantId, user.uid, setInvites));
      }
      unsubs.push(subscribeTenantAccessCodesByCreator(tenant.tenantId, user.uid, setAccessCodes));
      unsubs.push(subscribeTenantAuditLogs(tenant.tenantId, setAuditLogs));
      unsubs.push(subscribeSupportTickets(false, user.uid, setMyTickets));
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    tenant.tenantId,
    membership.status,
    membership.role,
    perms.sales,
    perms.customers,
    perms.suppliers,
    perms.stock,
    perms.inventory,
    perms.accounting,
    perms.team,
    user.uid,
    user.emailVerified,
  ]);

  // Auto-sync IndexedDB queue when back online
  const runOfflineSync = async () => {
    if (!isOnline || syncing || isTenantSuspended) return;
    const pending = await listPendingOfflineSales(tenant.tenantId);
    if (pending.length === 0) return;

    setSyncing(true);
    try {
      const res = await syncOfflineSalesToFirestore(tenant.tenantId, products, user.uid);
      const remaining = await listPendingOfflineSales(tenant.tenantId);
      setOfflineQueue(remaining);
      const extras: string[] = [];
      if (res.skippedOtherUser > 0) {
        extras.push(`${res.skippedOtherUser} d’un autre caissier`);
      }
      if (res.failedCount > 0) {
        extras.push(`${res.failedCount} échec(s)`);
      }
      setSyncNotice(
        `Synchronisation terminée : ${res.syncedCount} vente(s) envoyée(s), ${res.skippedDuplicates} doublon(s) ignoré(s)${
          extras.length > 0 ? `, ${extras.join(', ')}` : ''
        }.`
      );
    } catch (err) {
      setSyncNotice(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la synchronisation de la file hors-ligne.'
      );
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (isOnline && offlineQueue.length > 0 && tenant.syncEnabled && products.length > 0) {
      runOfflineSync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, products.length]);

  // Derived metrics
  const allCombinedSales = useMemo(() => {
    const queuedAsSales: Sale[] = offlineQueue.map((q) => ({
      saleId: q.clientTxId,
      clientTxId: q.clientTxId,
      tenantId: q.tenantId,
      registerId: q.registerId,
      cashierUid: q.cashierUid,
      cashierName: q.cashierName,
      customerId: q.customerId,
      customerName: q.customerName,
      paymentMethod: q.paymentMethod,
      paymentReference: q.paymentReference,
      subtotalXof: q.subtotalXof,
      discountXof: q.discountXof,
      totalXof: q.totalXof,
      amountTenderedXof: q.amountTenderedXof,
      changeXof: q.changeXof,
      itemCount: q.itemCount,
      items: q.items,
      syncOrigin: 'offline_queue',
      localCreatedAt: q.localCreatedAt,
      createdAt: q.localCreatedAt,
    }));
    const existingIds = new Set(sales.map((s) => s.clientTxId));
    const uniqueQueued = queuedAsSales.filter((q) => !existingIds.has(q.clientTxId));
    return [...uniqueQueued, ...sales];
  }, [sales, offlineQueue]);

  const lowStockProducts = useMemo(
    () => products.filter((p) => p.active && p.stockQuantity <= p.minStockAlert),
    [products]
  );

  const dashboardStats = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const totalRevenue = allCombinedSales.reduce((acc, s) => acc + s.totalXof, 0);
    const todaySales = allCombinedSales.filter((s) =>
      (s.localCreatedAt || '').startsWith(todayPrefix)
    );
    const todayRevenue = todaySales.reduce((acc, s) => acc + s.totalXof, 0);
    const avgBasket = allCombinedSales.length > 0 ? totalRevenue / allCombinedSales.length : 0;

    const byMethod: Record<PaymentMethod, number> = {
      cash: 0,
      orange_money: 0,
      moov_money: 0,
      wave: 0,
      card: 0,
    };
    for (const s of allCombinedSales) {
      byMethod[s.paymentMethod] = (byMethod[s.paymentMethod] || 0) + s.totalXof;
    }

    return { totalRevenue, todayRevenue, todayCount: todaySales.length, avgBasket, byMethod };
  }, [allCombinedSales]);

  const last7DaysSales = useMemo(() => {
    const days: Array<{ key: string; label: string; totalXof: number; count: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit' });
      days.push({ key, label, totalXof: 0, count: 0 });
    }
    const dayMap = new Map(days.map((d) => [d.key, d]));
    for (const sale of allCombinedSales) {
      const dayKey = (sale.localCreatedAt || '').slice(0, 10);
      const bucket = dayMap.get(dayKey);
      if (bucket) {
        bucket.totalXof += sale.totalXof;
        bucket.count += 1;
      }
    }
    return days;
  }, [allCombinedSales]);

  // Active warehouses & default POS depot
  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.active),
    [warehouses]
  );

  const effectivePosWarehouseId = useMemo(() => {
    if (
      selectedPosWarehouseId &&
      activeWarehouses.some((w) => w.warehouseId === selectedPosWarehouseId)
    ) {
      return selectedPosWarehouseId;
    }
    const def = activeWarehouses.find((w) => w.isDefault) || activeWarehouses[0];
    return def?.warehouseId || '';
  }, [selectedPosWarehouseId, activeWarehouses]);

  const getAvailablePosStock = (product: Product): number => {
    return effectivePosWarehouseId
      ? getWarehouseProductStock(product, effectivePosWarehouseId)
      : product.stockQuantity;
  };

  // POS & Catalog calculations
  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['all', ...Array.from(set)];
  }, [products]);

  const POS_PAGE_SIZE = 24;
  const PROD_PAGE_SIZE = 50;

  const filteredPosProducts = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (posCategory !== 'all' && p.category !== posCategory) return false;
      if (!q) return true;
      const packMatch = (p.packUnits || []).some((u) =>
        (u.barcode || '').toLowerCase().includes(q)
      );
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        packMatch
      );
    });
  }, [products, posCategory, posSearch]);

  const posTotalPages = Math.max(1, Math.ceil(filteredPosProducts.length / POS_PAGE_SIZE));
  const safePosPage = Math.min(posPage, posTotalPages);
  const pagedPosProducts = useMemo(() => {
    const start = (safePosPage - 1) * POS_PAGE_SIZE;
    return filteredPosProducts.slice(start, start + POS_PAGE_SIZE);
  }, [filteredPosProducts, safePosPage]);

  const filteredCatalogProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (prodCategory !== 'all' && p.category !== prodCategory) return false;
      if (!q) return true;
      const packMatch = (p.packUnits || []).some((u) =>
        (u.barcode || '').toLowerCase().includes(q)
      );
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        packMatch
      );
    });
  }, [products, prodSearch, prodCategory]);

  const prodTotalPages = Math.max(1, Math.ceil(filteredCatalogProducts.length / PROD_PAGE_SIZE));
  const safeProdPage = Math.min(prodPage, prodTotalPages);
  const pagedCatalogProducts = useMemo(() => {
    const start = (safeProdPage - 1) * PROD_PAGE_SIZE;
    return filteredCatalogProducts.slice(start, start + PROD_PAGE_SIZE);
  }, [filteredCatalogProducts, safeProdPage]);

  const cartWithPricing = useMemo(() => {
    return cart.map((row) => {
      const pricing = resolveEffectiveSaleUnitPrice(row.product, row.unitOption, row.quantity);
      const lineTotalXof = Math.round(pricing.unitPriceXof * row.quantity);
      const baseQtyDeducted = roundQty(
        row.quantity * row.unitOption.factor,
        Boolean(row.product.allowDecimal)
      );
      return {
        ...row,
        unitPriceXof: pricing.unitPriceXof,
        tierApplied: pricing.tierApplied,
        lineTotalXof,
        baseQtyDeducted,
      };
    });
  }, [cart]);

  const cartSubtotal = useMemo(
    () => cartWithPricing.reduce((acc, row) => acc + row.lineTotalXof, 0),
    [cartWithPricing]
  );
  const cartTotal = Math.max(0, cartSubtotal - Math.max(0, discountXof));
  const effectiveTendered =
    paymentMethod === 'cash' && tenderedXof > 0 ? tenderedXof : cartTotal;
  const changeDue = Math.max(0, effectiveTendered - cartTotal);

  const activeRegister =
    registers.find((r) => r.registerId === selectedRegisterId) || registers[0] || null;

  const getCartBaseUsedForProduct = (
    rows: typeof cart,
    productId: string,
    excludeKey?: string
  ): number => {
    return rows.reduce((sum, r) => {
      if (r.product.productId !== productId || r.key === excludeKey) return sum;
      return sum + r.quantity * r.unitOption.factor;
    }, 0);
  };

  const addToCart = (
    product: Product,
    forcedUnit?: ResolvedUnitOption,
    options?: { silentAudio?: boolean }
  ): BarcodeScanOutcome => {
    const available = getAvailablePosStock(product);
    if (available <= 0) {
      return {
        ok: false,
        message: `Stock épuisé pour ${product.name}.`,
      };
    }

    const saleUnits = getProductUnitOptions(product, 'sale');
    const chosenUnit = forcedUnit || saleUnits[0];
    const lineKey = `${product.productId}::${chosenUnit.unitId}`;

    const usedInCart = getCartBaseUsedForProduct(cartRef.current, product.productId);
    const remainingBase = Math.max(0, available - usedInCart);
    if (remainingBase <= 0) {
      const msg = `Stock maximum atteint pour ${product.name}.`;
      setSyncNotice(msg);
      return { ok: false, message: msg };
    }

    let stepQty = 1;
    if (chosenUnit.factor > remainingBase) {
      if (chosenUnit.isBase && product.allowDecimal && remainingBase > 0) {
        stepQty = roundQty(remainingBase, true);
      } else {
        const msg = `Stock insuffisant pour ajouter 1 ${chosenUnit.unitName} (${chosenUnit.factor} ${product.unit} requis, ${formatQty(remainingBase, product.unit)} disponible).`;
        setSyncNotice(msg);
        return { ok: false, message: msg };
      }
    }

    if (!options?.silentAudio) {
      playAddToCartBeep();
    }

    const effective = resolveEffectiveSaleUnitPrice(product, chosenUnit, stepQty);

    const prevRows = cartRef.current;
    const existingIdx = prevRows.findIndex((i) => i.key === lineKey);
    const nextRows =
      existingIdx >= 0
        ? prevRows.map((item, idx) =>
            idx === existingIdx
              ? {
                  ...item,
                  quantity: roundQty(
                    item.quantity + stepQty,
                    Boolean(product.allowDecimal)
                  ),
                }
              : item
          )
        : [...prevRows, { key: lineKey, product, unitOption: chosenUnit, quantity: stepQty }];
    cartRef.current = nextRows;
    setCart(nextRows);

    return {
      ok: true,
      message: `${product.name} ajouté au ticket.`,
      productName: product.name,
      unitLabel: chosenUnit.unitName,
      priceXof: effective.unitPriceXof,
    };
  };

  const handleScannedBarcode = (
    rawCode: string,
    options?: { silent?: boolean }
  ): BarcodeScanOutcome => {
    const q = rawCode.trim().toLowerCase();
    if (!q) {
      return { ok: false, message: 'Code-barres vide.' };
    }

    // 1) Check pack unit barcodes first (ex: carton / paquet / sac)
    for (const p of products) {
      if (!p.active) continue;
      const packMatch = (p.packUnits || []).find(
        (u) => u.saleAllowed !== false && (u.barcode || '').trim().toLowerCase() === q
      );
      if (packMatch) {
        const opt = getProductUnitOptions(p, 'sale').find(
          (o) => o.unitId === packMatch.unitId
        );
        const outcome = addToCart(p, opt, { silentAudio: true });
        if (!options?.silent) {
          playScanBeep(outcome.ok ? 'success' : 'alert');
        }
        return outcome;
      }
    }

    // 2) Exact SKU or main EAN barcode match
    const exactMatch = products.find(
      (p) =>
        p.active &&
        (p.sku.trim().toLowerCase() === q ||
          (p.barcode || '').trim().toLowerCase() === q)
    );
    if (exactMatch) {
      const outcome = addToCart(exactMatch, undefined, { silentAudio: true });
      if (!options?.silent) {
        playScanBeep(outcome.ok ? 'success' : 'alert');
      }
      return outcome;
    }

    if (!options?.silent) {
      playScanBeep('alert');
    }
    return {
      ok: false,
      message: `Aucun article actif trouvé pour « ${rawCode.trim()} ».`,
    };
  };

  const setCartLineQuantity = (lineKey: string, rawQty: number) => {
    if (!Number.isFinite(rawQty)) return;
    setCart((prev) =>
      prev
        .map((row) => {
          if (row.key !== lineKey) return row;
          if (rawQty <= 0) return null;
          const available = getAvailablePosStock(row.product);
          const usedOther = getCartBaseUsedForProduct(prev, row.product.productId, lineKey);
          const maxForThisLineInUnit = Math.max(
            0,
            (available - usedOther) / row.unitOption.factor
          );
          const clamped = Math.min(maxForThisLineInUnit, rawQty);
          const rounded = roundQty(
            clamped,
            Boolean(row.product.allowDecimal) || row.unitOption.factor < 1
          );
          if (rounded <= 0) return null;
          return { ...row, quantity: rounded };
        })
        .filter(Boolean) as typeof cart
    );
  };

  const switchCartLineUnit = (lineKey: string, newUnitId: string) => {
    setCart((prev) => {
      const target = prev.find((r) => r.key === lineKey);
      if (!target) return prev;
      const saleUnits = getProductUnitOptions(target.product, 'sale');
      const nextUnit = saleUnits.find((u) => u.unitId === newUnitId);
      if (!nextUnit) return prev;

      const available = getAvailablePosStock(target.product);
      const usedOther = getCartBaseUsedForProduct(prev, target.product.productId, lineKey);
      const maxInNextUnit = Math.max(0, (available - usedOther) / nextUnit.factor);
      if (maxInNextUnit <= 0) return prev;

      const nextQty = roundQty(
        Math.min(target.quantity, maxInNextUnit),
        Boolean(target.product.allowDecimal)
      );
      if (nextQty <= 0) {
        setSyncNotice(
          `Stock insuffisant pour convertir en ${nextUnit.unitName} (${nextUnit.factor} ${target.product.unit}).`
        );
        return prev;
      }

      const newKey = `${target.product.productId}::${nextUnit.unitId}`;
      const existingSame = prev.find((r) => r.key === newKey && r.key !== lineKey);
      if (existingSame) {
        return prev
          .filter((r) => r.key !== lineKey)
          .map((r) =>
            r.key === newKey
              ? {
                  ...r,
                  quantity: roundQty(
                    Math.min(maxInNextUnit, r.quantity + nextQty),
                    Boolean(target.product.allowDecimal)
                  ),
                }
              : r
          );
      }

      return prev.map((r) =>
        r.key === lineKey
          ? { ...r, key: newKey, unitOption: nextUnit, quantity: nextQty }
          : r
      );
    });
  };

  const handleCompleteSale = async () => {
    if (cartWithPricing.length === 0 || isTenantSuspended) return;
    if (activeRegister && activeRegister.status === 'closed') {
      setSyncNotice('Veuillez ouvrir la caisse avant d’encaisser.');
      return;
    }

    setPosBusy(true);
    try {
      const cust = customers.find((c) => c.customerId === selectedCustomerId);
      const lineItems: SaleLineItem[] = cartWithPricing.map((row) => ({
        productId: row.product.productId,
        name: row.product.name.slice(0, 100),
        sku: row.product.sku.slice(0, 40),
        quantity: row.quantity,
        unitPriceXof: row.unitPriceXof,
        lineTotalXof: row.lineTotalXof,
        unitName: row.unitOption.unitName,
        baseUnitName: row.product.unit,
        conversionFactor: row.unitOption.factor,
        baseQuantityDeducted: row.baseQtyDeducted,
        warehouseId: effectivePosWarehouseId || '',
      }));

      if (isOnline) {
        const createdSale = await commitOnlineSale({
          tenantId: tenant.tenantId,
          registerId: activeRegister?.registerId || '',
          user,
          customerId: cust?.customerId || '',
          customerName: cust?.name || 'Client comptoir',
          paymentMethod,
          paymentReference: paymentRef,
          subtotalXof: cartSubtotal,
          discountXof: Math.max(0, discountXof),
          totalXof: cartTotal,
          amountTenderedXof: effectiveTendered,
          changeXof: changeDue,
          items: lineItems,
          productsSnapshot: products,
        });
        setReceiptSale(createdSale);
        setSyncNotice(`Vente ${createdSale.clientTxId} enregistrée sur le Cloud.`);
      } else {
        const clientTxId = sanitizeId('off', activeRegister?.registerId || 'pos');
        const localCreatedAt = new Date().toISOString();
        const cashierName = (
          user.displayName ||
          user.email?.split('@')[0] ||
          'Caissier'
        ).slice(0, 120);

        const queued: OfflineQueuedSale = {
          clientTxId,
          tenantId: tenant.tenantId,
          registerId: activeRegister?.registerId || '',
          cashierUid: user.uid,
          cashierName,
          customerId: cust?.customerId || '',
          customerName: cust?.name || 'Client comptoir',
          paymentMethod,
          paymentReference: paymentRef.trim().slice(0, 80),
          subtotalXof: cartSubtotal,
          discountXof: Math.max(0, discountXof),
          totalXof: cartTotal,
          amountTenderedXof: effectiveTendered,
          changeXof: changeDue,
          itemCount: lineItems.length,
          items: lineItems,
          localCreatedAt,
          syncStatus: 'pending',
        };

        await enqueueOfflineSale(queued);
        // Décrémentation optimiste locale (unité de base + dépôt)
        const deductByProduct = new Map<string, number>();
        for (const li of lineItems) {
          deductByProduct.set(
            li.productId,
            (deductByProduct.get(li.productId) || 0) + (li.baseQuantityDeducted ?? li.quantity)
          );
        }
        const updatedProducts = products.map((p) => {
          const dec = deductByProduct.get(p.productId);
          if (!dec) return p;
          const allowDec = Boolean(p.allowDecimal);
          const nextStock = roundQty(Math.max(0, p.stockQuantity - dec), allowDec);
          let nextWhMap = p.warehouseStocks;
          if (effectivePosWarehouseId) {
            const curWh = getWarehouseProductStock(p, effectivePosWarehouseId);
            nextWhMap = {
              ...(p.warehouseStocks || {}),
              [effectivePosWarehouseId]: roundQty(Math.max(0, curWh - dec), allowDec),
            };
          }
          return { ...p, stockQuantity: nextStock, warehouseStocks: nextWhMap };
        });
        setProducts(updatedProducts);
        await cacheTenantProducts(tenant.tenantId, updatedProducts);
        setOfflineQueue(await listPendingOfflineSales(tenant.tenantId));

        setReceiptSale({
          ...queued,
          saleId: clientTxId,
          syncOrigin: 'offline_queue',
        });
        setSyncNotice(
          `Mode hors-ligne : vente ${clientTxId} sauvegardée dans IndexedDB en attente de synchronisation.`
        );
      }

      setCart([]);
      setDiscountXof(0);
      setPaymentRef('');
      setTenderedXof(0);
    } catch (error) {
      setSyncNotice(
        error instanceof Error
          ? `Erreur lors de la validation de la vente : ${error.message}`
          : 'Impossible de valider la vente pour le moment.'
      );
    } finally {
      setPosBusy(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'ID Transaction',
      'Date locale',
      'Caissier',
      'Client',
      'Moyen paiement',
      'Sous-total XOF',
      'Remise XOF',
      'Total XOF',
      'Origine Sync',
    ].join(';');
    const rows = allCombinedSales.map((s) =>
      [
        s.clientTxId,
        s.localCreatedAt,
        `"${s.cashierName}"`,
        `"${s.customerName}"`,
        PAYMENT_METHOD_LABELS[s.paymentMethod],
        s.subtotalXof,
        s.discountXof,
        s.totalXof,
        s.syncOrigin,
      ].join(';')
    );
    const blob = new Blob([[header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `digisolia-ventes-${tenant.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const navItems: Array<{
    id: ModuleTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" />, visible: perms.dashboard },
    { id: 'pos', label: 'Caisse (POS)', icon: <ShoppingCart className="w-4 h-4" />, visible: perms.pos },
    { id: 'products', label: 'Produits', icon: <Package className="w-4 h-4" />, visible: perms.products },
    { id: 'stock', label: 'Stocks', icon: <Boxes className="w-4 h-4" />, visible: perms.stock },
    { id: 'inventory', label: 'Inventaire', icon: <ClipboardCheck className="w-4 h-4" />, visible: perms.inventory },
    { id: 'sales', label: 'Ventes & Tickets', icon: <Receipt className="w-4 h-4" />, visible: perms.sales },
    { id: 'customers', label: 'Clients', icon: <Users className="w-4 h-4" />, visible: perms.customers },
    { id: 'suppliers', label: 'Fournisseurs', icon: <Truck className="w-4 h-4" />, visible: perms.suppliers },
    { id: 'accounting', label: 'Comptabilité', icon: <Calculator className="w-4 h-4" />, visible: perms.accounting },
    { id: 'reports', label: 'Rapports', icon: <BarChart3 className="w-4 h-4" />, visible: perms.reports },
    { id: 'team', label: 'Équipe & Caisses', icon: <UserPlus className="w-4 h-4" />, visible: perms.team },
    { id: 'settings', label: 'Paramètres', icon: <Settings className="w-4 h-4" />, visible: perms.settings },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex overflow-x-clip">
      {/* Sidebar 256px */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col">
        <div className="h-16 px-4 flex items-center gap-2.5 border-b border-slate-200">
          <span className="w-8 h-8 rounded-lg bg-slate-900 text-teal-400 flex items-center justify-center shrink-0">
            <Store className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-slate-900 truncate">
              {tenant.name}
            </div>
            <div className="text-[11px] font-mono text-teal-700 truncate">
              {tenant.slug}.digisolia.com
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-b border-slate-200 text-xs text-slate-600">
          <div className="font-medium text-slate-900 truncate">{membership.name}</div>
          <div className="text-slate-500 mt-0.5">{ROLE_LABELS[membership.role]}</div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems
            .filter((n) => n.visible)
            .map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  tab === item.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-1.5">
          {isPlatformAdmin && (
            <button
              type="button"
              onClick={onOpenSuperAdmin}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 cursor-pointer"
            >
              Console Super Admin
            </button>
          )}
          <button
            type="button"
            onClick={onSwitchWorkspace}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
            Changer de commerce
          </button>
          <button
            type="button"
            onClick={() => signOutUser()}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 bg-slate-950/55"
            />
            <motion.aside
              initial={{ x: -264 }}
              animate={{ x: 0 }}
              exit={{ x: -264 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-64 max-w-[82vw] bg-white border-r border-slate-200 flex flex-col h-full"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-slate-900 text-teal-400 flex items-center justify-center shrink-0">
                    <Store className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm text-slate-900 truncate">
                      {tenant.name}
                    </div>
                    <div className="text-[10px] font-mono text-teal-700 truncate">
                      {tenant.slug}.digisolia.com
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Fermer le menu"
                  className="p-2 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-3 border-b border-slate-200 text-xs text-slate-600">
                <div className="font-medium text-slate-900 truncate">{membership.name}</div>
                <div className="text-slate-500 mt-0.5">{ROLE_LABELS[membership.role]}</div>
              </div>

              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {navItems
                  .filter((n) => n.visible)
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTab(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                        tab === item.id
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </button>
                  ))}
              </nav>

              <div className="p-3 border-t border-slate-200 space-y-1.5">
                {isPlatformAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      onOpenSuperAdmin();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 cursor-pointer"
                  >
                    Console Super Admin
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onSwitchWorkspace();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  Changer de commerce
                </button>
                <button
                  type="button"
                  onClick={() => signOutUser()}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Déconnexion
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main content area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="h-14 lg:h-16 bg-white border-b border-slate-200 px-4 sm:px-5 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0 text-sm">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden p-2 -ml-1 text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="font-semibold text-slate-900 truncate">{tenant.name}</span>
            <span className="text-slate-300 hidden sm:inline">/</span>
            <span className="text-xs font-mono text-slate-500 hidden sm:inline truncate">
              {tenant.slug}.digisolia.com
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Offline test toggle & real status */}
            <button
              type="button"
              onClick={() => setSimulatedOffline((v) => !v)}
              title="Basculer entre mode connecté et simulation hors-ligne IndexedDB"
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                isOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden xs:inline sm:inline">
                {isOnline
                  ? 'En ligne'
                  : simulatedOffline
                    ? 'Hors-ligne (simulé)'
                    : 'Hors-ligne'}
              </span>
            </button>

            {offlineQueue.length > 0 && (
              <button
                type="button"
                disabled={!isOnline || syncing}
                onClick={runOfflineSync}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap cursor-pointer tabular-nums"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>{syncing ? 'Synchro...' : `Synchro (${offlineQueue.length})`}</span>
              </button>
            )}

            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>

            {perms.pos && tab !== 'pos' && (
              <button
                type="button"
                onClick={() => setTab('pos')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap cursor-pointer"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>Caisse</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile Nav */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems
            .filter((n) => n.visible)
            .map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer shrink-0 ${
                  tab === item.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
        </div>

        {/* Banners */}
        {isTenantSuspended && (
          <div className="bg-rose-50 border-b border-rose-200 px-6 py-3 flex items-center gap-3 text-sm text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            <span>
              Cet espace commerce ou votre compte est actuellement suspendu. Les opérations de caisse
              et modifications de stock sont bloquées par les règles de sécurité Firestore.
            </span>
          </div>
        )}

        {syncNotice && (
          <div className="bg-teal-50 border-b border-teal-200 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-teal-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{syncNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-teal-700 hover:text-teal-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {/* 1. DASHBOARD */}
          {tab === 'dashboard' && (
            <DashboardView
              tenant={tenant}
              perms={{
                pos: perms.pos,
                stock: perms.stock,
                sales: perms.sales,
                accounting: perms.accounting,
              }}
              isTenantSuspended={isTenantSuspended}
              products={products}
              lowStockProducts={lowStockProducts}
              registers={registers}
              allCombinedSales={allCombinedSales}
              accountingEntries={accountingEntries}
              offlinePendingCount={offlineQueue.length}
              dashboardStats={dashboardStats}
              last7DaysSales={last7DaysSales}
              onOpenTab={(nextTab) => setTab(nextTab)}
              onQuickRestock={(p) => {
                setStockTarget(p);
                setStockType('in');
                setStockQty(10);
                setStockReason('Réapprovisionnement rapide');
              }}
            />
          )}

          {/* 2. POS CAISSE MULTI-UNITÉS */}
          {tab === 'pos' && (
            <div className="space-y-4">
              {/* Mobile/Tablet POS view switcher */}
              <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => setPosMobilePane('catalog')}
                  className={`py-2.5 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    posMobilePane === 'catalog'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Catalogue ({filteredPosProducts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPosMobilePane('cart')}
                  className={`py-2.5 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer tabular-nums ${
                    posMobilePane === 'cart'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-slate-700'
                  }`}
                >
                  Ticket ({cart.length} lig.) · {formatXof(cartTotal)}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
                {/* Left: Catalog */}
                <div
                  className={`lg:col-span-7 min-w-0 space-y-3 sm:space-y-4 ${
                    posMobilePane === 'catalog' ? 'block' : 'hidden lg:block'
                  }`}
                >
                  <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-2.5 sm:space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div className="relative flex-1 min-w-0">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={posSearch}
                            onChange={(e) => {
                              setPosSearch(e.target.value);
                              setPosPage(1);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && posSearch.trim()) {
                                e.preventDefault();
                                const matched = handleScannedBarcode(posSearch);
                                if (matched.ok) {
                                  setPosSearch('');
                                  return;
                                }
                                if (
                                  filteredPosProducts.length === 1 &&
                                  getAvailablePosStock(filteredPosProducts[0]) > 0
                                ) {
                                  addToCart(filteredPosProducts[0]);
                                  setPosSearch('');
                                }
                              }
                            }}
                            placeholder="Nom, marque, SKU ou code-barres..."
                            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={isTenantSuspended}
                          onClick={() => {
                            unlockPosAudio();
                            setShowCameraScanner(true);
                          }}
                          title="Scanner un code-barres avec la caméra du téléphone"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <ScanBarcode className="w-4 h-4" />
                          <span>Scanner</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                        {activeWarehouses.length > 0 && (
                          <select
                            value={effectivePosWarehouseId}
                            onChange={(e) => {
                              setSelectedPosWarehouseId(e.target.value);
                              setCart([]);
                            }}
                            title="Dépôt source de déstockage"
                            className="min-w-0 max-w-full flex-1 sm:flex-initial px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white truncate"
                          >
                            {activeWarehouses.map((w) => (
                              <option key={w.warehouseId} value={w.warehouseId}>
                                {w.name}
                              </option>
                            ))}
                          </select>
                        )}

                        <select
                          value={activeRegister?.registerId || ''}
                          onChange={(e) => setSelectedRegisterId(e.target.value)}
                          className="min-w-0 max-w-full flex-1 sm:flex-initial px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white truncate"
                        >
                          {registers.map((r) => (
                            <option key={r.registerId} value={r.registerId}>
                              {r.name} ({r.status === 'open' ? 'Ouverte' : 'Fermée'})
                            </option>
                          ))}
                        </select>

                        {activeRegister && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await toggleRegisterStatus(tenant.tenantId, activeRegister, user.uid);
                              } catch (err) {
                                setSyncNotice(
                                  err instanceof Error
                                    ? err.message
                                    : 'Impossible de modifier le statut de la caisse.'
                                );
                              }
                            }}
                            className="px-2.5 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                          >
                            {activeRegister.status === 'open' ? 'Clôturer' : 'Ouvrir'}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!btStatus.supported || btStatus.busy}
                          onClick={async () => {
                            try {
                              if (btStatus.connected) {
                                disconnectBluetoothPrinter();
                                setSyncNotice('Imprimante Bluetooth déconnectée.');
                              } else {
                                const next = await connectBluetoothPrinter();
                                setSyncNotice(
                                  `Imprimante Bluetooth connectée : ${next.deviceName || 'BLE'}.`
                                );
                              }
                            } catch (error) {
                              setSyncNotice(
                                error instanceof Error
                                  ? error.message
                                  : 'Connexion Bluetooth impossible.'
                              );
                            }
                          }}
                          title={
                            btStatus.connected
                              ? `Connectée : ${btStatus.deviceName} (cliquer pour déconnecter)`
                              : 'Connecter une imprimante thermique Bluetooth'
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                            btStatus.connected
                              ? 'border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <Bluetooth className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const next = !posSound;
                            setPosSound(next);
                            setPosSoundEnabled(next);
                            if (next) playAddToCartBeep();
                          }}
                          title={
                            posSound
                              ? 'Son d’ajout activé (cliquer pour couper)'
                              : 'Son d’ajout coupé (cliquer pour activer)'
                          }
                          aria-label={posSound ? 'Couper le son POS' : 'Activer le son POS'}
                          className={`p-2 border rounded-lg cursor-pointer transition-colors ${
                            posSound
                              ? 'border-slate-300 bg-white text-teal-700 hover:bg-slate-100'
                              : 'border-slate-200 bg-slate-100 text-slate-400 hover:text-slate-600'
                          }`}
                        >
                          {posSound ? (
                            <Volume2 className="w-4 h-4" />
                          ) : (
                            <VolumeX className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {posSearch.trim() &&
                      filteredPosProducts.length === 0 &&
                      perms.products &&
                      !isTenantSuspended && (
                        <div className="w-full px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                          <span className="truncate">
                            Code / recherche «{' '}
                            <strong className="font-mono">{posSearch.trim()}</strong> » introuvable.
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const code = posSearch.trim();
                                setPosSearch('');
                                setEditingProduct(null);
                                setPrefillBarcode(code);
                                setShowProductModal(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-[11px] font-semibold hover:bg-teal-800 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Créer
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const code = posSearch.trim();
                                setPosSearch('');
                                setLinkBarcodeState({ code, context: 'pos' });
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

                  {/* Category segmented filter */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setPosCategory(cat);
                          setPosPage(1);
                        }}
                        className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer shrink-0 ${
                          posCategory === cat
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {cat === 'all' ? 'Toutes catégories' : cat}
                      </button>
                    ))}
                  </div>

                  {/* Paginated Product grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-2.5">
                    {pagedPosProducts.map((p) => {
                      const avail = getAvailablePosStock(p);
                      const outOfStock = avail <= 0;
                      const packCount = p.packUnits?.length || 0;
                      return (
                        <button
                          key={p.productId}
                          type="button"
                          disabled={outOfStock || isTenantSuspended}
                          onClick={() => addToCart(p)}
                          className={`min-w-0 text-left bg-white border border-slate-200 rounded-lg p-2 sm:p-2.5 transition-all flex flex-col justify-between min-h-[76px] ${
                            outOfStock
                              ? 'opacity-50 cursor-not-allowed'
                              : 'hover:border-teal-600 hover:bg-teal-50/30 active:scale-[0.98] cursor-pointer'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-slate-500 leading-none">
                              <span className="truncate">{p.sku}</span>
                              {packCount > 0 && (
                                <span className="text-[10px] text-teal-700 font-semibold shrink-0">
                                  +{packCount} u.
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug line-clamp-2">
                              {p.name}
                            </div>
                            {p.brand && (
                              <div className="text-[10px] text-slate-400 truncate mt-0.5 leading-tight">
                                {p.brand}
                              </div>
                            )}
                          </div>

                          <div className="mt-1.5 pt-1.5 border-t border-slate-100 flex items-baseline justify-between gap-1 tabular-nums">
                            <span className="text-xs font-bold text-teal-700 font-mono truncate">
                              {formatXof(p.sellingPriceXof)}
                              <span className="text-[9px] font-normal text-slate-500">
                                /{p.unit}
                              </span>
                            </span>
                            <span
                              className={`text-[10px] font-mono font-medium shrink-0 ${
                                avail <= p.minStockAlert ? 'text-amber-700' : 'text-slate-500'
                              }`}
                            >
                              {formatQty(avail, p.unit)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                    {pagedPosProducts.length === 0 && (
                      <div className="col-span-full bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                        Aucun produit disponible. Ajoutez des articles ou importez un catalogue depuis l’onglet Produits.
                      </div>
                    )}
                  </div>

                  {posTotalPages > 1 && (
                    <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-600">
                      <span className="tabular-nums">
                        Page {safePosPage}/{posTotalPages} ({filteredPosProducts.length} articles)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePosPage <= 1}
                          onClick={() => setPosPage((p) => Math.max(1, p - 1))}
                          className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={safePosPage >= posTotalPages}
                          onClick={() => setPosPage((p) => Math.min(posTotalPages, p + 1))}
                          className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: Multi-Unit Ticket / Panier */}
                <div
                  ref={checkoutPanelRef}
                  className={`lg:col-span-5 min-w-0 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 lg:sticky lg:top-20 ${
                    posMobilePane === 'cart' ? 'block' : 'hidden lg:block'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <h2 className="text-base font-display font-bold text-slate-900">
                      Ticket en cours
                    </h2>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        disabled={isTenantSuspended}
                        onClick={() => setShowCameraScanner(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
                      >
                        <ScanBarcode className="w-3.5 h-3.5" />
                        Scanner
                      </button>
                      {cart.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCart([])}
                          className="text-xs text-rose-700 hover:underline cursor-pointer"
                        >
                          Vider
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Customer select */}
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Client</label>
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Client comptoir (anonyme)</option>
                      {customers.map((c) => (
                        <option key={c.customerId} value={c.customerId}>
                          {c.name} {c.phone ? `(${c.phone})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Cart lines with multi-unit & decimal input */}
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {cartWithPricing.map((row) => {
                      const saleUnits = getProductUnitOptions(row.product, 'sale');
                      return (
                        <div key={row.key} className="py-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 truncate">
                                {row.product.name}
                              </div>
                              <div className="text-xs font-mono text-slate-500 tabular-nums">
                                {formatXof(row.unitPriceXof)} / {row.unitOption.unitName}
                                {row.tierApplied && (
                                  <span className="ml-1.5 text-emerald-700 font-sans font-semibold">
                                    · Tarif gros appliqué
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-right font-mono text-sm font-bold text-slate-900 tabular-nums shrink-0">
                              {formatXof(row.lineTotalXof)}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {saleUnits.length > 1 ? (
                              <select
                                value={row.unitOption.unitId}
                                onChange={(e) => switchCartLineUnit(row.key, e.target.value)}
                                className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                              >
                                {saleUnits.map((u) => (
                                  <option key={u.unitId} value={u.unitId}>
                                    {u.unitName} {u.factor !== 1 ? `(×${u.factor})` : ''}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                Unité : {row.unitOption.unitName}
                              </span>
                            )}

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setCartLineQuantity(row.key, row.quantity - 1)}
                                className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                min={0.01}
                                step={row.product.allowDecimal ? 'any' : 1}
                                value={row.quantity}
                                onChange={(e) =>
                                  setCartLineQuantity(row.key, Number(e.target.value))
                                }
                                className="w-16 px-1.5 py-1 text-center text-xs font-mono font-semibold border border-slate-300 rounded-md tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => setCartLineQuantity(row.key, row.quantity + 1)}
                                className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) => prev.filter((r) => r.key !== row.key))
                                }
                                title="Retirer la ligne"
                                className="p-1.5 text-slate-400 hover:text-rose-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {row.unitOption.factor > 1 && (
                            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                              Déstockage : -{formatQty(row.baseQtyDeducted, row.product.unit)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {cart.length === 0 && (
                      <div className="py-8 text-center text-xs text-slate-500">
                        Sélectionnez des articles à gauche ou scannez un code-barres.
                      </div>
                    )}
                  </div>

                  {/* Totals & Payment */}
                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Remise (FCFA)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={discountXof}
                          onChange={(e) => setDiscountXof(Math.max(0, Number(e.target.value)))}
                          className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Mode de paiement
                        </label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                            <option key={m} value={m}>
                              {PAYMENT_METHOD_LABELS[m]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {paymentMethod === 'cash' ? (
                      <div className="space-y-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Montant reçu du client (FCFA)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={tenderedXof || ''}
                          onChange={(e) => setTenderedXof(Math.max(0, Number(e.target.value)))}
                          placeholder={String(cartTotal)}
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setTenderedXof(cartTotal)}
                            className="px-2 py-1 text-[11px] font-mono font-medium border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 cursor-pointer"
                          >
                            Exact
                          </button>
                          {[2000, 5000, 10000, 20000].map((bill) => (
                            <button
                              key={bill}
                              type="button"
                              onClick={() => setTenderedXof(bill)}
                              className="px-2 py-1 text-[11px] font-mono font-medium border border-slate-200 rounded bg-white hover:bg-slate-100 cursor-pointer tabular-nums"
                            >
                              {bill.toLocaleString('fr-FR')}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Référence Mobile Money / TPE
                        </label>
                        <input
                          type="text"
                          value={paymentRef}
                          onChange={(e) => setPaymentRef(e.target.value)}
                          placeholder="Ex: OM261202.1145"
                          className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                    )}

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs tabular-nums">
                      <div className="flex justify-between text-slate-600">
                        <span>Sous-total</span>
                        <span className="font-mono">{formatXof(cartSubtotal)}</span>
                      </div>
                      <div className="flex justify-between text-base font-bold text-slate-900 pt-1 border-t border-slate-200">
                        <span>Total net</span>
                        <span className="font-mono text-teal-700">{formatXof(cartTotal)}</span>
                      </div>
                      {paymentMethod === 'cash' && changeDue > 0 && (
                        <div className="flex justify-between text-emerald-700 font-semibold">
                          <span>Monnaie à rendre</span>
                          <span className="font-mono">{formatXof(changeDue)}</span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={cart.length === 0 || posBusy || isTenantSuspended}
                      onClick={handleCompleteSale}
                      className="w-full py-3 px-4 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      {posBusy
                        ? 'Validation...'
                        : isOnline
                          ? `Encaisser ${formatXof(cartTotal)}`
                          : `Enregistrer hors-ligne (${formatXof(cartTotal)})`}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3. PRODUCTS CATALOGUE */}
          {tab === 'products' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">
                    Catalogue articles ({products.length} réf.)
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Unités de référence, conditionnements gros/détail, paliers tarifaires et import massif CSV.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isTenantSuspended || seedBusy}
                    onClick={async () => {
                      setSeedBusy(true);
                      try {
                        const created = await seedHardwareStarterCatalog(
                          tenant.tenantId,
                          user,
                          membership.role,
                          products,
                          warehouses
                        );
                        setSyncNotice(
                          created > 0
                            ? `${created} article(s) types ajoutés avec multi-unités et Dépôt Principal.`
                            : 'Les articles types sont déjà présents dans votre catalogue.'
                        );
                      } finally {
                        setSeedBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                    {seedBusy ? 'Initialisation...' : 'Catalogue type'}
                  </button>

                  <button
                    type="button"
                    disabled={isTenantSuspended}
                    onClick={() => setShowCsvImportModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                    Importer CSV
                  </button>

                  <button
                    type="button"
                    disabled={isTenantSuspended}
                    onClick={() => {
                      unlockPosAudio();
                      setShowCatalogScanner(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    <ScanBarcode className="w-3.5 h-3.5 text-teal-700" />
                    Scanner pour ajouter
                  </button>

                  <button
                    type="button"
                    disabled={isTenantSuspended}
                    onClick={() => {
                      setEditingProduct(null);
                      setPrefillBarcode('');
                      setShowProductModal(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter un produit
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Rechercher nom, SKU, code-barres, marque..."
                        value={prodSearch}
                        onChange={(e) => {
                          setProdSearch(e.target.value);
                          setProdPage(1);
                        }}
                        className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <select
                      value={prodCategory}
                      onChange={(e) => {
                        setProdCategory(e.target.value);
                        setProdPage(1);
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c === 'all' ? 'Toutes catégories' : c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {filteredCatalogProducts.length} réf. · Page {safeProdPage}/{prodTotalPages}
                  </span>
                </div>

                {/* Mobile cards */}
                <div className="sm:hidden divide-y divide-slate-200">
                  {pagedCatalogProducts.map((p) => (
                    <div key={p.productId} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {p.name}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            <span className="font-mono">{p.sku}</span> · {p.category} · {p.unit}
                            {p.packUnits && p.packUnits.length > 0
                              ? ` (+${p.packUnits.length} cond.)`
                              : ''}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-mono font-semibold shrink-0 tabular-nums ${
                            p.stockQuantity <= p.minStockAlert
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {formatQty(p.stockQuantity, p.unit)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <div className="text-xs tabular-nums">
                          <span className="text-slate-500">CMP </span>
                          <span className="font-mono text-slate-700">
                            {formatXof(p.purchasePriceXof)}
                          </span>
                          <span className="text-slate-300 mx-1.5">·</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {formatXof(p.sellingPriceXof)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(p);
                              setShowProductModal(true);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            Modifier
                          </button>
                          {(membership.role === 'admin' || membership.role === 'manager') && (
                            <button
                              type="button"
                              onClick={() => removeProduct(tenant.tenantId, p.productId)}
                              className="p-1.5 text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                              title="Supprimer"
                              aria-label="Supprimer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {pagedCatalogProducts.length === 0 && (
                    <div className="py-10 px-4 text-center text-sm text-slate-500">
                      Aucun produit correspondant au filtre.
                    </div>
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">SKU / EAN</th>
                        <th className="py-3 px-4 font-medium">Produit & Unités</th>
                        <th className="py-3 px-4 font-medium">Catégorie</th>
                        <th className="py-3 px-4 font-medium text-right">CMP Achat</th>
                        <th className="py-3 px-4 font-medium text-right">Prix Vente</th>
                        <th className="py-3 px-4 font-medium text-right">Stock</th>
                        <th className="py-3 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pagedCatalogProducts.map((p) => (
                        <tr key={p.productId} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-mono text-xs text-slate-700">{p.sku}</div>
                            {p.barcode && (
                              <div className="font-mono text-[10px] text-slate-400">
                                {p.barcode}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">
                              {p.name}
                              {p.brand && (
                                <span className="text-xs text-slate-400 ml-1.5">· {p.brand}</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Réf : {p.unit}
                              {p.allowDecimal ? ' (décimal)' : ''}
                              {p.packUnits && p.packUnits.length > 0
                                ? ` · ${p.packUnits.map((u) => `${u.unitName} ×${u.factor}`).join(', ')}`
                                : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{p.category}</td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                            {formatXof(p.purchasePriceXof)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatXof(p.sellingPriceXof)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <div
                              className={`text-xs font-semibold ${
                                p.stockQuantity <= p.minStockAlert
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {formatQty(p.stockQuantity, p.unit)}
                            </div>
                            {p.packUnits && p.packUnits.length > 0 && (
                              <div className="text-[10px] text-slate-500">
                                {formatPackagingSummary(p)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(p);
                                setShowProductModal(true);
                              }}
                              className="text-xs font-medium text-slate-700 hover:text-slate-900 underline cursor-pointer"
                            >
                              Modifier
                            </button>
                            {(membership.role === 'admin' || membership.role === 'manager') && (
                              <button
                                type="button"
                                onClick={() => removeProduct(tenant.tenantId, p.productId)}
                                className="text-xs text-rose-700 hover:text-rose-900 cursor-pointer"
                                title="Supprimer"
                              >
                                <Trash2 className="w-3.5 h-3.5 inline" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {pagedCatalogProducts.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                            Aucun produit enregistré ou correspondant au filtre.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {prodTotalPages > 1 && (
                  <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                    <span>
                      Affichage {(safeProdPage - 1) * PROD_PAGE_SIZE + 1}–
                      {Math.min(safeProdPage * PROD_PAGE_SIZE, filteredCatalogProducts.length)} sur{' '}
                      {filteredCatalogProducts.length}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeProdPage <= 1}
                        onClick={() => setProdPage((p) => Math.max(1, p - 1))}
                        className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={safeProdPage >= prodTotalPages}
                        onClick={() => setProdPage((p) => Math.min(prodTotalPages, p + 1))}
                        className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. STOCK & DÉPÔTS */}
          {tab === 'stock' && (
            <QuincaillerieStockModule
              tenant={tenant}
              user={user}
              role={membership.role}
              isSuspended={isTenantSuspended}
              canManageProducts={perms.products && !isTenantSuspended}
              products={products}
              warehouses={warehouses}
              suppliers={suppliers}
              movements={movements}
              receptions={stockReceptions}
              onQuickAdjust={(p) => {
                setStockTarget(p);
                setStockType('in');
                setStockQty(10);
                setStockReason('Approvisionnement fournisseur');
                setStockWhId(effectivePosWarehouseId || '');
              }}
              onCreateProductFromCode={
                perms.products && !isTenantSuspended
                  ? (code) => {
                      setEditingProduct(null);
                      setPrefillBarcode(code.trim());
                      setShowProductModal(true);
                    }
                  : undefined
              }
              onNotice={setSyncNotice}
            />
          )}

          {/* 4B. INVENTAIRE PHYSIQUE TOURNANT (RÉEL VS THÉORIQUE) */}
          {tab === 'inventory' && (
            <InventoryModule
              tenant={tenant}
              user={user}
              role={membership.role}
              isSuspended={isTenantSuspended}
              canManageProducts={perms.products && !isTenantSuspended}
              products={products}
              warehouses={warehouses}
              sessions={inventorySessions}
              onCreateProductFromCode={
                perms.products && !isTenantSuspended
                  ? (code) => {
                      setEditingProduct(null);
                      setPrefillBarcode(code.trim());
                      setShowProductModal(true);
                    }
                  : undefined
              }
              onNotice={setSyncNotice}
            />
          )}

          {/* 5. SALES */}
          {tab === 'sales' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">
                    Ventes, tickets & file de synchronisation
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Historique consolidé Cloud Firestore et opérations locales IndexedDB.
                  </p>
                </div>

                {offlineQueue.length > 0 && (
                  <button
                    type="button"
                    disabled={!isOnline || syncing}
                    onClick={runOfflineSync}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Synchroniser la file ({offlineQueue.length})
                  </button>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Mobile sales cards */}
                <div className="sm:hidden divide-y divide-slate-200">
                  {allCombinedSales.map((s) => (
                    <div key={s.clientTxId} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                            {s.clientTxId}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {new Date(s.localCreatedAt).toLocaleString('fr-FR', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}{' '}
                            · {s.cashierName}
                          </div>
                        </div>
                        <div className="font-mono text-sm font-bold text-slate-900 shrink-0 tabular-nums">
                          {formatXof(s.totalXof)}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs pt-1">
                        <div className="text-slate-600">
                          {PAYMENT_METHOD_LABELS[s.paymentMethod]} ·{' '}
                          <span
                            className={
                              s.syncOrigin === 'offline_queue'
                                ? 'text-amber-700 font-medium'
                                : 'text-emerald-700 font-medium'
                            }
                          >
                            {s.syncOrigin === 'offline_queue' ? 'File locale' : 'Synchronisé'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setReceiptViewMode('ticket');
                              setReceiptSale(s);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-teal-700 border border-teal-200 rounded-lg hover:bg-teal-50 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Ticket
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReceiptViewMode('invoice');
                              setReceiptSale(s);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Facture
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {allCombinedSales.length === 0 && (
                    <div className="py-10 px-4 text-center text-sm text-slate-500">
                      Aucune vente enregistrée.
                    </div>
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">ID Ticket</th>
                        <th className="py-3 px-4 font-medium">Date</th>
                        <th className="py-3 px-4 font-medium">Caissier / Client</th>
                        <th className="py-3 px-4 font-medium">Paiement</th>
                        <th className="py-3 px-4 font-medium">État Sync</th>
                        <th className="py-3 px-4 font-medium text-right">Total</th>
                        <th className="py-3 px-4 font-medium text-right">Reçu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {allCombinedSales.map((s) => (
                        <tr key={s.clientTxId} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-slate-700">
                            {s.clientTxId}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums">
                            {new Date(s.localCreatedAt).toLocaleString('fr-FR', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            <div className="font-medium text-slate-900">{s.cashierName}</div>
                            <div className="text-slate-500">{s.customerName || 'Comptoir'}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            {PAYMENT_METHOD_LABELS[s.paymentMethod]}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span
                              className={
                                s.syncOrigin === 'offline_queue'
                                  ? 'text-amber-700 font-medium'
                                  : 'text-emerald-700 font-medium'
                              }
                            >
                              {s.syncOrigin === 'offline_queue' ? 'File locale' : 'Synchronisé'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatXof(s.totalXof)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setReceiptViewMode('ticket');
                                  setReceiptSale(s);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Ticket
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReceiptViewMode('invoice');
                                  setReceiptSale(s);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                Facture
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {allCombinedSales.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                            Aucune vente enregistrée.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 6. CUSTOMERS */}
          {tab === 'customers' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">Clients</h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Répertoire clients et suivi du volume d’achats.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCustForm({
                      customerId: '',
                      name: '',
                      phone: '+226 ',
                      email: '',
                      city: tenant.city || 'Ouagadougou',
                      creditBalanceXof: 0,
                      totalSpentXof: 0,
                      isEdit: false,
                    });
                    setShowCustModal(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Nouveau client
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Mobile cards */}
                <div className="sm:hidden divide-y divide-slate-200">
                  {customers.map((c) => (
                    <div key={c.customerId} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">{c.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          <span className="font-mono">{c.phone}</span> · {c.city}
                        </div>
                        <div className="text-xs font-mono font-semibold text-teal-700 mt-1 tabular-nums">
                          {formatXof(c.totalSpentXof)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCustForm({ ...c, isEdit: true });
                          setShowCustModal(true);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-teal-700 border border-teal-200 rounded-lg hover:bg-teal-50 shrink-0 cursor-pointer"
                      >
                        Modifier
                      </button>
                    </div>
                  ))}
                  {customers.length === 0 && (
                    <div className="py-8 px-4 text-center text-sm text-slate-500">
                      Aucun client enregistré.
                    </div>
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">Nom</th>
                        <th className="py-3 px-4 font-medium">Téléphone</th>
                        <th className="py-3 px-4 font-medium">Ville</th>
                        <th className="py-3 px-4 font-medium text-right">Total achats</th>
                        <th className="py-3 px-4 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {customers.map((c) => (
                        <tr key={c.customerId} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-medium text-slate-900">{c.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">{c.phone}</td>
                          <td className="py-3 px-4 text-xs text-slate-600">{c.city}</td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                            {formatXof(c.totalSpentXof)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setCustForm({ ...c, isEdit: true });
                                setShowCustModal(true);
                              }}
                              className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                            >
                              Modifier
                            </button>
                          </td>
                        </tr>
                      ))}
                      {customers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                            Aucun client enregistré.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 7. SUPPLIERS */}
          {tab === 'suppliers' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">Fournisseurs</h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Partenaires d’approvisionnement et grossistes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSupForm({
                      supplierId: '',
                      name: '',
                      phone: '+226 ',
                      email: '',
                      category: 'Grossiste',
                      city: tenant.city || 'Ouagadougou',
                      isEdit: false,
                    });
                    setShowSupModal(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Nouveau fournisseur
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Mobile cards */}
                <div className="sm:hidden divide-y divide-slate-200">
                  {suppliers.map((s) => (
                    <div key={s.supplierId} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">{s.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {s.category} · <span className="font-mono">{s.phone}</span> · {s.city}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSupForm({ ...s, isEdit: true });
                          setShowSupModal(true);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-teal-700 border border-teal-200 rounded-lg hover:bg-teal-50 shrink-0 cursor-pointer"
                      >
                        Modifier
                      </button>
                    </div>
                  ))}
                  {suppliers.length === 0 && (
                    <div className="py-8 px-4 text-center text-sm text-slate-500">
                      Aucun fournisseur enregistré.
                    </div>
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">Fournisseur</th>
                        <th className="py-3 px-4 font-medium">Catégorie</th>
                        <th className="py-3 px-4 font-medium">Téléphone</th>
                        <th className="py-3 px-4 font-medium">Ville</th>
                        <th className="py-3 px-4 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {suppliers.map((s) => (
                        <tr key={s.supplierId} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-medium text-slate-900">{s.name}</td>
                          <td className="py-3 px-4 text-xs text-slate-600">{s.category}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">{s.phone}</td>
                          <td className="py-3 px-4 text-xs text-slate-600">{s.city}</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSupForm({ ...s, isEdit: true });
                                setShowSupModal(true);
                              }}
                              className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                            >
                              Modifier
                            </button>
                          </td>
                        </tr>
                      ))}
                      {suppliers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                            Aucun fournisseur enregistré.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 7B. COMPTABILITÉ SIMPLIFIÉE */}
          {tab === 'accounting' && (
            <AccountingModule
              tenant={tenant}
              user={user}
              role={membership.role}
              isSuspended={isTenantSuspended}
              sales={allCombinedSales}
              products={products}
              entries={accountingEntries}
              onNotice={setSyncNotice}
            />
          )}

          {/* 8. REPORTS & VALORISATION */}
          {tab === 'reports' && (
            <ReportsProView
              products={products}
              allCombinedSales={allCombinedSales}
              dashboardStats={dashboardStats}
              onExportSalesCsv={handleExportCsv}
            />
          )}

          {/* 9. TEAM, REGISTERS, AUDIT & SUPPORT */}
          {tab === 'team' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-900">
                  Équipe, caisses, audit & assistance
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Contrôle des rôles RBAC, invitations par e-mail Google et support DIGISOLIA.
                </p>
              </div>

              {/* Inviter un collaborateur */}
              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
                  <h2 className="text-sm font-semibold text-slate-900 mb-3">
                    Inviter un collaborateur
                  </h2>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await inviteTenantMember(
                          tenant,
                          user,
                          inviteForm.email,
                          inviteForm.name,
                          inviteForm.role,
                          inviteForm.assignedRegisterId
                        );
                        setInviteForm({ ...inviteForm, email: '', name: '' });
                        setSyncNotice(`Invitation envoyée à ${inviteForm.email.trim()}.`);
                      } catch (err) {
                        setSyncNotice(
                          err instanceof Error
                            ? err.message
                            : 'Impossible d’envoyer l’invitation.'
                        );
                      }
                    }}
                    className="space-y-3"
                  >
                    <input
                      type="text"
                      required
                      placeholder="Nom complet"
                      value={inviteForm.name}
                      onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="email"
                      required
                      placeholder="Adresse e-mail Google"
                      value={inviteForm.email}
                      onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <select
                      value={inviteForm.role}
                      onChange={(e) =>
                        setInviteForm({ ...inviteForm, role: e.target.value as TenantRole })
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {(Object.keys(ROLE_LABELS) as TenantRole[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="w-full py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                    >
                      Envoyer l’invitation RBAC
                    </button>
                  </form>

                  {invites.filter((i) => i.status === 'pending').length > 0 && (
                    <div className="mt-5 pt-4 border-t border-slate-200 space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Invitations en attente
                      </div>
                      {invites
                        .filter((i) => i.status === 'pending')
                        .map((i) => (
                          <div
                            key={i.inviteId}
                            className="flex items-center justify-between text-xs py-1.5"
                          >
                            <span className="truncate">
                              {i.email} · {ROLE_LABELS[i.role]}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await revokeTenantInvite(i.inviteId);
                                  setSyncNotice(`Invitation de ${i.email} révoquée.`);
                                } catch (err) {
                                  setSyncNotice(
                                    err instanceof Error
                                      ? err.message
                                      : 'Impossible de révoquer l’invitation.'
                                  );
                                }
                              }}
                              className="text-rose-700 hover:underline cursor-pointer"
                            >
                              Révoquer
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Liste membres */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Membres du commerce ({members.length})
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {members.map((m) => (
                      <div
                        key={m.uid}
                        className="p-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-medium text-slate-900">{m.name}</div>
                          <div className="text-xs text-slate-500">{m.email}</div>
                        </div>

                        {m.uid === user.uid ? (
                          <span className="text-xs font-medium text-teal-700">
                            {ROLE_LABELS[m.role]} (Vous)
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <select
                              value={m.role}
                              onChange={async (e) => {
                                try {
                                  await updateMemberRoleOrStatus(
                                    tenant.tenantId,
                                    user,
                                    m,
                                    e.target.value as TenantRole,
                                    m.status
                                  );
                                } catch (err) {
                                  setSyncNotice(
                                    err instanceof Error
                                      ? err.message
                                      : 'Impossible de modifier le rôle du membre.'
                                  );
                                }
                              }}
                              className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                            >
                              {(Object.keys(ROLE_LABELS) as TenantRole[]).map((r) => (
                                <option key={r} value={r}>
                                  {ROLE_LABELS[r]}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await updateMemberRoleOrStatus(
                                    tenant.tenantId,
                                    user,
                                    m,
                                    m.role,
                                    m.status === 'active' ? 'suspended' : 'active'
                                  );
                                } catch (err) {
                                  setSyncNotice(
                                    err instanceof Error
                                      ? err.message
                                      : 'Impossible de modifier le statut du membre.'
                                  );
                                }
                              }}
                              className={`px-2.5 py-1 text-xs font-medium border rounded-md cursor-pointer ${
                                m.status === 'active'
                                  ? 'border-rose-300 text-rose-700'
                                  : 'border-emerald-300 text-emerald-700'
                              }`}
                            >
                              {m.status === 'active' ? 'Suspendre' : 'Réactiver'}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Codes d'accès rapides */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-teal-700" />
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Codes d’accès rapides au commerce
                      </h2>
                      <p className="text-xs text-slate-500">
                        Générez un code direct pour connecter un terminal ou un collaborateur sans invitation par e-mail préalable.
                      </p>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setCodeBusy(true);
                    try {
                      await createTenantAccessCode(tenant, user, {
                        role: codeForm.role,
                        label: codeForm.label,
                        maxUses: codeForm.maxUses,
                      });
                      setSyncNotice('Code d’accès créé.');
                    } catch (err) {
                      setSyncNotice(
                        err instanceof Error
                          ? err.message
                          : 'Impossible de générer le code d’accès.'
                      );
                    } finally {
                      setCodeBusy(false);
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input
                    type="text"
                    required
                    placeholder="Libellé (ex: Caisse 02)"
                    value={codeForm.label}
                    onChange={(e) => setCodeForm({ ...codeForm, label: e.target.value })}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  <select
                    value={codeForm.role}
                    onChange={(e) =>
                      setCodeForm({ ...codeForm, role: e.target.value as TenantRole })
                    }
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(ROLE_LABELS) as TenantRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={codeForm.maxUses}
                    onChange={(e) =>
                      setCodeForm({
                        ...codeForm,
                        maxUses: Math.min(100, Math.max(1, Number(e.target.value) || 1)),
                      })
                    }
                    className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg tabular-nums"
                    title="Nombre maximal d'utilisations"
                  />
                  <button
                    type="submit"
                    disabled={codeBusy}
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {codeBusy ? 'Génération...' : 'Générer un code'}
                  </button>
                </form>

                {accessCodes.length > 0 ? (
                  <div className="divide-y divide-slate-200 border-t border-slate-200 pt-2">
                    {accessCodes.map((ac) => {
                      const isActive = ac.status === 'active' && ac.usesCount < ac.maxUses;
                      return (
                        <div
                          key={ac.code}
                          className="py-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold tracking-wider text-slate-900 tabular-nums">
                                {ac.code}
                              </span>
                              <span className="text-xs font-medium text-slate-600">
                                {ROLE_LABELS[ac.role]}
                              </span>
                              <span
                                className={`text-xs font-medium ${
                                  isActive
                                    ? 'text-emerald-700'
                                    : ac.status === 'revoked'
                                    ? 'text-rose-700'
                                    : 'text-slate-500'
                                }`}
                              >
                                · {isActive ? 'Actif' : ac.status === 'revoked' ? 'Révoqué' : 'Épuisé'}
                              </span>
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                              {ac.label} · {ac.usesCount}/{ac.maxUses} utilisation(s)
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(ac.code);
                                setCopiedCode(ac.code);
                                setTimeout(() => setCopiedCode(null), 2000);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
                            >
                              {copiedCode === ac.code ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  Copié
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copier
                                </>
                              )}
                            </button>
                            {isActive && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await revokeTenantAccessCode(ac.code);
                                    setSyncNotice(`Code ${ac.code} révoqué.`);
                                  } catch (err) {
                                    setSyncNotice(
                                      err instanceof Error
                                        ? err.message
                                        : 'Impossible de révoquer ce code.'
                                    );
                                  }
                                }}
                                className="px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-200 rounded-md hover:bg-rose-50 cursor-pointer"
                              >
                                Révoquer
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 pt-1">
                    Aucun code créé depuis cet espace pour le moment.
                  </p>
                )}
              </div>

              {/* Caisses + Support */}
              <div className="grid lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-slate-900">Ajouter une caisse</h2>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!regForm.name.trim()) return;
                      try {
                        await createRegister(
                          tenant.tenantId,
                          regForm.name,
                          regForm.code,
                          regForm.branchName,
                          regForm.openingFloatXof,
                          user.uid
                        );
                        setRegForm({ ...regForm, name: '' });
                        setSyncNotice('Nouvelle caisse créée.');
                      } catch (err) {
                        setSyncNotice(
                          err instanceof Error
                            ? err.message
                            : 'Impossible de créer la caisse.'
                        );
                      }
                    }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    <input
                      type="text"
                      required
                      placeholder="Nom (ex: Caisse 02)"
                      value={regForm.name}
                      onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Code (CAISSE-02)"
                      value={regForm.code}
                      onChange={(e) => setRegForm({ ...regForm, code: e.target.value })}
                      className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      placeholder="Succursale / Rayon"
                      value={regForm.branchName}
                      onChange={(e) => setRegForm({ ...regForm, branchName: e.target.value })}
                      className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      Créer la caisse
                    </button>
                  </form>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Headphones className="w-4 h-4 text-teal-700" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      Contacter le support DIGISOLIA
                    </h2>
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await createSupportTicket(
                          user,
                          tenant,
                          ticketForm.subject,
                          ticketForm.description,
                          ticketForm.priority,
                          ticketForm.supportAccessGranted
                        );
                        setTicketForm({
                          subject: '',
                          description: '',
                          priority: 'medium',
                          supportAccessGranted: false,
                        });
                        setSyncNotice('Demande envoyée au support DIGISOLIA.');
                      } catch (err) {
                        setSyncNotice(
                          err instanceof Error
                            ? err.message
                            : 'Impossible d’envoyer le ticket de support.'
                        );
                      }
                    }}
                    className="space-y-3"
                  >
                    <input
                      type="text"
                      required
                      minLength={3}
                      placeholder="Objet de la demande"
                      value={ticketForm.subject}
                      onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <textarea
                      required
                      minLength={5}
                      rows={2}
                      placeholder="Décrivez votre besoin technique..."
                      value={ticketForm.description}
                      onChange={(e) =>
                        setTicketForm({ ...ticketForm, description: e.target.value })
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ticketForm.supportAccessGranted}
                          onChange={(e) =>
                            setTicketForm({
                              ...ticketForm,
                              supportAccessGranted: e.target.checked,
                            })
                          }
                          className="w-3.5 h-3.5 accent-teal-700"
                        />
                        <span>Autoriser l’accès support audité</span>
                      </label>
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                      >
                        Envoyer le ticket
                      </button>
                    </div>
                  </form>

                  {myTickets.length > 0 && (
                    <div className="pt-3 border-t border-slate-200 space-y-2">
                      {myTickets.map((tk) => (
                        <div
                          key={tk.ticketId}
                          className="text-xs flex items-center justify-between gap-2 py-1"
                        >
                          <span className="truncate font-medium text-slate-800">{tk.subject}</span>
                          {tk.status !== 'resolved' && (
                            <button
                              type="button"
                              onClick={() =>
                                toggleTicketSupportAccess(tk.ticketId, !tk.supportAccessGranted)
                              }
                              className="text-teal-700 hover:underline whitespace-nowrap cursor-pointer"
                            >
                              {tk.supportAccessGranted ? 'Révoquer accès' : 'Autoriser accès'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Audit Logs */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Journal d’audit de sécurité ({auditLogs.length})
                  </h2>
                </div>
                <div className="divide-y divide-slate-200">
                  {auditLogs.slice(0, 15).map((log) => (
                    <div
                      key={log.logId}
                      className="px-4 sm:px-5 py-3 flex flex-wrap items-start sm:items-center justify-between gap-2 sm:gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                        <span className="text-slate-400 mx-2">·</span>
                        <span className="text-slate-600 break-words">{log.details}</span>
                      </div>
                      <span className="text-slate-500 font-mono truncate max-w-full">
                        {log.actorEmail}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 10. SETTINGS */}
          {tab === 'settings' && (
            <div className="max-w-2xl space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-900">
                  Paramètres du commerce
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Informations affichées sur les tickets 80mm, les factures A4 et la synchronisation hors-ligne.
                </p>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await updateTenantSettings(tenant.tenantId, storeForm);
                  saveStoreFiscalProfile(tenant.tenantId, fiscalForm);
                  setSyncNotice('Paramètres de l’entreprise et mentions facture mis à jour.');
                }}
                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nom commercial
                  </label>
                  <input
                    type="text"
                    required
                    value={storeForm.name}
                    onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Ville</label>
                    <select
                      value={storeForm.city}
                      onChange={(e) => setStoreForm({ ...storeForm, city: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {BURKINA_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Téléphone
                    </label>
                    <input
                      type="text"
                      value={storeForm.phone}
                      onChange={(e) => setStoreForm({ ...storeForm, phone: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Adresse</label>
                  <input
                    type="text"
                    value={storeForm.address}
                    onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      IFU (Facture A4)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 00123456A"
                      value={fiscalForm.ifu}
                      onChange={(e) => setFiscalForm({ ...fiscalForm, ifu: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      RCCM (Facture A4)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: BF-OUA-2026-B..."
                      value={fiscalForm.rccm}
                      onChange={(e) => setFiscalForm({ ...fiscalForm, rccm: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Régime fiscal
                    </label>
                    <input
                      type="text"
                      placeholder="CME / RSI / Réel..."
                      value={fiscalForm.regime}
                      onChange={(e) => setFiscalForm({ ...fiscalForm, regime: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pied de facture A4 (garantie / conditions)
                  </label>
                  <input
                    type="text"
                    value={fiscalForm.invoiceFooter}
                    onChange={(e) =>
                      setFiscalForm({ ...fiscalForm, invoiceFooter: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={storeForm.syncEnabled}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, syncEnabled: e.target.checked })
                    }
                    className="w-4 h-4 accent-teal-700"
                  />
                  <span>Activer la synchronisation automatique IndexedDB au retour d’Internet</span>
                </label>

                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <PWAInstallButton variant="full" />
                  <button
                    type="submit"
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                  >
                    Enregistrer
                  </button>
                </div>
              </form>

              {/* Configuration En-tête, Logo, Pied de page & QR USSD du Reçu */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const saved = saveStoreFiscalProfile(tenant.tenantId, fiscalForm);
                  setSyncNotice(
                    saved
                      ? 'Reçu enregistré (logo, en-tête, pied & QR USSD — aperçu & Bluetooth ESC/POS).'
                      : 'Échec de sauvegarde locale (espace navigateur plein).'
                  );
                }}
                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-lg bg-slate-100 text-teal-700 flex items-center justify-center shrink-0">
                      <Receipt className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Logo, en-tête, pied & QR USSD du reçu (58/80mm & Bluetooth)
                      </h2>
                      <p className="text-xs text-slate-500">
                        Personnalisez le logo, le texte et le QR code Orange Money (*144*2*1 / *144*10) de vos reçus et factures A4.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const reset = {
                        ...fiscalForm,
                        receiptHeaderTitle: DEFAULT_FISCAL_PROFILE.receiptHeaderTitle,
                        receiptHeaderSubtitle: DEFAULT_FISCAL_PROFILE.receiptHeaderSubtitle,
                        receiptShowAddress: DEFAULT_FISCAL_PROFILE.receiptShowAddress,
                        receiptShowDomain: DEFAULT_FISCAL_PROFILE.receiptShowDomain,
                        receiptShowIfuInHeader: DEFAULT_FISCAL_PROFILE.receiptShowIfuInHeader,
                        receiptFooterLine1: DEFAULT_FISCAL_PROFILE.receiptFooterLine1,
                        receiptFooterLine2: DEFAULT_FISCAL_PROFILE.receiptFooterLine2,
                        receiptLogoDataUrl: DEFAULT_FISCAL_PROFILE.receiptLogoDataUrl,
                        receiptQrEnabled: DEFAULT_FISCAL_PROFILE.receiptQrEnabled,
                        receiptQrUssdMode: DEFAULT_FISCAL_PROFILE.receiptQrUssdMode,
                        receiptQrPhoneOrCode: DEFAULT_FISCAL_PROFILE.receiptQrPhoneOrCode,
                        receiptQrLabel: DEFAULT_FISCAL_PROFILE.receiptQrLabel,
                        receiptQrIncludeAmount: DEFAULT_FISCAL_PROFILE.receiptQrIncludeAmount,
                        receiptQrUseTelPrefix: DEFAULT_FISCAL_PROFILE.receiptQrUseTelPrefix,
                      };
                      setFiscalForm(reset);
                      saveStoreFiscalProfile(tenant.tenantId, reset);
                      setReceiptLogoError(null);
                      setSyncNotice('Modèle de reçu réinitialisé.');
                    }}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                  >
                    Réinitialiser
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
                  <div className="lg:col-span-3 space-y-3">
                    {/* Logo boutique */}
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                          <ImageIcon className="w-4 h-4 text-teal-700" />
                          Logo sur les reçus et factures A4
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={receiptLogoInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleSettingsLogoUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => receiptLogoInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-300 rounded-lg hover:bg-teal-50 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {fiscalForm.receiptLogoDataUrl ? 'Changer le logo' : 'Importer un logo'}
                          </button>
                          {fiscalForm.receiptLogoDataUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = { ...fiscalForm, receiptLogoDataUrl: '' };
                                setFiscalForm(next);
                                saveStoreFiscalProfile(tenant.tenantId, next);
                                setSyncNotice('Logo supprimé.');
                              }}
                              aria-label="Supprimer le logo"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      {fiscalForm.receiptLogoDataUrl ? (
                        <div className="flex items-center gap-3 pt-1">
                          <img
                            src={fiscalForm.receiptLogoDataUrl}
                            alt="Logo actuel du reçu"
                            className="h-12 max-w-[140px] object-contain bg-white border border-slate-200 rounded p-1"
                          />
                          <span className="text-[11px] text-slate-600">
                            Redimensionné automatiquement pour une impression nette (écran, PDF & Bluetooth ESC/POS).
                          </span>
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          PNG, JPG ou WebP (fond blanc recommandé pour les imprimantes thermiques).
                        </p>
                      )}
                      {receiptLogoError && (
                        <p className="text-[11px] font-medium text-rose-700">
                          {receiptLogoError}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Titre d’en-tête du reçu (optionnel — par défaut : {storeForm.name})
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        placeholder={storeForm.name}
                        value={fiscalForm.receiptHeaderTitle}
                        onChange={(e) =>
                          setFiscalForm({ ...fiscalForm, receiptHeaderTitle: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Sous-titre / activité / horaires (plusieurs lignes possibles)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={160}
                        placeholder="Ex: Commerce général · Vente en gros & détail&#10;Ouvert Lun-Sam 07h30 - 19h30"
                        value={fiscalForm.receiptHeaderSubtitle}
                        onChange={(e) =>
                          setFiscalForm({ ...fiscalForm, receiptHeaderSubtitle: e.target.value })
                        }
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg resize-none"
                      />
                    </div>

                    <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={fiscalForm.receiptShowAddress}
                          onChange={(e) =>
                            setFiscalForm({
                              ...fiscalForm,
                              receiptShowAddress: e.target.checked,
                            })
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>Afficher adresse & téléphone</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={fiscalForm.receiptShowDomain}
                          onChange={(e) =>
                            setFiscalForm({
                              ...fiscalForm,
                              receiptShowDomain: e.target.checked,
                            })
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>Afficher lien boutique</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={fiscalForm.receiptShowIfuInHeader}
                          onChange={(e) =>
                            setFiscalForm({
                              ...fiscalForm,
                              receiptShowIfuInHeader: e.target.checked,
                            })
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>Afficher IFU / RCCM</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Pied de reçu — Ligne 1
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          placeholder="Merci de votre visite"
                          value={fiscalForm.receiptFooterLine1}
                          onChange={(e) =>
                            setFiscalForm({ ...fiscalForm, receiptFooterLine1: e.target.value })
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Pied de reçu — Ligne 2 (garantie / SAV)
                        </label>
                        <input
                          type="text"
                          maxLength={140}
                          placeholder="Articles ni repris ni échangés après 48h"
                          value={fiscalForm.receiptFooterLine2}
                          onChange={(e) =>
                            setFiscalForm({ ...fiscalForm, receiptFooterLine2: e.target.value })
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    {/* QR Code Orange Money USSD */}
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fiscalForm.receiptQrEnabled}
                            onChange={(e) =>
                              setFiscalForm({
                                ...fiscalForm,
                                receiptQrEnabled: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-teal-700"
                          />
                          <QrCode className="w-4 h-4 text-teal-700" />
                          <span>QR code paiement Orange Money (USSD) au bas du reçu</span>
                        </label>
                        {previewUssdQrInfo && (
                          <span className="font-mono text-xs font-bold text-teal-800">
                            {previewUssdQrInfo.displayText}
                          </span>
                        )}
                      </div>

                      {fiscalForm.receiptQrEnabled && (
                        <div className="space-y-2.5 pt-1">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setFiscalForm({
                                  ...fiscalForm,
                                  receiptQrUssdMode: 'transfer',
                                })
                              }
                              className={`px-3 py-2 text-xs font-medium rounded-lg border text-left cursor-pointer ${
                                fiscalForm.receiptQrUssdMode === 'transfer'
                                  ? 'bg-teal-50 border-teal-400 text-teal-900'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <div className="font-semibold">Transfert numéro</div>
                              <div className="font-mono text-[11px] opacity-80">
                                *144*2*1*numéro#
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFiscalForm({
                                  ...fiscalForm,
                                  receiptQrUssdMode: 'merchant',
                                })
                              }
                              className={`px-3 py-2 text-xs font-medium rounded-lg border text-left cursor-pointer ${
                                fiscalForm.receiptQrUssdMode === 'merchant'
                                  ? 'bg-teal-50 border-teal-400 text-teal-900'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <div className="font-semibold">Paiement marchand / agence</div>
                              <div className="font-mono text-[11px] opacity-80">
                                *144*10*numéro agence#
                              </div>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                {fiscalForm.receiptQrUssdMode === 'merchant'
                                  ? 'Numéro agence / Code marchand'
                                  : 'Numéro Orange Money'}
                              </label>
                              <input
                                type="tel"
                                placeholder={
                                  fiscalForm.receiptQrUssdMode === 'merchant'
                                    ? 'Ex: 123456'
                                    : 'Ex: 70123456'
                                }
                                value={fiscalForm.receiptQrPhoneOrCode}
                                onChange={(e) =>
                                  setFiscalForm({
                                    ...fiscalForm,
                                    receiptQrPhoneOrCode: e.target.value,
                                  })
                                }
                                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 bg-white rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                                Libellé affiché au-dessus du QR
                              </label>
                              <input
                                type="text"
                                maxLength={80}
                                placeholder="Scanner pour payer (Orange Money)"
                                value={fiscalForm.receiptQrLabel}
                                onChange={(e) =>
                                  setFiscalForm({
                                    ...fiscalForm,
                                    receiptQrLabel: e.target.value,
                                  })
                                }
                                className="w-full px-3 py-2 text-xs border border-slate-300 bg-white rounded-lg"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={fiscalForm.receiptQrIncludeAmount}
                                onChange={(e) =>
                                  setFiscalForm({
                                    ...fiscalForm,
                                    receiptQrIncludeAmount: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 accent-teal-700"
                              />
                              <span>Inclure automatiquement le montant du ticket</span>
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={fiscalForm.receiptQrUseTelPrefix}
                                onChange={(e) =>
                                  setFiscalForm({
                                    ...fiscalForm,
                                    receiptQrUseTelPrefix: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 accent-teal-700"
                              />
                              <span>Ouvrir le numéroteur au scan (tel:)</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Live miniature thermal ticket preview */}
                  <div className="lg:col-span-2 bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                    <div className="text-[10px] font-sans font-semibold text-slate-500 uppercase tracking-wide">
                      Aperçu ticket thermique
                    </div>
                    <div className="receipt-text bg-white border border-slate-300 rounded p-3.5 space-y-2 text-[11.5px] font-semibold text-black">
                      <div className="text-center border-b-2 border-dashed border-black pb-2 space-y-0.5">
                        {fiscalForm.receiptLogoDataUrl && (
                          <img
                            src={fiscalForm.receiptLogoDataUrl}
                            alt="Aperçu logo"
                            className="mx-auto mb-1 max-h-12 max-w-[75%] object-contain"
                          />
                        )}
                        <div className="font-bold uppercase text-[13px] text-black leading-tight">
                          {fiscalForm.receiptHeaderTitle || storeForm.name || tenant.name}
                        </div>
                        {fiscalForm.receiptHeaderSubtitle &&
                          fiscalForm.receiptHeaderSubtitle
                            .split(/\r?\n/)
                            .map((l) => l.trim())
                            .filter(Boolean)
                            .map((line, i) => (
                              <div key={i} className="text-[11px] font-semibold text-black">
                                {line}
                              </div>
                            ))}
                        {fiscalForm.receiptShowDomain && (
                          <div className="text-[10.5px] font-semibold text-black">
                            {tenant.slug}.digisolia.com
                          </div>
                        )}
                        {fiscalForm.receiptShowAddress &&
                          (storeForm.address || storeForm.city || storeForm.phone) && (
                            <div className="text-[10.5px] font-semibold text-black">
                              {[storeForm.address, storeForm.city, storeForm.phone]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        {fiscalForm.receiptShowIfuInHeader &&
                          (fiscalForm.ifu || fiscalForm.rccm) && (
                            <div className="text-[10.5px] font-bold text-black">
                              {[
                                fiscalForm.ifu ? `IFU : ${fiscalForm.ifu}` : '',
                                fiscalForm.rccm ? `RCCM : ${fiscalForm.rccm}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                      </div>

                      <div className="py-1 text-[11px] font-semibold text-black flex justify-between">
                        <span>Exemple article</span>
                        <span className="font-bold">5 000 FCFA</span>
                      </div>

                      <div className="text-center border-t border-dashed border-black pt-2 space-y-0.5">
                        {fiscalForm.receiptFooterLine1 && (
                          <div className="text-[11px] font-bold text-black">
                            {fiscalForm.receiptFooterLine1}
                          </div>
                        )}
                        {fiscalForm.receiptFooterLine2 && (
                          <div className="text-[10.5px] font-semibold text-black">
                            {fiscalForm.receiptFooterLine2}
                          </div>
                        )}
                        {!fiscalForm.receiptFooterLine1 && !fiscalForm.receiptFooterLine2 && (
                          <div className="text-[10px] text-slate-400">(Pied de page vide)</div>
                        )}

                        {previewUssdQrInfo && (
                          <div className="pt-2 mt-1.5 border-t border-dashed border-black space-y-1">
                            {fiscalForm.receiptQrLabel && (
                              <div className="text-[10px] font-bold uppercase text-black leading-tight">
                                {fiscalForm.receiptQrLabel}
                              </div>
                            )}
                            <ReceiptQrCode value={previewUssdQrInfo.qrPayload} size={96} />
                            <div className="text-[11px] font-bold text-black">
                              {previewUssdQrInfo.displayText}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                  >
                    Enregistrer le reçu
                  </button>
                </div>
              </form>

              {/* Imprimante thermique Bluetooth */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-lg bg-slate-100 text-teal-700 flex items-center justify-center shrink-0">
                      <Bluetooth className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Imprimante thermique Bluetooth (ESC/POS)
                      </h2>
                      <p className="text-xs text-slate-500">
                        {btStatus.connected
                          ? `Connectée à ${btStatus.deviceName}`
                          : btStatus.supported
                          ? 'Aucune imprimante appairée pour cette session.'
                          : 'Web Bluetooth indisponible sur ce navigateur (Chrome / Edge requis en HTTPS).'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      btStatus.connected ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {btStatus.connected ? 'Connectée' : 'Déconnectée'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-600">Largeur rouleau :</span>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                      {(['58mm', '80mm'] as ThermalPaperWidth[]).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setBluetoothPaperWidth(w)}
                          className={`px-3 py-1 text-xs font-mono font-medium rounded-md cursor-pointer ${
                            btStatus.paperWidth === w
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {btStatus.connected ? (
                      <>
                        <button
                          type="button"
                          disabled={btStatus.busy}
                          onClick={async () => {
                            try {
                              await printTestTicketViaBluetooth(tenant, btStatus.paperWidth);
                              setSyncNotice('Ticket test envoyé à l’imprimante Bluetooth.');
                            } catch (error) {
                              setSyncNotice(
                                error instanceof Error
                                  ? error.message
                                  : 'Échec d’impression test Bluetooth.'
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Imprimer ticket test
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            disconnectBluetoothPrinter();
                            setSyncNotice('Imprimante Bluetooth déconnectée.');
                          }}
                          className="px-3.5 py-2 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                        >
                          Déconnecter
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={!btStatus.supported || btStatus.busy}
                        onClick={async () => {
                          try {
                            const next = await connectBluetoothPrinter();
                            setSyncNotice(
                              `Imprimante Bluetooth connectée : ${next.deviceName || 'BLE'}.`
                            );
                          } catch (error) {
                            setSyncNotice(
                              error instanceof Error
                                ? error.message
                                : 'Connexion Bluetooth impossible.'
                            );
                          }
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        <Bluetooth className="w-3.5 h-3.5" />
                        {btStatus.busy ? 'Recherche BLE...' : 'Appairer une imprimante'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Modal Produit Multi-Unités */}
      {showProductModal && (
        <ProductProModal
          tenantId={tenant.tenantId}
          initialProduct={editingProduct}
          initialBarcode={editingProduct ? undefined : prefillBarcode}
          warehouses={warehouses}
          onClose={() => {
            setShowProductModal(false);
            setPrefillBarcode('');
          }}
          onSaved={setSyncNotice}
        />
      )}

      {/* Modal Import CSV Massif */}
      {showCsvImportModal && (
        <CsvImportModal
          tenantId={tenant.tenantId}
          tenantSlug={tenant.slug}
          user={user}
          role={membership.role}
          existingProducts={products}
          warehouses={warehouses}
          onClose={() => setShowCsvImportModal(false)}
          onImported={setSyncNotice}
        />
      )}

      {/* Modal Ajustement Stock rapide */}
      {stockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900 truncate">
                Mouvement de stock · {stockTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setStockTarget(null)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const targetWh = activeWarehouses.find((w) => w.warehouseId === stockWhId);
                try {
                  await adjustProductStock(
                    tenant.tenantId,
                    user,
                    stockTarget,
                    stockType,
                    Number(stockQty),
                    stockReason,
                    targetWh
                      ? {
                          warehouseId: targetWh.warehouseId,
                          warehouseName: targetWh.name,
                          unitName: stockTarget.unit,
                          conversionFactor: 1,
                        }
                      : undefined
                  );
                  setStockTarget(null);
                  setSyncNotice(`Stock de « ${stockTarget.name} » mis à jour.`);
                } catch (err) {
                  setSyncNotice(
                    err instanceof Error
                      ? err.message
                      : 'Erreur lors de l’ajustement du stock.'
                  );
                }
              }}
              className="mt-4 space-y-3"
            >
              <select
                value={stockType}
                onChange={(e) => setStockType(e.target.value as 'in' | 'out' | 'adjustment')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="in">Entrée de stock (+)</option>
                <option value="out">Sortie / perte (-)</option>
                <option value="adjustment">Inventaire (nouveau total exact)</option>
              </select>

              {activeWarehouses.length > 0 && (
                <select
                  value={stockWhId}
                  onChange={(e) => setStockWhId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Stock global (sans dépôt spécifique)</option>
                  {activeWarehouses.map((w) => (
                    <option key={w.warehouseId} value={w.warehouseId}>
                      {w.name} ({w.code})
                    </option>
                  ))}
                </select>
              )}

              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Quantité ({stockTarget.unit})
                </label>
                <input
                  type="number"
                  min={0}
                  step={stockTarget.allowDecimal ? 'any' : 1}
                  required
                  value={stockQty}
                  onChange={(e) => setStockQty(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>

              <input
                type="text"
                required
                value={stockReason}
                onChange={(e) => setStockReason(e.target.value)}
                placeholder="Motif du mouvement"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setStockTarget(null)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Valider
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Client */}
      {showCustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {custForm.isEdit ? 'Modifier client' : 'Nouveau client'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const id = custForm.isEdit
                  ? custForm.customerId
                  : sanitizeId('cust', custForm.name);
                try {
                  await saveCustomer(
                    tenant.tenantId,
                    {
                      customerId: id,
                      name: custForm.name,
                      phone: custForm.phone,
                      email: custForm.email,
                      city: custForm.city,
                      creditBalanceXof: custForm.creditBalanceXof,
                      totalSpentXof: custForm.totalSpentXof,
                    },
                    custForm.isEdit
                  );
                  setShowCustModal(false);
                  setSyncNotice(
                    custForm.isEdit ? 'Fiche client mise à jour.' : 'Client enregistré.'
                  );
                } catch (err) {
                  setSyncNotice(
                    err instanceof Error
                      ? err.message
                      : 'Impossible d’enregistrer le client.'
                  );
                }
              }}
              className="mt-4 space-y-3"
            >
              <input
                type="text"
                required
                placeholder="Nom du client"
                value={custForm.name}
                onChange={(e) => setCustForm({ ...custForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Téléphone"
                value={custForm.phone}
                onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Ville"
                value={custForm.city}
                onChange={(e) => setCustForm({ ...custForm, city: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCustModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Fournisseur */}
      {showSupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {supForm.isEdit ? 'Modifier fournisseur' : 'Nouveau fournisseur'}
              </h3>
              <button
                type="button"
                onClick={() => setShowSupModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const id = supForm.isEdit
                  ? supForm.supplierId
                  : sanitizeId('sup', supForm.name);
                try {
                  await saveSupplier(
                    tenant.tenantId,
                    {
                      supplierId: id,
                      name: supForm.name,
                      phone: supForm.phone,
                      email: supForm.email,
                      category: supForm.category,
                      city: supForm.city,
                    },
                    supForm.isEdit
                  );
                  setShowSupModal(false);
                  setSyncNotice(
                    supForm.isEdit ? 'Fournisseur mis à jour.' : 'Fournisseur enregistré.'
                  );
                } catch (err) {
                  setSyncNotice(
                    err instanceof Error
                      ? err.message
                      : 'Impossible d’enregistrer le fournisseur.'
                  );
                }
              }}
              className="mt-4 space-y-3"
            >
              <input
                type="text"
                required
                placeholder="Nom du fournisseur"
                value={supForm.name}
                onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Catégorie"
                value={supForm.category}
                onChange={(e) => setSupForm({ ...supForm, category: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Téléphone"
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Ville"
                value={supForm.city}
                onChange={(e) => setSupForm({ ...supForm, city: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowSupModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Scanner Caméra Code-barres / QR (Caisse POS) */}
      {showCameraScanner && (
        <BarcodeScannerModal
          cartCount={cart.length}
          cartTotalXof={cartTotal}
          onScanCode={(code) => handleScannedBarcode(code, { silent: true })}
          onSoundChange={setPosSound}
          onCreateProductFromCode={
            perms.products && !isTenantSuspended
              ? (code) => {
                  setShowCameraScanner(false);
                  setEditingProduct(null);
                  setPrefillBarcode(code.trim());
                  setShowProductModal(true);
                }
              : undefined
          }
          onLinkCodeToProduct={
            perms.products && !isTenantSuspended
              ? (code) => {
                  setShowCameraScanner(false);
                  setLinkBarcodeState({ code: code.trim(), context: 'pos' });
                }
              : undefined
          }
          onProceedToCheckout={() => {
            setShowCameraScanner(false);
            setPosMobilePane('cart');
            setTimeout(() => {
              checkoutPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 80);
          }}
          onSearchFallback={(code) => {
            setShowCameraScanner(false);
            setPosMobilePane('catalog');
            setPosSearch(code);
            setPosPage(1);
          }}
          onClose={() => setShowCameraScanner(false)}
        />
      )}

      {/* Modal Scanner Caméra pour ajouter / lier / retrouver un produit au catalogue */}
      {showCatalogScanner && (
        <BarcodeScannerModal
          mode="capture"
          title="Scanner un code-barres produit"
          subtitle="Scannez le code pour ouvrir la fiche, créer l’article ou le lier à un produit existant"
          onSoundChange={setPosSound}
          onCaptureCode={(rawCode) => {
            const cleaned = rawCode.trim();
            const q = cleaned.toLowerCase();
            setShowCatalogScanner(false);
            if (!cleaned) return;
            const existing = products.find(
              (p) =>
                p.sku.trim().toLowerCase() === q ||
                (p.barcode || '').trim().toLowerCase() === q ||
                (p.packUnits || []).some((u) => (u.barcode || '').trim().toLowerCase() === q)
            );
            if (existing) {
              setEditingProduct(existing);
              setPrefillBarcode('');
              setShowProductModal(true);
              setSyncNotice(
                `Article existant détecté : ${existing.name}. Vous pouvez consulter ou modifier sa fiche.`
              );
              return;
            }
            setLinkBarcodeState({ code: cleaned, context: 'catalog' });
          }}
          onClose={() => setShowCatalogScanner(false)}
        />
      )}

      {/* Modal liaison code-barres inconnu -> article existant ou création */}
      {linkBarcodeState && (
        <LinkBarcodeModal
          tenantId={tenant.tenantId}
          barcode={linkBarcodeState.code}
          products={products}
          onCreateNew={
            perms.products && !isTenantSuspended
              ? (code) => {
                  setLinkBarcodeState(null);
                  setEditingProduct(null);
                  setPrefillBarcode(code.trim());
                  setShowProductModal(true);
                }
              : undefined
          }
          onLinked={(updated, code, targetUnitId) => {
            const ctx = linkBarcodeState.context;
            setLinkBarcodeState(null);
            if (ctx === 'pos' && updated.active) {
              const saleOpt = targetUnitId
                ? getProductUnitOptions(updated, 'sale').find(
                    (o) => o.unitId === targetUnitId
                  )
                : undefined;
              const added = addToCart(updated, saleOpt);
              setSyncNotice(
                added.ok
                  ? `Code « ${code} » lié à « ${updated.name} » et ajouté au ticket.`
                  : `Code « ${code} » lié à « ${updated.name} ». ${added.message}`
              );
              return;
            }
            setSyncNotice(`Code « ${code} » lié à « ${updated.name} ».`);
          }}
          onClose={() => setLinkBarcodeState(null)}
        />
      )}

      {/* Modal Ticket de caisse & Facture A4 */}
      {receiptSale && (
        <ReceiptModal
          sale={receiptSale}
          tenant={tenant}
          customer={
            customers.find((c) => c.customerId === receiptSale.customerId) || null
          }
          initialView={receiptViewMode}
          onProfileUpdated={setFiscalForm}
          onClose={() => {
            setReceiptSale(null);
            setReceiptViewMode('ticket');
          }}
        />
      )}
    </div>
  );
};

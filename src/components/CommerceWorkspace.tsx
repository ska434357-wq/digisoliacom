import React, { useEffect, useMemo, useState } from 'react';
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
  ClipboardCheck,
  CloudUpload,
  Copy,
  CreditCard,
  Download,
  Headphones,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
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
  Supplier,
  SupportTicket,
  Tenant,
  TenantAccessCode,
  TenantInvite,
  TenantMember,
  TenantRole,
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
  saveProduct,
  saveSupplier,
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
  subscribeTenantSuppliers,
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
  setPosSoundEnabled,
} from '../lib/posAudio';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { signOutUser } from '../lib/firebase';
import { AccountingModule } from './AccountingModule';
import { InventoryModule } from './InventoryModule';
import { PWAInstallButton } from './PWAInstallButton';
import { ReceiptModal } from './ReceiptModal';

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
  const perms = ROLE_MODULES[membership.role];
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

  // POS states
  const [selectedRegisterId, setSelectedRegisterId] = useState(
    membership.assignedRegisterId || 'reg_main'
  );
  const [posSearch, setPosSearch] = useState('');
  const [posCategory, setPosCategory] = useState('all');
  const [cart, setCart] = useState<Array<{ product: Product; quantity: number }>>([]);
  const [discountXof, setDiscountXof] = useState(0);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [tenderedXof, setTenderedXof] = useState(0);
  const [posBusy, setPosBusy] = useState(false);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);

  // Product modal
  const [showProductModal, setShowProductModal] = useState(false);
  const [prodForm, setProdForm] = useState({
    productId: '',
    name: '',
    sku: '',
    category: 'Alimentation',
    unit: 'Unité',
    purchasePriceXof: 1000,
    sellingPriceXof: 1500,
    stockQuantity: 20,
    minStockAlert: 5,
    active: true,
    isEdit: false,
  });

  // Stock adjustment modal
  const [stockTarget, setStockTarget] = useState<Product | null>(null);
  const [stockType, setStockType] = useState<'in' | 'out' | 'adjustment'>('in');
  const [stockQty, setStockQty] = useState(10);
  const [stockReason, setStockReason] = useState('Approvisionnement fournisseur');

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

  useEffect(() => {
    setStoreForm({
      name: tenant.name,
      phone: tenant.phone,
      city: tenant.city,
      address: tenant.address,
      syncEnabled: tenant.syncEnabled,
    });
  }, [tenant]);

  const isTenantSuspended = tenant.status === 'suspended' || membership.status === 'suspended';

  // Load IndexedDB cached catalog + pending queue
  useEffect(() => {
    let active = true;
    (async () => {
      const [cachedProds, cachedCusts, queued] = await Promise.all([
        getCachedTenantProducts(tenant.tenantId),
        getCachedTenantCustomers(tenant.tenantId),
        listPendingOfflineSales(tenant.tenantId),
      ]);
      if (!active) return;
      if (cachedProds.length > 0) setProducts((prev) => (prev.length === 0 ? cachedProds : prev));
      if (cachedCusts.length > 0) setCustomers((prev) => (prev.length === 0 ? cachedCusts : prev));
      setOfflineQueue(queued);
    })();
    return () => {
      active = false;
    };
  }, [tenant.tenantId]);

  // Firestore real-time subscriptions gated by RBAC
  useEffect(() => {
    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribeTenantProducts(tenant.tenantId, (rows) => {
        setProducts(rows);
        cacheTenantProducts(tenant.tenantId, rows).catch(() => {});
      })
    );
    unsubs.push(subscribeTenantRegisters(tenant.tenantId, setRegisters));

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
    }
    if (perms.inventory) {
      unsubs.push(subscribeTenantInventorySessions(tenant.tenantId, setInventorySessions));
    }
    if (perms.accounting) {
      unsubs.push(subscribeTenantAccountingEntries(tenant.tenantId, setAccountingEntries));
    }
    if (perms.team) {
      unsubs.push(subscribeTenantMembers(tenant.tenantId, setMembers));
      unsubs.push(subscribeTenantInvites(tenant.tenantId, user.uid, setInvites));
      unsubs.push(subscribeTenantAccessCodesByCreator(tenant.tenantId, user.uid, setAccessCodes));
      unsubs.push(subscribeTenantAuditLogs(tenant.tenantId, setAuditLogs));
      unsubs.push(subscribeSupportTickets(false, user.uid, setMyTickets));
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    tenant.tenantId,
    perms.sales,
    perms.customers,
    perms.suppliers,
    perms.stock,
    perms.inventory,
    perms.accounting,
    perms.team,
    user.uid,
  ]);

  // Auto-sync IndexedDB queue when back online
  const runOfflineSync = async () => {
    if (!isOnline || syncing || isTenantSuspended) return;
    const pending = await listPendingOfflineSales(tenant.tenantId);
    if (pending.length === 0) return;

    setSyncing(true);
    try {
      const res = await syncOfflineSalesToFirestore(tenant.tenantId, products);
      const remaining = await listPendingOfflineSales(tenant.tenantId);
      setOfflineQueue(remaining);
      setSyncNotice(
        `Synchronisation terminée : ${res.syncedCount} vente(s) envoyée(s), ${res.skippedDuplicates} doublon(s) ignoré(s).`
      );
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (isOnline && offlineQueue.length > 0 && tenant.syncEnabled) {
      runOfflineSync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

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

  const reportAnalytics = useMemo(() => {
    const costByProductId = new Map(products.map((p) => [p.productId, p.purchasePriceXof]));
    const productStats = new Map<
      string,
      { productId: string; name: string; sku: string; qtySold: number; revenueXof: number }
    >();
    let totalEstimatedCost = 0;

    for (const sale of allCombinedSales) {
      for (const item of sale.items || []) {
        const unitCost = costByProductId.get(item.productId) || 0;
        totalEstimatedCost += unitCost * item.quantity;

        const existing = productStats.get(item.productId) || {
          productId: item.productId,
          name: item.name,
          sku: item.sku,
          qtySold: 0,
          revenueXof: 0,
        };
        existing.qtySold += item.quantity;
        existing.revenueXof += item.lineTotalXof;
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
      .slice(0, 8);

    return { estimatedMarginXof, marginRatePct, topProducts };
  }, [allCombinedSales, products, dashboardStats.totalRevenue]);

  // POS calculations
  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['all', ...Array.from(set)];
  }, [products]);

  const filteredPosProducts = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (posCategory !== 'all' && p.category !== posCategory) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    });
  }, [products, posCategory, posSearch]);

  const cartSubtotal = useMemo(
    () => cart.reduce((acc, row) => acc + row.product.sellingPriceXof * row.quantity, 0),
    [cart]
  );
  const cartTotal = Math.max(0, cartSubtotal - Math.max(0, discountXof));
  const effectiveTendered =
    paymentMethod === 'cash' && tenderedXof > 0 ? tenderedXof : cartTotal;
  const changeDue = Math.max(0, effectiveTendered - cartTotal);

  const activeRegister =
    registers.find((r) => r.registerId === selectedRegisterId) || registers[0] || null;

  const addToCart = (product: Product) => {
    if (product.stockQuantity <= 0) return;
    const existing = cart.find((i) => i.product.productId === product.productId);
    if (existing && existing.quantity >= product.stockQuantity) return;

    playAddToCartBeep();

    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.productId === product.productId);
      if (idx >= 0) {
        if (prev[idx].quantity >= product.stockQuantity) return prev;
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: Math.min(product.stockQuantity, next[idx].quantity + 1),
        };
        return next;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((row) => {
          if (row.product.productId !== productId) return row;
          const nextQty = row.quantity + delta;
          if (nextQty <= 0) return null;
          return { ...row, quantity: Math.min(row.product.stockQuantity, nextQty) };
        })
        .filter(Boolean) as Array<{ product: Product; quantity: number }>
    );
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0 || isTenantSuspended) return;
    if (activeRegister && activeRegister.status === 'closed') {
      setSyncNotice('Veuillez ouvrir la caisse avant d’encaisser.');
      return;
    }

    setPosBusy(true);
    try {
      const cust = customers.find((c) => c.customerId === selectedCustomerId);
      const lineItems: SaleLineItem[] = cart.map((row) => ({
        productId: row.product.productId,
        name: row.product.name.slice(0, 100),
        sku: row.product.sku.slice(0, 40),
        quantity: row.quantity,
        unitPriceXof: row.product.sellingPriceXof,
        lineTotalXof: row.product.sellingPriceXof * row.quantity,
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
        // Décrémentation optimiste locale dans le catalogue en mémoire + cache IndexedDB
        const updatedProducts = products.map((p) => {
          const line = lineItems.find((li) => li.productId === p.productId);
          return line ? { ...p, stockQuantity: Math.max(0, p.stockQuantity - line.quantity) } : p;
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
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

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {/* 1. DASHBOARD */}
          {tab === 'dashboard' && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">
                    Tableau de bord · {tenant.name}
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    {tenant.city} · Fuseau {tenant.timezone} · Échéance licence {tenant.subscriptionEndAt}
                  </p>
                </div>
                {perms.pos && (
                  <button
                    type="button"
                    onClick={() => setTab('pos')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    Ouvrir la caisse
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      Chiffre d’affaires total
                    </span>
                    <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                      <BarChart3 className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {formatXof(dashboardStats.totalRevenue)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    {allCombinedSales.length} vente(s) enregistrée(s)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">Ventes du jour</span>
                    <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <Receipt className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {formatXof(dashboardStats.todayRevenue)}
                  </div>
                  <div className="mt-1 text-xs text-emerald-700 tabular-nums">
                    {dashboardStats.todayCount} ticket(s) aujourd’hui
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">Panier moyen</span>
                    <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                      <ShoppingCart className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {formatXof(dashboardStats.avgBasket)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Calculé en temps réel</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      Alertes stock faible
                    </span>
                    <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                      <AlertTriangle className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {lowStockProducts.length}
                  </div>
                  <div className="mt-1 text-xs text-amber-700 tabular-nums">
                    Sur {products.length} référence(s) actives
                  </div>
                </div>
              </div>

              {/* 7-day SVG Revenue Chart + Low Stock Quick Restock */}
              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Activité des 7 derniers jours
                      </h2>
                      <p className="text-xs text-slate-500">
                        Chiffre d’affaires quotidien consolidé (Cloud + file locale)
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-teal-700 tabular-nums">
                      {formatXof(last7DaysSales.reduce((acc, d) => acc + d.totalXof, 0))}
                    </span>
                  </div>

                  {(() => {
                    const maxVal = Math.max(...last7DaysSales.map((d) => d.totalXof), 1);
                    return (
                      <div className="grid grid-cols-7 gap-1.5 sm:gap-3 items-end h-44 pt-4">
                        {last7DaysSales.map((d) => {
                          const heightPct = d.totalXof > 0 ? Math.max(8, Math.round((d.totalXof / maxVal) * 100)) : 4;
                          return (
                            <div
                              key={d.key}
                              title={`${d.label} : ${formatXof(d.totalXof)} (${d.count} vente(s))`}
                              className="flex flex-col items-center justify-end h-full gap-1.5 group"
                            >
                              <span className="text-[10px] font-mono text-slate-500 tabular-nums opacity-0 group-hover:opacity-100 transition-opacity">
                                {d.totalXof > 0 ? `${Math.round(d.totalXof / 1000)}k` : '0'}
                              </span>
                              <div className="w-full flex-1 flex items-end">
                                <div
                                  className={`w-full rounded-t-md transition-all ${
                                    d.totalXof > 0
                                      ? 'bg-teal-700 group-hover:bg-teal-600'
                                      : 'bg-slate-100'
                                  }`}
                                  style={{ height: `${heightPct}%` }}
                                />
                              </div>
                              <span className="text-[11px] text-slate-600 font-medium capitalize truncate max-w-full">
                                {d.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h2 className="text-sm font-semibold text-slate-900">
                        Alertes stock critique
                      </h2>
                      {perms.stock && (
                        <button
                          type="button"
                          onClick={() => setTab('stock')}
                          className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                        >
                          Gérer les stocks
                        </button>
                      )}
                    </div>

                    {lowStockProducts.length > 0 ? (
                      <div className="divide-y divide-slate-100">
                        {lowStockProducts.slice(0, 5).map((p) => (
                          <div
                            key={p.productId}
                            className="py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {p.name}
                              </div>
                              <div className="text-[11px] font-mono text-amber-700 tabular-nums">
                                Stock {p.stockQuantity} · Seuil {p.minStockAlert}
                              </div>
                            </div>
                            {perms.stock && (
                              <button
                                type="button"
                                disabled={isTenantSuspended}
                                onClick={() => {
                                  setStockTarget(p);
                                  setStockType('in');
                                  setStockQty(10);
                                  setStockReason('Réapprovisionnement rapide');
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold text-teal-700 border border-teal-200 bg-teal-50/50 rounded-md hover:bg-teal-100 cursor-pointer shrink-0 disabled:opacity-50"
                              >
                                + Réappro
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-10 text-center text-xs text-slate-500">
                        Tous les produits actifs sont au-dessus de leur seuil d’alerte.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">Dernières ventes</h2>
                    {perms.sales && (
                      <button
                        type="button"
                        onClick={() => setTab('sales')}
                        className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                      >
                        Tout consulter
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Ticket</th>
                          <th className="py-2.5 px-4 font-medium">Moyen</th>
                          <th className="py-2.5 px-4 font-medium">Synchro</th>
                          <th className="py-2.5 px-4 font-medium text-right">Montant</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {allCombinedSales.slice(0, 6).map((s) => (
                          <tr key={s.clientTxId} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono text-xs text-slate-700">
                              {s.clientTxId.slice(0, 14)}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600">
                              {PAYMENT_METHOD_LABELS[s.paymentMethod]}
                            </td>
                            <td className="py-2.5 px-4 text-xs">
                              <span
                                className={
                                  s.syncOrigin === 'offline_queue'
                                    ? 'text-amber-700 font-medium'
                                    : 'text-emerald-700 font-medium'
                                }
                              >
                                {s.syncOrigin === 'offline_queue' ? 'Hors-ligne' : 'Cloud'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                              {formatXof(s.totalXof)}
                            </td>
                          </tr>
                        ))}
                        {allCombinedSales.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-sm text-slate-500">
                              Aucune vente enregistrée. Lancez la caisse pour encaisser votre premier
                              ticket.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Répartition par mode de paiement
                  </h2>
                  <div className="space-y-3">
                    {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => {
                      const val = dashboardStats.byMethod[method] || 0;
                      const pct =
                        dashboardStats.totalRevenue > 0
                          ? Math.round((val / dashboardStats.totalRevenue) * 100)
                          : 0;
                      return (
                        <div key={method} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-700 font-medium">
                              {PAYMENT_METHOD_LABELS[method]}
                            </span>
                            <span className="font-mono text-slate-900 tabular-nums">
                              {formatXof(val)} · {pct}%
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-teal-700"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-4 border-t border-slate-200">
                    <h3 className="text-xs font-semibold text-slate-700 mb-2">
                      Caisses actives ({registers.length})
                    </h3>
                    <div className="space-y-2">
                      {registers.map((r) => (
                        <div
                          key={r.registerId}
                          className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0"
                        >
                          <span className="font-medium text-slate-800">
                            {r.name} ({r.code})
                          </span>
                          <span className="font-mono tabular-nums text-slate-900">
                            {formatXof(r.currentBalanceXof)} ·{' '}
                            <span
                              className={
                                r.status === 'open' ? 'text-emerald-700' : 'text-slate-500'
                              }
                            >
                              {r.status === 'open' ? 'Ouverte' : 'Fermée'}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. POS CAISSE */}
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
                  Ticket ({cart.reduce((acc, r) => acc + r.quantity, 0)}) · {formatXof(cartTotal)}
                </button>
              </div>

              <div className="grid lg:grid-cols-12 gap-6 items-start">
                {/* Left: Catalog */}
                <div
                  className={`lg:col-span-7 space-y-4 ${
                    posMobilePane === 'catalog' ? 'block' : 'hidden lg:block'
                  }`}
                >
                  <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={posSearch}
                        onChange={(e) => setPosSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && posSearch.trim()) {
                            e.preventDefault();
                            const q = posSearch.trim().toLowerCase();
                            const exactSku = filteredPosProducts.find(
                              (p) => p.sku.toLowerCase() === q && p.stockQuantity > 0
                            );
                            const target =
                              exactSku ||
                              (filteredPosProducts.length === 1 &&
                              filteredPosProducts[0].stockQuantity > 0
                                ? filteredPosProducts[0]
                                : null);
                            if (target) {
                              addToCart(target);
                              setPosSearch('');
                            }
                          }
                        }}
                        placeholder="Rechercher produit ou scanner SKU (Entrée)..."
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={activeRegister?.registerId || ''}
                        onChange={(e) => setSelectedRegisterId(e.target.value)}
                        className="flex-1 sm:flex-initial px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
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
                          onClick={() => toggleRegisterStatus(tenant.tenantId, activeRegister, user.uid)}
                          className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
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
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                          btStatus.connected
                            ? 'border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Bluetooth className="w-3.5 h-3.5" />
                        <span className="hidden xl:inline">
                          {btStatus.connected
                            ? btStatus.deviceName?.slice(0, 14) || 'BLE Prêt'
                            : 'Imprimante BLE'}
                        </span>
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

                  {/* Category segmented filter */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setPosCategory(cat)}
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

                  {/* Product grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {filteredPosProducts.map((p) => {
                      const outOfStock = p.stockQuantity <= 0;
                      return (
                        <button
                          key={p.productId}
                          type="button"
                          disabled={outOfStock || isTenantSuspended}
                          onClick={() => addToCart(p)}
                          className={`text-left bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 transition-all flex flex-col justify-between min-h-[116px] ${
                            outOfStock
                              ? 'opacity-50 cursor-not-allowed'
                              : 'hover:border-teal-600 hover:bg-teal-50/30 active:scale-[0.98] cursor-pointer'
                          }`}
                        >
                          <div>
                            <div className="text-[11px] font-mono text-slate-500 truncate">
                              {p.sku} · {p.category}
                            </div>
                            <div className="mt-1 text-sm font-semibold text-slate-900 line-clamp-2">
                              {p.name}
                            </div>
                          </div>

                          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 tabular-nums">
                            <span className="text-sm font-bold text-teal-700 font-mono">
                              {formatXof(p.sellingPriceXof)}
                            </span>
                            <span
                              className={`text-[11px] font-medium ${
                                p.stockQuantity <= p.minStockAlert
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {p.stockQuantity}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                    {filteredPosProducts.length === 0 && (
                      <div className="col-span-full bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                        Aucun produit disponible. Ajoutez des articles depuis l’onglet Produits.
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Ticket / Panier */}
                <div
                  className={`lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 lg:sticky lg:top-20 ${
                    posMobilePane === 'cart' ? 'block' : 'hidden lg:block'
                  }`}
                >
                <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                  <h2 className="text-base font-display font-bold text-slate-900">
                    Ticket en cours
                  </h2>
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

                {/* Cart lines */}
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {cart.map((row) => (
                    <div
                      key={row.product.productId}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {row.product.name}
                        </div>
                        <div className="text-xs font-mono text-slate-500 tabular-nums">
                          {formatXof(row.product.sellingPriceXof)} × {row.quantity}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(row.product.productId, -1)}
                          className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-mono font-semibold tabular-nums">
                          {row.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(row.product.productId, 1)}
                          className="p-1.5 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev.filter((r) => r.product.productId !== row.product.productId)
                            )
                          }
                          title="Retirer la ligne"
                          className="p-1.5 text-slate-400 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {cart.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Sélectionnez des articles à gauche pour constituer le panier.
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

          {/* 3. PRODUCTS */}
          {tab === 'products' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">
                    Catalogue produits
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Prix d’achat, prix de vente XOF, marges et seuils d’alerte.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isTenantSuspended}
                  onClick={() => {
                    setProdForm({
                      productId: '',
                      name: '',
                      sku: '',
                      category: 'Alimentation',
                      unit: 'Unité',
                      purchasePriceXof: 1000,
                      sellingPriceXof: 1500,
                      stockQuantity: 20,
                      minStockAlert: 5,
                      active: true,
                      isEdit: false,
                    });
                    setShowProductModal(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Ajouter un produit
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Mobile cards */}
                <div className="sm:hidden divide-y divide-slate-200">
                  {products.map((p) => (
                    <div key={p.productId} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {p.name}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            <span className="font-mono">{p.sku}</span> · {p.category} · {p.unit}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-mono font-semibold shrink-0 tabular-nums ${
                            p.stockQuantity <= p.minStockAlert
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          Stock: {p.stockQuantity}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <div className="text-xs tabular-nums">
                          <span className="text-slate-500">Achat </span>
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
                              setProdForm({ ...p, isEdit: true });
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
                  {products.length === 0 && (
                    <div className="py-10 px-4 text-center text-sm text-slate-500">
                      Aucun produit enregistré dans ce commerce.
                    </div>
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">SKU</th>
                        <th className="py-3 px-4 font-medium">Produit</th>
                        <th className="py-3 px-4 font-medium">Catégorie</th>
                        <th className="py-3 px-4 font-medium text-right">Prix Achat</th>
                        <th className="py-3 px-4 font-medium text-right">Prix Vente</th>
                        <th className="py-3 px-4 font-medium text-right">Stock</th>
                        <th className="py-3 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {products.map((p) => (
                        <tr key={p.productId} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">{p.sku}</td>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            {p.name}
                            <span className="text-xs text-slate-400 ml-1.5">({p.unit})</span>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{p.category}</td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                            {formatXof(p.purchasePriceXof)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatXof(p.sellingPriceXof)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <span
                              className={`text-xs font-semibold ${
                                p.stockQuantity <= p.minStockAlert
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {p.stockQuantity}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setProdForm({ ...p, isEdit: true });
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
                      {products.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                            Aucun produit enregistré dans ce commerce.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. STOCK */}
          {tab === 'stock' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-900">
                  Gestion des stocks & mouvements
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Entrées de marchandise, sorties et historique immuable des opérations.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900">Niveaux de stock</h2>
                </div>
                {/* Mobile cards */}
                <div className="sm:hidden divide-y divide-slate-200">
                  {products.map((p) => (
                    <div key={p.productId} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {p.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                          {p.sku} · Stock{' '}
                          <span
                            className={`font-semibold ${
                              p.stockQuantity <= p.minStockAlert
                                ? 'text-amber-700'
                                : 'text-slate-900'
                            }`}
                          >
                            {p.stockQuantity}
                          </span>{' '}
                          (min {p.minStockAlert})
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isTenantSuspended}
                        onClick={() => {
                          setStockTarget(p);
                          setStockType('in');
                          setStockQty(10);
                          setStockReason('Approvisionnement fournisseur');
                        }}
                        className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100 shrink-0 cursor-pointer"
                      >
                        Ajuster
                      </button>
                    </div>
                  ))}
                  {products.length === 0 && (
                    <div className="py-8 px-4 text-center text-sm text-slate-500">
                      Aucun produit en stock.
                    </div>
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">Produit</th>
                        <th className="py-3 px-4 font-medium">SKU</th>
                        <th className="py-3 px-4 font-medium text-right">Stock actuel</th>
                        <th className="py-3 px-4 font-medium text-right">Seuil alerte</th>
                        <th className="py-3 px-4 font-medium text-right">Opération</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {products.map((p) => (
                        <tr key={p.productId} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-medium text-slate-900">{p.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500">{p.sku}</td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                            {p.stockQuantity}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-slate-500 tabular-nums">
                            {p.minStockAlert}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              disabled={isTenantSuspended}
                              onClick={() => {
                                setStockTarget(p);
                                setStockType('in');
                                setStockQty(10);
                                setStockReason('Approvisionnement fournisseur');
                              }}
                              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              Ajuster le stock
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Journal des mouvements ({movements.length})
                  </h2>
                </div>
                {/* Mobile movement cards */}
                <div className="sm:hidden divide-y divide-slate-200">
                  {movements.slice(0, 30).map((m) => (
                    <div key={m.movementId} className="p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {m.productName}
                        </span>
                        <span
                          className={`font-mono text-xs font-semibold shrink-0 tabular-nums ${
                            m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta} →{' '}
                          {m.newStock}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {m.reason} · {m.actorName}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Article</th>
                        <th className="py-2.5 px-4 font-medium">Type</th>
                        <th className="py-2.5 px-4 font-medium text-right">Variation</th>
                        <th className="py-2.5 px-4 font-medium text-right">Nouveau stock</th>
                        <th className="py-2.5 px-4 font-medium">Motif & Opérateur</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {movements.slice(0, 30).map((m) => (
                        <tr key={m.movementId} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-medium text-slate-900">
                            {m.productName}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 capitalize">{m.type}</td>
                          <td
                            className={`py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums ${
                              m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                            {m.newStock}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            {m.reason} · {m.actorName}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4B. INVENTAIRE PHYSIQUE (RÉEL VS THÉORIQUE) */}
          {tab === 'inventory' && (
            <InventoryModule
              tenant={tenant}
              user={user}
              role={membership.role}
              isSuspended={isTenantSuspended}
              products={products}
              sessions={inventorySessions}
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
                        <button
                          type="button"
                          onClick={() => setReceiptSale(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-teal-700 border border-teal-200 rounded-lg hover:bg-teal-50 cursor-pointer shrink-0"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Ticket
                        </button>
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
                            <button
                              type="button"
                              onClick={() => setReceiptSale(s)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Ticket
                            </button>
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

          {/* 8. REPORTS */}
          {tab === 'reports' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">
                    Rapports financiers & exports
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Synthèse comptable par canal de paiement et export CSV.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCsv}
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
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Marge brute estimée</div>
                  <div className="mt-2 text-2xl font-display font-bold text-emerald-700 tabular-nums">
                    {formatXof(reportAnalytics.estimatedMarginXof)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    Taux moyen : {reportAnalytics.marginRatePct}%
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Valorisation stock (prix achat)</div>
                  <div className="mt-2 text-2xl font-display font-bold tabular-nums">
                    {formatXof(
                      products.reduce(
                        (acc, p) => acc + p.purchasePriceXof * p.stockQuantity,
                        0
                      )
                    )}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Valorisation stock (prix vente)</div>
                  <div className="mt-2 text-2xl font-display font-bold text-teal-700 tabular-nums">
                    {formatXof(
                      products.reduce(
                        (acc, p) => acc + p.sellingPriceXof * p.stockQuantity,
                        0
                      )
                    )}
                  </div>
                </div>
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Classement des produits les plus vendus
                    </h2>
                    <span className="text-xs text-slate-500">
                      Top {reportAnalytics.topProducts.length}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Produit</th>
                          <th className="py-2.5 px-4 font-medium">SKU</th>
                          <th className="py-2.5 px-4 font-medium text-right">Qté vendue</th>
                          <th className="py-2.5 px-4 font-medium text-right">CA généré</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {reportAnalytics.topProducts.map((tp) => (
                          <tr key={tp.productId} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-medium text-slate-900">{tp.name}</td>
                            <td className="py-2.5 px-4 font-mono text-xs text-slate-500">
                              {tp.sku}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                              {tp.qtySold}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                              {formatXof(tp.revenueXof)}
                            </td>
                          </tr>
                        ))}
                        {reportAnalytics.topProducts.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-sm text-slate-500">
                              Aucune donnée de vente disponible pour établir un classement.
                            </td>
                          </tr>
                        )}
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
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-teal-700"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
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
                      await inviteTenantMember(
                        tenant,
                        user,
                        inviteForm.email,
                        inviteForm.name,
                        inviteForm.role,
                        inviteForm.assignedRegisterId
                      );
                      setInviteForm({ ...inviteForm, email: '', name: '' });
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
                              onClick={() => revokeTenantInvite(i.inviteId)}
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
                              onChange={(e) =>
                                updateMemberRoleOrStatus(
                                  tenant.tenantId,
                                  user,
                                  m,
                                  e.target.value as TenantRole,
                                  m.status
                                )
                              }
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
                              onClick={() =>
                                updateMemberRoleOrStatus(
                                  tenant.tenantId,
                                  user,
                                  m,
                                  m.role,
                                  m.status === 'active' ? 'suspended' : 'active'
                                )
                              }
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
                                onClick={() => revokeTenantAccessCode(ac.code)}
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
                      await createRegister(
                        tenant.tenantId,
                        regForm.name,
                        regForm.code,
                        regForm.branchName,
                        regForm.openingFloatXof,
                        user.uid
                      );
                      setRegForm({ ...regForm, name: '' });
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
                  Informations affichées sur les tickets 80mm et synchronisation hors-ligne.
                </p>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await updateTenantSettings(tenant.tenantId, storeForm);
                  setSyncNotice('Paramètres de l’entreprise mis à jour.');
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

      {/* Modal Produit */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {prodForm.isEdit ? 'Modifier le produit' : 'Nouveau produit'}
              </h3>
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const id = prodForm.isEdit
                  ? prodForm.productId
                  : sanitizeId('prod', prodForm.sku || prodForm.name);
                await saveProduct(
                  tenant.tenantId,
                  {
                    productId: id,
                    name: prodForm.name,
                    sku: prodForm.sku,
                    category: prodForm.category,
                    unit: prodForm.unit,
                    purchasePriceXof: Number(prodForm.purchasePriceXof),
                    sellingPriceXof: Number(prodForm.sellingPriceXof),
                    stockQuantity: Number(prodForm.stockQuantity),
                    minStockAlert: Number(prodForm.minStockAlert),
                    active: prodForm.active,
                  },
                  prodForm.isEdit
                );
                setShowProductModal(false);
              }}
              className="mt-4 space-y-3"
            >
              <input
                type="text"
                required
                placeholder="Nom du produit"
                value={prodForm.name}
                onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Code SKU"
                  value={prodForm.sku}
                  onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })}
                  className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  required
                  placeholder="Catégorie"
                  value={prodForm.category}
                  onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Prix d’achat (XOF)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={prodForm.purchasePriceXof}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, purchasePriceXof: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Prix de vente (XOF)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={prodForm.sellingPriceXof}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, sellingPriceXof: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Stock</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={prodForm.stockQuantity}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, stockQuantity: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Alerte min</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={prodForm.minStockAlert}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, minStockAlert: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Unité</label>
                  <input
                    type="text"
                    required
                    value={prodForm.unit}
                    onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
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

      {/* Modal Ajustement Stock */}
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
                await adjustProductStock(
                  tenant.tenantId,
                  user,
                  stockTarget,
                  stockType,
                  Number(stockQty),
                  stockReason
                );
                setStockTarget(null);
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
              <input
                type="number"
                min={0}
                required
                value={stockQty}
                onChange={(e) => setStockQty(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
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

      {/* Modal Ticket de caisse 80mm */}
      {receiptSale && (
        <ReceiptModal
          sale={receiptSale}
          tenant={tenant}
          onClose={() => setReceiptSale(null)}
        />
      )}
    </div>
  );
};

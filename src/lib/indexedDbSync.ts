import {
  doc,
  getDoc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';
import { Customer, PaymentMethod, Product, Sale, SaleLineItem } from '../types/digisolia';
import { getWarehouseProductStock, roundQty } from './quincaillerieEngine';

const DB_NAME = 'digisolia_offline_db';
const DB_VERSION = 1;
const STORE_QUEUE = 'pending_sales';
const STORE_PRODUCTS = 'cached_products';
const STORE_CUSTOMERS = 'cached_customers';

export interface OfflineQueuedSale {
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
  localCreatedAt: string;
  syncStatus: 'pending' | 'syncing' | 'error';
  errorMessage?: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const idb = request.result;
      if (!idb.objectStoreNames.contains(STORE_QUEUE)) {
        const store = idb.createObjectStore(STORE_QUEUE, { keyPath: 'clientTxId' });
        store.createIndex('tenantId', 'tenantId', { unique: false });
      }
      if (!idb.objectStoreNames.contains(STORE_PRODUCTS)) {
        idb.createObjectStore(STORE_PRODUCTS, { keyPath: 'tenantId' });
      }
      if (!idb.objectStoreNames.contains(STORE_CUSTOMERS)) {
        idb.createObjectStore(STORE_CUSTOMERS, { keyPath: 'tenantId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function enqueueOfflineSale(sale: OfflineQueuedSale): Promise<void> {
  const idb = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(sale);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listPendingOfflineSales(tenantId: string): Promise<OfflineQueuedSale[]> {
  const idb = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_QUEUE, 'readonly');
    const index = tx.objectStore(STORE_QUEUE).index('tenantId');
    const req = index.getAll(tenantId);
    req.onsuccess = () => {
      const rows = (req.result as OfflineQueuedSale[]) || [];
      rows.sort((a, b) => b.localCreatedAt.localeCompare(a.localCreatedAt));
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function removeOfflineSale(clientTxId: string): Promise<void> {
  const idb = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(clientTxId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cacheTenantProducts(tenantId: string, products: Product[]): Promise<void> {
  const idb = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_PRODUCTS, 'readwrite');
    tx.objectStore(STORE_PRODUCTS).put({ tenantId, products, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCachedTenantProducts(tenantId: string): Promise<Product[]> {
  const idb = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_PRODUCTS, 'readonly');
    const req = tx.objectStore(STORE_PRODUCTS).get(tenantId);
    req.onsuccess = () => resolve((req.result?.products as Product[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheTenantCustomers(tenantId: string, customers: Customer[]): Promise<void> {
  const idb = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).put({ tenantId, customers, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCachedTenantCustomers(tenantId: string): Promise<Customer[]> {
  const idb = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(STORE_CUSTOMERS, 'readonly');
    const req = tx.objectStore(STORE_CUSTOMERS).get(tenantId);
    req.onsuccess = () => resolve((req.result?.customers as Customer[]) || []);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Synchronise la file IndexedDB vers Firestore avec garantie anti-doublon par clientTxId.
 */
export async function syncOfflineSalesToFirestore(
  tenantId: string,
  currentProducts: Product[],
  currentUserUid?: string
): Promise<{
  syncedCount: number;
  skippedDuplicates: number;
  skippedOtherUser: number;
  failedCount: number;
}> {
  const pending = await listPendingOfflineSales(tenantId);
  // Process oldest queued sales first so stock history stays chronological
  pending.sort((a, b) => a.localCreatedAt.localeCompare(b.localCreatedAt));

  let syncedCount = 0;
  let skippedDuplicates = 0;
  let skippedOtherUser = 0;
  let failedCount = 0;

  // Running stock snapshot shared across all queued sales in this sync pass
  const runningProducts = new Map<
    string,
    {
      stockQuantity: number;
      warehouseStocks: Record<string, number>;
      allowDecimal: boolean;
      unit: string;
    }
  >();
  for (const p of currentProducts) {
    runningProducts.set(p.productId, {
      stockQuantity: Math.max(0, p.stockQuantity),
      warehouseStocks: { ...(p.warehouseStocks || {}) },
      allowDecimal: Boolean(p.allowDecimal),
      unit: p.unit,
    });
  }

  for (const item of pending) {
    if (currentUserUid && item.cashierUid && item.cashierUid !== currentUserUid) {
      skippedOtherUser += 1;
      continue;
    }

    const salePath = `tenants/${tenantId}/sales`;
    const saleRef = doc(db, salePath, item.clientTxId);
    try {
      const existingSnap = await getDoc(saleRef);
      if (existingSnap.exists()) {
        // Déjà synchronisée -> suppression propre sans doublon
        await removeOfflineSale(item.clientTxId);
        skippedDuplicates += 1;
        continue;
      }

      const [regSnap, custSnap] = await Promise.all([
        item.registerId
          ? getDoc(doc(db, `tenants/${tenantId}/registers`, item.registerId)).catch(() => null)
          : Promise.resolve(null),
        item.customerId
          ? getDoc(doc(db, `tenants/${tenantId}/customers`, item.customerId)).catch(() => null)
          : Promise.resolve(null),
      ]);

      const batch = writeBatch(db);
      const salePayload: Omit<Sale, 'createdAt'> & { createdAt: ReturnType<typeof serverTimestamp> } = {
        saleId: item.clientTxId,
        clientTxId: item.clientTxId,
        tenantId,
        registerId: item.registerId,
        cashierUid: item.cashierUid,
        cashierName: item.cashierName,
        customerId: item.customerId,
        customerName: item.customerName,
        paymentMethod: item.paymentMethod,
        paymentReference: item.paymentReference,
        subtotalXof: item.subtotalXof,
        discountXof: item.discountXof,
        totalXof: item.totalXof,
        amountTenderedXof: item.amountTenderedXof,
        changeXof: item.changeXof,
        itemCount: item.itemCount,
        items: item.items,
        syncOrigin: 'offline_queue',
        localCreatedAt: item.localCreatedAt,
        createdAt: serverTimestamp(),
      };
      batch.set(saleRef, salePayload);

      // Accumulate stock mutations per product for this sale
      const workingBackup = new Map<
        string,
        { stockQuantity: number; warehouseStocks: Record<string, number> }
      >();
      const touchedProducts = new Map<string, boolean>();

      for (let lineIdx = 0; lineIdx < item.items.length; lineIdx += 1) {
        const line = item.items[lineIdx];
        const prodState = runningProducts.get(line.productId);
        if (!prodState) continue;

        if (!workingBackup.has(line.productId)) {
          workingBackup.set(line.productId, {
            stockQuantity: prodState.stockQuantity,
            warehouseStocks: { ...prodState.warehouseStocks },
          });
        }

        const allowDec = prodState.allowDecimal;
        const deductBase = roundQty(
          Math.max(0, line.baseQuantityDeducted ?? line.quantity),
          allowDec
        );
        const prevStock = prodState.stockQuantity;
        const nextStock = roundQty(Math.max(0, prevStock - deductBase), allowDec);
        prodState.stockQuantity = nextStock;

        let touchedWh = touchedProducts.get(line.productId) || false;
        if (line.warehouseId) {
          const prevWh = getWarehouseProductStock(
            {
              stockQuantity: prevStock,
              warehouseStocks: prodState.warehouseStocks,
            } as Product,
            line.warehouseId
          );
          const nextWh = roundQty(Math.max(0, prevWh - deductBase), allowDec);
          prodState.warehouseStocks[line.warehouseId] = nextWh;
          touchedWh = true;
        }
        touchedProducts.set(line.productId, touchedWh);

        const safeSuffix = `_${lineIdx}`;
        const movId = `${`mov_${item.clientTxId}_${line.productId}`
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 64 - safeSuffix.length)}${safeSuffix}`;
        const movRef = doc(db, `tenants/${tenantId}/stock_movements`, movId);
        batch.set(movRef, {
          movementId: movId,
          tenantId,
          productId: line.productId,
          productName: line.name.slice(0, 120),
          type: 'sale',
          quantityDelta: -deductBase,
          previousStock: prevStock,
          newStock: nextStock,
          reason: `Vente hors-ligne ${line.quantity} ${line.unitName || prodState.unit} (${item.clientTxId})`.slice(0, 200),
          warehouseId: (line.warehouseId || '').slice(0, 64),
          unitName: (line.unitName || prodState.unit).slice(0, 32),
          conversionFactor: line.conversionFactor || 1,
          inputQuantity: line.quantity,
          referenceDocument: item.clientTxId.slice(0, 80),
          actorUid: item.cashierUid,
          actorName: item.cashierName.slice(0, 120),
          createdAt: serverTimestamp(),
        });
      }

      for (const [productId, touchedWh] of touchedProducts.entries()) {
        const prodState = runningProducts.get(productId);
        if (!prodState) continue;
        const prodUpdate: Record<string, unknown> = {
          stockQuantity: prodState.stockQuantity,
          updatedAt: serverTimestamp(),
        };
        if (touchedWh) {
          prodUpdate.warehouseStocks = { ...prodState.warehouseStocks };
        }
        batch.update(doc(db, `tenants/${tenantId}/products`, productId), prodUpdate);
      }

      if (item.registerId && regSnap?.exists()) {
        const regRef = doc(db, `tenants/${tenantId}/registers`, item.registerId);
        batch.update(regRef, {
          currentBalanceXof: increment(item.totalXof),
          lastSyncAt: new Date().toISOString().slice(0, 32),
          updatedAt: serverTimestamp(),
        });
      }

      if (item.customerId && custSnap?.exists()) {
        const custRef = doc(db, `tenants/${tenantId}/customers`, item.customerId);
        batch.update(custRef, {
          totalSpentXof: increment(item.totalXof),
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (commitErr) {
        // Restore running state so subsequent sales don't compound a failed commit
        for (const [productId, snap] of workingBackup.entries()) {
          const cur = runningProducts.get(productId);
          if (cur) {
            cur.stockQuantity = snap.stockQuantity;
            cur.warehouseStocks = snap.warehouseStocks;
          }
        }
        throw commitErr;
      }

      await removeOfflineSale(item.clientTxId);
      syncedCount += 1;
    } catch (error) {
      failedCount += 1;
      await enqueueOfflineSale({
        ...item,
        syncStatus: 'error',
        errorMessage: error instanceof Error ? error.message : 'Erreur de synchronisation',
      });
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.WRITE, `${salePath}/${item.clientTxId}`);
      }
    }
  }

  return { syncedCount, skippedDuplicates, skippedOtherUser, failedCount };
}

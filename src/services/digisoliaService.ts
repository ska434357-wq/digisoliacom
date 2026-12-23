import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  AccountingEntry,
  AccountingEntryType,
  AuditLog,
  Customer,
  InventoryCountItem,
  InventorySession,
  PaymentMethod,
  Plan,
  PriceTier,
  Product,
  ProductUnitConversion,
  Register,
  Sale,
  SaleLineItem,
  StockMovement,
  StockMovementType,
  StockReception,
  StockReceptionItem,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  Supplier,
  SupportTicket,
  Tenant,
  TenantAccessCode,
  TenantInvite,
  TenantMember,
  TenantRole,
  UserProfile,
  Warehouse,
  generateAccessCode,
  normalizeAccessCode,
  sanitizeId,
  sanitizeSlug,
} from '../types/digisolia';
import {
  computeWeightedAverageCost,
  getHardwareStarterTemplates,
  getWarehouseProductStock,
  roundQty,
} from '../lib/quincaillerieEngine';

export function getEffectiveUserEmail(user: User): string {
  if (user.email && user.email.trim()) {
    return user.email.trim().slice(0, 180);
  }
  return `${user.uid}@code.digisolia.local`.slice(0, 180);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const effectiveEmail = getEffectiveUserEmail(user);
    const profile: Omit<UserProfile, 'createdAt' | 'updatedAt'> & {
      createdAt: ReturnType<typeof serverTimestamp>;
      updatedAt: ReturnType<typeof serverTimestamp>;
    } = {
      uid: user.uid,
      name: (user.displayName || user.email?.split('@')[0] || 'Caissier').slice(0, 120),
      email: effectiveEmail,
      activeTenantId: '',
      preferredSubdomain: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return {
      uid: profile.uid,
      name: profile.name,
      email: profile.email,
      activeTenantId: '',
      preferredSubdomain: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserActiveTenant(
  uid: string,
  activeTenantId: string,
  preferredSubdomain: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeTenantId: activeTenantId.slice(0, 128),
      preferredSubdomain: preferredSubdomain.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureDefaultPlansIfEmpty(): Promise<void> {
  const path = 'plans';
  try {
    const snap = await getDocs(collection(db, path));
    if (!snap.empty) return;

    const defaults: Array<
      Omit<Plan, 'createdAt' | 'updatedAt'> & {
        createdAt: ReturnType<typeof serverTimestamp>;
        updatedAt: ReturnType<typeof serverTimestamp>;
      }
    > = [
      {
        planId: 'plan_starter',
        name: 'Starter Boutique',
        targetAudience: 'Pour boutiques et supérettes indépendantes',
        priceXof: 15000,
        billingCycle: 'monthly',
        maxRegisters: 2,
        maxUsers: 5,
        maxProducts: 500,
        features: [
          '1 à 2 caisses actives',
          'Mode hors-ligne IndexedDB',
          'Paiements Orange Money & Moov Money',
          'Sous-domaine dédié .digisolia.com',
        ],
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        planId: 'plan_pro',
        name: 'Pro Multi-Caisses',
        targetAudience: 'Pour commerces structurés et pharmacies',
        priceXof: 35000,
        billingCycle: 'monthly',
        maxRegisters: 6,
        maxUsers: 25,
        maxProducts: 5000,
        features: [
          'Jusqu’à 6 caisses simultanées',
          'Contrôle RBAC complet (5 rôles)',
          'Mouvements de stock & fournisseurs',
          'Rapports journaliers & exports CSV',
        ],
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        planId: 'plan_enterprise',
        name: 'Réseau Entreprise',
        targetAudience: 'Pour chaînes de distribution et grossistes',
        priceXof: 75000,
        billingCycle: 'monthly',
        maxRegisters: 25,
        maxUsers: 100,
        maxProducts: 25000,
        features: [
          'Caisses & agences étendues',
          'Journaux d’audit de sécurité',
          'Support prioritaire & assistance auditée',
          'Accompagnement déploiement Burkina Faso',
        ],
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    ];

    const batch = writeBatch(db);
    for (const p of defaults) {
      batch.set(doc(db, 'plans', p.planId), p);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePlans(onData: (plans: Plan[]) => void): () => void {
  const path = 'plans';
  const q = query(collection(db, path), orderBy('priceXof', 'asc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as Plan));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function savePlan(
  planInput: Omit<Plan, 'createdAt' | 'updatedAt'>,
  isEdit: boolean
): Promise<void> {
  const path = `plans/${planInput.planId}`;
  try {
    if (isEdit) {
      await updateDoc(doc(db, 'plans', planInput.planId), {
        name: planInput.name.slice(0, 80),
        targetAudience: planInput.targetAudience.slice(0, 120),
        priceXof: planInput.priceXof,
        billingCycle: planInput.billingCycle,
        maxRegisters: planInput.maxRegisters,
        maxUsers: planInput.maxUsers,
        maxProducts: planInput.maxProducts,
        features: planInput.features.slice(0, 12),
        active: planInput.active,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'plans', planInput.planId), {
        ...planInput,
        name: planInput.name.slice(0, 80),
        targetAudience: planInput.targetAudience.slice(0, 120),
        features: planInput.features.slice(0, 12),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserMemberships(
  uid: string,
  onData: (memberships: TenantMember[]) => void
): () => void {
  const path = `users/${uid}/memberships`;
  return onSnapshot(
    collection(db, path),
    (snap) => {
      onData(snap.docs.map((d) => d.data() as TenantMember));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribePendingInvitesForEmail(
  email: string,
  onData: (invites: TenantInvite[]) => void
): () => void {
  const path = 'invites';
  const normalized = email.trim().toLowerCase();
  const q = query(collection(db, path), where('email', '==', normalized));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TenantInvite)
        .filter((inv) => inv.status === 'pending');
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeAuthoritativeMember(
  tenantId: string,
  uid: string,
  onData: (member: TenantMember | null) => void
): () => void {
  const path = `tenants/${tenantId}/members/${uid}`;
  return onSnapshot(
    doc(db, `tenants/${tenantId}/members`, uid),
    (snap) => onData(snap.exists() ? (snap.data() as TenantMember) : null),
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export async function syncOwnMembershipMirror(
  uid: string,
  member: TenantMember
): Promise<void> {
  try {
    const ref = doc(db, `users/${uid}/memberships`, member.tenantId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        role: member.role,
        status: member.status,
        assignedRegisterId: member.assignedRegisterId || 'reg_main',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: member.uid,
        tenantId: member.tenantId,
        tenantOwnerUid: member.tenantOwnerUid,
        email: member.email.slice(0, 180),
        name: member.name.slice(0, 120),
        role: member.role,
        status: member.status,
        assignedRegisterId: member.assignedRegisterId || 'reg_main',
        inviteId: member.inviteId || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking mirror sync
  }
}

export async function repairOwnerMemberDocIfNeeded(
  tenantId: string,
  user: User
): Promise<TenantMember | null> {
  try {
    const tenantSnap = await getDoc(doc(db, 'tenants', tenantId));
    if (!tenantSnap.exists()) return null;
    const tenant = tenantSnap.data() as Tenant;
    if (tenant.ownerUid !== user.uid) return null;

    const memberDoc = {
      uid: user.uid,
      tenantId,
      tenantOwnerUid: user.uid,
      email: (user.email || tenant.ownerEmail || '').slice(0, 180),
      name: (user.displayName || user.email?.split('@')[0] || 'Administrateur').slice(0, 120),
      role: 'admin' as TenantRole,
      status: 'active' as const,
      assignedRegisterId: 'reg_main',
      inviteId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, `tenants/${tenantId}/members`, user.uid), memberDoc);
    batch.set(doc(db, `users/${user.uid}/memberships`, tenantId), memberDoc);
    await batch.commit();

    return {
      ...memberDoc,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function subscribeAllTenantsForPlatformAdmin(
  onData: (tenants: Tenant[]) => void
): () => void {
  const path = 'tenants';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as Tenant));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantById(
  tenantId: string,
  onData: (tenant: Tenant | null) => void
): () => void {
  const path = `tenants/${tenantId}`;
  return onSnapshot(
    doc(db, 'tenants', tenantId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as Tenant) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export interface CreateTenantInput {
  name: string;
  slug: string;
  city: string;
  phone: string;
  address: string;
  planId: string;
  seedStarterCatalog?: boolean;
  inviteAdminEmail?: string;
  inviteAdminName?: string;
  generateInitialCode?: boolean;
  accessCodeMaxUses?: number;
}

export async function createTenantWorkspace(
  user: User,
  input: CreateTenantInput
): Promise<Tenant & { initialAccessCode?: string }> {
  const cleanSlug = sanitizeSlug(input.slug || input.name) || `commerce-${Date.now().toString(36)}`;
  const tenantId = sanitizeId('com', cleanSlug);
  const path = `tenants/${tenantId}`;
  const endAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const batch = writeBatch(db);
  const tenantDoc = {
    tenantId,
    name: input.name.trim().slice(0, 120),
    slug: cleanSlug,
    ownerUid: user.uid,
    ownerEmail: (user.email || '').slice(0, 180),
    status: 'active' as const,
    planId: input.planId || 'plan_starter',
    subscriptionStatus: 'active' as const,
    subscriptionEndAt: endAt,
    country: 'BF',
    currency: 'XOF',
    timezone: 'Africa/Ouagadougou',
    phone: input.phone.trim().slice(0, 32),
    city: input.city.trim().slice(0, 80) || 'Ouagadougou',
    address: input.address.trim().slice(0, 200),
    syncEnabled: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'tenants', tenantId), tenantDoc);

  const memberDoc = {
    uid: user.uid,
    tenantId,
    tenantOwnerUid: user.uid,
    email: (user.email || '').slice(0, 180),
    name: (user.displayName || user.email?.split('@')[0] || 'Administrateur').slice(0, 120),
    role: 'admin' as TenantRole,
    status: 'active' as const,
    assignedRegisterId: 'reg_main',
    inviteId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  batch.set(doc(db, `tenants/${tenantId}/members`, user.uid), memberDoc);
  batch.set(doc(db, `users/${user.uid}/memberships`, tenantId), memberDoc);

  const registerDoc = {
    registerId: 'reg_main',
    tenantId,
    name: 'Caisse Principale 01',
    code: 'CAISSE-01',
    branchName: 'Boutique Principale',
    status: 'open' as const,
    openingFloatXof: 25000,
    currentBalanceXof: 25000,
    activeCashierUid: user.uid,
    lastSyncAt: new Date().toISOString().slice(0, 32),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  batch.set(doc(db, `tenants/${tenantId}/registers`, 'reg_main'), registerDoc);

  if (input.inviteAdminEmail && input.inviteAdminEmail.trim()) {
    const invId = sanitizeId('inv', 'admin');
    batch.set(doc(db, 'invites', invId), {
      inviteId: invId,
      tenantId,
      tenantName: tenantDoc.name,
      tenantSlug: tenantDoc.slug,
      tenantOwnerUid: user.uid,
      email: input.inviteAdminEmail.trim().toLowerCase().slice(0, 180),
      name: (input.inviteAdminName || input.inviteAdminEmail.split('@')[0]).trim().slice(0, 120),
      role: 'admin' as TenantRole,
      assignedRegisterId: 'reg_main',
      status: 'pending',
      invitedByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  let initialAccessCode: string | undefined;
  if (input.generateInitialCode !== false) {
    initialAccessCode = generateAccessCode();
    const maxUses = Math.min(100, Math.max(1, input.accessCodeMaxUses || 5));
    batch.set(doc(db, 'access_codes', initialAccessCode), {
      code: initialAccessCode,
      tenantId,
      tenantName: tenantDoc.name.slice(0, 120),
      tenantSlug: tenantDoc.slug.slice(0, 48),
      tenantOwnerUid: user.uid,
      role: 'admin' as TenantRole,
      label: 'Code Principal Commerce',
      status: 'active',
      maxUses,
      usesCount: 0,
      createdByUid: user.uid,
      lastUsedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const logId = sanitizeId('log', 'create');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole: 'admin',
    action: 'TENANT_CREATED',
    targetType: 'tenant',
    targetId: tenantId,
    details: `Création de l'espace ${tenantDoc.slug}.digisolia.com (${tenantDoc.city})`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();

    if (input.seedStarterCatalog) {
      await seedInitialCatalogForTenant(tenantId, user);
    }
    return {
      ...tenantDoc,
      initialAccessCode,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function seedInitialCatalogForTenant(tenantId: string, user: User): Promise<void> {
  const starterProducts = [
    {
      productId: 'prod_riz25',
      name: 'Riz Parfumé 25 kg',
      sku: 'RIZ-025',
      category: 'Alimentation',
      unit: 'Sac',
      purchasePriceXof: 12000,
      sellingPriceXof: 14500,
      stockQuantity: 45,
      minStockAlert: 10,
    },
    {
      productId: 'prod_huile5',
      name: 'Huile Végétale 5 L',
      sku: 'HUI-005',
      category: 'Alimentation',
      unit: 'Bidon',
      purchasePriceXof: 4800,
      sellingPriceXof: 5750,
      stockQuantity: 32,
      minStockAlert: 8,
    },
    {
      productId: 'prod_sucre1',
      name: 'Sucre Granulé SN-SOSUCO 1 kg',
      sku: 'SUC-001',
      category: 'Épicerie',
      unit: 'Paquet',
      purchasePriceXof: 650,
      sellingPriceXof: 800,
      stockQuantity: 110,
      minStockAlert: 20,
    },
    {
      productId: 'prod_lait400',
      name: 'Lait Concentré 400 g',
      sku: 'LAI-400',
      category: 'Épicerie',
      unit: 'Boîte',
      purchasePriceXof: 550,
      sellingPriceXof: 700,
      stockQuantity: 64,
      minStockAlert: 15,
    },
    {
      productId: 'prod_savon',
      name: 'Savon de Ménage CITEC',
      sku: 'SAV-100',
      category: 'Hygiène',
      unit: 'Carton',
      purchasePriceXof: 7500,
      sellingPriceXof: 9000,
      stockQuantity: 18,
      minStockAlert: 5,
    },
    {
      productId: 'prod_eau15',
      name: 'Pack Eau Minérale 6×1,5 L',
      sku: 'EAU-006',
      category: 'Boissons',
      unit: 'Pack',
      purchasePriceXof: 1350,
      sellingPriceXof: 1800,
      stockQuantity: 50,
      minStockAlert: 12,
    },
  ];

  const batch = writeBatch(db);
  for (const item of starterProducts) {
    batch.set(doc(db, `tenants/${tenantId}/products`, item.productId), {
      ...item,
      tenantId,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, `tenants/${tenantId}/customers`, 'cust_comptoir'), {
    customerId: 'cust_comptoir',
    tenantId,
    name: 'Client Fidèle Ouaga',
    phone: '+226 70 12 34 56',
    email: '',
    city: 'Ouagadougou',
    creditBalanceXof: 0,
    totalSpentXof: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, `tenants/${tenantId}/suppliers`, 'sup_central'), {
    supplierId: 'sup_central',
    tenantId,
    name: 'Centrale Distribution Faso',
    phone: '+226 25 30 45 10',
    email: 'appro@centralefaso.bf',
    category: 'Grossiste Alimentaire',
    city: 'Ouagadougou',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const movId = sanitizeId('mov', 'seed');
  batch.set(doc(db, `tenants/${tenantId}/stock_movements`, movId), {
    movementId: movId,
    tenantId,
    productId: 'prod_riz25',
    productName: 'Riz Parfumé 25 kg',
    type: 'in',
    quantityDelta: 45,
    previousStock: 0,
    newStock: 45,
    reason: 'Dotation initiale catalogue boutique',
    actorUid: user.uid,
    actorName: (user.displayName || 'Admin').slice(0, 120),
    createdAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function claimTenantInvite(user: User, invite: TenantInvite): Promise<void> {
  const path = `invites/${invite.inviteId}`;
  try {
    const batch = writeBatch(db);
    const memberData = {
      uid: user.uid,
      tenantId: invite.tenantId,
      tenantOwnerUid: invite.tenantOwnerUid,
      email: (user.email || invite.email).slice(0, 180),
      name: (user.displayName || invite.name).slice(0, 120),
      role: invite.role,
      status: 'active' as const,
      assignedRegisterId: invite.assignedRegisterId || 'reg_main',
      inviteId: invite.inviteId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.update(doc(db, 'invites', invite.inviteId), {
      status: 'claimed',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, `tenants/${invite.tenantId}/members`, user.uid), memberData);
    batch.set(doc(db, `users/${user.uid}/memberships`, invite.tenantId), memberData);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateTenantStatusAndSubscription(
  tenantId: string,
  updates: Partial<Pick<Tenant, 'status' | 'planId' | 'subscriptionStatus' | 'subscriptionEndAt'>>
): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTenantSettings(
  tenantId: string,
  updates: Pick<Tenant, 'name' | 'phone' | 'city' | 'address' | 'syncEnabled'>
): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      name: updates.name.trim().slice(0, 120),
      phone: updates.phone.trim().slice(0, 32),
      city: updates.city.trim().slice(0, 80),
      address: updates.address.trim().slice(0, 200),
      syncEnabled: updates.syncEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordSubscriptionPayment(
  user: User,
  tenant: Tenant,
  planId: string,
  amountXof: number,
  method: SubscriptionPaymentMethod,
  reference: string,
  newEndAt: string
): Promise<void> {
  const txId = sanitizeId('pay', tenant.slug);
  const path = `payment_transactions/${txId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'payment_transactions', txId), {
      txId,
      tenantId: tenant.tenantId,
      tenantName: tenant.name.slice(0, 120),
      planId,
      amountXof,
      method,
      reference: reference.trim().slice(0, 80) || txId.toUpperCase(),
      status: 'paid',
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tenants', tenant.tenantId), {
      planId,
      status: 'active',
      subscriptionStatus: 'active',
      subscriptionEndAt: newEndAt,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeSubscriptionPayments(
  onData: (payments: SubscriptionPayment[]) => void
): () => void {
  const path = 'payment_transactions';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as SubscriptionPayment));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeSupportTickets(
  isPlatformAdmin: boolean,
  uid: string,
  onData: (tickets: SupportTicket[]) => void
): () => void {
  const path = 'support_tickets';
  const q = isPlatformAdmin
    ? query(collection(db, path), orderBy('createdAt', 'desc'))
    : query(collection(db, path), where('requesterUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SupportTicket);
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function createSupportTicket(
  user: User,
  tenant: Tenant,
  subject: string,
  description: string,
  priority: 'low' | 'medium' | 'high',
  supportAccessGranted: boolean
): Promise<void> {
  const ticketId = sanitizeId('tkt', tenant.slug);
  const path = `support_tickets/${ticketId}`;
  try {
    await setDoc(doc(db, 'support_tickets', ticketId), {
      ticketId,
      tenantId: tenant.tenantId,
      tenantName: tenant.name.slice(0, 120),
      requesterUid: user.uid,
      requesterEmail: getEffectiveUserEmail(user),
      subject: subject.trim().slice(0, 140),
      description: description.trim().slice(0, 1000),
      priority,
      status: 'open',
      supportAccessGranted,
      assignedAdminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSupportTicketByAdmin(
  ticketId: string,
  status: 'open' | 'in_progress' | 'resolved',
  assignedAdminNote: string
): Promise<void> {
  const path = `support_tickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'support_tickets', ticketId), {
      status,
      assignedAdminNote: assignedAdminNote.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleTicketSupportAccess(
  ticketId: string,
  supportAccessGranted: boolean
): Promise<void> {
  const path = `support_tickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'support_tickets', ticketId), {
      supportAccessGranted,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ------------------------------------------------------------------
// Tenant Subcollection Subscriptions
// ------------------------------------------------------------------
export function subscribeTenantProducts(
  tenantId: string,
  onData: (products: Product[]) => void
): () => void {
  const path = `tenants/${tenantId}/products`;
  return onSnapshot(
    query(collection(db, path), orderBy('name', 'asc')),
    (snap) => onData(snap.docs.map((d) => d.data() as Product)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantSales(
  tenantId: string,
  onData: (sales: Sale[]) => void
): () => void {
  const path = `tenants/${tenantId}/sales`;
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => d.data() as Sale)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantRegisters(
  tenantId: string,
  onData: (registers: Register[]) => void
): () => void {
  const path = `tenants/${tenantId}/registers`;
  return onSnapshot(
    collection(db, path),
    (snap) => onData(snap.docs.map((d) => d.data() as Register)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantCustomers(
  tenantId: string,
  onData: (customers: Customer[]) => void
): () => void {
  const path = `tenants/${tenantId}/customers`;
  return onSnapshot(
    query(collection(db, path), orderBy('name', 'asc')),
    (snap) => onData(snap.docs.map((d) => d.data() as Customer)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantSuppliers(
  tenantId: string,
  onData: (suppliers: Supplier[]) => void
): () => void {
  const path = `tenants/${tenantId}/suppliers`;
  return onSnapshot(
    query(collection(db, path), orderBy('name', 'asc')),
    (snap) => onData(snap.docs.map((d) => d.data() as Supplier)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantStockMovements(
  tenantId: string,
  onData: (movements: StockMovement[]) => void
): () => void {
  const path = `tenants/${tenantId}/stock_movements`;
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => d.data() as StockMovement)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantMembers(
  tenantId: string,
  onData: (members: TenantMember[]) => void
): () => void {
  const path = `tenants/${tenantId}/members`;
  return onSnapshot(
    collection(db, path),
    (snap) => onData(snap.docs.map((d) => d.data() as TenantMember)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantInvites(
  tenantId: string,
  uid: string,
  onData: (invites: TenantInvite[]) => void
): () => void {
  const path = 'invites';
  const q = query(collection(db, path), where('invitedByUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TenantInvite)
        .filter((inv) => inv.tenantId === tenantId);
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantAuditLogs(
  tenantId: string,
  onData: (logs: AuditLog[]) => void
): () => void {
  const path = `tenants/${tenantId}/audit_logs`;
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => d.data() as AuditLog)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

// ------------------------------------------------------------------
// Tenant Operational Mutations
// ------------------------------------------------------------------
// ------------------------------------------------------------------
// Helpers Produits & Conditionnements (assainissement Firestore sans undefined)
// ------------------------------------------------------------------
function sanitizePackUnits(packUnits?: ProductUnitConversion[]): ProductUnitConversion[] {
  if (!Array.isArray(packUnits)) return [];
  const out: ProductUnitConversion[] = [];
  for (const u of packUnits) {
    if (!u || !u.unitName || !u.unitName.trim()) continue;
    const factor = Number(u.factor);
    if (!Number.isFinite(factor) || factor <= 0) continue;
    const clean: ProductUnitConversion = {
      unitId: (u.unitId || sanitizeId('u', u.unitName)).slice(0, 32),
      unitName: u.unitName.trim().slice(0, 24),
      factor: Math.round(factor * 1000) / 1000,
      purchaseAllowed: u.purchaseAllowed !== false,
      saleAllowed: u.saleAllowed !== false,
    };
    if (u.barcode && u.barcode.trim()) {
      clean.barcode = u.barcode.trim().slice(0, 64);
    }
    if (typeof u.sellingPriceXof === 'number' && u.sellingPriceXof > 0) {
      clean.sellingPriceXof = Math.round(u.sellingPriceXof);
    }
    out.push(clean);
    if (out.length >= 8) break;
  }
  return out;
}

function sanitizePriceTiers(tiers?: PriceTier[]): PriceTier[] {
  if (!Array.isArray(tiers)) return [];
  return tiers
    .filter((t) => t && Number(t.minQtyBase) > 0 && Number(t.unitPriceXof) >= 0)
    .map((t) => ({
      minQtyBase: Math.round(Number(t.minQtyBase) * 1000) / 1000,
      unitPriceXof: Math.round(Number(t.unitPriceXof)),
    }))
    .sort((a, b) => a.minQtyBase - b.minQtyBase)
    .slice(0, 6);
}

function sanitizeWarehouseStocks(
  stocks?: Record<string, number>,
  allowDecimal = false
): Record<string, number> {
  if (!stocks || typeof stocks !== 'object') return {};
  const result: Record<string, number> = {};
  const entries = Object.entries(stocks).slice(0, 20);
  for (const [k, v] of entries) {
    if (!k) continue;
    const num = Number(v);
    if (Number.isFinite(num) && num >= 0) {
      result[k.slice(0, 64)] = roundQty(num, allowDecimal);
    }
  }
  return result;
}

export async function saveProduct(
  tenantId: string,
  product: Omit<Product, 'tenantId' | 'createdAt' | 'updatedAt'>,
  isEdit: boolean
): Promise<void> {
  const path = `tenants/${tenantId}/products/${product.productId}`;
  const allowDecimal = Boolean(product.allowDecimal);
  const packUnits = sanitizePackUnits(product.packUnits);
  const priceTiers = sanitizePriceTiers(product.priceTiers);
  const warehouseStocks = sanitizeWarehouseStocks(product.warehouseStocks, allowDecimal);

  const basePayload = {
    name: product.name.trim().slice(0, 120),
    sku: product.sku.trim().slice(0, 40),
    barcode: (product.barcode || '').trim().slice(0, 64),
    brand: (product.brand || '').trim().slice(0, 80),
    category: product.category.trim().slice(0, 60) || 'Autre',
    unit: product.unit.trim().slice(0, 24) || 'Pièce',
    allowDecimal,
    purchasePriceXof: Math.max(0, Math.round(Number(product.purchasePriceXof) || 0)),
    sellingPriceXof: Math.max(0, Math.round(Number(product.sellingPriceXof) || 0)),
    stockQuantity: roundQty(Math.max(0, Number(product.stockQuantity) || 0), allowDecimal),
    minStockAlert: roundQty(Math.max(0, Number(product.minStockAlert) || 0), allowDecimal),
    packUnits,
    priceTiers,
    warehouseStocks,
    active: Boolean(product.active),
  };

  try {
    if (isEdit) {
      await updateDoc(doc(db, `tenants/${tenantId}/products`, product.productId), {
        ...basePayload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, `tenants/${tenantId}/products`, product.productId), {
        productId: product.productId,
        tenantId,
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function linkBarcodeToProduct(
  tenantId: string,
  product: Product,
  rawBarcode: string,
  targetUnitId?: string
): Promise<Product> {
  const cleaned = rawBarcode.trim().slice(0, 64);
  if (!cleaned) {
    throw new Error('Le code-barres est vide.');
  }
  const path = `tenants/${tenantId}/products/${product.productId}`;
  const isBase = !targetUnitId || targetUnitId === 'base';

  try {
    if (isBase) {
      await updateDoc(doc(db, `tenants/${tenantId}/products`, product.productId), {
        barcode: cleaned,
        updatedAt: serverTimestamp(),
      });
      return { ...product, barcode: cleaned };
    }

    const currentPacks = Array.isArray(product.packUnits) ? product.packUnits : [];
    const targetExists = currentPacks.some((u) => u.unitId === targetUnitId);
    if (!targetExists) {
      throw new Error('Conditionnement introuvable sur cet article.');
    }

    const nextPackUnits = sanitizePackUnits(
      currentPacks.map((u) => (u.unitId === targetUnitId ? { ...u, barcode: cleaned } : u))
    );

    await updateDoc(doc(db, `tenants/${tenantId}/products`, product.productId), {
      packUnits: nextPackUnits,
      updatedAt: serverTimestamp(),
    });
    return { ...product, packUnits: nextPackUnits };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function bulkImportProducts(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  items: Array<Omit<Product, 'tenantId' | 'createdAt' | 'updatedAt'>>,
  existingProductIds: Set<string>
): Promise<{ createdCount: number; updatedCount: number }> {
  if (items.length === 0) return { createdCount: 0, updatedCount: 0 };
  const path = `tenants/${tenantId}/products`;
  let createdCount = 0;
  let updatedCount = 0;
  const CHUNK_SIZE = 400;

  try {
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const slice = items.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of slice) {
        const allowDecimal = Boolean(item.allowDecimal);
        const ref = doc(db, path, item.productId);
        const isExisting = existingProductIds.has(item.productId);
        const baseFields = {
          name: item.name.trim().slice(0, 120),
          sku: item.sku.trim().slice(0, 40),
          barcode: (item.barcode || '').trim().slice(0, 64),
          brand: (item.brand || '').trim().slice(0, 80),
          category: (item.category || 'Autre').trim().slice(0, 60),
          unit: (item.unit || 'Pièce').trim().slice(0, 24),
          allowDecimal,
          purchasePriceXof: Math.max(0, Math.round(Number(item.purchasePriceXof) || 0)),
          sellingPriceXof: Math.max(0, Math.round(Number(item.sellingPriceXof) || 0)),
          stockQuantity: roundQty(Math.max(0, Number(item.stockQuantity) || 0), allowDecimal),
          minStockAlert: roundQty(Math.max(0, Number(item.minStockAlert) || 0), allowDecimal),
          packUnits: sanitizePackUnits(item.packUnits),
          priceTiers: sanitizePriceTiers(item.priceTiers),
          warehouseStocks: sanitizeWarehouseStocks(item.warehouseStocks, allowDecimal),
          active: item.active !== false,
        };

        if (isExisting) {
          batch.update(ref, {
            ...baseFields,
            updatedAt: serverTimestamp(),
          });
          updatedCount += 1;
        } else {
          batch.set(ref, {
            productId: item.productId,
            tenantId,
            ...baseFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdCount += 1;
        }
      }
      await batch.commit();
    }

    const logId = sanitizeId('log', 'imp');
    await setDoc(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
      logId,
      tenantId,
      actorUid: user.uid,
      actorEmail: getEffectiveUserEmail(user),
      actorRole,
      action: 'PRODUCTS_BULK_IMPORT',
      targetType: 'product',
      targetId: 'bulk_csv',
      details: `Import catalogue : ${createdCount} créé(s), ${updatedCount} mis à jour`.slice(0, 300),
      createdAt: serverTimestamp(),
    });

    return { createdCount, updatedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedHardwareStarterCatalog(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  existingProducts: Product[],
  warehouses: Warehouse[]
): Promise<number> {
  const templates = getHardwareStarterTemplates();
  const existingIds = new Set(existingProducts.map((p) => p.productId));
  const toInsert = templates.filter((t) => !existingIds.has(t.productId));

  let defaultWhId = warehouses.find((w) => w.isDefault)?.warehouseId || warehouses[0]?.warehouseId;
  if (!defaultWhId) {
    defaultWhId = 'wh_main';
    await saveWarehouse(
      tenantId,
      {
        warehouseId: 'wh_main',
        name: 'Dépôt Principal',
        code: 'DEP-01',
        location: 'Magasin central',
        isDefault: true,
        active: true,
      },
      false
    );
  }

  if (toInsert.length === 0) return 0;

  const payload = toInsert.map((t) => ({
    ...t,
    warehouseStocks: { [defaultWhId!]: t.stockQuantity },
    active: true,
  }));

  const res = await bulkImportProducts(tenantId, user, actorRole, payload, existingIds);
  return res.createdCount;
}

export async function removeProduct(tenantId: string, productId: string): Promise<void> {
  const path = `tenants/${tenantId}/products/${productId}`;
  try {
    await deleteDoc(doc(db, `tenants/${tenantId}/products`, productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ------------------------------------------------------------------
// Dépôts & Entrepôts (Multi-Warehouses)
// ------------------------------------------------------------------
export function subscribeTenantWarehouses(
  tenantId: string,
  onData: (warehouses: Warehouse[]) => void
): () => void {
  const path = `tenants/${tenantId}/warehouses`;
  return onSnapshot(
    query(collection(db, path), orderBy('name', 'asc')),
    (snap) => onData(snap.docs.map((d) => d.data() as Warehouse)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function saveWarehouse(
  tenantId: string,
  warehouse: Omit<Warehouse, 'tenantId' | 'createdAt' | 'updatedAt'>,
  isEdit: boolean
): Promise<void> {
  const path = `tenants/${tenantId}/warehouses/${warehouse.warehouseId}`;
  try {
    if (isEdit) {
      await updateDoc(doc(db, `tenants/${tenantId}/warehouses`, warehouse.warehouseId), {
        name: warehouse.name.trim().slice(0, 80),
        code: warehouse.code.trim().toUpperCase().slice(0, 32),
        location: warehouse.location.trim().slice(0, 120),
        isDefault: Boolean(warehouse.isDefault),
        active: Boolean(warehouse.active),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, `tenants/${tenantId}/warehouses`, warehouse.warehouseId), {
        warehouseId: warehouse.warehouseId,
        tenantId,
        name: warehouse.name.trim().slice(0, 80),
        code: warehouse.code.trim().toUpperCase().slice(0, 32),
        location: warehouse.location.trim().slice(0, 120),
        isDefault: Boolean(warehouse.isDefault),
        active: Boolean(warehouse.active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adjustProductStock(
  tenantId: string,
  user: User,
  product: Product,
  type: 'in' | 'out' | 'adjustment',
  quantity: number,
  reason: string,
  options?: {
    warehouseId?: string;
    warehouseName?: string;
    unitName?: string;
    conversionFactor?: number;
    inputQuantity?: number;
    referenceDocument?: string;
  }
): Promise<void> {
  const path = `tenants/${tenantId}/stock_movements`;
  const allowDec = Boolean(product.allowDecimal);
  const prevStock = Math.max(0, product.stockQuantity);
  const factor = options?.conversionFactor && options.conversionFactor > 0 ? options.conversionFactor : 1;
  const baseQty = roundQty(Math.abs(quantity) * factor, allowDec);

  let newStock = prevStock;
  let delta = 0;

  if (options?.warehouseId) {
    const whId = options.warehouseId;
    const prevWh = getWarehouseProductStock(product, whId);
    let nextWh = prevWh;
    if (type === 'in') {
      nextWh = roundQty(prevWh + baseQty, allowDec);
      delta = roundQty(nextWh - prevWh, allowDec);
    } else if (type === 'out') {
      nextWh = roundQty(Math.max(0, prevWh - baseQty), allowDec);
      delta = roundQty(nextWh - prevWh, allowDec);
    } else {
      nextWh = roundQty(Math.max(0, baseQty), allowDec);
      delta = roundQty(nextWh - prevWh, allowDec);
    }
    newStock = roundQty(Math.max(0, prevStock + delta), allowDec);

    const nextWhMap = {
      ...(product.warehouseStocks || {}),
      [whId]: nextWh,
    };

    const movId = sanitizeId('mov', product.sku);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, `tenants/${tenantId}/products`, product.productId), {
        stockQuantity: newStock,
        warehouseStocks: nextWhMap,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, `tenants/${tenantId}/stock_movements`, movId), {
        movementId: movId,
        tenantId,
        productId: product.productId,
        productName: product.name.slice(0, 120),
        type,
        quantityDelta: delta,
        previousStock: prevWh,
        newStock: nextWh,
        reason: reason.trim().slice(0, 200) || 'Mouvement manuel',
        warehouseId: whId.slice(0, 64),
        warehouseName: (options.warehouseName || whId).slice(0, 80),
        unitName: (options.unitName || product.unit).slice(0, 32),
        conversionFactor: factor,
        inputQuantity: roundQty(Math.abs(quantity), allowDec),
        referenceDocument: (options.referenceDocument || '').slice(0, 80),
        actorUid: user.uid,
        actorName: (user.displayName || user.email || 'Opérateur').slice(0, 120),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  if (type === 'in') {
    newStock = roundQty(prevStock + baseQty, allowDec);
    delta = roundQty(newStock - prevStock, allowDec);
  } else if (type === 'out') {
    newStock = roundQty(Math.max(0, prevStock - baseQty), allowDec);
    delta = roundQty(newStock - prevStock, allowDec);
  } else {
    newStock = roundQty(Math.max(0, baseQty), allowDec);
    delta = roundQty(newStock - prevStock, allowDec);
  }

  const movId = sanitizeId('mov', product.sku);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, `tenants/${tenantId}/products`, product.productId), {
      stockQuantity: newStock,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, `tenants/${tenantId}/stock_movements`, movId), {
      movementId: movId,
      tenantId,
      productId: product.productId,
      productName: product.name.slice(0, 120),
      type,
      quantityDelta: delta,
      previousStock: prevStock,
      newStock,
      reason: reason.trim().slice(0, 200) || 'Mouvement manuel',
      unitName: (options?.unitName || product.unit).slice(0, 32),
      conversionFactor: factor,
      inputQuantity: roundQty(Math.abs(quantity), allowDec),
      referenceDocument: (options?.referenceDocument || '').slice(0, 80),
      actorUid: user.uid,
      actorName: (user.displayName || user.email || 'Opérateur').slice(0, 120),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function transferStockBetweenWarehouses(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  product: Product,
  fromWarehouse: Warehouse,
  toWarehouse: Warehouse,
  quantityBase: number,
  reason: string
): Promise<void> {
  if (fromWarehouse.warehouseId === toWarehouse.warehouseId) {
    throw new Error('Sélectionnez deux dépôts différents pour le transfert.');
  }
  const allowDec = Boolean(product.allowDecimal);
  const qty = roundQty(Math.max(0, quantityBase), allowDec);
  if (qty <= 0) {
    throw new Error('La quantité transférée doit être supérieure à zéro.');
  }

  const fromPrev = getWarehouseProductStock(product, fromWarehouse.warehouseId);
  const toPrev = getWarehouseProductStock(product, toWarehouse.warehouseId);
  if (qty > fromPrev) {
    throw new Error(
      `Stock insuffisant dans ${fromWarehouse.name} (${fromPrev} ${product.unit} disponible(s)).`
    );
  }

  const fromNext = roundQty(fromPrev - qty, allowDec);
  const toNext = roundQty(toPrev + qty, allowDec);
  const nextWhStocks: Record<string, number> = {
    ...(product.warehouseStocks || {}),
    [fromWarehouse.warehouseId]: fromNext,
    [toWarehouse.warehouseId]: toNext,
  };
  const totalWhSum = Object.values(nextWhStocks).reduce((acc, v) => acc + v, 0);
  const nextGlobalStock = roundQty(Math.max(product.stockQuantity, totalWhSum), allowDec);

  const transferRef = sanitizeId('trf', product.sku).toUpperCase().slice(0, 40);
  const movOutId = sanitizeId('mov', 'tout');
  const movInId = sanitizeId('mov', 'tin');
  const actorName = (user.displayName || user.email || 'Magasinier').slice(0, 120);
  const cleanReason = reason.trim().slice(0, 140) || 'Transfert inter-dépôts';
  const path = `tenants/${tenantId}/stock_movements`;

  const batch = writeBatch(db);
  batch.update(doc(db, `tenants/${tenantId}/products`, product.productId), {
    stockQuantity: nextGlobalStock,
    warehouseStocks: nextWhStocks,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, path, movOutId), {
    movementId: movOutId,
    tenantId,
    productId: product.productId,
    productName: product.name.slice(0, 120),
    type: 'transfer' as StockMovementType,
    quantityDelta: -qty,
    previousStock: fromPrev,
    newStock: fromNext,
    reason: `Sortie transfert vers ${toWarehouse.name} (${cleanReason})`.slice(0, 200),
    warehouseId: fromWarehouse.warehouseId,
    warehouseName: fromWarehouse.name.slice(0, 80),
    unitName: product.unit.slice(0, 32),
    conversionFactor: 1,
    inputQuantity: qty,
    referenceDocument: transferRef,
    actorUid: user.uid,
    actorName,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, path, movInId), {
    movementId: movInId,
    tenantId,
    productId: product.productId,
    productName: product.name.slice(0, 120),
    type: 'transfer' as StockMovementType,
    quantityDelta: qty,
    previousStock: toPrev,
    newStock: toNext,
    reason: `Entrée transfert depuis ${fromWarehouse.name} (${cleanReason})`.slice(0, 200),
    warehouseId: toWarehouse.warehouseId,
    warehouseName: toWarehouse.name.slice(0, 80),
    unitName: product.unit.slice(0, 32),
    conversionFactor: 1,
    inputQuantity: qty,
    referenceDocument: transferRef,
    actorUid: user.uid,
    actorName,
    createdAt: serverTimestamp(),
  });

  const logId = sanitizeId('log', 'trf');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole,
    action: 'STOCK_TRANSFER',
    targetType: 'product',
    targetId: product.productId,
    details: `${product.name} : ${qty} ${product.unit} (${fromWarehouse.name} -> ${toWarehouse.name})`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function reverseStockMovement(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  product: Product,
  movement: StockMovement,
  reason: string
): Promise<void> {
  const allowDec = Boolean(product.allowDecimal);
  const reverseDelta = roundQty(-movement.quantityDelta, allowDec);
  const prevGlobal = Math.max(0, product.stockQuantity);
  const nextGlobal = roundQty(Math.max(0, prevGlobal + reverseDelta), allowDec);

  const nextWhMap = { ...(product.warehouseStocks || {}) };
  let prevDisplayStock = prevGlobal;
  let nextDisplayStock = nextGlobal;

  if (movement.warehouseId) {
    prevDisplayStock = getWarehouseProductStock(product, movement.warehouseId);
    nextDisplayStock = roundQty(Math.max(0, prevDisplayStock + reverseDelta), allowDec);
    nextWhMap[movement.warehouseId] = nextDisplayStock;
  }

  const revId = sanitizeId('mov', 'rev');
  const actorName = (user.displayName || user.email || 'Responsable').slice(0, 120);
  const path = `tenants/${tenantId}/stock_movements/${revId}`;

  const batch = writeBatch(db);
  batch.update(doc(db, `tenants/${tenantId}/products`, product.productId), {
    stockQuantity: nextGlobal,
    warehouseStocks: nextWhMap,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, `tenants/${tenantId}/stock_movements`, revId), {
    movementId: revId,
    tenantId,
    productId: product.productId,
    productName: product.name.slice(0, 120),
    type: 'reversal' as StockMovementType,
    quantityDelta: reverseDelta,
    previousStock: prevDisplayStock,
    newStock: nextDisplayStock,
    reason: `Annulation (${movement.movementId.slice(0, 14)}) : ${reason.trim() || 'Correction'}`.slice(0, 200),
    warehouseId: (movement.warehouseId || '').slice(0, 64),
    warehouseName: (movement.warehouseName || '').slice(0, 80),
    unitName: (movement.unitName || product.unit).slice(0, 32),
    conversionFactor: movement.conversionFactor || 1,
    inputQuantity: movement.inputQuantity || Math.abs(reverseDelta),
    referenceDocument: movement.movementId.slice(0, 80),
    actorUid: user.uid,
    actorName,
    createdAt: serverTimestamp(),
  });

  const logId = sanitizeId('log', 'rev');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole,
    action: 'STOCK_MOVEMENT_REVERSED',
    targetType: 'stock_movement',
    targetId: movement.movementId,
    details: `Contre-passation ${product.name} (${reverseDelta > 0 ? `+${reverseDelta}` : reverseDelta})`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------------
// Réceptions Fournisseurs & Calcul Coût Moyen Pondéré (CMP)
// ------------------------------------------------------------------
export function subscribeTenantStockReceptions(
  tenantId: string,
  onData: (receptions: StockReception[]) => void
): () => void {
  const path = `tenants/${tenantId}/stock_receptions`;
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => d.data() as StockReception)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export interface ReceptionLineDraft {
  product: Product;
  purchaseUnitName: string;
  conversionFactor: number;
  inputQuantity: number;
  purchaseUnitCostXof: number;
}

export async function commitStockReception(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  input: {
    supplierId: string;
    supplierName: string;
    warehouse: Warehouse;
    referenceDocument: string;
    notes: string;
    lines: ReceptionLineDraft[];
  }
): Promise<StockReception> {
  const capped = input.lines.slice(0, 50);
  if (capped.length === 0) {
    throw new Error('Ajoutez au moins un article à réceptionner.');
  }

  const receptionId = sanitizeId('rec', input.referenceDocument || 'bl');
  const actorName = (user.displayName || user.email?.split('@')[0] || 'Magasinier').slice(0, 120);
  const referenceDocument = input.referenceDocument.trim().slice(0, 80) || receptionId.toUpperCase();
  const path = `tenants/${tenantId}/stock_receptions/${receptionId}`;

  const items: StockReceptionItem[] = [];
  let totalCostXof = 0;

  const batch = writeBatch(db);

  // Accumulate per-product mutations so multiple lines for the same product compound properly
  const productState = new Map<
    string,
    {
      stockQuantity: number;
      purchasePriceXof: number;
      warehouseStocks: Record<string, number>;
    }
  >();

  for (let lineIdx = 0; lineIdx < capped.length; lineIdx += 1) {
    const line = capped[lineIdx];
    const allowDec = Boolean(line.product.allowDecimal);
    const factor = Number(line.conversionFactor) > 0 ? Number(line.conversionFactor) : 1;
    const inputQty = roundQty(Math.max(0, Number(line.inputQuantity) || 0), allowDec || factor % 1 !== 0);
    if (inputQty <= 0) {
      throw new Error(`Quantité invalide pour ${line.product.name}.`);
    }

    const baseAdded = roundQty(inputQty * factor, allowDec);
    const purchaseUnitCostXof = Math.max(0, Math.round(Number(line.purchaseUnitCostXof) || 0));
    const baseUnitCostXof = Math.max(0, Math.round(purchaseUnitCostXof / factor));
    const lineTotalXof = Math.round(inputQty * purchaseUnitCostXof);
    totalCostXof += lineTotalXof;

    const current = productState.get(line.product.productId) || {
      stockQuantity: Math.max(0, line.product.stockQuantity),
      purchasePriceXof: line.product.purchasePriceXof,
      warehouseStocks: { ...(line.product.warehouseStocks || {}) },
    };

    const prevGlobal = current.stockQuantity;
    const nextGlobal = roundQty(prevGlobal + baseAdded, allowDec);
    const nextCmp = computeWeightedAverageCost(
      prevGlobal,
      current.purchasePriceXof,
      baseAdded,
      baseUnitCostXof
    );

    const prevWh = getWarehouseProductStock(
      { ...line.product, stockQuantity: prevGlobal, warehouseStocks: current.warehouseStocks },
      input.warehouse.warehouseId
    );
    const nextWh = roundQty(prevWh + baseAdded, allowDec);
    current.stockQuantity = nextGlobal;
    current.purchasePriceXof = nextCmp;
    current.warehouseStocks[input.warehouse.warehouseId] = nextWh;
    productState.set(line.product.productId, current);

    items.push({
      productId: line.product.productId,
      name: line.product.name.slice(0, 120),
      sku: line.product.sku.slice(0, 40),
      purchaseUnitName: line.purchaseUnitName.slice(0, 24),
      baseUnitName: line.product.unit.slice(0, 24),
      conversionFactor: factor,
      inputQuantity: inputQty,
      baseQuantityAdded: baseAdded,
      purchaseUnitCostXof,
      baseUnitCostXof,
      lineTotalXof,
    });

    const movId = `${sanitizeId('mov', line.product.sku).slice(0, 58)}_${lineIdx}`;
    batch.set(doc(db, `tenants/${tenantId}/stock_movements`, movId), {
      movementId: movId,
      tenantId,
      productId: line.product.productId,
      productName: line.product.name.slice(0, 120),
      type: 'in' as StockMovementType,
      quantityDelta: baseAdded,
      previousStock: prevWh,
      newStock: nextWh,
      reason: `Réception ${referenceDocument} (${inputQty} ${line.purchaseUnitName})`.slice(0, 200),
      warehouseId: input.warehouse.warehouseId,
      warehouseName: input.warehouse.name.slice(0, 80),
      unitName: line.purchaseUnitName.slice(0, 32),
      conversionFactor: factor,
      inputQuantity: inputQty,
      unitCostXof: baseUnitCostXof,
      referenceDocument,
      actorUid: user.uid,
      actorName,
      createdAt: serverTimestamp(),
    });
  }

  for (const [productId, state] of productState.entries()) {
    batch.update(doc(db, `tenants/${tenantId}/products`, productId), {
      stockQuantity: state.stockQuantity,
      purchasePriceXof: state.purchasePriceXof,
      warehouseStocks: state.warehouseStocks,
      updatedAt: serverTimestamp(),
    });
  }

  const receptionPayload = {
    receptionId,
    tenantId,
    supplierId: input.supplierId.slice(0, 64),
    supplierName: (input.supplierName || 'Fournisseur comptoir').slice(0, 120),
    warehouseId: input.warehouse.warehouseId,
    warehouseName: input.warehouse.name.slice(0, 80),
    referenceDocument,
    notes: input.notes.trim().slice(0, 300),
    totalCostXof,
    itemCount: items.length,
    items,
    status: 'validated' as const,
    actorUid: user.uid,
    actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, `tenants/${tenantId}/stock_receptions`, receptionId), receptionPayload);

  const logId = sanitizeId('log', 'rec');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole,
    action: 'STOCK_RECEPTION_VALIDATED',
    targetType: 'stock_reception',
    targetId: receptionId,
    details: `BL ${referenceDocument} (${input.warehouse.name}) · ${items.length} ligne(s) · ${totalCostXof} XOF`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...receptionPayload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cancelStockReception(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  reception: StockReception,
  productsSnapshot: Product[]
): Promise<void> {
  if (reception.status !== 'validated') {
    throw new Error('Cette réception est déjà annulée.');
  }

  const path = `tenants/${tenantId}/stock_receptions/${reception.receptionId}`;
  const actorName = (user.displayName || user.email || 'Responsable').slice(0, 120);
  const batch = writeBatch(db);

  batch.update(doc(db, `tenants/${tenantId}/stock_receptions`, reception.receptionId), {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });

  const productState = new Map<
    string,
    {
      stockQuantity: number;
      warehouseStocks: Record<string, number>;
    }
  >();

  for (let itemIdx = 0; itemIdx < reception.items.length; itemIdx += 1) {
    const item = reception.items[itemIdx];
    const prod = productsSnapshot.find((p) => p.productId === item.productId);
    if (!prod) continue;
    const allowDec = Boolean(prod.allowDecimal);
    const current = productState.get(prod.productId) || {
      stockQuantity: Math.max(0, prod.stockQuantity),
      warehouseStocks: { ...(prod.warehouseStocks || {}) },
    };
    const prevGlobal = current.stockQuantity;
    const nextGlobal = roundQty(Math.max(0, prevGlobal - item.baseQuantityAdded), allowDec);
    const prevWh = getWarehouseProductStock(
      { ...prod, stockQuantity: prevGlobal, warehouseStocks: current.warehouseStocks },
      reception.warehouseId
    );
    const nextWh = roundQty(Math.max(0, prevWh - item.baseQuantityAdded), allowDec);
    current.stockQuantity = nextGlobal;
    current.warehouseStocks[reception.warehouseId] = nextWh;
    productState.set(prod.productId, current);

    const movId = `${sanitizeId('mov', 'can').slice(0, 58)}_${itemIdx}`;
    batch.set(doc(db, `tenants/${tenantId}/stock_movements`, movId), {
      movementId: movId,
      tenantId,
      productId: prod.productId,
      productName: prod.name.slice(0, 120),
      type: 'reversal' as StockMovementType,
      quantityDelta: -item.baseQuantityAdded,
      previousStock: prevWh,
      newStock: nextWh,
      reason: `Annulation réception ${reception.referenceDocument}`.slice(0, 200),
      warehouseId: reception.warehouseId,
      warehouseName: reception.warehouseName.slice(0, 80),
      unitName: item.purchaseUnitName.slice(0, 32),
      conversionFactor: item.conversionFactor,
      inputQuantity: item.inputQuantity,
      referenceDocument: reception.referenceDocument.slice(0, 80),
      actorUid: user.uid,
      actorName,
      createdAt: serverTimestamp(),
    });
  }

  for (const [productId, state] of productState.entries()) {
    batch.update(doc(db, `tenants/${tenantId}/products`, productId), {
      stockQuantity: state.stockQuantity,
      warehouseStocks: state.warehouseStocks,
      updatedAt: serverTimestamp(),
    });
  }

  const logId = sanitizeId('log', 'reccan');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole,
    action: 'STOCK_RECEPTION_CANCELLED',
    targetType: 'stock_reception',
    targetId: reception.receptionId,
    details: `Annulation BL ${reception.referenceDocument} (${reception.totalCostXof} XOF)`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCustomer(
  tenantId: string,
  customer: Omit<Customer, 'tenantId' | 'createdAt' | 'updatedAt'>,
  isEdit: boolean
): Promise<void> {
  const path = `tenants/${tenantId}/customers/${customer.customerId}`;
  try {
    if (isEdit) {
      await updateDoc(doc(db, `tenants/${tenantId}/customers`, customer.customerId), {
        name: customer.name.trim().slice(0, 120),
        phone: customer.phone.trim().slice(0, 32),
        email: customer.email.trim().slice(0, 180),
        city: customer.city.trim().slice(0, 80),
        creditBalanceXof: Math.max(0, customer.creditBalanceXof),
        totalSpentXof: Math.max(0, customer.totalSpentXof),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, `tenants/${tenantId}/customers`, customer.customerId), {
        ...customer,
        tenantId,
        name: customer.name.trim().slice(0, 120),
        phone: customer.phone.trim().slice(0, 32),
        email: customer.email.trim().slice(0, 180),
        city: customer.city.trim().slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSupplier(
  tenantId: string,
  supplier: Omit<Supplier, 'tenantId' | 'createdAt' | 'updatedAt'>,
  isEdit: boolean
): Promise<void> {
  const path = `tenants/${tenantId}/suppliers/${supplier.supplierId}`;
  try {
    if (isEdit) {
      await updateDoc(doc(db, `tenants/${tenantId}/suppliers`, supplier.supplierId), {
        name: supplier.name.trim().slice(0, 120),
        phone: supplier.phone.trim().slice(0, 32),
        email: supplier.email.trim().slice(0, 180),
        category: supplier.category.trim().slice(0, 60),
        city: supplier.city.trim().slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, `tenants/${tenantId}/suppliers`, supplier.supplierId), {
        ...supplier,
        tenantId,
        name: supplier.name.trim().slice(0, 120),
        phone: supplier.phone.trim().slice(0, 32),
        email: supplier.email.trim().slice(0, 180),
        category: supplier.category.trim().slice(0, 60),
        city: supplier.city.trim().slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createRegister(
  tenantId: string,
  name: string,
  code: string,
  branchName: string,
  openingFloatXof: number,
  activeCashierUid: string
): Promise<void> {
  const registerId = sanitizeId('reg', code);
  const path = `tenants/${tenantId}/registers/${registerId}`;
  try {
    await setDoc(doc(db, `tenants/${tenantId}/registers`, registerId), {
      registerId,
      tenantId,
      name: name.trim().slice(0, 80),
      code: code.trim().toUpperCase().slice(0, 32),
      branchName: branchName.trim().slice(0, 80),
      status: 'open',
      openingFloatXof: Math.max(0, openingFloatXof),
      currentBalanceXof: Math.max(0, openingFloatXof),
      activeCashierUid,
      lastSyncAt: new Date().toISOString().slice(0, 32),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleRegisterStatus(
  tenantId: string,
  register: Register,
  userUid: string
): Promise<void> {
  const path = `tenants/${tenantId}/registers/${register.registerId}`;
  const nextStatus = register.status === 'open' ? 'closed' : 'open';
  try {
    await updateDoc(doc(db, `tenants/${tenantId}/registers`, register.registerId), {
      status: nextStatus,
      activeCashierUid: nextStatus === 'open' ? userUid : '',
      lastSyncAt: new Date().toISOString().slice(0, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function inviteTenantMember(
  tenant: Tenant,
  invitedBy: User,
  email: string,
  name: string,
  role: TenantRole,
  assignedRegisterId: string
): Promise<void> {
  const inviteId = sanitizeId('inv', role);
  const path = `invites/${inviteId}`;
  try {
    await setDoc(doc(db, 'invites', inviteId), {
      inviteId,
      tenantId: tenant.tenantId,
      tenantName: tenant.name.slice(0, 120),
      tenantSlug: tenant.slug.slice(0, 48),
      tenantOwnerUid: tenant.ownerUid,
      email: email.trim().toLowerCase().slice(0, 180),
      name: name.trim().slice(0, 120),
      role,
      assignedRegisterId: assignedRegisterId || 'reg_main',
      status: 'pending',
      invitedByUid: invitedBy.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeTenantInvite(inviteId: string): Promise<void> {
  const path = `invites/${inviteId}`;
  try {
    await updateDoc(doc(db, 'invites', inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateMemberRoleOrStatus(
  tenantId: string,
  actor: User,
  member: TenantMember,
  role: TenantRole,
  status: 'active' | 'suspended'
): Promise<void> {
  const path = `tenants/${tenantId}/members/${member.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, `tenants/${tenantId}/members`, member.uid), {
      role,
      status,
      updatedAt: serverTimestamp(),
    });
    const logId = sanitizeId('log', 'rbac');
    batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
      logId,
      tenantId,
      actorUid: actor.uid,
      actorEmail: getEffectiveUserEmail(actor),
      actorRole: 'admin',
      action: 'MEMBER_UPDATED',
      targetType: 'member',
      targetId: member.uid.slice(0, 64),
      details: `${member.email} -> rôle ${role}, statut ${status}`.slice(0, 300),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface CheckoutInput {
  tenantId: string;
  registerId: string;
  user: User;
  customerId: string;
  customerName: string;
  paymentMethod: PaymentMethod;
  paymentReference: string;
  subtotalXof: number;
  discountXof: number;
  totalXof: number;
  amountTenderedXof: number;
  changeXof: number;
  items: SaleLineItem[];
  productsSnapshot: Product[];
}

export async function commitOnlineSale(input: CheckoutInput): Promise<Sale> {
  const clientTxId = sanitizeId('tx', input.registerId || 'pos');
  const path = `tenants/${input.tenantId}/sales/${clientTxId}`;
  const localCreatedAt = new Date().toISOString();
  const cashierName = (input.user.displayName || input.user.email?.split('@')[0] || 'Caissier').slice(
    0,
    120
  );

  const batch = writeBatch(db);
  const salePayload = {
    saleId: clientTxId,
    clientTxId,
    tenantId: input.tenantId,
    registerId: input.registerId,
    cashierUid: input.user.uid,
    cashierName,
    customerId: input.customerId,
    customerName: input.customerName.slice(0, 120),
    paymentMethod: input.paymentMethod,
    paymentReference: input.paymentReference.trim().slice(0, 80),
    subtotalXof: input.subtotalXof,
    discountXof: input.discountXof,
    totalXof: input.totalXof,
    amountTenderedXof: input.amountTenderedXof,
    changeXof: input.changeXof,
    itemCount: input.items.length,
    items: input.items,
    syncOrigin: 'online' as const,
    localCreatedAt,
    createdAt: serverTimestamp(),
  };

  batch.set(doc(db, `tenants/${input.tenantId}/sales`, clientTxId), salePayload);

  const productState = new Map<
    string,
    {
      stockQuantity: number;
      warehouseStocks: Record<string, number>;
      touchedWarehouse: boolean;
    }
  >();

  for (let lineIdx = 0; lineIdx < input.items.length; lineIdx += 1) {
    const line = input.items[lineIdx];
    const prod = input.productsSnapshot.find((p) => p.productId === line.productId);
    if (!prod) continue;

    const allowDec = Boolean(prod.allowDecimal);
    const deductBase = roundQty(
      Math.max(0, line.baseQuantityDeducted ?? line.quantity),
      allowDec
    );
    const current = productState.get(line.productId) || {
      stockQuantity: Math.max(0, prod.stockQuantity),
      warehouseStocks: { ...(prod.warehouseStocks || {}) },
      touchedWarehouse: false,
    };

    const prevStock = current.stockQuantity;
    const nextStock = roundQty(Math.max(0, prevStock - deductBase), allowDec);
    current.stockQuantity = nextStock;

    if (line.warehouseId) {
      const prevWh = getWarehouseProductStock(
        { ...prod, stockQuantity: prevStock, warehouseStocks: current.warehouseStocks },
        line.warehouseId
      );
      const nextWh = roundQty(Math.max(0, prevWh - deductBase), allowDec);
      current.warehouseStocks[line.warehouseId] = nextWh;
      current.touchedWarehouse = true;
    }
    productState.set(line.productId, current);

    const movId = `${sanitizeId('mov', line.sku).slice(0, 58)}_${lineIdx}`;
    batch.set(doc(db, `tenants/${input.tenantId}/stock_movements`, movId), {
      movementId: movId,
      tenantId: input.tenantId,
      productId: line.productId,
      productName: line.name.slice(0, 120),
      type: 'sale',
      quantityDelta: -deductBase,
      previousStock: prevStock,
      newStock: nextStock,
      reason: `Vente ${line.quantity} ${line.unitName || prod.unit} (${clientTxId})`.slice(0, 200),
      warehouseId: (line.warehouseId || '').slice(0, 64),
      unitName: (line.unitName || prod.unit).slice(0, 32),
      conversionFactor: line.conversionFactor || 1,
      inputQuantity: line.quantity,
      referenceDocument: clientTxId.slice(0, 80),
      actorUid: input.user.uid,
      actorName: cashierName,
      createdAt: serverTimestamp(),
    });
  }

  for (const [productId, state] of productState.entries()) {
    const prodUpdate: Record<string, unknown> = {
      stockQuantity: state.stockQuantity,
      updatedAt: serverTimestamp(),
    };
    if (state.touchedWarehouse) {
      prodUpdate.warehouseStocks = state.warehouseStocks;
    }
    batch.update(doc(db, `tenants/${input.tenantId}/products`, productId), prodUpdate);
  }

  if (input.registerId) {
    batch.update(doc(db, `tenants/${input.tenantId}/registers`, input.registerId), {
      currentBalanceXof: increment(input.totalXof),
      lastSyncAt: localCreatedAt.slice(0, 32),
      updatedAt: serverTimestamp(),
    });
  }

  if (input.customerId) {
    batch.update(doc(db, `tenants/${input.tenantId}/customers`, input.customerId), {
      totalSpentXof: increment(input.totalXof),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return {
      ...salePayload,
      createdAt: localCreatedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------------
// Commerce Access Codes (Admin-Issued Onboarding & Login Codes)
// ------------------------------------------------------------------
export function subscribeAllAccessCodesForPlatformAdmin(
  onData: (codes: TenantAccessCode[]) => void
): () => void {
  const path = 'access_codes';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as TenantAccessCode));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeTenantAccessCodesByCreator(
  tenantId: string,
  uid: string,
  onData: (codes: TenantAccessCode[]) => void
): () => void {
  const path = 'access_codes';
  const q = query(collection(db, path), where('createdByUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TenantAccessCode)
        .filter((c) => c.tenantId === tenantId);
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function createTenantAccessCode(
  tenant: Tenant,
  createdBy: User,
  options?: {
    role?: TenantRole;
    label?: string;
    maxUses?: number;
  }
): Promise<TenantAccessCode> {
  const code = generateAccessCode();
  const path = `access_codes/${code}`;
  const role: TenantRole = options?.role || 'admin';
  const label = (options?.label || 'Code Accès Commerce').trim().slice(0, 80) || 'Code Accès Commerce';
  const maxUses = Math.min(100, Math.max(1, Math.round(options?.maxUses || 5)));

  const payload = {
    code,
    tenantId: tenant.tenantId,
    tenantName: tenant.name.slice(0, 120),
    tenantSlug: tenant.slug.slice(0, 48),
    tenantOwnerUid: tenant.ownerUid,
    role,
    label,
    status: 'active' as const,
    maxUses,
    usesCount: 0,
    createdByUid: createdBy.uid,
    lastUsedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'access_codes', code), payload);
    const logId = sanitizeId('log', 'code');
    batch.set(doc(db, `tenants/${tenant.tenantId}/audit_logs`, logId), {
      logId,
      tenantId: tenant.tenantId,
      actorUid: createdBy.uid,
      actorEmail: getEffectiveUserEmail(createdBy),
      actorRole: 'admin',
      action: 'ACCESS_CODE_CREATED',
      targetType: 'access_code',
      targetId: code,
      details: `Génération code ${code} (${role}, max ${maxUses} utilisations)`.slice(0, 300),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeTenantAccessCode(code: string): Promise<void> {
  const normalized = normalizeAccessCode(code);
  const path = `access_codes/${normalized}`;
  try {
    await updateDoc(doc(db, 'access_codes', normalized), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface ClaimAccessCodeResult {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  role: TenantRole;
  alreadyMember: boolean;
}

export async function claimTenantAccessCode(
  user: User,
  rawCode: string
): Promise<ClaimAccessCodeResult> {
  const code = normalizeAccessCode(rawCode);
  if (code.length < 6) {
    throw new Error('Code invalide. Saisissez le code complet fourni par l’administrateur (ex: DGS-7K9P-42MX).');
  }

  const path = `access_codes/${code}`;
  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, 'access_codes', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!codeSnap.exists()) {
    throw new Error('Code d’accès introuvable. Vérifiez la saisie auprès de l’administrateur DIGISOLIA.');
  }

  const codeData = codeSnap.data() as TenantAccessCode;
  if (codeData.status === 'revoked') {
    throw new Error('Ce code d’accès a été révoqué par l’administrateur.');
  }
  if (codeData.status === 'used' || codeData.usesCount >= codeData.maxUses) {
    throw new Error('Ce code d’accès a déjà atteint sa limite maximale d’utilisations.');
  }

  // Check if user is already an active or suspended member of this commerce
  const existingMemberSnap = await getDoc(
    doc(db, `tenants/${codeData.tenantId}/members`, user.uid)
  );
  if (existingMemberSnap.exists()) {
    const existingMember = existingMemberSnap.data() as TenantMember;
    if (existingMember.status === 'suspended') {
      throw new Error('Votre accès à ce commerce est actuellement suspendu.');
    }
    await updateUserActiveTenant(user.uid, codeData.tenantId, codeData.tenantSlug);
    return {
      tenantId: codeData.tenantId,
      tenantSlug: codeData.tenantSlug,
      tenantName: codeData.tenantName,
      role: existingMember.role,
      alreadyMember: true,
    };
  }

  const nextUses = codeData.usesCount + 1;
  const nextStatus = nextUses >= codeData.maxUses ? 'used' : 'active';
  const effectiveEmail = getEffectiveUserEmail(user);
  const memberData = {
    uid: user.uid,
    tenantId: codeData.tenantId,
    tenantOwnerUid: codeData.tenantOwnerUid,
    email: effectiveEmail,
    name: (user.displayName || user.email?.split('@')[0] || codeData.label || 'Caissier').slice(0, 120),
    role: codeData.role,
    status: 'active' as const,
    assignedRegisterId: 'reg_main',
    inviteId: codeData.code,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.update(doc(db, 'access_codes', codeData.code), {
    usesCount: nextUses,
    status: nextStatus,
    lastUsedByUid: user.uid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, `tenants/${codeData.tenantId}/members`, user.uid), memberData);
  batch.set(doc(db, `users/${user.uid}/memberships`, codeData.tenantId), memberData);

  const logId = sanitizeId('log', 'join');
  batch.set(doc(db, `tenants/${codeData.tenantId}/audit_logs`, logId), {
    logId,
    tenantId: codeData.tenantId,
    actorUid: user.uid,
    actorEmail: effectiveEmail,
    actorRole: codeData.role,
    action: 'ACCESS_CODE_CLAIMED',
    targetType: 'access_code',
    targetId: codeData.code,
    details: `Connexion par code ${codeData.code} (${codeData.role})`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await updateUserActiveTenant(user.uid, codeData.tenantId, codeData.tenantSlug);
    return {
      tenantId: codeData.tenantId,
      tenantSlug: codeData.tenantSlug,
      tenantName: codeData.tenantName,
      role: codeData.role,
      alreadyMember: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------------
// Comptabilité simplifiée (Accounting Ledger)
// ------------------------------------------------------------------
export function subscribeTenantAccountingEntries(
  tenantId: string,
  onData: (entries: AccountingEntry[]) => void
): () => void {
  const path = `tenants/${tenantId}/accounting_entries`;
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => d.data() as AccountingEntry)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function createAccountingEntry(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  input: {
    entryType: AccountingEntryType;
    category: string;
    label: string;
    amountXof: number;
    paymentMethod: PaymentMethod;
    reference: string;
    entryDate: string;
  }
): Promise<void> {
  const entryId = sanitizeId('acc', input.entryType);
  const path = `tenants/${tenantId}/accounting_entries/${entryId}`;
  const amountXof = Math.max(1, Math.round(input.amountXof));
  const actorName = (user.displayName || user.email?.split('@')[0] || 'Comptable').slice(0, 120);
  const label = input.label.trim().slice(0, 160);
  const category = input.category.trim().slice(0, 60) || 'Autre';
  const reference = input.reference.trim().slice(0, 80);
  const entryDate = (input.entryDate || new Date().toISOString().slice(0, 10)).slice(0, 20);

  const batch = writeBatch(db);
  batch.set(doc(db, `tenants/${tenantId}/accounting_entries`, entryId), {
    entryId,
    tenantId,
    entryType: input.entryType,
    category,
    label,
    amountXof,
    paymentMethod: input.paymentMethod,
    reference,
    entryDate,
    actorUid: user.uid,
    actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const logId = sanitizeId('log', 'acc');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole,
    action: input.entryType === 'income' ? 'ACCOUNTING_INCOME_ADDED' : 'ACCOUNTING_EXPENSE_ADDED',
    targetType: 'accounting_entry',
    targetId: entryId,
    details: `${category}: ${label} (${amountXof} XOF)`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAccountingEntry(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  entry: AccountingEntry
): Promise<void> {
  const path = `tenants/${tenantId}/accounting_entries/${entry.entryId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, `tenants/${tenantId}/accounting_entries`, entry.entryId));
  const logId = sanitizeId('log', 'accdel');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole,
    action: 'ACCOUNTING_ENTRY_DELETED',
    targetType: 'accounting_entry',
    targetId: entry.entryId,
    details: `Suppression écriture ${entry.label} (${entry.amountXof} XOF)`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ------------------------------------------------------------------
// Inventaire physique (Réel vs Théorique)
// ------------------------------------------------------------------
export function subscribeTenantInventorySessions(
  tenantId: string,
  onData: (sessions: InventorySession[]) => void
): () => void {
  const path = `tenants/${tenantId}/inventory_sessions`;
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc')),
    (snap) => onData(snap.docs.map((d) => d.data() as InventorySession)),
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function commitInventorySession(
  tenantId: string,
  user: User,
  actorRole: TenantRole,
  input: {
    title: string;
    notes: string;
    appliedToStock: boolean;
    items: InventoryCountItem[];
    warehouseId?: string;
    warehouseName?: string;
    productsSnapshot?: Product[];
  }
): Promise<InventorySession> {
  const cappedItems = input.items.slice(0, 200);
  if (cappedItems.length === 0) {
    throw new Error('Aucun article sélectionné pour cet inventaire.');
  }

  const sessionId = sanitizeId('inv', 'count');
  const path = `tenants/${tenantId}/inventory_sessions/${sessionId}`;
  const title = input.title.trim().slice(0, 120) || 'Inventaire physique';
  const notes = input.notes.trim().slice(0, 300);
  const actorName = (user.displayName || user.email?.split('@')[0] || 'Gestionnaire').slice(0, 120);

  let theoreticalTotalQty = 0;
  let realTotalQty = 0;
  let varianceQty = 0;
  let varianceValueXof = 0;
  let discrepancyCount = 0;

  const normalizedItems: InventoryCountItem[] = cappedItems.map((item) => {
    const theoreticalQty = roundQty(Math.max(0, Number(item.theoreticalQty) || 0), true);
    const realQty = roundQty(Math.max(0, Number(item.realQty) || 0), true);
    const diff = roundQty(realQty - theoreticalQty, true);
    const unitCostXof = Math.max(0, Number(item.unitCostXof) || 0);
    const valDiff = Math.round(diff * unitCostXof);

    theoreticalTotalQty += theoreticalQty;
    realTotalQty += realQty;
    varianceQty += diff;
    varianceValueXof += valDiff;
    if (diff !== 0) discrepancyCount += 1;

    return {
      productId: item.productId.slice(0, 64),
      name: item.name.slice(0, 120),
      sku: item.sku.slice(0, 40),
      unit: item.unit.slice(0, 24),
      theoreticalQty,
      realQty,
      varianceQty: diff,
      unitCostXof,
      varianceValueXof: valDiff,
    };
  });

  const sessionPayload = {
    sessionId,
    tenantId,
    title,
    notes,
    totalProductsCount: normalizedItems.length,
    discrepancyCount,
    theoreticalTotalQty: roundQty(theoreticalTotalQty, true),
    realTotalQty: roundQty(realTotalQty, true),
    varianceQty: roundQty(varianceQty, true),
    varianceValueXof,
    appliedToStock: input.appliedToStock,
    items: normalizedItems,
    actorUid: user.uid,
    actorName,
    createdAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, `tenants/${tenantId}/inventory_sessions`, sessionId), sessionPayload);

  if (input.appliedToStock) {
    const discrepancies = normalizedItems.filter((i) => i.varianceQty !== 0);
    for (const item of discrepancies) {
      const prod = input.productsSnapshot?.find((p) => p.productId === item.productId);
      const allowDec = Boolean(prod?.allowDecimal);

      if (input.warehouseId && prod) {
        const nextGlobal = roundQty(Math.max(0, prod.stockQuantity + item.varianceQty), allowDec);
        batch.update(doc(db, `tenants/${tenantId}/products`, item.productId), {
          stockQuantity: nextGlobal,
          warehouseStocks: {
            ...(prod.warehouseStocks || {}),
            [input.warehouseId]: roundQty(item.realQty, allowDec),
          },
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, `tenants/${tenantId}/products`, item.productId), {
          stockQuantity: roundQty(item.realQty, allowDec),
          updatedAt: serverTimestamp(),
        });
      }

      const movId = sanitizeId('mov', item.sku || item.productId);
      batch.set(doc(db, `tenants/${tenantId}/stock_movements`, movId), {
        movementId: movId,
        tenantId,
        productId: item.productId,
        productName: item.name,
        type: 'adjustment',
        quantityDelta: item.varianceQty,
        previousStock: item.theoreticalQty,
        newStock: item.realQty,
        reason: `Inventaire ${title}: théorique ${item.theoreticalQty} -> réel ${item.realQty}`.slice(
          0,
          200
        ),
        warehouseId: (input.warehouseId || '').slice(0, 64),
        warehouseName: (input.warehouseName || '').slice(0, 80),
        unitName: item.unit.slice(0, 32),
        conversionFactor: 1,
        inputQuantity: item.realQty,
        referenceDocument: sessionId.slice(0, 80),
        actorUid: user.uid,
        actorName,
        createdAt: serverTimestamp(),
      });
    }
  }

  const logId = sanitizeId('log', 'inv');
  batch.set(doc(db, `tenants/${tenantId}/audit_logs`, logId), {
    logId,
    tenantId,
    actorUid: user.uid,
    actorEmail: getEffectiveUserEmail(user),
    actorRole,
    action: input.appliedToStock ? 'INVENTORY_RECONCILED' : 'INVENTORY_COUNT_SAVED',
    targetType: 'inventory_session',
    targetId: sessionId,
    details: `${title} · ${normalizedItems.length} réf., ${discrepancyCount} écart(s), impact ${varianceValueXof} XOF`.slice(
      0,
      300
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...sessionPayload,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

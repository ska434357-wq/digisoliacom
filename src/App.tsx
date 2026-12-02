import { useEffect, useMemo, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, testConnection } from './lib/firebase';
import {
  Plan,
  SUPER_ADMIN_EMAIL,
  SubscriptionPayment,
  SupportTicket,
  Tenant,
  TenantAccessCode,
  TenantInvite,
  TenantMember,
} from './types/digisolia';
import {
  claimTenantAccessCode,
  ensureDefaultPlansIfEmpty,
  ensureUserProfile,
  subscribeAllAccessCodesForPlatformAdmin,
  subscribeAllTenantsForPlatformAdmin,
  subscribeAuthoritativeMember,
  subscribePendingInvitesForEmail,
  subscribePlans,
  subscribeSubscriptionPayments,
  subscribeSupportTickets,
  subscribeTenantById,
  subscribeUserMemberships,
  updateUserActiveTenant,
} from './services/digisoliaService';
import { PortalAuthView } from './components/PortalAuthView';
import { OnboardingWorkspaceView } from './components/OnboardingWorkspaceView';
import { SuperAdminConsole } from './components/SuperAdminConsole';
import { CommerceWorkspace } from './components/CommerceWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';

type WorkspaceMode = 'launcher' | 'super_admin' | 'tenant';

function resolveInitialHost(): string {
  const params = new URLSearchParams(window.location.search);
  const hostParam = params.get('host');
  if (hostParam) return hostParam;
  const hostname = window.location.hostname;
  if (hostname.endsWith('.digisolia.com')) return hostname;
  return 'app.digisolia.com';
}

function updateUrlHost(host: string) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('host', host);
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history restrictions
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [requestedHost, setRequestedHost] = useState<string>(resolveInitialHost);

  const [mode, setMode] = useState<WorkspaceMode>('launcher');
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);

  const [plans, setPlans] = useState<Plan[]>([]);
  const [memberships, setMemberships] = useState<TenantMember[]>([]);
  const [pendingInvites, setPendingInvites] = useState<TenantInvite[]>([]);
  const [allTenants, setAllTenants] = useState<Tenant[]>([]);
  const [allAccessCodes, setAllAccessCodes] = useState<TenantAccessCode[]>([]);
  const [allPayments, setAllPayments] = useState<SubscriptionPayment[]>([]);
  const [allTickets, setAllTickets] = useState<SupportTicket[]>([]);
  const [pendingCodeError, setPendingCodeError] = useState<string | null>(null);

  useEffect(() => {
    testConnection();
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIsPlatformAdmin(false);
        setMemberships([]);
        setPendingInvites([]);
        setAllTenants([]);
        setActiveTenant(null);
        setSelectedTenantId('');
        setMode('launcher');
        setAuthReady(true);
        return;
      }

      try {
        const profile = await ensureUserProfile(nextUser);
        let adminFlag =
          nextUser.emailVerified && nextUser.email === SUPER_ADMIN_EMAIL;
        if (!adminFlag) {
          try {
            const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
            adminFlag = adminSnap.exists();
          } catch {
            adminFlag = false;
          }
        }
        setIsPlatformAdmin(adminFlag);

        if (adminFlag) {
          await ensureDefaultPlansIfEmpty();
        }

        // Check if user initiated login with a Commerce Access Code
        let pendingCode = '';
        try {
          pendingCode = sessionStorage.getItem('digisolia_pending_access_code') || '';
          if (pendingCode) {
            sessionStorage.removeItem('digisolia_pending_access_code');
          }
        } catch {
          pendingCode = '';
        }

        if (pendingCode) {
          try {
            const claimed = await claimTenantAccessCode(nextUser, pendingCode);
            setPendingCodeError(null);
            setSelectedTenantId(claimed.tenantId);
            setMode('tenant');
            const slugHost = `${claimed.tenantSlug}.digisolia.com`;
            setRequestedHost(slugHost);
            updateUrlHost(slugHost);
            return;
          } catch (err) {
            setPendingCodeError(
              err instanceof Error ? err.message : "Code d'accès invalide ou expiré."
            );
            setMode('launcher');
            return;
          }
        }

        const host = resolveInitialHost();
        if (host === 'admin.digisolia.com' && adminFlag) {
          setMode('super_admin');
        } else if (profile.activeTenantId) {
          setSelectedTenantId(profile.activeTenantId);
          setMode('tenant');
        } else if (adminFlag) {
          setMode('super_admin');
          setRequestedHost('admin.digisolia.com');
        } else {
          setMode('launcher');
        }
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  // Core user subscriptions
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubs: Array<() => void> = [];
    unsubs.push(subscribePlans(setPlans));
    unsubs.push(subscribeUserMemberships(user.uid, setMemberships));
    if (user.email) {
      unsubs.push(subscribePendingInvitesForEmail(user.email, setPendingInvites));
    }
    return () => unsubs.forEach((u) => u());
  }, [authReady, user]);

  // Super admin subscriptions
  useEffect(() => {
    if (!authReady || !user || !isPlatformAdmin) return;
    const unsubs: Array<() => void> = [];
    unsubs.push(subscribeAllTenantsForPlatformAdmin(setAllTenants));
    unsubs.push(subscribeAllAccessCodesForPlatformAdmin(setAllAccessCodes));
    unsubs.push(subscribeSubscriptionPayments(setAllPayments));
    unsubs.push(subscribeSupportTickets(true, user.uid, setAllTickets));
    return () => unsubs.forEach((u) => u());
  }, [authReady, user, isPlatformAdmin]);

  const [activeMemberDoc, setActiveMemberDoc] = useState<TenantMember | null>(null);

  // Active tenant subscription
  useEffect(() => {
    if (!authReady || !user || !selectedTenantId || mode !== 'tenant') {
      setActiveTenant(null);
      setActiveMemberDoc(null);
      return;
    }
    const unsubTenant = subscribeTenantById(selectedTenantId, (tenant) => {
      setActiveTenant(tenant);
      if (tenant) {
        const host = `${tenant.slug}.digisolia.com`;
        setRequestedHost(host);
        updateUrlHost(host);
      }
    });
    const unsubMember = subscribeAuthoritativeMember(selectedTenantId, user.uid, setActiveMemberDoc);
    return () => {
      unsubTenant();
      unsubMember();
    };
  }, [authReady, user, selectedTenantId, mode]);

  const activeMembership = useMemo(
    () => activeMemberDoc || memberships.find((m) => m.tenantId === selectedTenantId) || null,
    [activeMemberDoc, memberships, selectedTenantId]
  );

  const handleEnterSuperAdmin = () => {
    setMode('super_admin');
    setRequestedHost('admin.digisolia.com');
    updateUrlHost('admin.digisolia.com');
  };

  const handleOpenTenant = async (tenantId: string, slug?: string) => {
    setSelectedTenantId(tenantId);
    setMode('tenant');
    const host = slug ? `${slug}.digisolia.com` : `${tenantId}.digisolia.com`;
    setRequestedHost(host);
    updateUrlHost(host);
    if (user) {
      updateUserActiveTenant(user.uid, tenantId, slug || '').catch(() => {});
    }
  };

  const handleSwitchLauncher = () => {
    setMode('launcher');
    setRequestedHost('app.digisolia.com');
    updateUrlHost('app.digisolia.com');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="font-display font-bold text-lg text-slate-900">DIGISOLIA CLOUD</div>
          <div className="text-xs text-slate-500">Initialisation sécurisée de l’espace...</div>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      {!user ? (
        <PortalAuthView requestedHost={requestedHost} />
      ) : mode === 'super_admin' && isPlatformAdmin ? (
        <SuperAdminConsole
          user={user}
          tenants={allTenants}
          accessCodes={allAccessCodes}
          plans={plans}
          payments={allPayments}
          tickets={allTickets}
          memberships={memberships}
          onSwitchToLauncher={handleSwitchLauncher}
          onOpenTenant={handleOpenTenant}
        />
      ) : mode === 'tenant' && activeTenant && activeMembership ? (
        <CommerceWorkspace
          user={user}
          tenant={activeTenant}
          membership={activeMembership}
          isPlatformAdmin={isPlatformAdmin}
          onSwitchWorkspace={handleSwitchLauncher}
          onOpenSuperAdmin={handleEnterSuperAdmin}
        />
      ) : (
        <OnboardingWorkspaceView
          user={user}
          isPlatformAdmin={isPlatformAdmin}
          memberships={memberships}
          pendingInvites={pendingInvites}
          plans={plans}
          initialCodeError={pendingCodeError}
          onClearCodeError={() => setPendingCodeError(null)}
          onEnterSuperAdmin={handleEnterSuperAdmin}
          onSelectTenant={handleOpenTenant}
        />
      )}
    </ErrorBoundary>
  );
}

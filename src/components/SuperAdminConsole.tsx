import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeftRight,
  Building2,
  Check,
  Copy,
  CreditCard,
  Headphones,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BURKINA_CITIES,
  Plan,
  ROLE_LABELS,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  SupportTicket,
  Tenant,
  TenantAccessCode,
  TenantMember,
  TenantRole,
  formatXof,
  sanitizeId,
  sanitizeSlug,
} from '../types/digisolia';
import {
  createTenantAccessCode,
  createTenantWorkspace,
  recordSubscriptionPayment,
  revokeTenantAccessCode,
  savePlan,
  updateSupportTicketByAdmin,
  updateTenantStatusAndSubscription,
} from '../services/digisoliaService';
import { signOutUser } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

interface SuperAdminConsoleProps {
  user: User;
  tenants: Tenant[];
  accessCodes: TenantAccessCode[];
  plans: Plan[];
  payments: SubscriptionPayment[];
  tickets: SupportTicket[];
  memberships: TenantMember[];
  onSwitchToLauncher: () => void;
  onOpenTenant: (tenantId: string, slug?: string) => void;
}

type AdminTab = 'overview' | 'tenants' | 'plans' | 'payments' | 'support';

export const SuperAdminConsole: React.FC<SuperAdminConsoleProps> = ({
  user,
  tenants,
  accessCodes,
  plans,
  payments,
  tickets,
  memberships,
  onSwitchToLauncher,
  onOpenTenant,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'trial'>('all');

  // Modals
  const [showCreateTenant, setShowCreateTenant] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newCity, setNewCity] = useState('Ouagadougou');
  const [newPhone, setNewPhone] = useState('+226 70 00 00 00');
  const [newAddress, setNewAddress] = useState('');
  const [newPlanId, setNewPlanId] = useState(plans[0]?.planId || 'plan_starter');
  const [inviteEmail, setInviteEmail] = useState('');
  const [seedDemo, setSeedDemo] = useState(true);
  const [busy, setBusy] = useState(false);

  // Renew modal
  const [renewTarget, setRenewTarget] = useState<Tenant | null>(null);
  const [renewPlanId, setRenewPlanId] = useState('');
  const [renewMethod, setRenewMethod] = useState<SubscriptionPaymentMethod>('orange_money');
  const [renewRef, setRenewRef] = useState('');

  // Plan modal
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planForm, setPlanForm] = useState({
    planId: '',
    name: '',
    targetAudience: '',
    priceXof: 25000,
    billingCycle: 'monthly' as 'monthly' | 'annual',
    maxRegisters: 3,
    maxUsers: 10,
    maxProducts: 2000,
    featuresText: 'Gestion multi-caisses\nMode hors-ligne IndexedDB\nSupport prioritaire',
    active: true,
    isEdit: false,
  });

  // Ticket edit state
  const [editingTicket, setEditingTicket] = useState<SupportTicket | null>(null);
  const [ticketStatus, setTicketStatus] = useState<'open' | 'in_progress' | 'resolved'>('in_progress');
  const [ticketNote, setTicketNote] = useState('');

  // Commerce Access Codes modal
  const [codeTargetTenant, setCodeTargetTenant] = useState<Tenant | null>(null);
  const [freshCodeBanner, setFreshCodeBanner] = useState<string | null>(null);
  const [newCodeRole, setNewCodeRole] = useState<TenantRole>('admin');
  const [newCodeLabel, setNewCodeLabel] = useState('Code Principal Commerce');
  const [newCodeMaxUses, setNewCodeMaxUses] = useState(5);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const activeCount = tenants.filter((t) => t.status === 'active').length;
    const suspendedCount = tenants.filter((t) => t.status === 'suspended').length;
    const openTickets = tickets.filter((t) => t.status !== 'resolved').length;
    const totalRevenue = payments
      .filter((p) => p.status === 'paid')
      .reduce((acc, p) => acc + (p.amountXof || 0), 0);
    return { activeCount, suspendedCount, openTickets, totalRevenue };
  }, [tenants, tickets, payments]);

  const cityBreakdown = useMemo(() => {
    const map = new Map<string, { city: string; total: number; active: number }>();
    for (const t of tenants) {
      const key = t.city || 'Non précisée';
      const entry = map.get(key) || { city: key, total: 0, active: 0 };
      entry.total += 1;
      if (t.status === 'active') entry.active += 1;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [tenants]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q) ||
        t.ownerEmail.toLowerCase().includes(q)
      );
    });
  }, [tenants, searchQuery, statusFilter]);

  const memberTenantIds = useMemo(
    () => new Set(memberships.map((m) => m.tenantId)),
    [memberships]
  );

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      const created = await createTenantWorkspace(user, {
        name: newName,
        slug: sanitizeSlug(newSlug || newName),
        city: newCity,
        phone: newPhone,
        address: newAddress,
        planId: newPlanId || plans[0]?.planId || 'plan_starter',
        seedStarterCatalog: seedDemo,
        inviteAdminEmail: inviteEmail,
        generateInitialCode: true,
        accessCodeMaxUses: 5,
      });
      setShowCreateTenant(false);
      setNewName('');
      setNewSlug('');
      setNewAddress('');
      setInviteEmail('');
      setCodeTargetTenant(created);
      setFreshCodeBanner(created.initialAccessCode || null);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = async (text: string, marker: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(marker);
      setTimeout(() => setCopiedCode((prev) => (prev === marker ? null : prev)), 2200);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleGenerateCodeForTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeTargetTenant) return;
    setBusy(true);
    try {
      const created = await createTenantAccessCode(codeTargetTenant, user, {
        role: newCodeRole,
        label: newCodeLabel,
        maxUses: newCodeMaxUses,
      });
      setFreshCodeBanner(created.code);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSuspend = async (tenant: Tenant) => {
    const nextStatus = tenant.status === 'suspended' ? 'active' : 'suspended';
    await updateTenantStatusAndSubscription(tenant.tenantId, {
      status: nextStatus,
      subscriptionStatus: nextStatus === 'suspended' ? 'suspended' : 'active',
    });
  };

  const handleConfirmRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;
    setBusy(true);
    try {
      const selectedPlan = plans.find((p) => p.planId === renewPlanId) || plans[0];
      const days = selectedPlan?.billingCycle === 'annual' ? 365 : 30;
      const newEndAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      await recordSubscriptionPayment(
        user,
        renewTarget,
        selectedPlan?.planId || renewPlanId,
        selectedPlan?.priceXof || 15000,
        renewMethod,
        renewRef,
        newEndAt
      );
      setRenewTarget(null);
      setRenewRef('');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const features = planForm.featuresText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      const id = planForm.isEdit ? planForm.planId : sanitizeId('plan', planForm.name);
      await savePlan(
        {
          planId: id,
          name: planForm.name.trim(),
          targetAudience: planForm.targetAudience.trim() || 'Commerces Burkina Faso',
          priceXof: Number(planForm.priceXof) || 0,
          billingCycle: planForm.billingCycle,
          maxRegisters: Number(planForm.maxRegisters) || 1,
          maxUsers: Number(planForm.maxUsers) || 5,
          maxProducts: Number(planForm.maxProducts) || 500,
          features: features.length > 0 ? features : ['Accès standard DIGISOLIA'],
          active: planForm.active,
        },
        planForm.isEdit
      );
      setShowPlanModal(false);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTicket) return;
    setBusy(true);
    try {
      await updateSupportTicketByAdmin(editingTicket.ticketId, ticketStatus, ticketNote);
      setEditingTicket(null);
    } finally {
      setBusy(false);
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Vue réseau', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'tenants', label: 'Commerces', icon: <Building2 className="w-4 h-4" /> },
    { id: 'plans', label: 'Formules & Tarifs', icon: <Layers className="w-4 h-4" /> },
    { id: 'payments', label: 'Paiements', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'support', label: 'Assistance', icon: <Headphones className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Sidebar 256px */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-slate-950 text-slate-200 flex-col border-r border-slate-800">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-800">
          <span className="w-7 h-7 rounded-md bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Layers className="w-3.5 h-3.5" />
          </span>
          <span className="font-display font-bold text-base tracking-tight text-white">
            DIGISOLIA ADMIN
          </span>
        </div>

        <div className="px-4 py-3 border-b border-slate-800/80 text-xs text-slate-400">
          <div className="font-mono text-teal-400 truncate">admin.digisolia.com</div>
          <div className="mt-0.5 truncate">{user.email}</div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-1.5">
          <button
            type="button"
            onClick={onSwitchToLauncher}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
            Changer d’espace
          </button>
          <button
            type="button"
            onClick={() => signOutUser()}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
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
              className="fixed inset-0 bg-slate-950/60"
            />
            <motion.aside
              initial={{ x: -264 }}
              animate={{ x: 0 }}
              exit={{ x: -264 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-64 max-w-[82vw] bg-slate-950 text-slate-200 flex flex-col h-full border-r border-slate-800"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-md bg-teal-700 text-white flex items-center justify-center shrink-0">
                    <Layers className="w-3.5 h-3.5" />
                  </span>
                  <span className="font-display font-bold text-sm tracking-tight text-white">
                    DIGISOLIA ADMIN
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Fermer la navigation"
                  className="p-2 text-slate-400 hover:text-white rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-3 border-b border-slate-800/80 text-xs text-slate-400">
                <div className="font-mono text-teal-400 truncate">admin.digisolia.com</div>
                <div className="mt-0.5 truncate">{user.email}</div>
              </div>

              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      tab === item.id
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </nav>

              <div className="p-3 border-t border-slate-800 space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onSwitchToLauncher();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  Changer d’espace
                </button>
                <button
                  type="button"
                  onClick={() => signOutUser()}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Déconnexion
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 lg:h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 text-sm min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Ouvrir le menu d’administration"
              className="lg:hidden p-2 -ml-1 text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="font-semibold text-slate-900 whitespace-nowrap truncate">
              DIGISOLIA CLOUD
            </span>
            <span className="text-slate-300 hidden sm:inline">/</span>
            <span className="text-slate-600 font-mono text-xs hidden sm:inline truncate">
              admin.digisolia.com
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>
            <button
              type="button"
              onClick={() => setShowCreateTenant(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nouveau commerce</span>
              <span className="sm:hidden">Nouveau</span>
            </button>
          </div>
        </header>

        {/* Mobile navigation strip */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => (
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

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6 lg:space-y-8">
          {tab === 'overview' && (
            <>
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-900">
                  Supervision globale du réseau
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Pilotage centralisé des commerces, licences actives et assistance technique.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">Commerces actifs</span>
                    <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                      <Building2 className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {metrics.activeCount}
                  </div>
                  <div className="mt-1 text-xs text-emerald-700 tabular-nums">
                    {tenants.length} enregistré(s) au total
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">Commerces suspendus</span>
                    <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
                      <PauseCircle className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {metrics.suspendedCount}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Accès POS verrouillé</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      Revenus abonnements
                    </span>
                    <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                      <CreditCard className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {formatXof(metrics.totalRevenue)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    {payments.length} transaction(s) encaissée(s)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">Tickets assistance</span>
                    <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                      <Headphones className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">
                    {metrics.openTickets}
                  </div>
                  <div className="mt-1 text-xs text-amber-700">En attente de traitement</div>
                </div>
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between gap-4 mb-4">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-teal-700" />
                      <h2 className="text-sm font-semibold text-slate-900">
                        Répartition géographique du réseau
                      </h2>
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {cityBreakdown.length} ville(s) couverte(s)
                    </span>
                  </div>

                  {cityBreakdown.length > 0 ? (
                    <div className="space-y-3">
                      {cityBreakdown.slice(0, 6).map((item) => {
                        const pct =
                          tenants.length > 0
                            ? Math.round((item.total / tenants.length) * 100)
                            : 0;
                        return (
                          <div key={item.city} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-800">{item.city}</span>
                              <span className="font-mono text-slate-600 tabular-nums">
                                {item.active}/{item.total} actifs · {pct}%
                              </span>
                            </div>
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-teal-700 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-8 text-center text-sm text-slate-500">
                      Provisionnez un premier commerce pour visualiser la couverture par ville.
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                      <ShieldAlert className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Clause de confidentialité multi-tenant
                      </h2>
                      <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                        Conformément au cahier des charges DIGISOLIA, la console Super Admin pilote
                        les sous-domaines, licences et abonnements sans exposition libre des ventes
                        ou fichiers clients des commerces. L’ouverture d’un espace n’est possible
                        que sur rôle membre actif ou assistance auditée.
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 tabular-nums">
                    <span>Capacité cible réseau</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {tenants.length} / 500 commerces
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    Derniers commerces provisionnés
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('tenants')}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                  >
                    Voir tout le réseau
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">Commerce</th>
                        <th className="py-3 px-4 font-medium">Sous-domaine</th>
                        <th className="py-3 px-4 font-medium">Ville</th>
                        <th className="py-3 px-4 font-medium">Statut</th>
                        <th className="py-3 px-4 font-medium text-right">Échéance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {tenants.slice(0, 6).map((t) => (
                        <tr key={t.tenantId} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-medium text-slate-900">{t.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">
                            {t.slug}.digisolia.com
                          </td>
                          <td className="py-3 px-4 text-slate-600">{t.city}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`text-xs font-medium ${
                                t.status === 'active' ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {t.status === 'active' ? 'Actif' : 'Suspendu'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                            {t.subscriptionEndAt}
                          </td>
                        </tr>
                      ))}
                      {tenants.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                            Aucun commerce enregistré pour le moment.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {tab === 'tenants' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">
                    Répertoire des commerces
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Gestion des sous-domaines, licences et suspensions réseau.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full sm:w-auto">
                  <div className="relative flex-1 sm:flex-initial">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Rechercher nom, slug, ville..."
                      className="pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
                    {(['all', 'active', 'suspended'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap flex-1 sm:flex-initial ${
                          statusFilter === st
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st === 'all' ? 'Tous' : st === 'active' ? 'Actifs' : 'Suspendus'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mobile Tenant Cards */}
              <div className="md:hidden space-y-3">
                {filteredTenants.map((t) => {
                  const planName = plans.find((p) => p.planId === t.planId)?.name || t.planId;
                  const canOpen = memberTenantIds.has(t.tenantId);
                  return (
                    <div
                      key={t.tenantId}
                      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {t.name}
                          </div>
                          <div className="font-mono text-xs text-teal-700 truncate">
                            {t.slug}.digisolia.com
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            t.status === 'active' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {t.status === 'active' ? 'Actif' : 'Suspendu'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                        <span>{t.city}</span>
                        <span aria-hidden="true">·</span>
                        <span>{planName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">Éch. {t.subscriptionEndAt}</span>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFreshCodeBanner(null);
                            setNewCodeRole('admin');
                            setNewCodeLabel('Code Principal Commerce');
                            setNewCodeMaxUses(5);
                            setCodeTargetTenant(t);
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Codes d’accès (
                          {
                            accessCodes.filter(
                              (c) => c.tenantId === t.tenantId && c.status === 'active'
                            ).length
                          }
                          )
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenewTarget(t);
                            setRenewPlanId(t.planId || plans[0]?.planId || 'plan_starter');
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Renouveler
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleSuspend(t)}
                          className={`flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium border rounded-lg cursor-pointer ${
                            t.status === 'suspended'
                              ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                              : 'border-rose-300 text-rose-700 hover:bg-rose-50'
                          }`}
                        >
                          {t.status === 'suspended' ? 'Réactiver' : 'Suspendre'}
                        </button>
                        {canOpen && (
                          <button
                            type="button"
                            onClick={() => onOpenTenant(t.tenantId, t.slug)}
                            className="w-full inline-flex items-center justify-center px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                          >
                            Ouvrir l’espace
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {filteredTenants.length === 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                    Aucun commerce ne correspond à votre filtre.
                  </div>
                )}
              </div>

              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">Commerce</th>
                        <th className="py-3 px-4 font-medium">Sous-domaine</th>
                        <th className="py-3 px-4 font-medium">Formule</th>
                        <th className="py-3 px-4 font-medium">Échéance</th>
                        <th className="py-3 px-4 font-medium">Statut</th>
                        <th className="py-3 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredTenants.map((t) => {
                        const planName =
                          plans.find((p) => p.planId === t.planId)?.name || t.planId;
                        const canOpen = memberTenantIds.has(t.tenantId);
                        return (
                          <tr key={t.tenantId} className="hover:bg-slate-50">
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-900">{t.name}</div>
                              <div className="text-xs text-slate-500">
                                {t.city} · {t.ownerEmail}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-xs text-slate-700">
                              {t.slug}.digisolia.com
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-700">{planName}</td>
                            <td className="py-3.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                              {t.subscriptionEndAt}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`text-xs font-medium ${
                                  t.status === 'active' ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {t.status === 'active' ? 'Actif' : 'Suspendu'}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setFreshCodeBanner(null);
                                  setNewCodeRole('admin');
                                  setNewCodeLabel('Code Principal Commerce');
                                  setNewCodeMaxUses(5);
                                  setCodeTargetTenant(t);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer"
                              >
                                <KeyRound className="w-3 h-3" />
                                Code
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenewTarget(t);
                                  setRenewPlanId(t.planId || plans[0]?.planId || 'plan_starter');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Renouveler
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleSuspend(t)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border rounded-md cursor-pointer ${
                                  t.status === 'suspended'
                                    ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                                    : 'border-rose-300 text-rose-700 hover:bg-rose-50'
                                }`}
                              >
                                {t.status === 'suspended' ? (
                                  <>
                                    <PlayCircle className="w-3 h-3" /> Réactiver
                                  </>
                                ) : (
                                  <>
                                    <PauseCircle className="w-3 h-3" /> Suspendre
                                  </>
                                )}
                              </button>
                              {canOpen && (
                                <button
                                  type="button"
                                  onClick={() => onOpenTenant(t.tenantId, t.slug)}
                                  className="inline-flex items-center px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
                                >
                                  Ouvrir
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredTenants.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                            Aucun commerce ne correspond à votre filtre.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'plans' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-display font-bold text-slate-900">
                    Formules et tarifs SaaS
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Définissez les limites de caisses, utilisateurs et produits en FCFA.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPlanForm({
                      planId: '',
                      name: '',
                      targetAudience: '',
                      priceXof: 25000,
                      billingCycle: 'monthly',
                      maxRegisters: 3,
                      maxUsers: 10,
                      maxProducts: 2000,
                      featuresText: 'Gestion multi-caisses\nMode hors-ligne IndexedDB',
                      active: true,
                      isEdit: false,
                    });
                    setShowPlanModal(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Nouvelle formule
                </button>
              </div>

              <div className="grid md:grid-cols-3 gap-6">
                {plans.map((p) => (
                  <div
                    key={p.planId}
                    className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
                  >
                    <div>
                      <div className="text-xs font-medium text-slate-500">{p.targetAudience}</div>
                      <h2 className="mt-1 text-lg font-display font-bold text-slate-900">
                        {p.name}
                      </h2>
                      <div className="mt-3 text-2xl font-display font-bold text-teal-700 tabular-nums">
                        {formatXof(p.priceXof)}
                        <span className="text-xs font-normal text-slate-500">
                          {' '}
                          / {p.billingCycle === 'monthly' ? 'mois' : 'an'}
                        </span>
                      </div>

                      <div className="mt-5 pt-4 border-t border-slate-200 space-y-2 text-xs text-slate-700 tabular-nums">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Caisses max :</span>
                          <span className="font-semibold">{p.maxRegisters}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Utilisateurs max :</span>
                          <span className="font-semibold">{p.maxUsers}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Produits max :</span>
                          <span className="font-semibold">{p.maxProducts}</span>
                        </div>
                      </div>

                      <ul className="mt-4 pt-4 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
                        {p.features.map((f, idx) => (
                          <li key={idx}>· {f}</li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPlanForm({
                          planId: p.planId,
                          name: p.name,
                          targetAudience: p.targetAudience,
                          priceXof: p.priceXof,
                          billingCycle: p.billingCycle,
                          maxRegisters: p.maxRegisters,
                          maxUsers: p.maxUsers,
                          maxProducts: p.maxProducts,
                          featuresText: p.features.join('\n'),
                          active: p.active,
                          isEdit: true,
                        });
                        setShowPlanModal(true);
                      }}
                      className="mt-6 w-full py-2 text-xs font-semibold text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Modifier la formule
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'payments' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-900">
                  Historique des paiements abonnements
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Encaissements Mobile Money (Orange Money, Moov Money, Wave) et virements.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">Référence</th>
                        <th className="py-3 px-4 font-medium">Commerce</th>
                        <th className="py-3 px-4 font-medium">Moyen</th>
                        <th className="py-3 px-4 font-medium">Statut</th>
                        <th className="py-3 px-4 font-medium text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {payments.map((p) => (
                        <tr key={p.txId} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-slate-700">
                            {p.reference}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">{p.tenantName}</td>
                          <td className="py-3 px-4 text-xs text-slate-600 uppercase">
                            {p.method.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-emerald-700">
                            {p.status === 'paid' ? 'Payé' : 'En attente'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatXof(p.amountXof)}
                          </td>
                        </tr>
                      ))}
                      {payments.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                            Aucun paiement d’abonnement enregistré pour le moment.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'support' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-display font-bold text-slate-900">
                  Demandes d’assistance réseau
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Suivi des incidents signalés par les commerces et vérification d’accès audité.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
                {tickets.map((tk) => (
                  <div key={tk.ticketId} className="p-5 flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">{tk.tenantName}</span>
                        <span>·</span>
                        <span>{tk.requesterEmail}</span>
                        <span>·</span>
                        <span
                          className={`font-medium ${
                            tk.supportAccessGranted ? 'text-teal-700' : 'text-slate-500'
                          }`}
                        >
                          {tk.supportAccessGranted
                            ? 'Accès diagnostic autorisé par le client'
                            : 'Accès données non autorisé'}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{tk.subject}</h3>
                      <p className="text-sm text-slate-600">{tk.description}</p>
                      {tk.assignedAdminNote && (
                        <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2 mt-2">
                          Note DIGISOLIA : {tk.assignedAdminNote}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <span
                        className={`text-xs font-medium ${
                          tk.status === 'resolved'
                            ? 'text-emerald-700'
                            : tk.status === 'in_progress'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {tk.status === 'resolved'
                          ? 'Résolu'
                          : tk.status === 'in_progress'
                            ? 'En cours'
                            : 'Ouvert'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTicket(tk);
                          setTicketStatus(tk.status);
                          setTicketNote(tk.assignedAdminNote);
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        Traiter
                      </button>
                    </div>
                  </div>
                ))}
                {tickets.length === 0 && (
                  <div className="p-10 text-center text-sm text-slate-500">
                    Aucune demande d’assistance en cours.
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Modal: Nouveau Commerce */}
      {showCreateTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Provisionner un commerce
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateTenant(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTenant} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nom du commerce
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ex: Supermarché Faso Mart"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sous-domaine
                  </label>
                  <input
                    type="text"
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    placeholder={sanitizeSlug(newName) || 'commerce001'}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ville</label>
                  <select
                    value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {BURKINA_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Téléphone
                  </label>
                  <input
                    type="text"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Formule</label>
                  <select
                    value={newPlanId}
                    onChange={(e) => setNewPlanId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {plans.map((p) => (
                      <option key={p.planId} value={p.planId}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Inviter un Administrateur Commerce (e-mail Google optionnel)
                </label>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="directeur@commerce.bf"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seedDemo}
                  onChange={(e) => setSeedDemo(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Initialiser un catalogue produits de démonstration (XOF)</span>
              </label>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateTenant(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Création...' : 'Créer le commerce'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Renouvellement */}
      {renewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900 truncate pr-2">
                Renouveler · {renewTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setRenewTarget(null)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmRenew} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Formule</label>
                <select
                  value={renewPlanId}
                  onChange={(e) => setRenewPlanId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {plans.map((p) => (
                    <option key={p.planId} value={p.planId}>
                      {p.name} — {formatXof(p.priceXof)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mode de règlement
                </label>
                <select
                  value={renewMethod}
                  onChange={(e) => setRenewMethod(e.target.value as SubscriptionPaymentMethod)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="orange_money">Orange Money BF</option>
                  <option value="moov_money">Moov Money BF</option>
                  <option value="wave">Wave</option>
                  <option value="bank_transfer">Virement bancaire</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Référence de transaction
                </label>
                <input
                  type="text"
                  required
                  value={renewRef}
                  onChange={(e) => setRenewRef(e.target.value)}
                  placeholder="Ex: OM-BF-984512"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRenewTarget(null)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Valider le paiement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Plan */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {planForm.isEdit ? 'Modifier la formule' : 'Nouvelle formule SaaS'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPlanModal(false)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePlan} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom</label>
                <input
                  type="text"
                  required
                  value={planForm.name}
                  onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Cible commerciale
                </label>
                <input
                  type="text"
                  required
                  value={planForm.targetAudience}
                  onChange={(e) => setPlanForm({ ...planForm, targetAudience: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prix (FCFA)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={planForm.priceXof}
                    onChange={(e) => setPlanForm({ ...planForm, priceXof: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cycle</label>
                  <select
                    value={planForm.billingCycle}
                    onChange={(e) =>
                      setPlanForm({
                        ...planForm,
                        billingCycle: e.target.value as 'monthly' | 'annual',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="monthly">Mensuel</option>
                    <option value="annual">Annuel</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Caisses</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.maxRegisters}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, maxRegisters: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Comptes</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.maxUsers}
                    onChange={(e) => setPlanForm({ ...planForm, maxUsers: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Produits</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.maxProducts}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, maxProducts: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Inclus (1 ligne par élément)
                </label>
                <textarea
                  rows={3}
                  value={planForm.featuresText}
                  onChange={(e) => setPlanForm({ ...planForm, featuresText: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowPlanModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Ticket Support */}
      {editingTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900 truncate pr-2">
                Ticket · {editingTicket.tenantName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTicket(null)}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateTicket} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                <select
                  value={ticketStatus}
                  onChange={(e) =>
                    setTicketStatus(e.target.value as 'open' | 'in_progress' | 'resolved')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="open">Ouvert</option>
                  <option value="in_progress">En cours</option>
                  <option value="resolved">Résolu</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Note d’intervention DIGISOLIA
                </label>
                <textarea
                  rows={3}
                  value={ticketNote}
                  onChange={(e) => setTicketNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingTicket(null)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Mettre à jour
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal: Codes d'accès commerce */}
      {codeTargetTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="min-w-0 pr-2">
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  Codes d’accès · {codeTargetTenant.name}
                </h3>
                <p className="text-xs font-mono text-teal-700 truncate">
                  {codeTargetTenant.slug}.digisolia.com
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCodeTargetTenant(null);
                  setFreshCodeBanner(null);
                }}
                aria-label="Fermer"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {freshCodeBanner && (
              <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 space-y-2.5">
                <div className="text-xs font-semibold text-teal-900">
                  Code prêt à transmettre au commerçant :
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-teal-200 rounded-lg px-3.5 py-2.5">
                  <span className="font-mono text-base sm:text-lg font-bold tracking-wider text-slate-900 select-all">
                    {freshCodeBanner}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyText(freshCodeBanner, freshCodeBanner)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer"
                    >
                      {copiedCode === freshCodeBanner ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Copié
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copier
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText(
                          `DIGISOLIA CLOUD — Accès à votre commerce "${codeTargetTenant.name}" (${codeTargetTenant.slug}.digisolia.com)\nCode de connexion : ${freshCodeBanner}\nOuvrez DIGISOLIA CLOUD et saisissez ce code pour accéder à votre espace.`,
                          `msg_${freshCodeBanner}`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-900 border border-teal-300 rounded-md hover:bg-teal-100 cursor-pointer"
                    >
                      {copiedCode === `msg_${freshCodeBanner}` ? 'Message copié' : 'Copier message'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Existing codes list */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">
                Codes configurés pour ce commerce
              </div>
              {accessCodes.filter((c) => c.tenantId === codeTargetTenant.tenantId).length > 0 ? (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                  {accessCodes
                    .filter((c) => c.tenantId === codeTargetTenant.tenantId)
                    .map((c) => (
                      <div
                        key={c.code}
                        className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-bold text-slate-900 select-all">
                              {c.code}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                c.status === 'active'
                                  ? 'text-emerald-700'
                                  : c.status === 'used'
                                    ? 'text-slate-500'
                                    : 'text-rose-700'
                              }`}
                            >
                              {c.status === 'active'
                                ? 'Actif'
                                : c.status === 'used'
                                  ? 'Épuisé'
                                  : 'Révoqué'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {c.label} · {ROLE_LABELS[c.role]} · {c.usesCount}/{c.maxUses} util.
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyText(c.code, c.code)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            {copiedCode === c.code ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-700" /> Copié
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Copier
                              </>
                            )}
                          </button>
                          {c.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => revokeTenantAccessCode(c.code)}
                              className="px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                            >
                              Révoquer
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500 border border-slate-200 rounded-xl p-4 text-center">
                  Aucun code généré pour ce commerce pour le moment.
                </div>
              )}
            </div>

            {/* Generate new code form */}
            <form
              onSubmit={handleGenerateCodeForTenant}
              className="pt-4 border-t border-slate-200 space-y-3"
            >
              <div className="text-xs font-semibold text-slate-800">
                Générer un nouveau code d’accès
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Rôle attribué</label>
                  <select
                    value={newCodeRole}
                    onChange={(e) => setNewCodeRole(e.target.value as TenantRole)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(ROLE_LABELS) as TenantRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Utilisations max
                  </label>
                  <select
                    value={newCodeMaxUses}
                    onChange={(e) => setNewCodeMaxUses(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value={1}>1 utilisation (unique)</option>
                    <option value={5}>5 utilisations (multi-appareils)</option>
                    <option value={10}>10 utilisations</option>
                    <option value={25}>25 utilisations</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={newCodeLabel}
                  onChange={(e) => setNewCodeLabel(e.target.value)}
                  placeholder="Libellé (ex: Direction ou Caisse 01)"
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {busy ? 'Génération...' : 'Générer un code'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

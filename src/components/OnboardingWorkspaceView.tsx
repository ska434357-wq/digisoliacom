import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  Building2,
  Check,
  KeyRound,
  Layers,
  LogOut,
  MailCheck,
  Plus,
  Shield,
} from 'lucide-react';
import {
  BURKINA_CITIES,
  Plan,
  ROLE_LABELS,
  TenantInvite,
  TenantMember,
  formatXof,
  normalizeAccessCode,
  sanitizeSlug,
} from '../types/digisolia';
import {
  claimTenantAccessCode,
  claimTenantInvite,
  createTenantWorkspace,
} from '../services/digisoliaService';
import { signOutUser } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

interface OnboardingWorkspaceViewProps {
  user: User;
  isPlatformAdmin: boolean;
  memberships: TenantMember[];
  pendingInvites: TenantInvite[];
  plans: Plan[];
  initialCodeError?: string | null;
  onClearCodeError?: () => void;
  onEnterSuperAdmin: () => void;
  onSelectTenant: (tenantId: string, slug?: string) => void;
}

export const OnboardingWorkspaceView: React.FC<OnboardingWorkspaceViewProps> = ({
  user,
  isPlatformAdmin,
  memberships,
  pendingInvites,
  plans,
  initialCodeError,
  onClearCodeError,
  onEnterSuperAdmin,
  onSelectTenant,
}) => {
  const [showCreateForm, setShowCreateForm] = useState(
    !user.isAnonymous && memberships.length === 0 && pendingInvites.length === 0
  );
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [city, setCity] = useState('Ouagadougou');
  const [phone, setPhone] = useState('+226 70 00 00 00');
  const [address, setAddress] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.planId || 'plan_starter');
  const [seedCatalog, setSeedCatalog] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [accessCodeInput, setAccessCodeInput] = useState('');
  const [claimingCode, setClaimingCode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialCodeError || null);

  const previewSlug = sanitizeSlug(slug || name) || 'mon-commerce';

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const tenant = await createTenantWorkspace(user, {
        name: name.trim(),
        slug: previewSlug,
        city,
        phone,
        address,
        planId: plans.find((p) => p.planId === planId)?.planId || 'plan_starter',
        seedStarterCatalog: seedCatalog,
      });
      onSelectTenant(tenant.tenantId, tenant.slug);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'Erreur lors de la création du commerce.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimInvite = async (invite: TenantInvite) => {
    setClaimingId(invite.inviteId);
    setErrorMsg(null);
    onClearCodeError?.();
    try {
      await claimTenantInvite(user, invite);
      onSelectTenant(invite.tenantId, invite.tenantSlug);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Impossible d'accepter l'invitation."
      );
    } finally {
      setClaimingId(null);
    }
  };

  const handleClaimAccessCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeAccessCode(accessCodeInput);
    if (!clean) return;
    setClaimingCode(true);
    setErrorMsg(null);
    onClearCodeError?.();
    try {
      const result = await claimTenantAccessCode(user, clean);
      setAccessCodeInput('');
      onSelectTenant(result.tenantId, result.tenantSlug);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : "Impossible de valider ce code d'accès."
      );
    } finally {
      setClaimingCode(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-slate-900 text-teal-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </span>
            <span className="font-display font-bold text-sm sm:text-base tracking-tight text-slate-900 whitespace-nowrap truncate">
              DIGISOLIA CLOUD
            </span>
            <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
              /
            </span>
            <span className="text-xs text-slate-500 font-mono hidden sm:inline truncate">
              app.digisolia.com
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>
            <span className="hidden md:inline text-xs text-slate-600 truncate max-w-[200px]">
              {user.isAnonymous ? 'Session par code' : user.email}
            </span>
            <button
              type="button"
              onClick={() => signOutUser()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Déconnexion</span>
              <span className="sm:hidden">Quitter</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900">
              Sélection de l’espace de travail
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Choisissez un sous-domaine commercial autorisé ou initialisez un nouvel espace
              entreprise.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            {isPlatformAdmin && (
              <button
                type="button"
                onClick={onEnterSuperAdmin}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Shield className="w-4 h-4 text-teal-400" />
                Console Super Admin
              </button>
            )}
            {!user.isAnonymous && (
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {showCreateForm ? 'Masquer le formulaire' : 'Nouveau commerce'}
              </button>
            )}
          </div>
        </div>

        {(errorMsg || initialCodeError) && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
            {errorMsg || initialCodeError}
          </div>
        )}

        {/* Connexion par code commerce fourni par l'admin */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <KeyRound className="w-4 h-4 text-teal-700 shrink-0" />
                <span>Se connecter avec un code commerce</span>
              </div>
              <p className="text-xs text-slate-600">
                Saisissez le code fourni par l’administrateur DIGISOLIA ou le gérant après la
                configuration du commerce.
              </p>
            </div>

            <form
              onSubmit={handleClaimAccessCode}
              className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto"
            >
              <input
                type="text"
                value={accessCodeInput}
                onChange={(e) => setAccessCodeInput(e.target.value.toUpperCase())}
                placeholder="Ex: DGS-7K9P-42MX"
                className="px-3.5 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 w-full sm:w-56"
              />
              <button
                type="submit"
                disabled={claimingCode || !accessCodeInput.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {claimingCode ? 'Vérification...' : 'Ouvrir avec ce code'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </section>

        {/* Invitations en attente */}
        {pendingInvites.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-4">
              <MailCheck className="w-4 h-4 text-teal-700" />
              <span>Invitations en attente pour {user.email}</span>
            </div>
            <div className="divide-y divide-slate-200">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.inviteId}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {inv.tenantName}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                      <span className="font-mono">{inv.tenantSlug}.digisolia.com</span>
                      <span aria-hidden="true">·</span>
                      <span>Rôle attribué : {ROLE_LABELS[inv.role]}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleClaimInvite(inv)}
                    disabled={claimingId === inv.inviteId}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {claimingId === inv.inviteId ? 'Activation...' : "Accepter l'accès"}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Espaces commerces existants */}
        {memberships.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                Vos commerces autorisés ({memberships.length})
              </h2>
              <span className="text-xs text-slate-500">
                Accès isolé par rôle RBAC
              </span>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {memberships.map((m) => (
                <div
                  key={m.tenantId}
                  className="border border-slate-200 rounded-xl p-5 flex flex-col justify-between bg-slate-50/50 hover:bg-white hover:border-teal-300 transition-colors"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center">
                        <Building2 className="w-4 h-4" />
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          m.status === 'active' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {m.status === 'active' ? 'Accès actif' : 'Suspendu'}
                      </span>
                    </div>
                    <div className="mt-3.5 text-sm font-semibold text-slate-900 font-mono truncate">
                      {m.tenantId}
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Rôle : {ROLE_LABELS[m.role]}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={m.status !== 'active'}
                    onClick={() => onSelectTenant(m.tenantId)}
                    className="mt-5 w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    Ouvrir l’espace
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Formulaire création commerce */}
        {!user.isAnonymous && showCreateForm && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8">
            <h2 className="text-lg font-display font-semibold text-slate-900">
              Créer un nouvel espace commerce
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Provisionne instantanément le tenant isolé, votre accès Administrateur Commerce et la
              caisse principale.
            </p>

            <form onSubmit={handleCreateTenant} className="mt-6 space-y-6">
              <div className="grid md:grid-cols-2 gap-5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nom du commerce
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Alimentation Wend-Panga"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Sous-domaine attribué
                  </label>
                  <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white focus-within:ring-2 focus-within:ring-teal-600">
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder={previewSlug}
                      className="flex-1 px-3.5 py-2.5 text-sm font-mono focus:outline-none"
                    />
                    <span className="px-3 py-2.5 text-xs font-mono bg-slate-100 text-slate-600 border-l border-slate-200">
                      .digisolia.com
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Ville (Burkina Faso)
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {BURKINA_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Téléphone
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+226 70 00 00 00"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Adresse / Quartier
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Avenue Kwamé N’Krumah, Secteur 4"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {/* Plan selection cards */}
              <div>
                <div className="text-xs font-medium text-slate-700 mb-2">
                  Formule d’abonnement
                </div>
                {plans.length > 0 ? (
                  <div className="grid sm:grid-cols-3 gap-3">
                    {plans.map((p) => {
                      const selected = planId === p.planId;
                      return (
                        <button
                          key={p.planId}
                          type="button"
                          onClick={() => setPlanId(p.planId)}
                          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                            selected
                              ? 'border-teal-700 bg-teal-50/40'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {p.name}
                            </span>
                            {selected && <Check className="w-4 h-4 text-teal-700 shrink-0" />}
                          </div>
                          <div className="mt-1 text-sm font-mono font-bold text-teal-700 tabular-nums">
                            {formatXof(p.priceXof)}
                            <span className="text-xs font-normal text-slate-500">
                              {' '}
                              / {p.billingCycle === 'monthly' ? 'mois' : 'an'}
                            </span>
                          </div>
                          <div className="mt-2 text-[11px] text-slate-500 tabular-nums">
                            {p.maxRegisters} caisse(s) · {p.maxUsers} utilisateurs · {p.maxProducts} réf.
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 border border-slate-200 rounded-lg p-3">
                    Starter Boutique — 15 000 FCFA / mois
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between flex-wrap gap-4 pt-4 border-t border-slate-200">
                <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seedCatalog}
                    onChange={(e) => setSeedCatalog(e.target.checked)}
                    className="w-4 h-4 accent-teal-700 rounded"
                  />
                  <span>
                    Pré-remplir avec un catalogue type Burkina Faso (6 produits de démonstration)
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting || !name.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Provisionnement...' : 'Créer le commerce'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
};


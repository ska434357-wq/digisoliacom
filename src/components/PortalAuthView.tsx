import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Menu,
  ShieldCheck,
  Store,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { signInWithAccessCodeSession, signInWithGoogle } from '../lib/firebase';
import { normalizeAccessCode } from '../types/digisolia';
import { PWAInstallButton } from './PWAInstallButton';

interface PortalAuthViewProps {
  requestedHost: string;
  initialError?: string | null;
  onClearInitialError?: () => void;
}

type SubdomainKey = 'admin' | 'commerce' | 'portal';

const SUBDOMAIN_PROFILES: Record<
  SubdomainKey,
  {
    host: string;
    title: string;
    subtitle: string;
    isolation: string;
    roles: string[];
    capabilities: string[];
  }
> = {
  commerce: {
    host: 'commerce001.digisolia.com',
    title: 'Espace Commerce & Caisse POS',
    subtitle:
      'Environnement de vente isolé par tenantId pour les supermarchés, pharmacies, quincailleries et dépôts.',
    isolation: 'Cloisonnement strict par tenantId · File locale IndexedDB active',
    roles: ['Admin Commerce', 'Responsable', 'Caissier', 'Magasinier', 'Comptable'],
    capabilities: [
      'Caisse tactile rapide FCFA & scan SKU',
      'Encaissement Cash, Orange Money, Moov Money, Wave',
      'Tickets thermiques 80mm & suivi des stocks temps réel',
    ],
  },
  admin: {
    host: 'admin.digisolia.com',
    title: 'Console Super Administrateur DIGISOLIA',
    subtitle:
      'Pilotage centralisé du réseau de 500+ commerces au Burkina Faso sans accès libre aux données privées des marchands.',
    isolation: 'Accès plateforme global · Support client audité sur consentement',
    roles: ['Super Admin DIGISOLIA'],
    capabilities: [
      'Création, suspension et réactivation des sous-domaines',
      'Gestion des formules d’abonnement & encaissements FCFA',
      'Supervision des tickets d’assistance et santé réseau',
    ],
  },
  portal: {
    host: 'app.digisolia.com',
    title: 'Portail de connexion & lancement multi-espaces',
    subtitle:
      'Point d’entrée unifié pour rejoindre vos commerces autorisés, accepter des invitations ou ouvrir un nouvel espace.',
    isolation: 'Vérification d’identité Firebase & routage dynamique',
    roles: ['Tous utilisateurs vérifiés'],
    capabilities: [
      'Sélecteur automatique des commerces rattachés au compte',
      'Acceptation sécurisée des invitations collaborateurs RBAC',
      'Provisionnement complet d’un nouveau commerce en 30 secondes',
    ],
  },
};

export const PortalAuthView: React.FC<PortalAuthViewProps> = ({
  requestedHost,
  initialError,
  onClearInitialError,
}) => {
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingCode, setLoadingCode] = useState(false);
  const [authError, setAuthError] = useState<string | null>(initialError || null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [anonymousAuthNeeded, setAnonymousAuthNeeded] = useState(false);
  const [copiedHost, setCopiedHost] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [activeSubdomain, setActiveSubdomain] = useState<SubdomainKey>('commerce');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accessCode, setAccessCode] = useState('');

  const selectedProfile = SUBDOMAIN_PROFILES[activeSubdomain];
  const anyLoading = loadingGoogle || loadingCode;

  const handleSignIn = async (clearPendingCode = true) => {
    if (clearPendingCode) {
      try {
        sessionStorage.removeItem('digisolia_pending_access_code');
      } catch {
        // ignore storage errors
      }
    }
    setLoadingGoogle(true);
    setAuthError(null);
    setUnauthorizedHost(null);
    setAnonymousAuthNeeded(false);
    onClearInitialError?.();
    try {
      await signInWithGoogle();
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      const rawMessage = error instanceof Error ? error.message : String(error ?? '');

      if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
        const currentHost =
          typeof window !== 'undefined' ? window.location.hostname : 'ce domaine';
        setUnauthorizedHost(currentHost);
        setAuthError(
          `Domaine non autorisé (${currentHost}). Ajoutez « ${currentHost} » dans Firebase Console → Authentication → Settings → Authorized domains (projet profound-contact-pgt36).`
        );
      } else if (code === 'auth/popup-blocked' || rawMessage.includes('auth/popup-blocked')) {
        setAuthError(
          'La fenêtre de connexion Google a été bloquée par votre navigateur mobile. Autorisez les fenêtres pop-up pour ce site puis réessayez.'
        );
      } else if (
        code === 'auth/popup-closed-by-user' ||
        rawMessage.includes('auth/popup-closed-by-user')
      ) {
        setAuthError('Connexion annulée avant la fin de la validation Google.');
      } else {
        setAuthError(
          error instanceof Error
            ? error.message
            : 'Impossible de finaliser la connexion Google.'
        );
      }
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleCodeSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeAccessCode(accessCode);
    if (clean.length < 6) {
      setAuthError(
        'Saisissez le code commerce complet fourni par votre administrateur (ex: DGS-7K9P-42MX).'
      );
      return;
    }
    setLoadingCode(true);
    setAuthError(null);
    setUnauthorizedHost(null);
    setAnonymousAuthNeeded(false);
    onClearInitialError?.();
    try {
      try {
        sessionStorage.setItem('digisolia_pending_access_code', clean);
      } catch {
        // ignore storage errors
      }
      await signInWithAccessCodeSession();
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      const rawMessage = error instanceof Error ? error.message : String(error ?? '');
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/admin-restricted-operation' ||
        rawMessage.includes('operation-not-allowed') ||
        rawMessage.includes('admin-restricted-operation')
      ) {
        setAnonymousAuthNeeded(true);
        setAuthError(
          'Pour accéder directement par code sans compte Google, activez le fournisseur « Anonyme » dans Firebase Console → Authentication → Sign-in method (projet profound-contact-pgt36).'
        );
      } else {
        setAuthError(
          error instanceof Error
            ? error.message
            : "Impossible d'ouvrir la session avec ce code d'accès."
        );
      }
    } finally {
      setLoadingCode(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="border-b border-slate-200 bg-white sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 md:gap-8">
          <a
            href="#top"
            className="text-base sm:text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            DIGISOLIA CLOUD
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#architecture"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#sous-domaines"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Sous-domaines
            </a>
            <a
              href="#caisse"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Caisse hors-ligne
            </a>
            <a
              href="#securite"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Sécurité
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleSignIn(true)}
              disabled={anyLoading}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {loadingGoogle ? 'Connexion...' : 'Connexion Espace'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
              className="md:hidden p-2 text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.nav
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="md:hidden border-t border-slate-200 bg-white px-4 py-3 flex flex-col gap-1 text-sm font-medium text-slate-700"
            >
              <a
                href="#architecture"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 px-2 rounded-lg hover:bg-slate-50"
              >
                Architecture
              </a>
              <a
                href="#sous-domaines"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 px-2 rounded-lg hover:bg-slate-50"
              >
                Sous-domaines
              </a>
              <a
                href="#caisse"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 px-2 rounded-lg hover:bg-slate-50"
              >
                Caisse hors-ligne
              </a>
              <a
                href="#securite"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 px-2 rounded-lg hover:bg-slate-50"
              >
                Sécurité
              </a>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      {/* Main Split Hero */}
      <main id="top" className="flex-1">
        <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8 lg:py-14 space-y-8 lg:space-y-10">
          <div className="grid lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-6 sm:p-8 lg:p-10">
              <div>
                <div className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-2">
                  <span className="text-teal-700 font-semibold">Burkina Faso</span>
                  <span aria-hidden="true">·</span>
                  <span>SaaS Multi-Commerces</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-700">{requestedHost}</span>
                </div>

                <h1 className="mt-4 text-3xl lg:text-4xl font-display font-bold tracking-tight text-slate-900 leading-[1.14] text-balance">
                  La plateforme centrale de gestion commerciale et caisse hors-ligne.
                </h1>

                <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
                  Un seul moteur cloud isolé par identifiant de commerce, conçu pour opérer 500+
                  entreprises et 25 000 comptes utilisateurs avec file IndexedDB et encaissements
                  Mobile Money en FCFA.
                </p>

                <div className="mt-7 space-y-3 text-sm text-slate-700">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                    <span>
                      <strong>Espaces séparés par sous-domaine</strong> :{' '}
                      <span className="font-mono text-xs text-slate-600">
                        admin.digisolia.com
                      </span>{' '}
                      et{' '}
                      <span className="font-mono text-xs text-slate-600">
                        commerce001.digisolia.com
                      </span>
                    </span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                    <span>
                      <strong>Continuité sans Internet</strong> : file de ventes locale IndexedDB
                      avec synchronisation anti-doublon dès le retour du réseau.
                    </span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                    <span>
                      <strong>Contrôle d’accès RBAC strict</strong> : Super Admin, Admin Commerce,
                      Responsable, Caissier, Magasinier et Comptable.
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-8 pt-6 border-t border-slate-200">
                {(authError || initialError) && (
                  <div className="mb-4 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-2.5">
                    <p>{authError || initialError}</p>
                    {anonymousAuthNeeded && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                          href="https://console.firebase.google.com/project/profound-contact-pgt36/authentication/providers"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Activer « Anonyme » dans Firebase
                        </a>
                        <button
                          type="button"
                          onClick={() => handleSignIn(false)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-rose-900 bg-white border border-rose-300 rounded-md hover:bg-rose-100 cursor-pointer"
                        >
                          Valider ce code avec Google
                        </button>
                      </div>
                    )}
                    {unauthorizedHost && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(unauthorizedHost);
                            setCopiedHost(true);
                            setTimeout(() => setCopiedHost(false), 2000);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-semibold text-rose-900 bg-white border border-rose-300 rounded-md hover:bg-rose-100 cursor-pointer"
                        >
                          {copiedHost ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                              Copié : {unauthorizedHost}
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copier {unauthorizedHost}
                            </>
                          )}
                        </button>
                        <a
                          href="https://console.firebase.google.com/project/profound-contact-pgt36/authentication/settings"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Ouvrir Firebase Console
                        </a>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleSignIn(true)}
                    disabled={anyLoading}
                    className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>
                      {loadingGoogle ? 'Ouverture de session...' : 'Se connecter avec Google'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <PWAInstallButton variant="full" />
                </div>

                <form
                  onSubmit={handleCodeSignIn}
                  className="mt-5 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <KeyRound className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>Vous avez reçu un code d’accès commerce ?</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                      placeholder="Ex: DGS-7K9P-42MX"
                      className="flex-1 px-3 py-2 text-xs sm:text-sm font-mono uppercase border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="submit"
                      disabled={anyLoading || !accessCode.trim()}
                      className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {loadingCode ? 'Ouverture du commerce...' : 'Accéder par code'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Accès direct à l’espace du commerce associé à ce code, sans compte Google requis.
                  </p>
                </form>

                <p className="mt-3 text-xs text-slate-500">
                  Authentification sécurisée Firebase · Fuseau Africa/Ouagadougou · Devise XOF
                </p>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-slate-900 overflow-hidden relative min-h-[260px] sm:min-h-[360px]">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/digisolia_retail_pos_1796204324529.jpg"
                  alt="Comptoir de commerce moderne équipé d'une caisse tactile DIGISOLIA CLOUD au Burkina Faso"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-10 text-center bg-slate-900 text-white">
                  <Store className="w-10 h-10 text-teal-400 mb-3" />
                  <p className="font-display font-semibold text-lg">DIGISOLIA CLOUD POS</p>
                  <p className="text-sm text-slate-400 mt-1">
                    Terminal de caisse multi-commerces & gestion des stocks
                  </p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-transparent p-6 text-white">
                <div className="text-xs font-mono text-teal-300">
                  commerce001.digisolia.com · Ouagadougou
                </div>
                <div className="text-base font-display font-semibold mt-1">
                  Encaissement rapide, tickets 80mm et suivi des stocks en temps réel
                </div>
              </div>
            </div>
          </div>

          {/* 4-column architecture strip */}
          <div
            id="architecture"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
          >
            <div className="bg-white border border-slate-200 hover:border-slate-300 transition-colors rounded-xl p-6">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">01. Multi-Tenant</span>
                <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                  <Store className="w-4 h-4" />
                </span>
              </div>
              <h2 className="mt-3 text-base font-semibold text-slate-900">
                Routage par sous-domaine
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Chaque commerce dispose de son adresse dédiée sans dupliquer l’infrastructure
                logicielle.
              </p>
            </div>

            <div
              id="caisse"
              className="bg-white border border-slate-200 hover:border-slate-300 transition-colors rounded-xl p-6"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">02. Résilience</span>
                <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                  <WifiOff className="w-4 h-4" />
                </span>
              </div>
              <h2 className="mt-3 text-base font-semibold text-slate-900">
                File locale IndexedDB
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Les ventes continuent hors connexion avec identifiant unique et synchronisation
                sans doublon.
              </p>
            </div>

            <div className="bg-white border border-slate-200 hover:border-slate-300 transition-colors rounded-xl p-6">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">03. Paiements BF</span>
                <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 font-mono text-xs font-bold flex items-center justify-center">
                  XOF
                </span>
              </div>
              <h2 className="mt-3 text-base font-semibold text-slate-900">
                Mobile Money & Espèces
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Encaissements Orange Money, Moov Money, Wave, carte bancaire et calcul automatique
                de monnaie.
              </p>
            </div>

            <div
              id="securite"
              className="bg-white border border-slate-200 hover:border-slate-300 transition-colors rounded-xl p-6"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">04. Zero-Trust</span>
                <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </span>
              </div>
              <h2 className="mt-3 text-base font-semibold text-slate-900">
                Isolation Firestore & RBAC
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Règles de sécurité par tenantId, journaux d’audit et assistance support
                explicitement autorisée.
              </p>
            </div>
          </div>

          {/* Interactive Subdomain Architecture Explorer */}
          <section
            id="sous-domaines"
            className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200">
              <div>
                <div className="text-xs font-medium text-teal-700 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  <span>Explorateur d’architecture</span>
                </div>
                <h2 className="mt-1 text-xl font-display font-bold text-slate-900">
                  Comment fonctionnent les sous-domaines DIGISOLIA
                </h2>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 overflow-x-auto max-w-full">
                {(
                  [
                    { key: 'commerce', label: 'commerce001.digisolia.com' },
                    { key: 'admin', label: 'admin.digisolia.com' },
                    { key: 'portal', label: 'app.digisolia.com' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveSubdomain(item.key)}
                    className={`px-3 py-2 rounded-md font-mono text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      activeSubdomain === item.key
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-lg bg-slate-900 text-teal-400 flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono text-xs text-teal-700 font-semibold truncate">
                      {selectedProfile.host}
                    </div>
                    <h3 className="text-lg font-display font-bold text-slate-900">
                      {selectedProfile.title}
                    </h3>
                  </div>
                </div>

                <p className="text-sm text-slate-600 leading-relaxed">
                  {selectedProfile.subtitle}
                </p>

                <div className="text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  Périmètre : {selectedProfile.isolation}
                </div>
              </div>

              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                <div>
                  <div className="text-xs font-semibold text-slate-500">
                    Rôles autorisés
                  </div>
                  <div className="mt-1.5 text-sm font-medium text-slate-900">
                    {selectedProfile.roles.join(' · ')}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="text-xs font-semibold text-slate-500">
                    Fonctions clés
                  </div>
                  {selectedProfile.capabilities.map((cap, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 mt-0.5 shrink-0" />
                      <span>{cap}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1440px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>DIGISOLIA CLOUD · Burkina Faso</span>
          <span>Architecture SaaS multi-commerces & PWA hors-ligne</span>
        </div>
      </footer>
    </div>
  );
};


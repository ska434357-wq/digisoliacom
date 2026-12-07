export interface StoreFiscalProfile {
  ifu: string;
  rccm: string;
  regime: string;
  invoiceFooter: string;
}

const DEFAULT_FISCAL_PROFILE: StoreFiscalProfile = {
  ifu: '',
  rccm: '',
  regime: '',
  invoiceFooter:
    'Marchandises livrées et vérifiées. Merci de votre confiance.',
};

function fiscalStorageKey(tenantId: string): string {
  return `digisolia_fiscal_profile_${tenantId}`;
}

export function loadStoreFiscalProfile(tenantId: string): StoreFiscalProfile {
  try {
    const raw = localStorage.getItem(fiscalStorageKey(tenantId));
    if (!raw) return { ...DEFAULT_FISCAL_PROFILE };
    const parsed = JSON.parse(raw) as Partial<StoreFiscalProfile>;
    return {
      ifu: (parsed.ifu || '').trim(),
      rccm: (parsed.rccm || '').trim(),
      regime: (parsed.regime || '').trim(),
      invoiceFooter: (parsed.invoiceFooter || DEFAULT_FISCAL_PROFILE.invoiceFooter).trim(),
    };
  } catch {
    return { ...DEFAULT_FISCAL_PROFILE };
  }
}

export function saveStoreFiscalProfile(
  tenantId: string,
  profile: StoreFiscalProfile
): void {
  try {
    localStorage.setItem(
      fiscalStorageKey(tenantId),
      JSON.stringify({
        ifu: profile.ifu.trim(),
        rccm: profile.rccm.trim(),
        regime: profile.regime.trim(),
        invoiceFooter: profile.invoiceFooter.trim(),
      })
    );
  } catch {
    // ignore storage errors
  }
}

const UNITS = [
  'zéro',
  'un',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
  'onze',
  'douze',
  'treize',
  'quatorze',
  'quinze',
  'seize',
  'dix-sept',
  'dix-huit',
  'dix-neuf',
];

const TENS = [
  '',
  'dix',
  'vingt',
  'trente',
  'quarante',
  'cinquante',
  'soixante',
  'soixante',
  'quatre-vingt',
  'quatre-vingt',
];

function underHundredFr(n: number): string {
  if (n < 20) return UNITS[n];
  const ten = Math.floor(n / 10);
  const unit = n % 10;

  if (ten === 7 || ten === 9) {
    const rem = 10 + unit;
    if (ten === 7 && unit === 1) return 'soixante et onze';
    return `${TENS[ten]}-${UNITS[rem]}`;
  }

  if (ten === 8) {
    if (unit === 0) return 'quatre-vingts';
    return `quatre-vingt-${UNITS[unit]}`;
  }

  if (unit === 0) return TENS[ten];
  if (unit === 1) return `${TENS[ten]} et un`;
  return `${TENS[ten]}-${UNITS[unit]}`;
}

function underThousandFr(n: number): string {
  if (n < 100) return underHundredFr(n);
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const prefix =
    hundreds === 1
      ? 'cent'
      : rem === 0
      ? `${UNITS[hundreds]} cents`
      : `${UNITS[hundreds]} cent`;
  return rem === 0 ? prefix : `${prefix} ${underHundredFr(rem)}`;
}

export function numberToFrenchXofWords(rawAmount: number): string {
  const n = Math.max(0, Math.round(rawAmount));
  if (n === 0) return 'Zéro franc CFA';

  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  if (millions > 0) {
    parts.push(
      millions === 1
        ? 'un million'
        : `${underThousandFr(millions)} millions`
    );
  }
  if (thousands > 0) {
    parts.push(
      thousands === 1 ? 'mille' : `${underThousandFr(thousands)} mille`
    );
  }
  if (rest > 0) {
    parts.push(underThousandFr(rest));
  }

  const joined = parts.join(' ');
  const cap = joined.charAt(0).toUpperCase() + joined.slice(1);
  return `${cap} ${n === 1 ? 'franc' : 'francs'} CFA`;
}

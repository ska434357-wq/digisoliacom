export type ReceiptQrUssdMode = 'transfer' | 'merchant';

export interface StoreFiscalProfile {
  ifu: string;
  rccm: string;
  regime: string;
  invoiceFooter: string;
  receiptHeaderTitle: string;
  receiptHeaderSubtitle: string;
  receiptShowAddress: boolean;
  receiptShowDomain: boolean;
  receiptShowIfuInHeader: boolean;
  receiptFooterLine1: string;
  receiptFooterLine2: string;
  receiptLogoDataUrl: string;
  receiptQrEnabled: boolean;
  receiptQrUssdMode: ReceiptQrUssdMode;
  receiptQrPhoneOrCode: string;
  receiptQrLabel: string;
  receiptQrIncludeAmount: boolean;
  receiptQrUseTelPrefix: boolean;
}

export const DEFAULT_FISCAL_PROFILE: StoreFiscalProfile = {
  ifu: '',
  rccm: '',
  regime: '',
  invoiceFooter:
    'Marchandises livrées et vérifiées. Merci de votre confiance.',
  receiptHeaderTitle: '',
  receiptHeaderSubtitle: '',
  receiptShowAddress: true,
  receiptShowDomain: true,
  receiptShowIfuInHeader: false,
  receiptFooterLine1: 'Merci de votre visite',
  receiptFooterLine2: 'Propulsé par DIGISOLIA CLOUD',
  receiptLogoDataUrl: '',
  receiptQrEnabled: false,
  receiptQrUssdMode: 'transfer',
  receiptQrPhoneOrCode: '',
  receiptQrLabel: 'Scanner pour payer (Orange Money)',
  receiptQrIncludeAmount: false,
  receiptQrUseTelPrefix: true,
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
      invoiceFooter: (parsed.invoiceFooter ?? DEFAULT_FISCAL_PROFILE.invoiceFooter).trim(),
      receiptHeaderTitle: (parsed.receiptHeaderTitle || '').trim(),
      receiptHeaderSubtitle: (parsed.receiptHeaderSubtitle || '').trim(),
      receiptShowAddress:
        typeof parsed.receiptShowAddress === 'boolean'
          ? parsed.receiptShowAddress
          : DEFAULT_FISCAL_PROFILE.receiptShowAddress,
      receiptShowDomain:
        typeof parsed.receiptShowDomain === 'boolean'
          ? parsed.receiptShowDomain
          : DEFAULT_FISCAL_PROFILE.receiptShowDomain,
      receiptShowIfuInHeader:
        typeof parsed.receiptShowIfuInHeader === 'boolean'
          ? parsed.receiptShowIfuInHeader
          : DEFAULT_FISCAL_PROFILE.receiptShowIfuInHeader,
      receiptFooterLine1:
        typeof parsed.receiptFooterLine1 === 'string'
          ? parsed.receiptFooterLine1.trim()
          : DEFAULT_FISCAL_PROFILE.receiptFooterLine1,
      receiptFooterLine2:
        typeof parsed.receiptFooterLine2 === 'string'
          ? parsed.receiptFooterLine2.trim()
          : DEFAULT_FISCAL_PROFILE.receiptFooterLine2,
      receiptLogoDataUrl:
        typeof parsed.receiptLogoDataUrl === 'string' &&
        parsed.receiptLogoDataUrl.startsWith('data:image/')
          ? parsed.receiptLogoDataUrl
          : '',
      receiptQrEnabled:
        typeof parsed.receiptQrEnabled === 'boolean'
          ? parsed.receiptQrEnabled
          : DEFAULT_FISCAL_PROFILE.receiptQrEnabled,
      receiptQrUssdMode:
        parsed.receiptQrUssdMode === 'merchant' ? 'merchant' : 'transfer',
      receiptQrPhoneOrCode: (parsed.receiptQrPhoneOrCode || '').trim(),
      receiptQrLabel:
        typeof parsed.receiptQrLabel === 'string'
          ? parsed.receiptQrLabel.trim()
          : DEFAULT_FISCAL_PROFILE.receiptQrLabel,
      receiptQrIncludeAmount:
        typeof parsed.receiptQrIncludeAmount === 'boolean'
          ? parsed.receiptQrIncludeAmount
          : DEFAULT_FISCAL_PROFILE.receiptQrIncludeAmount,
      receiptQrUseTelPrefix:
        typeof parsed.receiptQrUseTelPrefix === 'boolean'
          ? parsed.receiptQrUseTelPrefix
          : DEFAULT_FISCAL_PROFILE.receiptQrUseTelPrefix,
    };
  } catch {
    return { ...DEFAULT_FISCAL_PROFILE };
  }
}

export function saveStoreFiscalProfile(
  tenantId: string,
  profile: StoreFiscalProfile
): boolean {
  try {
    localStorage.setItem(
      fiscalStorageKey(tenantId),
      JSON.stringify({
        ifu: profile.ifu.trim(),
        rccm: profile.rccm.trim(),
        regime: profile.regime.trim(),
        invoiceFooter: profile.invoiceFooter.trim(),
        receiptHeaderTitle: profile.receiptHeaderTitle.trim(),
        receiptHeaderSubtitle: profile.receiptHeaderSubtitle.trim(),
        receiptShowAddress: Boolean(profile.receiptShowAddress),
        receiptShowDomain: Boolean(profile.receiptShowDomain),
        receiptShowIfuInHeader: Boolean(profile.receiptShowIfuInHeader),
        receiptFooterLine1: profile.receiptFooterLine1.trim(),
        receiptFooterLine2: profile.receiptFooterLine2.trim(),
        receiptLogoDataUrl:
          typeof profile.receiptLogoDataUrl === 'string' &&
          profile.receiptLogoDataUrl.startsWith('data:image/')
            ? profile.receiptLogoDataUrl
            : '',
        receiptQrEnabled: Boolean(profile.receiptQrEnabled),
        receiptQrUssdMode:
          profile.receiptQrUssdMode === 'merchant' ? 'merchant' : 'transfer',
        receiptQrPhoneOrCode: profile.receiptQrPhoneOrCode.trim(),
        receiptQrLabel: profile.receiptQrLabel.trim(),
        receiptQrIncludeAmount: Boolean(profile.receiptQrIncludeAmount),
        receiptQrUseTelPrefix: Boolean(profile.receiptQrUseTelPrefix),
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function buildReceiptUssdCode(
  profile: Pick<
    StoreFiscalProfile,
    | 'receiptQrEnabled'
    | 'receiptQrUssdMode'
    | 'receiptQrPhoneOrCode'
    | 'receiptQrIncludeAmount'
    | 'receiptQrUseTelPrefix'
  >,
  amountXof?: number
): { displayText: string; qrPayload: string } | null {
  if (!profile.receiptQrEnabled) return null;
  const digits = (profile.receiptQrPhoneOrCode || '').replace(/[^\d]/g, '');
  if (digits.length < 3) return null;

  const serviceCode = profile.receiptQrUssdMode === 'merchant' ? '10' : '2*1';
  const roundedAmount =
    typeof amountXof === 'number' && Number.isFinite(amountXof)
      ? Math.round(amountXof)
      : 0;
  const ussd =
    profile.receiptQrIncludeAmount && roundedAmount > 0
      ? `*144*${serviceCode}*${digits}*${roundedAmount}#`
      : `*144*${serviceCode}*${digits}#`;

  const qrPayload = profile.receiptQrUseTelPrefix
    ? `tel:${ussd.replace(/#/g, '%23')}`
    : ussd;

  return { displayText: ussd, qrPayload };
}

export async function optimizeReceiptLogoFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner une image valide (PNG, JPG ou WebP).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image trop volumineuse (maximum 5 Mo).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format d’image non pris en charge.'));
    el.src = rawDataUrl;
  });

  const maxW = 280;
  const maxH = 140;
  const scale = Math.min(1, maxW / (img.width || 1), maxH / (img.height || 1));
  const targetW = Math.max(1, Math.round((img.width || maxW) * scale));
  const targetH = Math.max(1, Math.round((img.height || maxH) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas indisponible pour traiter le logo.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return canvas.toDataURL('image/png');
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

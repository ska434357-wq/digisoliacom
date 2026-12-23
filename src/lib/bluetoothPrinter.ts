import { PAYMENT_METHOD_LABELS, Sale, Tenant } from '../types/digisolia';
import {
  StoreFiscalProfile,
  buildReceiptUssdCode,
  loadStoreFiscalProfile,
} from './fiscalSettings';

export type ThermalPaperWidth = '58mm' | '80mm';

export interface BluetoothPrinterStatus {
  supported: boolean;
  connected: boolean;
  deviceName: string | null;
  paperWidth: ThermalPaperWidth;
  busy: boolean;
  lastError: string | null;
}

interface WebBluetoothCharacteristic {
  properties: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface WebBluetoothService {
  getCharacteristics: () => Promise<WebBluetoothCharacteristic[]>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect: () => Promise<WebBluetoothGattServer>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<WebBluetoothService[]>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothGattServer;
  addEventListener: (
    event: string,
    listener: () => void,
    options?: AddEventListenerOptions
  ) => void;
}

interface WebBluetoothNavigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<WebBluetoothDevice>;
  };
}

const KNOWN_THERMAL_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ff00-0000-1000-8000-00805f9b34fb',
];

const STORAGE_PAPER_KEY = 'digisolia_bt_paper_width';
const STORAGE_DEVICE_NAME_KEY = 'digisolia_bt_last_device';

function loadSavedPaperWidth(): ThermalPaperWidth {
  try {
    const val = localStorage.getItem(STORAGE_PAPER_KEY);
    return val === '58mm' ? '58mm' : '80mm';
  } catch {
    return '80mm';
  }
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as unknown as WebBluetoothNavigator;
  return Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
}

let connectedDevice: WebBluetoothDevice | null = null;
let writableCharacteristic: WebBluetoothCharacteristic | null = null;

let currentStatus: BluetoothPrinterStatus = {
  supported: isWebBluetoothSupported(),
  connected: false,
  deviceName: null,
  paperWidth: loadSavedPaperWidth(),
  busy: false,
  lastError: null,
};

const listeners = new Set<(state: BluetoothPrinterStatus) => void>();

function notifyListeners() {
  const snapshot = { ...currentStatus };
  listeners.forEach((cb) => cb(snapshot));
}

function updateStatus(patch: Partial<BluetoothPrinterStatus>) {
  currentStatus = { ...currentStatus, ...patch };
  notifyListeners();
}

export function getBluetoothPrinterStatus(): BluetoothPrinterStatus {
  return { ...currentStatus };
}

export function subscribeBluetoothPrinter(
  cb: (state: BluetoothPrinterStatus) => void
): () => void {
  listeners.add(cb);
  cb({ ...currentStatus });
  return () => {
    listeners.delete(cb);
  };
}

export function setBluetoothPaperWidth(width: ThermalPaperWidth): void {
  try {
    localStorage.setItem(STORAGE_PAPER_KEY, width);
  } catch {
    // ignore storage errors
  }
  updateStatus({ paperWidth: width });
}

export function getLastPairedPrinterName(): string | null {
  try {
    return localStorage.getItem(STORAGE_DEVICE_NAME_KEY);
  } catch {
    return null;
  }
}

function transliterateForThermalPrinter(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[×]/g, 'x')
    .replace(/[→]/g, '->')
    .replace(/[·•]/g, '-')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function formatXofPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const grouped = Math.abs(safe)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${safe < 0 ? '-' : ''}${grouped} FCFA`;
}

function padPair(left: string, right: string, lineChars: number): string {
  const l = transliterateForThermalPrinter(left).trim();
  const r = transliterateForThermalPrinter(right).trim();
  if (l.length + r.length + 1 <= lineChars) {
    return `${l}${' '.repeat(lineChars - l.length - r.length)}${r}`;
  }
  const availableLeft = lineChars - r.length - 1;
  if (availableLeft >= 4) {
    return `${l.slice(0, availableLeft)} ${r}`;
  }
  // Fallback cleanly onto two lines when the right value is too wide for 58mm
  const rPad = r.length < lineChars ? ' '.repeat(lineChars - r.length) : '';
  return `${l.slice(0, lineChars)}\n${rPad}${r.slice(0, lineChars)}`;
}

function wrapTextLines(text: string, lineChars: number): string[] {
  const clean = transliterateForThermalPrinter(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.slice(0, lineChars);
    } else if (current.length + 1 + word.length <= lineChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, lineChars);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function splitConfiguredLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function buildEscPosQrBytes(
  data: string,
  paperWidth: ThermalPaperWidth
): number[] {
  const clean = data.trim();
  if (!clean) return [];
  const encoded = new TextEncoder().encode(clean);
  if (encoded.length === 0 || encoded.length > 250) return [];

  const moduleSize = paperWidth === '58mm' ? 6 : 7;
  const storeLen = encoded.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  return [
    // Select QR model 2
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    // Set module size
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize,
    // Set error correction level M (49)
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,
    // Store data in symbol storage area
    0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30,
    ...encoded,
    // Print QR symbol
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,
  ];
}

async function imageDataUrlToEscPosRaster(
  dataUrl: string,
  paperWidth: ThermalPaperWidth
): Promise<number[]> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return [];
  if (typeof document === 'undefined' || typeof Image === 'undefined') return [];

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Impossible de décoder le logo.'));
    el.src = dataUrl;
  });

  // Cap logo width so it prints centered & crisp and transfers quickly over BLE
  const maxW = paperWidth === '58mm' ? 224 : 288;
  const maxH = paperWidth === '58mm' ? 96 : 120;
  const scale = Math.min(1, maxW / (img.width || 1), maxH / (img.height || 1));
  const rawW = Math.max(8, Math.round((img.width || maxW) * scale));
  // Align width to multiple of 8 pixels for GS v 0 byte packing
  const widthPx = Math.ceil(rawW / 8) * 8;
  const heightPx = Math.max(8, Math.round((img.height || maxH) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);
  const drawW = Math.max(1, Math.round((img.width || widthPx) * scale));
  const drawX = Math.floor((widthPx - drawW) / 2);
  ctx.drawImage(img, drawX, 0, drawW, heightPx);

  const imgData = ctx.getImageData(0, 0, widthPx, heightPx).data;
  const widthBytes = widthPx / 8;
  const bytes: number[] = [
    // Center align
    0x1b, 0x61, 0x01,
    // GS v 0 m xL xH yL yH (normal raster bit image)
    0x1d, 0x76, 0x30, 0x00,
    widthBytes & 0xff,
    (widthBytes >> 8) & 0xff,
    heightPx & 0xff,
    (heightPx >> 8) & 0xff,
  ];

  for (let y = 0; y < heightPx; y++) {
    for (let xByte = 0; xByte < widthBytes; xByte++) {
      let packed = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = xByte * 8 + bit;
        const idx = (y * widthPx + x) * 4;
        const r = imgData[idx];
        const g = imgData[idx + 1];
        const b = imgData[idx + 2];
        const a = imgData[idx + 3];
        // Blend alpha on white background then threshold for sharp thermal print
        const lum =
          a < 128 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum < 175) {
          packed |= 1 << (7 - bit);
        }
      }
      bytes.push(packed);
    }
  }
  bytes.push(0x0a); // Line feed after logo
  return bytes;
}

export function buildEscPosReceiptPayload(
  sale: Sale,
  tenant: Tenant,
  paperWidth: ThermalPaperWidth = currentStatus.paperWidth,
  profileOverride?: StoreFiscalProfile,
  logoRasterBytes?: number[]
): Uint8Array {
  const profile = profileOverride || loadStoreFiscalProfile(tenant.tenantId);
  const cols = paperWidth === '58mm' ? 32 : 48;
  const sep = '-'.repeat(cols);
  const dblSep = '='.repeat(cols);
  const encoder = new TextEncoder();
  const chunks: number[] = [];

  const pushBytes = (bytes: number[]) => {
    for (const b of bytes) chunks.push(b);
  };
  const pushText = (text: string) => {
    const encoded = encoder.encode(`${transliterateForThermalPrinter(text)}\n`);
    for (const b of encoded) chunks.push(b);
  };
  const pushCenteredWrapped = (raw: string) => {
    for (const paragraph of splitConfiguredLines(raw)) {
      for (const line of wrapTextLines(paragraph, cols)) {
        pushText(line);
      }
    }
  };

  // ESC @ - Initialize printer + slightly taller line spacing for crisp readability
  pushBytes([0x1b, 0x40, 0x1b, 0x33, 0x20]);

  // Optional logo raster at top
  if (logoRasterBytes && logoRasterBytes.length > 0) {
    pushBytes(logoRasterBytes);
  }

  // Align center + Double height/width + Bold for store title
  pushBytes([0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01, 0x1d, 0x21, 0x11]);
  const headerTitle = (profile.receiptHeaderTitle || tenant.name).trim();
  const dblCols = Math.max(12, Math.floor(cols / 2));
  for (const titleLine of wrapTextLines(headerTitle.toUpperCase(), dblCols)) {
    pushText(titleLine);
  }
  // Normal size, keep emphasized bold for crisp thermal contrast on header lines
  pushBytes([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x01]);
  if (profile.receiptHeaderSubtitle) {
    pushCenteredWrapped(profile.receiptHeaderSubtitle);
  }
  pushBytes([0x1b, 0x45, 0x00]);
  if (profile.receiptShowDomain) {
    pushText(`${tenant.slug}.digisolia.com`);
  }
  if (profile.receiptShowAddress && (tenant.address || tenant.city || tenant.phone)) {
    const addrParts = [tenant.address, tenant.city, tenant.phone].filter(Boolean).join(' - ');
    pushCenteredWrapped(addrParts);
  }
  if (profile.receiptShowIfuInHeader && (profile.ifu || profile.rccm)) {
    const fiscalParts = [
      profile.ifu ? `IFU: ${profile.ifu}` : '',
      profile.rccm ? `RCCM: ${profile.rccm}` : '',
    ]
      .filter(Boolean)
      .join(' - ');
    pushCenteredWrapped(fiscalParts);
  }
  pushBytes([0x1b, 0x45, 0x01]);
  pushText(sep);
  pushBytes([0x1b, 0x45, 0x00]);

  // Left align metadata (bold for high visibility)
  pushBytes([0x1b, 0x61, 0x00, 0x1b, 0x45, 0x01]);
  const parsedDate = sale.localCreatedAt ? new Date(sale.localCreatedAt) : null;
  const dateDisplay =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toLocaleString('fr-FR', {
          dateStyle: 'short',
          timeStyle: 'short',
        })
      : 'Date inconnue';
  pushText(padPair('Ticket:', sale.clientTxId.slice(0, 18), cols));
  pushText(padPair('Date:', dateDisplay, cols));
  pushText(padPair('Caissier:', sale.cashierName.slice(0, 20), cols));
  pushText(padPair('Client:', (sale.customerName || 'Client comptoir').slice(0, 20), cols));
  pushText(sep);

  // Line items (bold item names & line totals for readability)
  for (const item of sale.items) {
    pushBytes([0x1b, 0x45, 0x01]);
    for (const nameLine of wrapTextLines(item.name, cols)) {
      pushText(nameLine);
    }
    const unitTag = item.unitName ? ` ${item.unitName}` : '';
    pushText(
      padPair(
        `  ${item.quantity}${unitTag} x ${formatXofPlain(item.unitPriceXof)}`,
        formatXofPlain(item.lineTotalXof),
        cols
      )
    );
    pushBytes([0x1b, 0x45, 0x00]);
    if (item.conversionFactor && item.conversionFactor > 1 && item.baseQuantityDeducted) {
      pushText(`  (= ${item.baseQuantityDeducted} ${item.baseUnitName || 'u.'})`);
    }
  }
  pushBytes([0x1b, 0x45, 0x01]);
  pushText(sep);

  // Totals
  pushText(padPair('Sous-total', formatXofPlain(sale.subtotalXof), cols));
  if (sale.discountXof > 0) {
    pushText(padPair('Remise', `-${formatXofPlain(sale.discountXof)}`, cols));
  }
  pushText(dblSep);
  pushBytes([0x1b, 0x45, 0x01, 0x1d, 0x21, 0x01]);
  pushText(padPair('TOTAL', formatXofPlain(sale.totalXof), cols));
  pushBytes([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x01]);
  pushText(dblSep);

  // Payment breakdown
  pushText(padPair('Mode:', PAYMENT_METHOD_LABELS[sale.paymentMethod], cols));
  if (sale.paymentReference) {
    pushText(padPair('Ref.:', sale.paymentReference, cols));
  }
  pushText(padPair('Recu:', formatXofPlain(sale.amountTenderedXof), cols));
  pushText(padPair('Monnaie:', formatXofPlain(sale.changeXof), cols));
  pushText(sep);

  // Footer
  pushBytes([0x1b, 0x61, 0x01]);
  if (profile.receiptFooterLine1) {
    pushBytes([0x1b, 0x45, 0x01]);
    pushCenteredWrapped(profile.receiptFooterLine1);
  }
  if (profile.receiptFooterLine2) {
    pushBytes([0x1b, 0x45, 0x00]);
    pushCenteredWrapped(profile.receiptFooterLine2);
  }

  // Optional Orange Money USSD QR Code
  const qrInfo = buildReceiptUssdCode(profile, sale.totalXof);
  if (qrInfo) {
    pushBytes([0x0a, 0x1b, 0x61, 0x01]);
    if (profile.receiptQrLabel) {
      pushBytes([0x1b, 0x45, 0x01]);
      pushCenteredWrapped(profile.receiptQrLabel);
    }
    const qrBytes = buildEscPosQrBytes(qrInfo.qrPayload, paperWidth);
    if (qrBytes.length > 0) {
      pushBytes(qrBytes);
      pushBytes([0x0a]);
    }
    pushBytes([0x1b, 0x45, 0x01]);
    pushText(qrInfo.displayText);
    pushBytes([0x1b, 0x45, 0x00]);
  }

  pushBytes([0x1b, 0x45, 0x00, 0x1b, 0x64, 0x04]); // Feed 4 lines
  pushBytes([0x1d, 0x56, 0x42, 0x00]); // Partial cut

  return new Uint8Array(chunks);
}

export function buildEscPosTestPayload(
  tenant: Tenant,
  paperWidth: ThermalPaperWidth = currentStatus.paperWidth,
  profileOverride?: StoreFiscalProfile,
  logoRasterBytes?: number[]
): Uint8Array {
  const profile = profileOverride || loadStoreFiscalProfile(tenant.tenantId);
  const cols = paperWidth === '58mm' ? 32 : 48;
  const encoder = new TextEncoder();
  const chunks: number[] = [];
  const pushBytes = (bytes: number[]) => {
    for (const b of bytes) chunks.push(b);
  };
  const pushText = (text: string) => {
    const encoded = encoder.encode(`${transliterateForThermalPrinter(text)}\n`);
    for (const b of encoded) chunks.push(b);
  };

  pushBytes([0x1b, 0x40, 0x1b, 0x33, 0x20]);
  if (logoRasterBytes && logoRasterBytes.length > 0) {
    pushBytes(logoRasterBytes);
  }
  pushBytes([0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01]);
  pushText('TEST IMPRESSION BLUETOOTH');
  pushText((profile.receiptHeaderTitle || tenant.name).trim());
  pushBytes([0x1b, 0x45, 0x00]);
  if (profile.receiptHeaderSubtitle) {
    for (const line of splitConfiguredLines(profile.receiptHeaderSubtitle)) {
      for (const wrapped of wrapTextLines(line, cols)) pushText(wrapped);
    }
  }
  if (profile.receiptShowDomain) {
    pushText(`${tenant.slug}.digisolia.com`);
  }
  pushBytes([0x1b, 0x45, 0x01]);
  pushText('-'.repeat(cols));
  pushBytes([0x1b, 0x61, 0x00]);
  pushText(padPair('Largeur papier:', paperWidth, cols));
  pushText(padPair('Protocole:', 'ESC/POS BLE', cols));
  pushText(
    padPair(
      'Date:',
      new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }),
      cols
    )
  );
  pushText('-'.repeat(cols));
  pushBytes([0x1b, 0x61, 0x01]);
  pushText('Connexion imprimante OK');
  if (profile.receiptFooterLine1) {
    for (const line of splitConfiguredLines(profile.receiptFooterLine1)) {
      for (const wrapped of wrapTextLines(line, cols)) pushText(wrapped);
    }
  }
  const qrInfo = buildReceiptUssdCode(profile);
  if (qrInfo) {
    pushBytes([0x0a, 0x1b, 0x61, 0x01]);
    if (profile.receiptQrLabel) {
      pushText(profile.receiptQrLabel.slice(0, cols));
    }
    const qrBytes = buildEscPosQrBytes(qrInfo.qrPayload, paperWidth);
    if (qrBytes.length > 0) {
      pushBytes(qrBytes);
      pushBytes([0x0a]);
    }
    pushText(qrInfo.displayText);
  }
  pushBytes([0x1b, 0x45, 0x00, 0x1b, 0x64, 0x04]);
  pushBytes([0x1d, 0x56, 0x42, 0x00]);
  return new Uint8Array(chunks);
}

async function writeBlePayloadInChunks(
  char: WebBluetoothCharacteristic,
  payload: Uint8Array
): Promise<void> {
  const chunkSize = 20;
  for (let offset = 0; offset < payload.length; offset += chunkSize) {
    const slice = payload.slice(offset, offset + chunkSize);
    if (char.properties.writeWithoutResponse && char.writeValueWithoutResponse) {
      await char.writeValueWithoutResponse(slice);
    } else if (char.writeValueWithResponse) {
      await char.writeValueWithResponse(slice);
    } else if (char.writeValue) {
      await char.writeValue(slice);
    } else {
      throw new Error('Caractéristique GATT non inscriptible sur cette imprimante.');
    }
    await new Promise((resolve) => setTimeout(resolve, 18));
  }
}

export async function connectBluetoothPrinter(): Promise<BluetoothPrinterStatus> {
  if (!isWebBluetoothSupported()) {
    const msg =
      'Web Bluetooth n’est pas disponible sur ce navigateur (utilisez Chrome / Edge sur Android, Windows ou macOS en HTTPS).';
    updateStatus({ supported: false, lastError: msg });
    throw new Error(msg);
  }

  updateStatus({ busy: true, lastError: null });
  try {
    const nav = navigator as unknown as WebBluetoothNavigator;
    const device = await nav.bluetooth!.requestDevice({
      acceptAllDevices: true,
      optionalServices: KNOWN_THERMAL_PRINTER_SERVICES,
    });

    if (!device.gatt) {
      throw new Error('Cet appareil Bluetooth ne prend pas en charge GATT (BLE).');
    }

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();
    let foundChar: WebBluetoothCharacteristic | null = null;

    for (const service of services) {
      const chars = await service.getCharacteristics();
      const candidate = chars.find(
        (c) => c.properties.writeWithoutResponse || c.properties.write
      );
      if (candidate) {
        foundChar = candidate;
        break;
      }
    }

    if (!foundChar) {
      server.disconnect();
      throw new Error(
        'Aucun canal d’impression ESC/POS détecté sur cet appareil Bluetooth.'
      );
    }

    connectedDevice = device;
    writableCharacteristic = foundChar;

    device.addEventListener(
      'gattserverdisconnected',
      () => {
        writableCharacteristic = null;
        updateStatus({
          connected: false,
          lastError: 'Imprimante Bluetooth déconnectée.',
        });
      },
      { once: true }
    );

    const deviceName = device.name || 'Imprimante thermique BLE';
    try {
      localStorage.setItem(STORAGE_DEVICE_NAME_KEY, deviceName);
    } catch {
      // ignore storage errors
    }

    updateStatus({
      connected: true,
      deviceName,
      busy: false,
      lastError: null,
    });
    return getBluetoothPrinterStatus();
  } catch (error) {
    const message =
      error instanceof Error && error.name === 'NotFoundError'
        ? 'Sélection d’imprimante annulée.'
        : error instanceof Error
        ? error.message
        : 'Impossible de se connecter à l’imprimante Bluetooth.';
    updateStatus({ busy: false, lastError: message });
    throw new Error(message);
  }
}

export function disconnectBluetoothPrinter(): void {
  try {
    if (connectedDevice?.gatt?.connected) {
      connectedDevice.gatt.disconnect();
    }
  } catch {
    // ignore
  }
  connectedDevice = null;
  writableCharacteristic = null;
  updateStatus({
    connected: false,
    deviceName: null,
    lastError: null,
  });
}

async function ensureConnectedAndWrite(payload: Uint8Array): Promise<void> {
  if (!connectedDevice || !writableCharacteristic || !connectedDevice.gatt?.connected) {
    await connectBluetoothPrinter();
  }
  if (!writableCharacteristic) {
    throw new Error('Aucune imprimante Bluetooth connectée.');
  }

  updateStatus({ busy: true, lastError: null });
  try {
    await writeBlePayloadInChunks(writableCharacteristic, payload);
    updateStatus({ busy: false, lastError: null });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Échec d’envoi du ticket vers l’imprimante Bluetooth.';
    updateStatus({ busy: false, lastError: message });
    throw new Error(message);
  }
}

export async function printSaleViaBluetooth(
  sale: Sale,
  tenant: Tenant,
  paperWidth: ThermalPaperWidth = currentStatus.paperWidth,
  profileOverride?: StoreFiscalProfile
): Promise<void> {
  const profile = profileOverride || loadStoreFiscalProfile(tenant.tenantId);
  let logoBytes: number[] | undefined;
  if (profile.receiptLogoDataUrl) {
    try {
      logoBytes = await imageDataUrlToEscPosRaster(
        profile.receiptLogoDataUrl,
        paperWidth
      );
    } catch {
      logoBytes = undefined;
    }
  }
  const payload = buildEscPosReceiptPayload(
    sale,
    tenant,
    paperWidth,
    profile,
    logoBytes
  );
  await ensureConnectedAndWrite(payload);
}

export async function printTestTicketViaBluetooth(
  tenant: Tenant,
  paperWidth: ThermalPaperWidth = currentStatus.paperWidth,
  profileOverride?: StoreFiscalProfile
): Promise<void> {
  const profile = profileOverride || loadStoreFiscalProfile(tenant.tenantId);
  let logoBytes: number[] | undefined;
  if (profile.receiptLogoDataUrl) {
    try {
      logoBytes = await imageDataUrlToEscPosRaster(
        profile.receiptLogoDataUrl,
        paperWidth
      );
    } catch {
      logoBytes = undefined;
    }
  }
  const payload = buildEscPosTestPayload(tenant, paperWidth, profile, logoBytes);
  await ensureConnectedAndWrite(payload);
}

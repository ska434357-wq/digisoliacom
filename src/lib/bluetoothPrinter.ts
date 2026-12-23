import { PAYMENT_METHOD_LABELS, Sale, Tenant } from '../types/digisolia';
import { StoreFiscalProfile, loadStoreFiscalProfile } from './fiscalSettings';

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

export function buildEscPosReceiptPayload(
  sale: Sale,
  tenant: Tenant,
  paperWidth: ThermalPaperWidth = currentStatus.paperWidth,
  profileOverride?: StoreFiscalProfile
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

  // ESC @ - Initialize printer
  pushBytes([0x1b, 0x40]);
  // Align center + Double height/width + Bold for store title
  pushBytes([0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01, 0x1d, 0x21, 0x11]);
  const headerTitle = (profile.receiptHeaderTitle || tenant.name).trim();
  pushText(headerTitle.toUpperCase().slice(0, cols));
  // Normal size + Bold off
  pushBytes([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00]);
  if (profile.receiptHeaderSubtitle) {
    pushCenteredWrapped(profile.receiptHeaderSubtitle);
  }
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
  pushText(sep);

  // Left align metadata
  pushBytes([0x1b, 0x61, 0x00]);
  const dateDisplay = new Date(sale.localCreatedAt).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  pushText(padPair('Ticket:', sale.clientTxId.slice(0, 18), cols));
  pushText(padPair('Date:', dateDisplay, cols));
  pushText(padPair('Caissier:', sale.cashierName.slice(0, 20), cols));
  pushText(padPair('Client:', (sale.customerName || 'Client comptoir').slice(0, 20), cols));
  pushText(sep);

  // Line items
  for (const item of sale.items) {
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
    if (item.conversionFactor && item.conversionFactor > 1 && item.baseQuantityDeducted) {
      pushText(`  (= ${item.baseQuantityDeducted} ${item.baseUnitName || 'u.'})`);
    }
  }
  pushText(sep);

  // Totals
  pushText(padPair('Sous-total', formatXofPlain(sale.subtotalXof), cols));
  if (sale.discountXof > 0) {
    pushText(padPair('Remise', `-${formatXofPlain(sale.discountXof)}`, cols));
  }
  pushText(dblSep);
  pushBytes([0x1b, 0x45, 0x01, 0x1d, 0x21, 0x01]);
  pushText(padPair('TOTAL', formatXofPlain(sale.totalXof), cols));
  pushBytes([0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00]);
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
    pushCenteredWrapped(profile.receiptFooterLine1);
  }
  if (profile.receiptFooterLine2) {
    pushCenteredWrapped(profile.receiptFooterLine2);
  }
  pushBytes([0x1b, 0x64, 0x04]); // Feed 4 lines
  pushBytes([0x1d, 0x56, 0x42, 0x00]); // Partial cut

  return new Uint8Array(chunks);
}

export function buildEscPosTestPayload(
  tenant: Tenant,
  paperWidth: ThermalPaperWidth = currentStatus.paperWidth,
  profileOverride?: StoreFiscalProfile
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

  pushBytes([0x1b, 0x40]);
  pushBytes([0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01]);
  pushText('TEST IMPRESSION BLUETOOTH');
  pushBytes([0x1b, 0x45, 0x00]);
  pushText((profile.receiptHeaderTitle || tenant.name).trim());
  if (profile.receiptHeaderSubtitle) {
    for (const line of splitConfiguredLines(profile.receiptHeaderSubtitle)) {
      for (const wrapped of wrapTextLines(line, cols)) pushText(wrapped);
    }
  }
  if (profile.receiptShowDomain) {
    pushText(`${tenant.slug}.digisolia.com`);
  }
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
  pushBytes([0x1b, 0x64, 0x04]);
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
  const payload = buildEscPosReceiptPayload(sale, tenant, paperWidth, profileOverride);
  await ensureConnectedAndWrite(payload);
}

export async function printTestTicketViaBluetooth(
  tenant: Tenant,
  paperWidth: ThermalPaperWidth = currentStatus.paperWidth,
  profileOverride?: StoreFiscalProfile
): Promise<void> {
  const payload = buildEscPosTestPayload(tenant, paperWidth, profileOverride);
  await ensureConnectedAndWrite(payload);
}

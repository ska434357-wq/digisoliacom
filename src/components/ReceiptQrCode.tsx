import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface ReceiptQrCodeProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}

export const ReceiptQrCode: React.FC<ReceiptQrCodeProps> = ({
  value,
  size = 112,
  alt = 'QR code de paiement Orange Money',
  className = '',
}) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl(null);
      return;
    }

    QRCode.toDataURL(value, {
      width: Math.max(240, size * 2),
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return null;
  }

  return (
    <img
      src={dataUrl}
      alt={alt}
      width={size}
      height={size}
      className={`receipt-qr-img block mx-auto bg-white [image-rendering:pixelated] ${className}`}
    />
  );
};

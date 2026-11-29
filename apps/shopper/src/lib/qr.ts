// Entrance QR codes (SH-01): the printed sign encodes `https://shop.skipa.ng/q/QR-ADU-LKI-01`
// (API tenancy qrUrl). Only the code is taken from it; the app never follows a scanned URL.
const CODE = /^QR-[A-Z]{2,4}-[A-Z]{3}-[0-9]{2}$/;

export function isStoreCode(code: string): boolean {
  return CODE.test(code);
}

/** The entrance code in a scanned QR, or null when it isn't a Skipa store QR. */
export function parseStoreQr(text: string): string | null {
  const raw = text.trim();
  if (CODE.test(raw)) return raw;
  try {
    const url = new URL(raw);
    const match = /^\/q\/([^/]+)\/?$/.exec(url.pathname);
    const code = match?.[1] === undefined ? '' : decodeURIComponent(match[1]);
    return CODE.test(code) ? code : null;
  } catch {
    return null;
  }
}

// Nigerian mobile numbers for shopper sign-in codes (SH-06; only +234 numbers, AD §12 SMS pumping).
// Accepts what people type: "0803 123 4567", "803-123-4567", "+234 803 123 4567".
export function toE164(input: string): string | null {
  let digits = input.replace(/[^\d]/g, '');
  if (digits.startsWith('234')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^[789][01]\d{8}$/.test(digits) ? `+234${digits}` : null;
}

/** "+2348031234567" → "+234 803 123 4567" for the code screen. */
export function displayPhone(e164: string): string {
  const d = e164.replace(/^\+234/, '');
  return `+234 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
}

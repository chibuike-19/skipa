// What a store may keep of a help chat question nobody's answer matched (HP-15; lead, 7 Dec 2026):
// the words, without the contact details or numbers a shopper may have typed. Applied before the
// text is written; the original is never stored.

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
// Seven or more digits, allowing spaces, dots, dashes and a leading +: phone, card and account
// numbers, references. Short numbers ("2 items", "₦1,500") stay.
const LONG_NUMBER = /\+?\d(?:[\s.-]?\d){6,}/g;
const URL = /\bhttps?:\/\/\S+/gi;

export const MAX_QUESTION_LENGTH = 300;

export function scrubQuestion(text: string): string {
  const scrubbed = text
    .replace(URL, '[link]')
    .replace(EMAIL, '[email]')
    .replace(LONG_NUMBER, '[number]')
    .replace(/\s+/g, ' ')
    .trim();
  return scrubbed.length <= MAX_QUESTION_LENGTH
    ? scrubbed
    : scrubbed.slice(0, MAX_QUESTION_LENGTH - 1).trimEnd() + '…';
}

/** The same question asked twice counts once in the store's list: case and punctuation aside. */
export function questionKey(scrubbed: string): string {
  return scrubbed
    .toLowerCase()
    .replace(/[^\p{L}\p{N}[\] ]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

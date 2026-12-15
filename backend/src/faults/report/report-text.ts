/**
 * SCRUM-327 · F-76: text rules shared by the history export formats.
 *
 * cleanText (CSV and XLSX): tab, CR and LF become spaces; the other C0 control characters and DEL
 * are removed; code points XML 1.0 cannot hold (lone surrogates, U+FFFE, U+FFFF) become U+FFFD.
 * Every other character, accents included, is kept as is.
 *
 * csvText (CSV only): a spreadsheet opening the CSV evaluates a cell that starts with = + - @
 * (also after leading spaces) or with a tab or CR as a formula; such a cell is prefixed with an
 * apostrophe so it stays text. XLSX cells are typed strings and are never evaluated, so XLSX keeps
 * the cleaned text without prefix. Numbers are never guarded: they are written as numbers.
 */

const REPLACEMENT_CHARACTER = '�';
const FORMULA_START = /^\s*[=+\-@]/;
const FORMULA_CONTROL_START = /^[\t\r]/;

export function cleanText(value: string): string {
  let result = '';
  for (const character of value) {
    const code = character.codePointAt(0) as number;
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      result += ' ';
    } else if (code < 0x20 || code === 0x7f) {
      continue;
    } else if (
      (code >= 0xd800 && code <= 0xdfff) ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      result += REPLACEMENT_CHARACTER;
    } else {
      result += character;
    }
  }
  return result;
}

export function csvText(value: string): string {
  const cleaned = cleanText(value);
  return FORMULA_CONTROL_START.test(value) || FORMULA_START.test(cleaned)
    ? `'${cleaned}`
    : cleaned;
}

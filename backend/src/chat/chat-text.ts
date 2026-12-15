/**
 * SPEC-CHAT §3 · Text normalization shared by the question and the place catalog, so both sides are
 * compared in the same form. Pure function.
 *
 * Example: "¿Cuántos FALCONS hay en el Circuito CIR-07?" → "cuantos falcons hay en el circuito cir7".
 */

/** Code prefixes that are joined to the number that follows them ("cir 07" → "cir7"). */
export const CODE_PREFIXES = ['cir', 'cto', 'sub'] as const;

const PREFIX_SPACE_NUMBER = new RegExp(
  `\\b(${CODE_PREFIXES.join('|')})\\s+(?=\\d)`,
  'g',
);

export function normalize(input: string): string {
  return (
    input
      // 1. lowercase, 2. without accents or diaeresis (ñ → n)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      // 3. "S/E" → "se"; punctuation → space
      .replace(/\//g, '')
      .replace(/[¿?¡!.,;:"'()]/g, ' ')
      // 4. codes: a hyphen inside a code disappears, any other hyphen is a space
      .replace(/([a-z0-9])-(?=[a-z0-9])/g, '$1')
      .replace(/-/g, ' ')
      .replace(PREFIX_SPACE_NUMBER, '$1')
      // 5. leading zeros of code numbers: glued to letters, or a loose number of 1 to 4 digits.
      //    Node names (10 digits) are never touched (DC-06).
      .replace(/([a-z])0+(?=\d)/g, '$1')
      .replace(/\b\d{1,4}\b/g, (digits) => String(Number(digits)))
      // 6. single spaces
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Whether `text` (normalized) contains a word that starts with `root` (a phrase for multi-word roots). */
export function hasRoot(text: string, root: string): boolean {
  return new RegExp(`(?:^|\\s)${escapeRegExp(root)}`).test(text);
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

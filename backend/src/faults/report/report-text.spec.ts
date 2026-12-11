import { cleanText, csvText } from './report-text';

describe('report text rules (SCRUM-327 · F-76)', () => {
  describe('cleanText', () => {
    it('keeps accents, symbols and characters outside the BMP', () => {
      expect(cleanText('Ana María Pérez · S/E Ñuñoa & "CTO" <1> 😀')).toBe(
        'Ana María Pérez · S/E Ñuñoa & "CTO" <1> 😀',
      );
    });

    it('turns tab, CR and LF into spaces', () => {
      expect(cleanText('a\tb\r\nc')).toBe('a b  c');
    });

    it('removes the other C0 control characters and DEL', () => {
      expect(cleanText('a\u0000b\u0007c\u001bd\u007fe')).toBe('abcde');
    });

    it('replaces code points XML cannot hold with U+FFFD', () => {
      expect(cleanText('a\uD800b\uDC00c￾d￿')).toBe(
        'a�b�c�d�',
      );
    });
  });

  describe('csvText formula guard', () => {
    it.each([
      ['=SUM(A1:A2)', "'=SUM(A1:A2)"],
      ['+57 300', "'+57 300"],
      ['-1+1', "'-1+1"],
      ['@cmd', "'@cmd"],
      ['   =1+1', "'   =1+1"],
      ['\t=1', "' =1"],
      ['\rx', "' x"],
      ['\tplain', "' plain"],
    ])('prefixes %j with an apostrophe', (value, expected) => {
      expect(csvText(value)).toBe(expected);
    });

    it.each(['CTO 1', 'S/E NORTE 1', '0000100001', 'a=b', 'x-1', "'quoted"])(
      'leaves %j as is',
      (value) => {
        expect(csvText(value)).toBe(value);
      },
    );

    it('guards after removing control characters', () => {
      expect(csvText('\u0000=1')).toBe("'=1");
    });
  });
});

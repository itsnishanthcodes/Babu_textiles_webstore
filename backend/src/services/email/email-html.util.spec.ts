import { customerText, escapeHtml, safeUrl } from './email-html.util';

describe('email HTML helpers', () => {
  it('escapes markup and quotes', () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
    expect(escapeHtml(undefined)).toBe('');
  });

  it('breaks up anything a mail app would turn into a link', () => {
    for (const text of ['Win at phish.example/now', 'https://phish.example', 'me@phish.example', 'phish。example']) {
      expect(customerText(text, 200)).not.toMatch(/\S[.。]\S|:\/\/|@/);
    }
  });

  it('keeps ordinary names and addresses readable, including Indian scripts', () => {
    expect(customerText('A.K. Ravi', 80)).toBe('A. K. Ravi');
    expect(customerText('12/4, Car Street', 80)).toBe('12/4, Car Street');
    expect(customerText('க்\u200Dஷ ரவி', 80)).toBe('க்\u200Dஷ ரவி');
    expect(customerText('a\r\nb', 80)).toBe('a b');
    expect(customerText('x'.repeat(100), 80)).toHaveLength(80);
  });

  it('allows only web addresses', () => {
    expect(safeUrl('https://cdn.example/a.jpg')).toBe('https://cdn.example/a.jpg');
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('not a url')).toBe('');
  });
});

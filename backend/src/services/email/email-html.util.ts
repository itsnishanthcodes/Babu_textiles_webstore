/** Makes any value safe to place in email HTML, in text or inside a quoted attribute. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Text typed by whoever placed the order. Mail apps turn "example.com" or "https://..." into
 * links by themselves, so anything that looks like an address is broken up. Names such as
 * "A.K. Ravi" only gain a space.
 */
export function customerText(value: unknown, maxLength: number): string {
  return String(value ?? '')
    // Control and invisible characters go, except the joiners Indian scripts need.
    .replace(/(?![\u200C\u200D])[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/:\/+/g, ' ')
    .replace(/[.\u3002\uFF0E\uFF61](?=\S)/g, '. ')
    .replace(/@/g, ' at ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/** Returns the address if it is a normal web address, otherwise an empty string. */
export function safeUrl(value: unknown): string {
  try {
    const url = new URL(String(value ?? ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

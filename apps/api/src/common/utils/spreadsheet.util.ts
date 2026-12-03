/**
 * Neutralise les formules dangereuses (CSV / Excel Formula Injection)
 * en préfixant toute chaîne commençant par =, +, -, @ ou tabulation par une apostrophe.
 */
export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

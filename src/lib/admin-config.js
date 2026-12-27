/**
 * Shared admin allowlist configuration (safe for client and server bundles).
 */
export const ALLOWED_ADMIN_EMAILS = [
  'huzaifatabish9145@gmail.com',
  'houseofavira@gmail.com',
  'orders.houseofavira@gmail.com',
];

export function isAllowedAdminEmail(email) {
  if (!email || typeof email !== 'string') return false;
  return ALLOWED_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

/** Parse ALLOWED_ORIGINS: comma-separated origins; `*.` matches one subdomain level. */
export function parseOrigins(value: string): string[] {
  return value
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

/** Is this browser Origin header one of the sites allowed to open game connections? */
export function originAllowed(origin: string | undefined, allowed: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(origin ?? '');
  } catch {
    return false;
  }
  return allowed.some((entry) => {
    const [scheme, rest = ''] = entry.split('://');
    const [host = '', port = ''] = rest.split(/:(?=\d+$)/);
    if (url.protocol !== `${scheme}:` || url.port !== port) return false;
    if (!host.startsWith('*.')) return url.hostname === host.toLowerCase();
    const base = host.slice(2).toLowerCase();
    const sub = url.hostname.slice(0, -(base.length + 1));
    return url.hostname.endsWith(`.${base}`) && /^[a-z0-9-]+$/.test(sub);
  });
}

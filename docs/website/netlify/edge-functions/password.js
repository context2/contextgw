// Server-side password prompt for the whole site, set by ENABLE_SITE_PASSWORD and SITE_PASSWORD.
export default async (request) => {
  if (Netlify.env.get('ENABLE_SITE_PASSWORD') !== 'true') return undefined;
  const password = Netlify.env.get('SITE_PASSWORD');
  if (!password) return new Response('SITE_PASSWORD is not set', { status: 503 });
  const [scheme, encoded] = (request.headers.get('authorization') || '').split(' ');
  if (scheme === 'Basic' && encoded && matches(encoded, password)) return undefined;
  return new Response('Password required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="CXT2", charset="UTF-8"', 'Cache-Control': 'no-store' },
  });
};

function matches(encoded, password) {
  try {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    return decoded.slice(decoded.indexOf(':') + 1) === password;
  } catch {
    return false;
  }
}

export const config = { path: '/*' };

const DEFAULT_ALLOWED_ORIGINS = [
  'https://lleno-porfa.vercel.app',
  'http://localhost:3000',
  'http://localhost',
  'capacitor://localhost',
];

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const requestWindows = new Map<string, { startedAt: number; count: number }>();

function allowedOrigins(): Set<string> {
  const configured = process.env.CORS_ALLOWED_ORIGINS
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return new Set(configured?.length ? configured : DEFAULT_ALLOWED_ORIGINS);
}

export function isAllowedRegisterOrigin(origin: string | null): boolean {
  return !origin || allowedOrigins().has(origin);
}

export function registerCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
    'Content-Type': 'application/json',
  };

  if (origin && allowedOrigins().has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers.Vary = 'Origin';
  }

  return headers;
}

export function consumeRegisterRateLimit(request: Request): boolean {
  const forwardedFor = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const clientKey = forwardedFor || request.headers.get('x-real-ip') || 'unknown';
  const now = Date.now();
  const current = requestWindows.get(clientKey);

  if (!current || now - current.startedAt >= RATE_LIMIT_WINDOW_MS) {
    requestWindows.set(clientKey, { startedAt: now, count: 1 });
    return true;
  }

  if (current.count >= RATE_LIMIT_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

export const MAX_REGISTER_BODY_BYTES = 64 * 1024;
export const MAX_REGISTER_EVENTS = 50;
export const MAX_REGISTER_FIELD_LENGTH = 160;
export const MAX_REGISTER_METADATA_BYTES = 8 * 1024;

// src/helper/xero/xero.serverEnv.ts
// XERO ESCALATION: which server raised the escalation (Test or Production), taken from NODE_ENV
// (docker-compose.prod.yml / docker-compose.yml set production, docker-compose.dev.yml sets development).
export type ServerEnvLabel = 'Production' | 'Test' | 'Unknown';

export function xeroServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnvLabel {
  const v = String(env.NODE_ENV ?? '')
    .trim()
    .toLowerCase();
  if (v === 'production') return 'Production';
  if (v === 'development' || v === 'test') return 'Test';
  return 'Unknown';
}

/** The link to re-connect Xero: CONNECT_URI in .env (e.g. https://host/api/v1/xero/connect). */
export function xeroConnectUri(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const uri = String(env.CONNECT_URI ?? '').trim();
  return uri || undefined;
}

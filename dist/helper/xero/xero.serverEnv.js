export function xeroServerEnv(env = process.env) {
    const v = String(env.NODE_ENV ?? '')
        .trim()
        .toLowerCase();
    if (v === 'production')
        return 'Production';
    if (v === 'development' || v === 'test')
        return 'Test';
    return 'Unknown';
}
/** The link to re-connect Xero: CONNECT_URI in .env (e.g. https://host/api/v1/xero/connect). */
export function xeroConnectUri(env = process.env) {
    const uri = String(env.CONNECT_URI ?? '').trim();
    return uri || undefined;
}

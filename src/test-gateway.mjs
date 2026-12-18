import { routeRequest } from './worker.mjs';

async function test() {
  for (const url of [
    'https://api.local/health',
    'https://api.local/openapi.json',
    'https://api.local/v1/remote-jobs?q=engineer&limit=2',
    'https://api.local/v1/wordpress-plugins?q=woocommerce&limit=2',
    'https://api.local/v1/ai-papers?limit=2',
    'https://api.local/v1/npm-packages?q=mcp&limit=2',
    'https://api.local/v1/github-trending?q=mcp&days=90&limit=2',
  ]) {
    const res = await routeRequest(new Request(url), { PUBLIC_DEMO_MODE: 'true' });
    const data = await res.json();
    console.log(res.status, new URL(url).pathname, JSON.stringify(data).slice(0, 160));
    if (res.status !== 200) throw new Error(`Failed ${url}: ${res.status}`);
  }

  const env = { RAPIDAPI_PROXY_SECRET: 'rapid-secret', ZYLA_API_SECRET: 'zyla-secret', PUBLIC_DEMO_MODE: 'false' };
  const unauth = await routeRequest(new Request('https://api.local/v1/ai-papers'), env);
  if (unauth.status !== 401) throw new Error(`Expected 401, got ${unauth.status}`);

  const badZyla = await routeRequest(new Request('https://api.local/v1/ai-papers', { headers: { 'X-Zyla-Secret': 'wrong' } }), env);
  if (badZyla.status !== 401) throw new Error(`Expected 401 for bad Zyla secret, got ${badZyla.status}`);

  const rapidAuth = await routeRequest(new Request('https://api.local/v1/__probe', { headers: { 'X-RapidAPI-Proxy-Secret': 'rapid-secret' } }), env);
  if (rapidAuth.status !== 404) throw new Error(`Expected 404 after RapidAPI auth, got ${rapidAuth.status}`);

  const zylaAuth = await routeRequest(new Request('https://api.local/v1/__probe', { headers: { 'X-Zyla-Secret': 'zyla-secret' } }), env);
  if (zylaAuth.status !== 404) throw new Error(`Expected 404 after Zyla auth, got ${zylaAuth.status}`);

  const preflight = await routeRequest(new Request('https://api.local/v1/ai-papers', { method: 'OPTIONS' }), env);
  const allowHeaders = preflight.headers.get('access-control-allow-headers') || '';
  if (preflight.status !== 204 || !allowHeaders.includes('X-Zyla-Secret')) {
    throw new Error(`Invalid CORS preflight: ${preflight.status} ${allowHeaders}`);
  }
  console.log('API2_AUTH_GATE_401=PASS');
  console.log('API2_ZYLA_AUTH_CORS=PASS');
}
test().catch((e) => { console.error(e); process.exit(1); });

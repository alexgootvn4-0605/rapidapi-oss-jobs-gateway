import openapiSpec from '../openapi.json' with { type: 'json' };

const UA = 'DevIntelOssJobsGateway/1.0 (contact: alexgootvn4@gmail.com)';
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Authorization, X-RapidAPI-Proxy-Secret, X-Zyla-Secret',
};

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAuthorized(request, env = {}) {
  const expectedRapidSecret = env.RAPIDAPI_PROXY_SECRET;
  const expectedZylaSecret = env.ZYLA_API_SECRET;
  if ((!expectedRapidSecret && !expectedZylaSecret) || env.PUBLIC_DEMO_MODE === 'true') {
    return true;
  }
  const rapidSecret = request.headers.get('X-RapidAPI-Proxy-Secret');
  const zylaSecret = request.headers.get('X-Zyla-Secret');
  return (
    (Boolean(expectedRapidSecret) && timingSafeEqual(rapidSecret, expectedRapidSecret)) ||
    (Boolean(expectedZylaSecret) && timingSafeEqual(zylaSecret, expectedZylaSecret))
  );
}

async function fetchJson(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      'cache-control': status === 200 ? 'public, max-age=120' : 'no-store',
    },
  });
}

async function handleRemoteJobs(url) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)));
  const [remotive, himalayas] = await Promise.all([
    fetchJson(`https://remotive.com/api/remote-jobs?limit=40${q ? `&search=${encodeURIComponent(q)}` : ''}`).catch(() => ({ jobs: [] })),
    fetchJson('https://himalayas.app/jobs/api?limit=30').catch(() => ({ jobs: [] })),
  ]);
  const out = [];
  for (const j of remotive.jobs || []) {
    out.push({ source: 'remotive', title: j.title, company: j.company_name, category: j.category, salary: j.salary || null, location: j.candidate_required_location, url: j.url, publishedAt: j.publication_date });
  }
  for (const j of himalayas.jobs || []) {
    const title = String(j.title || '');
    const company = String(j.companyName || '');
    if (q && !`${title} ${company} ${(j.categories || []).join(' ')}`.toLowerCase().includes(q)) continue;
    out.push({ source: 'himalayas', title, company, category: (j.categories || [])[0] || null, salary: j.minSalary ? `${j.minSalary}-${j.maxSalary || ''} ${j.currency || 'USD'}` : null, location: (j.locationRestrictions || []).join(', ') || 'Worldwide', url: j.applicationLink || j.guid, publishedAt: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : null });
  }
  return jsonResponse({ count: Math.min(limit, out.length), items: out.slice(0, limit) });
}

async function handleWpPlugins(url) {
  const q = (url.searchParams.get('q') || '').trim();
  const browse = url.searchParams.get('browse') || 'popular';
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 15)));
  const params = new URLSearchParams({ action: 'query_plugins', 'request[per_page]': String(limit) });
  if (q) params.set('request[search]', q);
  else params.set('request[browse]', browse);
  const data = await fetchJson(`https://api.wordpress.org/plugins/info/1.2/?${params.toString()}`);
  const items = (data.plugins || []).map((p) => ({
    name: String(p.name || '').replace(/<[^>]+>/g, ''),
    slug: p.slug,
    version: p.version,
    activeInstalls: Number(p.active_installs || 0),
    downloaded: Number(p.downloaded || 0),
    ratingStars: Number((Number(p.rating || 0) / 20).toFixed(2)),
    numRatings: Number(p.num_ratings || 0),
    lastUpdated: p.last_updated,
    homepage: p.homepage || null,
    wpOrgUrl: `https://wordpress.org/plugins/${p.slug}/`,
  }));
  return jsonResponse({ totalDirectory: data.info?.results || 0, count: items.length, items });
}

async function handleAiPapers(url) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 15)));
  const rows = await fetchJson(`https://huggingface.co/api/daily_papers?limit=${Math.min(80, limit * 2)}`);
  const items = [];
  for (const r of rows || []) {
    if (items.length >= limit) break;
    const p = r.paper || {};
    const title = String(r.title || p.title || '');
    const summary = String(r.summary || p.summary || '');
    if (q && !`${title} ${summary}`.toLowerCase().includes(q)) continue;
    const id = String(p.id || '').replace(/v\d+$/, '');
    const gh = summary.match(/https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+/i)?.[0] || null;
    items.push({ arxivId: id, title, upvotes: Number(p.upvotes || 0), publishedAt: p.publishedAt || r.publishedAt, githubUrl: gh, pdfUrl: `https://arxiv.org/pdf/${id}.pdf`, hfUrl: `https://huggingface.co/papers/${id}`, summary: summary.slice(0, 400) });
  }
  return jsonResponse({ count: items.length, items });
}

async function handleNpmPackages(url) {
  const q = (url.searchParams.get('q') || 'mcp').trim();
  const limit = Math.min(25, Math.max(1, Number(url.searchParams.get('limit') || 10)));
  const search = await fetchJson(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}&size=${limit}`);
  const items = await Promise.all(
    (search.objects || []).map(async (o) => {
      const p = o.package || {};
      const dl = await fetchJson(`https://api.npmjs.org/downloads/point/last-month/${encodeURIComponent(p.name)}`, 5000).catch(() => null);
      return { name: p.name, version: p.version, downloads30d: dl?.downloads ?? null, description: p.description, npmUrl: p.links?.npm, repoUrl: p.links?.repository || null, publishedAt: p.date };
    })
  );
  return jsonResponse({ query: q, count: items.length, items });
}

async function handleGithubTrending(url) {
  const q = (url.searchParams.get('q') || 'ai agent').trim();
  const days = Math.max(1, Math.min(365, Number(url.searchParams.get('days') || 90)));
  const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit') || 15)));
  const since = new Date(Date.now() - days * 86400 * 1000).toISOString().slice(0, 10);
  const data = await fetchJson(`https://api.github.com/search/repositories?q=${encodeURIComponent(`${q} created:>=${since}`)}&sort=stars&order=desc&per_page=${limit}`);
  const nowMs = Date.now();
  const items = (data.items || []).map((r) => {
    const ageDays = Math.max(1, (nowMs - Date.parse(r.created_at)) / 86400000);
    return { fullName: r.full_name, stars: r.stargazers_count, starsPerDay: Number((r.stargazers_count / ageDays).toFixed(2)), forks: r.forks_count, language: r.language, license: r.license?.spdx_id || null, description: r.description, repoUrl: r.html_url, createdAt: r.created_at };
  });
  return jsonResponse({ query: q, since, count: items.length, items });
}

export async function routeRequest(request, env = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  if (url.pathname === '/health' || url.pathname === '/') {
    return jsonResponse({
      service: 'DevIntel OSS, AI Papers, WordPress & Remote Jobs API',
      status: 'ok',
      endpoints: ['/v1/remote-jobs', '/v1/wordpress-plugins', '/v1/ai-papers', '/v1/npm-packages', '/v1/github-trending'],
    });
  }
  if (url.pathname === '/openapi.json') {
    return jsonResponse(openapiSpec, 200);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({ error: 'Unauthorized: provide valid X-RapidAPI-Proxy-Secret or X-Zyla-Secret' }, 401);
  }

  try {
    switch (url.pathname) {
      case '/v1/remote-jobs': return await handleRemoteJobs(url);
      case '/v1/wordpress-plugins': return await handleWpPlugins(url);
      case '/v1/ai-papers': return await handleAiPapers(url);
      case '/v1/npm-packages': return await handleNpmPackages(url);
      case '/v1/github-trending': return await handleGithubTrending(url);
      default: return jsonResponse({ error: 'Not found' }, 404);
    }
  } catch (err) {
    return jsonResponse({ error: String(err) }, 502);
  }
}

export default { fetch(request, env) { return routeRequest(request, env); } };

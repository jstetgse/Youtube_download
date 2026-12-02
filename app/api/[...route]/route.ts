import { config } from '../../../lib/config';
import { limited, login, logout, session, verifyPassword } from '../../../lib/auth';
import { cancel, create, download, find, initialize, MediaError, status, upload } from '../../../lib/media';
import { videoId, youtube } from '../../../lib/youtube';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ route: string[] }> };

function json(body: unknown, code = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status: code, headers: { 'cache-control': 'no-store', ...headers } });
}

async function smallBody(request: Request) {
  if (!request.body) throw new MediaError('bad_options', 400);
  const reader = request.body.getReader();
  let length = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 4096) {
        void reader.cancel().catch(() => {});
        throw new MediaError('too_large', 413);
      }
      chunks.push(value);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } catch (error) {
    throw error instanceof MediaError ? error : new MediaError('bad_options', 400);
  } finally {
    reader.releaseLock();
  }
}

function rate(seconds: number) {
  return json({ error: 'rate_limit', retryAfter: seconds }, 429, { 'retry-after': String(seconds) });
}

let healthLogged = false;
async function handle(request: Request, context: Context) {
  const { route } = await context.params;
  const [resource, id, operation] = route;
  const method = request.method;
  try {
    const settings = config();
    if (resource === 'health' && route.length === 1 && method === 'GET') {
      await initialize(settings);
      return json({ ok: true });
    }
    if (method !== 'GET' && request.headers.get('origin') !== settings.origin) {
      return json({ error: 'origin' }, 403);
    }
    if (resource === 'login' && route.length === 1 && method === 'POST') {
      const ip = request.headers.get('x-real-ip') ?? 'local';
      const key = 'login:' + ip;
      const wait = limited(key, 5, 900000, false);
      if (wait) return rate(wait);
      const body = await smallBody(request);
      if (typeof body.password !== 'string' || body.password.length > 256) return json({ error: 'credentials' }, 401);
      const attempt = limited(key, 5, 900000);
      if (attempt) return rate(attempt);
      if (!(await verifyPassword(body.password, settings))) return json({ error: 'credentials' }, 401);
      return json({ ok: true }, 200, { 'set-cookie': login(settings) });
    }
    const owner = session(request, settings);
    if (!owner) return json({ error: 'unauthorized' }, 401);
    if (resource === 'logout' && route.length === 1 && method === 'POST') {
      return json({ ok: true }, 200, { 'set-cookie': logout(owner, settings) });
    }
    const wait = limited('api:' + owner, 120, 60000);
    if (wait) return rate(wait);
    if (resource === 'session' && route.length === 1 && method === 'GET') {
      return json({ maxUpload: settings.maxUpload });
    }
    if (resource === 'youtube' && route.length === 1 && method === 'GET') {
      const input = new URL(request.url).searchParams.get('url') ?? '';
      const video = videoId(input);
      if (!video) return json({ error: 'youtube_url' }, 400);
      const key = process.env.YOUTUBE_API_KEY;
      if (!key) return json({ error: 'youtube_key' }, 503);
      const result = await youtube(video, key).catch(() => { throw new MediaError('youtube_upstream', 502); });
      return result ? json(result) : json({ error: 'youtube_missing' }, 404);
    }
    if (resource === 'conversions') {
      await initialize(settings);
      if (route.length === 1 && method === 'POST') {
        const createWait = limited('create:' + owner, 5, 600000);
        if (createWait) return rate(createWait);
        return json(status(await create(owner, await smallBody(request), settings)), 201);
      }
      if (id) {
        const job = find(id, owner);
        if (route.length === 2 && method === 'GET') return json(status(job));
        if (route.length === 2 && method === 'DELETE') {
          await cancel(job);
          return json(status(job));
        }
        if (route.length === 3 && operation === 'input' && method === 'PUT') {
          await upload(job, request, settings);
          return json(status(job), 202);
        }
        if (route.length === 3 && operation === 'download' && method === 'GET') {
          return download(job, request, new URL(request.url).searchParams.get('delete') === '1');
        }
      }
    }
    return json({ error: 'not_found' }, 404);
  } catch (error) {
    if (error instanceof MediaError) return json({ error: error.code }, error.status);
    if (resource !== 'health' || !healthLogged) {
      console.error(JSON.stringify({ event: resource === 'health' ? 'readiness_failed' : 'request_failed',
        ...(resource === 'health' && error instanceof Error ? { reason: error.message.replace(/[^\w .-]/g, '').slice(0, 120) } : {}) }));
      if (resource === 'health') healthLogged = true;
    }
    return json({ error: 'unavailable' }, 503);
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };

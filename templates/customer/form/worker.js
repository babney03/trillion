// One private link per customer. Keeps their answers and photos for 90 days, until they are
// collected with customer.sh. Nothing sent here can be read back through the link.
import page from './page.html';

const KEEP = 90 * 86400, head = { 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
const no = (status, error) => Response.json({ error }, { status, headers: head });
const kind = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b[0] === 0x89 && b[1] === 0x50 ? 'png' : '');

export default {
  async fetch(request, env) {
    const [, token = '', what, id] = new URL(request.url).pathname.split('/');
    const who = /^[\w-]{20,40}$/.test(token) && await env.INTAKE.get(`c:${token}`, 'json');
    if (!who) return new Response('This link isn’t working. Please ask for a new one.', { status: 404, headers: { ...head, 'Content-Type': 'text/plain; charset=utf-8' } });
    if (request.method === 'GET' && !what) {
      return new Response(page.replace('"CONFIG"', () => JSON.stringify({ name: who.name, buys: who.buys }).replace(/</g, '\\u003c')), { headers: { ...head, 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (Number(request.headers.get('Content-Length')) > 4e6) return no(413, 'That file is too big.');
    if (request.method === 'PUT' && what === 'photo' && /^[a-z0-9]{8}$/.test(id || '')) {
      const b = new Uint8Array(await request.arrayBuffer()), type = kind(b);
      if (!type || b.length > 4e6) return no(400, 'That file isn’t a photo we can use.');
      if ((await env.INTAKE.list({ prefix: `p:${token}:` })).keys.length >= 40) return no(400, 'That’s the most photos we can take here.');
      await env.INTAKE.put(`p:${token}:${id}`, b, { expirationTtl: KEEP, metadata: { type } });
      return Response.json({ ok: true }, { headers: head });
    }
    if (request.method === 'POST' && !what) {
      const text = await request.text(); let a; try { a = JSON.parse(text); } catch { return no(400, 'That didn’t arrive properly.'); }
      if (text.length > 6e4 || !a || typeof a !== 'object' || Array.isArray(a)) return no(400, 'That didn’t arrive properly.');
      await env.INTAKE.put(`a:${token}`, JSON.stringify({ ...a, sent: new Date().toISOString() }), { expirationTtl: KEEP });
      return Response.json({ ok: true }, { headers: head });
    }
    return no(404, 'Not found');
  },
};

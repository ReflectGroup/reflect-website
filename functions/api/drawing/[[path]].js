// Signed download link for an uploaded drawing. Only links produced by /api/upload work.
async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
export async function onRequestGet({ request, env, params }) {
  if (!env.DRAWINGS || !env.LINK_SECRET) return new Response('Not available', { status: 404 });
  const key = decodeURI([].concat(params.path || []).join('/'));
  const s = new URL(request.url).searchParams.get('s') || '';
  if (s !== await sign(env.LINK_SECRET, key)) return new Response('Link not valid', { status: 403 });
  const obj = await env.DRAWINGS.get(key);
  if (!obj) return new Response('File not found', { status: 404 });
  const name = key.split('/').pop();
  return new Response(obj.body, { headers: {
    'content-type': obj.httpMetadata?.contentType || 'application/octet-stream',
    'content-disposition': `attachment; filename="${name.replace(/"/g, '')}"`,
    'x-robots-tag': 'noindex', 'cache-control': 'private, no-store' } });
}

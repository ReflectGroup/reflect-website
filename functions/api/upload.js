// Fee proposal drawing upload (Cloudflare Pages Function).
// Needs, in Cloudflare Pages > reflect-website > Settings:
//   R2 bucket binding  DRAWINGS        -> bucket "reflect-drawings"
//   Secret             TURNSTILE_SECRET -> Turnstile widget secret key
//   Secret             LINK_SECRET      -> any long random string (signs the download links)
const MAX_TOTAL = 95 * 1024 * 1024;   // Cloudflare caps a request at 100 MB on the free plan
const OK_EXT = /\.(pdf|dwg|dxf|zip|rar|7z|xlsx?|docx?|csv|jpe?g|png|tiff?|ifc|rvt)$/i;

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export async function onRequestPost({ request, env }) {
  if (!env.DRAWINGS || !env.TURNSTILE_SECRET || !env.LINK_SECRET) return json({ error: 'Upload is not set up yet.' }, 503);
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_TOTAL) return json({ error: 'The files are larger than 95 MB in total. Please send a file-sharing link instead.' }, 413);

  const form = await request.formData();
  const token = form.get('cf-turnstile-response');
  const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token || '', remoteip: request.headers.get('CF-Connecting-IP') || '' })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (!v.success) return json({ error: 'The spam check failed. Please reload the page and try again.' }, 403);

  const files = form.getAll('files').filter(f => f && typeof f === 'object' && f.size > 0);
  if (!files.length) return json({ error: 'No files received.' }, 400);
  if (files.length > 40) return json({ error: 'Please send no more than 40 files, or zip them first.' }, 400);

  const folder = new Date().toISOString().slice(0, 10) + '-' + crypto.randomUUID().slice(0, 8);
  const origin = new URL(request.url).origin;
  const links = [];
  for (const f of files) {
    const name = (f.name || 'file').replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    if (!OK_EXT.test(name)) return json({ error: `"${name}" is not a drawing or document file.` }, 415);
    const key = `${folder}/${name}`;
    await env.DRAWINGS.put(key, f.stream(), { httpMetadata: { contentType: f.type || 'application/octet-stream' } });
    const s = await sign(env.LINK_SECRET, key);
    links.push({ name, size: f.size, url: `${origin}/api/drawing/${encodeURI(key)}?s=${s}` });
  }
  return json({ links });
}

importScripts('config.js', 'fila.js');
const CACHE = 'fichas-v4';
const ARQUIVOS = ['./', 'index.html', 'app.js', 'config.js', 'fila.js', 'qualidade.js', 'manifest.webmanifest', 'icone3-192.png', 'icone3-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Abre do celular na hora e atualiza a cópia para a próxima vez.
  e.respondWith(caches.open(CACHE).then(async c => {
    const salvo = await c.match(e.request, { ignoreSearch: true });
    const rede = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (salvo) { e.waitUntil(rede.catch(() => {})); return salvo; }
    return rede;
  }));
});
self.addEventListener('sync', e => {
  if (e.tag !== 'enviar') return;
  e.waitUntil((async () => {
    const avisar = async m => { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(m); };
    const r = await self.Fila.enviarTudo(avisar, true);
    await avisar({ tipo: 'fim', resultado: r });
    if (r === 'rede') throw new Error('Sem conexão: o Android tenta de novo depois.');
  })());
});

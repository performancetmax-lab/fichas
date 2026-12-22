// Fila de fotos guardada no celular. Usada pela página e pelo envio em segundo plano.
(function (g) {
  const GIROS = [0, 90, 270, 180];
  let banco;
  function abrir() {
    return banco || (banco = new Promise((ok, erro) => {
      const r = indexedDB.open('fichas-tmax', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('fila', { keyPath: 'id' });
        r.result.createObjectStore('historico', { keyPath: 'id' });
        r.result.createObjectStore('config');
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { banco = null; erro(r.error); };
    }));
  }
  async function op(loja, modo, f) {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const t = db.transaction(loja, modo), r = f(t.objectStore(loja));
      t.oncomplete = () => ok(r && r.result);
      t.onerror = t.onabort = () => erro(t.error);
    });
  }
  const pendentes = async () => (await op('fila', 'readonly', s => s.getAll())).sort((a, b) => a.capturada < b.capturada ? -1 : 1);
  const historico = async () => (await op('historico', 'readonly', s => s.getAll())).sort((a, b) => a.quando < b.quando ? 1 : -1);
  const config = k => op('config', 'readonly', s => s.get(k));
  const gravarConfig = (k, v) => op('config', 'readwrite', s => s.put(v, k));
  const guardar = x => op('fila', 'readwrite', s => s.put(x));

  async function base64(blob) {
    const b = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return btoa(s);
  }

  async function girar(blob, graus) {
    if (!graus) return blob;
    const img = await createImageBitmap(blob), deLado = graus % 180 !== 0;
    const c = new OffscreenCanvas(deLado ? img.height : img.width, deLado ? img.width : img.height), x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2); x.rotate(graus * Math.PI / 180); x.drawImage(img, -img.width / 2, -img.height / 2);
    img.close();
    for (const q of [0.88, 0.75, 0.6]) {
      const b = await c.convertToBlob({ type: 'image/jpeg', quality: q });
      if (b.size <= 1900000 || q === 0.6) return b;
    }
  }

  async function chamar(dados) {
    const corte = new AbortController(), t = setTimeout(() => corte.abort(), 120000);
    try {
      // text/plain evita a checagem prévia do navegador, que o Apps Script não responde.
      const r = await fetch(g.ENDERECO_SCRIPT, { method: 'POST', body: JSON.stringify(dados), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: corte.signal });
      return JSON.parse(await r.text());
    } catch (e) {
      return { ok: false, erro: 'rede', mensagem: 'Sem conexão com o Drive.' };
    } finally { clearTimeout(t); }
  }

  async function enviarUma(f, pin, avisar) {
    f.passo = f.passo || 0;
    for (;;) {
      const final = f.passo >= GIROS.length;
      const foto = await base64(await girar(f.foto, final ? 0 : GIROS[f.passo]));
      const r = await chamar({ acao: 'foto', pin, id: f.id, foto, capturada: f.capturada, nota: f.nota, baixa: f.baixa, codigos: f.codigos, final, falhas: f.falhas || 0 });
      if (r.ok && r.girar) { f.passo++; await guardar(f); continue; }
      if (r.ok && r.situacao) {
        // Só aqui, com a confirmação do Drive, a foto sai do celular.
        const h = { id: f.id, quando: new Date().toISOString(), situacao: r.situacao, arquivo: r.arquivo, pasta: r.pasta, motivo: r.motivo };
        const db = await abrir();
        await new Promise((ok, erro) => {
          const t = db.transaction(['fila', 'historico'], 'readwrite');
          t.objectStore('historico').put(h); t.objectStore('fila').delete(f.id);
          t.oncomplete = ok; t.onerror = t.onabort = () => erro(t.error);
        });
        avisar({ tipo: 'resultado', item: h });
        return 'ok';
      }
      if (r.erro === 'temporario') f.falhas = (f.falhas || 0) + 1;
      f.erro = r.mensagem || 'O Drive não respondeu.';
      f.tentativas = (f.tentativas || 0) + 1;
      f.proxima = Date.now() + Math.min(900000, 15000 * Math.pow(2, f.tentativas - 1));
      await guardar(f);
      return r.erro || 'rede';
    }
  }

  // Um envio por vez, mesmo com a página e o segundo plano ativos juntos.
  function enviarTudo(avisar, agora) {
    avisar = avisar || (() => {});
    return navigator.locks.request('envio', { ifAvailable: true }, async trava => {
      if (!trava) return 'ocupado';
      const pin = await config('pin');
      if (!pin) return 'pin';
      let fim = 'ok';
      for (const f of await pendentes()) {
        if (!agora && f.proxima > Date.now()) { fim = 'espera'; continue; }
        avisar({ tipo: 'enviando', id: f.id });
        const r = await enviarUma(f, pin, avisar);
        if (r === 'pin') { await gravarConfig('pin', ''); return 'pin'; }
        if (r === 'rede') return 'rede';
        if (r !== 'ok') fim = r;
      }
      const velhos = (await historico()).slice(40);
      for (const v of velhos) await op('historico', 'readwrite', s => s.delete(v.id));
      return fim;
    });
  }
  g.Fila = { pendentes, historico, config, gravarConfig, guardar, enviarTudo, chamar };
})(self);

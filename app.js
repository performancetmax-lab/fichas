const $ = id => document.getElementById(id);
const MAX_TENTATIVAS = 3, LADO_MAX = 3200, TAM_MAX = 1900000;
const TEXTO = {
  vazia: 'Não encontrei a ficha. Enquadre a folha inteira.',
  escura: 'A foto ficou escura. Procure mais luz ou ligue a luz do celular.',
  foco: 'A foto ficou tremida ou fora de foco. Firme o celular e espere focar.',
  reflexo: 'Há reflexo na folha. Mude um pouco a posição.'
};
let fluxo = null, tentativas = [], ocupado = false, relogio;

function mostrar(tela) {
  ['telaCamera', 'telaRepetir', 'telaLista', 'telaPin'].forEach(t => $(t).hidden = t !== tela);
  if (tela === 'telaCamera') ligarCamera(); else desligarCamera();
}
function avisar(texto, tipo) {
  const a = $('aviso'); a.textContent = texto; a.className = tipo || ''; a.hidden = false;
  clearTimeout(relogio); relogio = setTimeout(() => a.hidden = true, tipo === 'atencao' ? 9000 : 6000);
}

/* ---------- câmera ---------- */
let ligando = false;
async function ligarCamera() {
  if (fluxo || ligando) return;
  ligando = true; $('disparo').disabled = true;
  try {
    fluxo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    $('video').srcObject = fluxo;
    await $('video').play();
    const cap = fluxo.getVideoTracks()[0].getCapabilities?.() || {};
    $('luz').hidden = !cap.torch; $('luz').setAttribute('aria-pressed', 'false');
  } catch (e) {
    desligarCamera();
    $('dica').textContent = 'Câmera bloqueada no navegador. Toque no botão para usar a câmera do celular.';
  }
  ligando = false;
  if ($('telaCamera').hidden || document.hidden) desligarCamera();
  $('disparo').disabled = false;
}
function desligarCamera() {
  if (fluxo) fluxo.getTracks().forEach(t => t.stop());
  fluxo = null; $('video').srcObject = null;
}
$('luz').onclick = async () => {
  const ligar = $('luz').getAttribute('aria-pressed') !== 'true';
  try { await fluxo.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: ligar }] }); $('luz').setAttribute('aria-pressed', String(ligar)); } catch (e) {}
};
async function capturar() {
  const trilha = fluxo.getVideoTracks()[0];
  if (window.ImageCapture) {
    try {   // foto na resolução cheia do sensor
      const blob = await Promise.race([new ImageCapture(trilha).takePhoto(), new Promise((_, n) => setTimeout(() => n(new Error('demorou')), 6000))]);
      return await createImageBitmap(blob);
    } catch (e) { console.warn(e); }
  }
  return createImageBitmap($('video'));
}

/* ---------- foto ---------- */
function reduzir(img, lado) {
  const k = Math.min(1, lado / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const x = c.getContext('2d', { willReadFrequently: lado < 2000 }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
async function lerCodigos(img) {
  if (!('BarcodeDetector' in window)) return [];
  try {
    const leitor = new BarcodeDetector({ formats: ['ean_13'] }), achados = [], W = img.width, H = img.height, perto = Math.max(W, H) * 0.03;
    const partes = [[0, 0, W, H]], nx = W > H ? 3 : 2, ny = W > H ? 2 : 3;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const w = W / nx * 1.3, h = H / ny * 1.3;
      partes.push([Math.min(i * W / nx, W - w), Math.min(j * H / ny, H - h), w, h].map(v => Math.max(0, Math.floor(v))));
    }
    for (const [x, y, w, h] of partes) {
      const parte = await createImageBitmap(img, x, y, w, h);
      for (const b of await leitor.detect(parte)) {
        const cx = x + b.boundingBox.x + b.boundingBox.width / 2, cy = y + b.boundingBox.y + b.boundingBox.height / 2;
        if (!achados.some(a => a.c === b.rawValue && Math.hypot(a.cx - cx, a.cy - cy) < perto)) achados.push({ c: b.rawValue, cx, cy });
      }
      parte.close();
    }
    return achados.map(a => a.c);
  } catch (e) { return []; }
}
async function preparar(img) {
  const p = reduzir(img, 1600), d = p.getContext('2d').getImageData(0, 0, p.width, p.height).data, cinza = new Uint8Array(p.width * p.height);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) cinza[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
  const q = Qualidade.avaliar(cinza, p.width, p.height);
  const codigos = await lerCodigos(img), c = reduzir(img, LADO_MAX);
  let foto;
  for (const k of [0.92, 0.85, 0.75, 0.6, 0.45]) { foto = await new Promise(ok => c.toBlob(ok, 'image/jpeg', k)); if (foto.size <= TAM_MAX) break; }
  img.close();
  return { foto, q, codigos };
}
async function processar(img) {
  const t = await preparar(img);
  tentativas.push(t);
  if (t.q.ok) return guardarFoto(t, false);
  if (tentativas.length >= MAX_TENTATIVAS) {
    return guardarFoto(tentativas.reduce((a, b) => b.q.nota >= a.q.nota ? b : a), true);
  }
  $('motivo').textContent = TEXTO[t.q.problemas[0]];
  $('contagem').textContent = `Foto ${tentativas.length} de ${MAX_TENTATIVAS}. Depois da terceira, fica a melhor.`;
  URL.revokeObjectURL($('previa').src); $('previa').src = URL.createObjectURL(t.foto);
  mostrar('telaRepetir');
}
async function guardarFoto(t, baixa) {
  const novoId = crypto.randomUUID();
  try {
    await Fila.guardar({ id: novoId, foto: t.foto, capturada: new Date().toISOString(), nota: t.q.nota, baixa, codigos: t.codigos });
  } catch (e) {
    tentativas.pop();
    return avisar('Sem espaço no celular para guardar a foto. Libere espaço e tente de novo.', 'atencao');
  }
  tentativas = [];
  avisar(baixa ? 'Ficou a melhor das 3 fotos. Enviando para o Drive…' : 'Foto boa! Enviando para o Drive…', baixa ? 'atencao' : 'bom');
  mostrar('telaCamera');
  await atualizar();
  agendar(); enviar(true);
}
$('disparo').onclick = async () => {
  if (ocupado) return;
  if (!fluxo) return $('arquivo').click();
  ocupado = true; $('disparo').disabled = true; $('dica').textContent = 'Avaliando a foto… mantenha o app aberto';
  try { await processar(await capturar()); }
  catch (e) { console.error(e); avisar('Não consegui bater a foto. Tente de novo.', 'atencao'); }
  ocupado = false; $('disparo').disabled = false; $('dica').innerHTML = 'Título para cima e folha <b>toda preenchida</b>';
};
$('arquivo').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || ocupado) return;
  ocupado = true;
  try { await processar(await createImageBitmap(f)); } catch (x) { avisar('Não consegui abrir essa foto.', 'atencao'); }
  ocupado = false;
};
$('repetir').onclick = () => mostrar('telaCamera');
$('cancelar').onclick = () => { tentativas = []; mostrar('telaCamera'); };

/* ---------- envio ---------- */
function agendar() {
  navigator.serviceWorker?.ready.then(r => r.sync?.register('enviar')).catch(() => {});
}
function receber(m) {
  if (m.tipo === 'resultado') {
    const h = m.item;
    if (h.situacao === 'arquivada') avisar('Arquivada: ' + h.arquivo, 'bom');
    else if (h.situacao === 'duplicada') avisar(h.motivo, 'atencao');
    else avisar('Foi para “A conferir”. ' + h.motivo, 'atencao');
  }
  if (m.tipo === 'fim' && m.resultado === 'pin') pedirPin('O PIN mudou. Digite o novo.');
  atualizar();
}
async function enviar(agora) {
  const r = await Fila.enviarTudo(receber, agora);
  receber({ tipo: 'fim', resultado: r });
  return r;
}
async function atualizar() {
  const p = await Fila.pendentes(), b = $('abrirLista');
  b.hidden = !$('telaPin').hidden;
  b.className = 'fila' + (p.length ? ' pend' : '');
  b.textContent = p.length ? p.length + (p.length > 1 ? ' pendentes' : ' pendente') : 'Envios';
  if ($('telaLista').hidden) return;
  $('enviarAgora').hidden = !p.length;
  const ul = $('lista'); ul.textContent = '';
  const linha = (classe, titulo, sub) => {
    const li = document.createElement('li'), s = document.createElement('strong'), m = document.createElement('small');
    li.className = classe; s.textContent = titulo; m.textContent = sub; li.append(s, m); ul.append(li);
  };
  const hora = d => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  p.forEach(x => linha('espera', 'Aguardando envio', `Foto de ${hora(x.capturada)}. ${x.erro || ''}`));
  (await Fila.historico()).forEach(x => linha(x.situacao === 'arquivada' ? 'ok' : x.situacao,
    { arquivada: 'Arquivada', conferir: 'A conferir', duplicada: 'Duplicada' }[x.situacao], `${hora(x.quando)} · ${x.arquivo}${x.motivo ? ' · ' + x.motivo : ''}`));
  if (!ul.children.length) linha('', 'Nenhum envio ainda', 'As fotos enviadas aparecem aqui.');
}
$('abrirLista').onclick = () => { if (ocupado) return; mostrar('telaLista'); atualizar(); };
$('voltar').onclick = () => { mostrar(tentativas.length ? 'telaRepetir' : 'telaCamera'); };
$('enviarAgora').onclick = async () => {
  $('enviarAgora').disabled = true;
  const r = await enviar(true);
  if (r === 'rede') avisar('Ainda sem conexão. As fotos continuam guardadas.', 'atencao');
  if (r === 'ocupado') avisar('O envio já está em andamento.');
  $('enviarAgora').disabled = false;
};

/* ---------- PIN ---------- */
function pedirPin(texto) { $('erroPin').textContent = texto || ''; mostrar('telaPin'); atualizar(); $('pin').focus(); }
$('telaPin').onsubmit = async e => {
  e.preventDefault();
  const pin = $('pin').value.trim();
  if (!pin) return;
  $('entrar').disabled = true; $('erroPin').textContent = 'Verificando…';
  const r = await Fila.chamar({ acao: 'teste', pin });
  $('entrar').disabled = false;
  if (!r.ok) { $('erroPin').textContent = r.erro === 'rede' ? 'Sem resposta do Drive. Confira a internet e o endereço no config.js.' : r.mensagem; return; }
  await Fila.gravarConfig('pin', pin); $('pin').value = ''; $('erroPin').textContent = '';
  mostrar('telaCamera'); await atualizar(); enviar(true);
};

/* ---------- início ---------- */
navigator.serviceWorker?.register('sw.js').catch(console.warn);
navigator.serviceWorker?.addEventListener('message', e => receber(e.data));
navigator.storage?.persist?.();
addEventListener('online', () => enviar(true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return desligarCamera();
  if (!$('telaCamera').hidden) ligarCamera();
  enviar();
});
setInterval(() => { if (!document.hidden) Fila.pendentes().then(p => p.length && enviar()); }, 20000);
(async () => {
  if (!/^https?:\/\//.test(self.ENDERECO_SCRIPT || '')) { pedirPin('Falta colar o endereço do script no arquivo config.js.'); $('entrar').disabled = true; return; }
  if (await Fila.config('pin')) { mostrar('telaCamera'); await atualizar(); enviar(true); } else pedirPin();
})();

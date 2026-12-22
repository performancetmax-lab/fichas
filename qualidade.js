// Avalia foco, luz e reflexo. Recebe tons de cinza (0-255), largura e altura.
(function (g) {
  // Limites calibrados com as fichas de dezembro/2026. Aumentar FOCO_MIN deixa o app mais exigente.
  const L = { FOCO_MIN: 0.60, FOCO_BOM: 0.80, LUZ_MIN: 105, LUZ_BOA: 150, REFLEXO_MAX: 0.04 };

  function nitidez(p, w, x0, y0, x1, y1) {
    // Compara a imagem com uma versão borrada dela: quem já está borrada quase não muda.
    let sh = 0, rh = 0, sv = 0, rv = 0, min = 255, max = 0;
    for (let y = y0 + 5; y < y1 - 5; y += 2) for (let x = x0 + 5; x < x1 - 5; x++) {
      const i = y * w + x, v = p[i];
      if (v < min) min = v; if (v > max) max = v;
      const dh = Math.abs(v - p[i - 1]), bh = Math.abs(p[i + 4] - p[i - 5]) / 9;
      const dv = Math.abs(v - p[i - w]), bv = Math.abs(p[i + 4 * w] - p[i - 5 * w]) / 9;
      sh += dh; sv += dv; rh += Math.max(0, dh - bh); rv += Math.max(0, dv - bv);
    }
    // Foto tremida borra só uma direção: vale a pior das duas.
    return { contraste: max - min, valor: sh && sv ? Math.min(rh / sh, rv / sv) : 0 };
  }

  function avaliar(p, w, h) {
    const NX = 8, NY = 10, blocos = [];
    let estourados = 0;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const x0 = Math.floor(i * w / NX), x1 = Math.floor((i + 1) * w / NX), y0 = Math.floor(j * h / NY), y1 = Math.floor((j + 1) * h / NY);
      const b = nitidez(p, w, x0, y0, x1, y1);
      blocos.push(b);
      let br = 0, n = 0;
      for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) { n++; if (p[y * w + x] >= 253) br++; }
      if (br / n > 0.6 && b.contraste < 130) estourados++;
    }
    const comTexto = blocos.filter(b => b.contraste > 60).sort((a, b) => a.valor - b.valor);
    // 30º percentil: uma parte borrada da folha já reprova.
    const foco = comTexto.length >= 6 ? comTexto[Math.floor(comTexto.length * 0.3)].valor : 0;
    const hist = new Uint32Array(256); let n = 0;
    for (let i = 0; i < p.length; i += 7) { hist[p[i]]++; n++; }
    let ac = 0, papel = 255; for (let v = 255; v >= 0; v--) { ac += hist[v]; if (ac >= n * 0.25) { papel = v; break; } }
    const reflexo = estourados / blocos.length;
    const f = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));
    const nota = Math.round(60 * f(foco, 0.3, L.FOCO_BOM) + 20 * f(papel, 50, L.LUZ_BOA) + 20 * (1 - f(reflexo, 0, 0.25)));
    const problemas = [];
    if (papel < L.LUZ_MIN) problemas.push('escura');
    if (comTexto.length < 6) problemas.push('vazia');
    else if (foco < L.FOCO_MIN) problemas.push('foco');
    if (reflexo > L.REFLEXO_MAX) problemas.push('reflexo');
    return { ok: !problemas.length, problemas, nota, foco: +foco.toFixed(3), papel, reflexo: +reflexo.toFixed(3) };
  }
  g.Qualidade = { avaliar, LIMITES: L };
})(typeof self !== 'undefined' ? self : globalThis);

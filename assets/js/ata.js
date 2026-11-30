// ─────────────────────────────────────────────────────────────
//  ata.js — aba "ATA" do painel do admin
//
//  O Vitor preenche a reunião (cliente, data, pontos discutidos e
//  próximos passos) e baixa um PDF no visual VHG para mandar ao
//  cliente por WhatsApp ou e-mail.
//
//  PRIVACIDADE: nada é enviado ao Supabase nem a servidor algum.
//  O PDF é montado aqui no navegador e vai para a pasta Downloads.
//  Enquanto ele escreve, um rascunho fica guardado só neste
//  navegador (localStorage), para não perder o texto se a página
//  fechar no meio da reunião. "Nova ATA" apaga o rascunho.
// ─────────────────────────────────────────────────────────────
window.VHG_ATA = (function () {
  "use strict";

  var CHAVE = "vhg-ata-rascunho";
  var LIBS = { jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js" };
  var FONTES = {
    "Archivo|normal": "assets/marca/fontes/Archivo-Regular.ttf",
    "Archivo|bold": "assets/marca/fontes/Archivo-SemiBold.ttf",
    "Newsreader|normal": "assets/marca/fontes/Newsreader72pt-Light.ttf",
    "Newsreader|italic": "assets/marca/fontes/Newsreader72pt-LightItalic.ttf"
  };
  var RESP = ["", "Vitor", "Cliente", "Vitor e cliente"];

  var el, opcoes = {}, nomesClientes = [], estado = carregarRascunho() || novaAta();

  function hojeISO() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function novaAta() { return { cliente: "", data: hojeISO(), formato: "presencial", participantes: "", pontos: "", passos: [{ texto: "", resp: "", prazo: "" }] }; }
  function esc(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function dataBR(iso) { if (!iso) return ""; var p = iso.split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function dataExtenso(iso) { if (!iso) return ""; var p = iso.split("-"); return Number(p[2]) + " de " + MESES[Number(p[1]) - 1] + " de " + p[0]; }

  // ── Rascunho (só neste navegador) ────────────────────────────
  function carregarRascunho() {
    try { var r = JSON.parse(localStorage.getItem(CHAVE) || "null"); if (r && Array.isArray(r.passos)) return r; } catch (e) { }
    return null;
  }
  var timer = null;
  function salvarRascunho() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch (e) { }
      aviso("Rascunho salvo neste navegador.");
    }, 500);
  }
  function apagarRascunho() { clearTimeout(timer); try { localStorage.removeItem(CHAVE); } catch (e) { } }
  function vazio() { return !estado.cliente.trim() && !estado.pontos.trim() && !estado.participantes.trim() && !estado.passos.some(function (p) { return p.texto.trim(); }); }

  // ── Tela ─────────────────────────────────────────────────────
  var I = {
    file: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
    down: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5"/><path d="M5 20h14"/></svg>',
    lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="3"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
    x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    mais: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
  };

  function linhaPasso(p, i) {
    return '<div class="ata-passo" data-i="' + i + '">' +
      '<span class="ata-passo-n">' + (i + 1) + '</span>' +
      '<div class="ata-passo-campos">' +
        '<textarea class="input ata-passo-tx" rows="1" data-passo="texto" placeholder="O que precisa ser feito" aria-label="Próximo passo ' + (i + 1) + '">' + esc(p.texto) + '</textarea>' +
        '<div class="ata-passo-meta">' +
          '<label><span>Quem</span><select class="input" data-passo="resp">' + RESP.map(function (r) { return '<option value="' + esc(r) + '"' + (p.resp === r ? " selected" : "") + ">" + (r || "—") + "</option>"; }).join("") + '</select></label>' +
          '<label><span>Prazo</span><input type="date" class="input" data-passo="prazo" value="' + esc(p.prazo) + '"></label>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="ata-remover" data-remover="' + i + '" aria-label="Remover este passo">' + I.x + '</button>' +
    '</div>';
  }

  function render() {
    if (!el) return;
    el.innerHTML =
      '<div class="ata">' +
      '<div class="ata-principal">' +
        '<div class="card ata-form">' +
          '<div class="ata-topo"><div><div class="eyebrow">ATA DE REUNIÃO</div><div class="ata-tit">O que foi conversado</div></div></div>' +
          '<div class="ata-grade">' +
            '<label class="campo ata-cliente"><span>Cliente</span><input class="input" id="ata-cliente" list="ata-lista-clientes" autocomplete="off" placeholder="Nome do cliente" value="' + esc(estado.cliente) + '">' +
              '<datalist id="ata-lista-clientes">' + nomesClientes.map(function (n) { return '<option value="' + esc(n) + '">'; }).join("") + '</datalist></label>' +
            '<label class="campo"><span>Data</span><input type="date" class="input" id="ata-data" value="' + esc(estado.data) + '"></label>' +
          '</div>' +
          '<div class="campo"><span>Reunião</span><div class="ata-formato" role="radiogroup">' +
            ["presencial", "online"].map(function (f) { return '<button type="button" role="radio" aria-checked="' + (estado.formato === f) + '" class="ext-pill' + (estado.formato === f ? " on" : "") + '" data-formato="' + f + '">' + f.toUpperCase() + "</button>"; }).join("") +
          '</div></div>' +
          '<label class="campo"><span>Participantes <i>(opcional)</i></span><input class="input" id="ata-participantes" placeholder="Ex.: Ana e Pedro, Vitor" value="' + esc(estado.participantes) + '"></label>' +
          '<label class="campo"><span>Pontos discutidos</span><textarea class="input ata-pontos" id="ata-pontos" rows="10" placeholder="Escreva ou cole aqui as anotações da reunião.\nLinhas que começam com - viram tópicos no PDF.">' + esc(estado.pontos) + '</textarea></label>' +
          '<div class="campo"><span>Próximos passos</span><div class="ata-passos" id="ata-passos">' + estado.passos.map(linhaPasso).join("") + '</div>' +
            '<button type="button" class="btn btn-linha ata-add" data-add>' + I.mais + ' ADICIONAR PASSO</button></div>' +
        '</div>' +
      '</div>' +
      '<aside class="ata-lado">' +
        '<div class="card-escuro"><div class="eyebrow cobre">GERAR A ATA</div><div class="ext-baixar">' +
          '<button type="button" class="prim" data-pdf>' + I.file + '<span class="tx"><b>Baixar ATA em PDF</b><span>No visual VHG, para o cliente</span></span>' + I.down + '</button>' +
          (opcoes.enviar ? '<button type="button" data-enviar>' + I.file + '<span class="tx"><b>Enviar para a área do cliente</b><span>O cliente baixa em Seus arquivos</span></span></button>' : "") + '</div>' +
          '<div class="ext-status" data-status role="status"></div>' +
          '<div class="ext-nota">' + I.lock + '<span>' + (opcoes.enviar ? "O PDF é criado aqui no navegador. Só fica salvo no site se você enviar para a área do cliente." : "O PDF é criado aqui no navegador e vai direto para Downloads. Nada fica salvo no site.") + '</span></div></div>' +
        '<div class="card ata-dicas"><div class="eyebrow" style="letter-spacing:.22em">COMO FUNCIONA</div><ol class="ext-passos">' +
          '<li>Preencha durante ou depois da reunião. O texto fica guardado <b>só neste navegador</b> até você começar uma nova ATA.</li>' +
          '<li>Nas reuniões online, cole as anotações da IA em <b>Pontos discutidos</b>.</li>' +
          '<li>Baixe o PDF, salve na pasta do cliente e envie por WhatsApp ou e-mail.</li></ol>' +
          '<button type="button" class="btn btn-linha ata-nova" data-nova>NOVA ATA</button></div>' +
      '</aside></div>';
    ligar();
    ajustarAlturas();
  }

  function aviso(msg, tipo) {
    var s = el && el.querySelector("[data-status]");
    if (!s) return;
    s.textContent = msg || ""; s.className = "ext-status" + (tipo ? " " + tipo : "");
  }

  function ajustarAlturas() {
    el.querySelectorAll(".ata-passo-tx, .ata-pontos").forEach(crescer);
  }
  function crescer(t) { t.style.height = "auto"; t.style.height = Math.max(46, t.scrollHeight + 2) + "px"; }

  function ligar() {
    function campo(id, chave) {
      var i = el.querySelector(id);
      i.addEventListener("input", function () { estado[chave] = i.value; salvarRascunho(); });
    }
    campo("#ata-cliente", "cliente"); campo("#ata-data", "data"); campo("#ata-participantes", "participantes"); campo("#ata-pontos", "pontos");
    el.querySelector("#ata-pontos").addEventListener("input", function (e) { crescer(e.target); });
    el.querySelectorAll("[data-formato]").forEach(function (b) {
      b.addEventListener("click", function () {
        estado.formato = b.dataset.formato; salvarRascunho();
        el.querySelectorAll("[data-formato]").forEach(function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
      });
    });
    var passos = el.querySelector("#ata-passos");
    passos.addEventListener("input", function (e) {
      var k = e.target.dataset.passo, linha = e.target.closest("[data-i]");
      if (!k || !linha) return;
      estado.passos[Number(linha.dataset.i)][k] = e.target.value;
      if (k === "texto") crescer(e.target);
      salvarRascunho();
    });
    passos.addEventListener("change", function (e) {
      var k = e.target.dataset.passo, linha = e.target.closest("[data-i]");
      if (!k || !linha) return;
      estado.passos[Number(linha.dataset.i)][k] = e.target.value; salvarRascunho();
    });
    // Enter no fim de um passo cria o próximo (Shift+Enter quebra a linha)
    passos.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.shiftKey || !e.target.classList.contains("ata-passo-tx")) return;
      e.preventDefault();
      var i = Number(e.target.closest("[data-i]").dataset.i);
      estado.passos.splice(i + 1, 0, { texto: "", resp: "", prazo: "" });
      redesenharPassos(i + 1); salvarRascunho();
    });
    passos.addEventListener("click", function (e) {
      var b = e.target.closest("[data-remover]");
      if (!b) return;
      estado.passos.splice(Number(b.dataset.remover), 1);
      if (!estado.passos.length) estado.passos.push({ texto: "", resp: "", prazo: "" });
      redesenharPassos(); salvarRascunho();
    });
    el.querySelector("[data-add]").addEventListener("click", function () {
      estado.passos.push({ texto: "", resp: "", prazo: "" });
      redesenharPassos(estado.passos.length - 1); salvarRascunho();
    });
    el.querySelector("[data-nova]").addEventListener("click", function () {
      if (!vazio() && !confirmarNova()) return;
      apagarRascunho(); estado = novaAta(); render();
      el.querySelector("#ata-cliente").focus();
    });
    el.querySelector("[data-pdf]").addEventListener("click", baixarPDF);
    var env = el.querySelector("[data-enviar]");
    if (env) env.addEventListener("click", function () { baixarPDF(true); });
  }

  // Pede a confirmação dentro da página (sem alert/confirm do navegador)
  var confirmando = false;
  function confirmarNova() {
    var b = el.querySelector("[data-nova]");
    if (confirmando) { confirmando = false; return true; }
    confirmando = true;
    b.textContent = "CLIQUE DE NOVO PARA APAGAR ESTA ATA"; b.classList.add("perigo");
    setTimeout(function () { confirmando = false; if (b.isConnected) { b.textContent = "NOVA ATA"; b.classList.remove("perigo"); } }, 4000);
    return false;
  }

  function redesenharPassos(foco) {
    var box = el.querySelector("#ata-passos");
    box.innerHTML = estado.passos.map(linhaPasso).join("");
    ajustarAlturas();
    if (foco !== undefined) { var t = box.querySelectorAll(".ata-passo-tx")[foco]; if (t) t.focus(); }
  }

  // paraCliente: em vez de baixar, abre o diálogo de envio para a área do cliente
  async function baixarPDF(paraCliente) {
    var b = el.querySelector(paraCliente === true ? "[data-enviar]" : "[data-pdf]");
    if (!estado.cliente.trim()) { aviso("Informe o nome do cliente.", "erro"); el.querySelector("#ata-cliente").focus(); return; }
    if (!estado.pontos.trim() && !estado.passos.some(function (p) { return p.texto.trim(); })) { aviso("Escreva os pontos discutidos ou algum próximo passo.", "erro"); el.querySelector("#ata-pontos").focus(); return; }
    b.disabled = true; aviso("Gerando o PDF…");
    try {
      var r = await pdf(estado);
      if (paraCliente === true) { aviso(""); await opcoes.enviar(r.blob, r.nome, estado.cliente.trim()); return; }
      baixarBlob(r.blob, r.nome);
      aviso("PDF baixado: " + r.nome + ". O texto continua aqui até você clicar em Nova ATA.", "ok");
    } catch (e) {
      console.error(e); aviso(e.message || "Não consegui gerar o PDF.", "erro");
    } finally { b.disabled = false; }
  }

  function baixarBlob(blob, nome) {
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  // ── PDF no visual VHG ─────────────────────────────────────────
  var scripts = {};
  function carregar(url) {
    if (!scripts[url]) scripts[url] = new Promise(function (ok, erro) {
      var s = document.createElement("script"); s.src = url; s.async = true; s.crossOrigin = "anonymous";
      s.onload = ok; s.onerror = function () { delete scripts[url]; erro(new Error("Não consegui carregar uma biblioteca. Verifique a internet e tente de novo.")); };
      document.head.appendChild(s);
    });
    return scripts[url];
  }
  async function base64(url) {
    var r = await fetch(url);
    if (!r.ok) throw new Error("fonte");
    var b = new Uint8Array(await r.arrayBuffer()), s = "";
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  var cacheFontes = null;
  async function fontes(doc) {
    try {
      if (!cacheFontes) {
        var ks = Object.keys(FONTES), bs = await Promise.all(ks.map(function (k) { return base64(FONTES[k]); }));
        cacheFontes = {}; ks.forEach(function (k, i) { cacheFontes[k] = bs[i]; });
      }
      Object.keys(cacheFontes).forEach(function (k) {
        var p = k.split("|"), arq = p[0] + "-" + p[1] + ".ttf";
        doc.addFileToVFS(arq, cacheFontes[k]); doc.addFont(arq, p[0], p[1]);
      });
      return { sans: "Archivo", serif: "Newsreader" };
    } catch (e) { cacheFontes = null; return { sans: "helvetica", serif: "times" }; }
  }

  var PET = [18, 59, 71], PET2 = [11, 37, 48], COB = [192, 138, 78], COB2 = [212, 155, 92], PAP = [242, 237, 228], LIN = [220, 212, 198], LIN2 = [237, 231, 220], T2 = [72, 83, 79], T3 = [107, 99, 88], T4 = [138, 129, 117];

  function nomeArquivo(a) {
    var nome = a.cliente.trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ");
    return "ATA " + (a.data || hojeISO()) + " - " + nome + ".pdf";
  }

  // Quebra os pontos discutidos em blocos: parágrafos e tópicos
  function blocos(txt) {
    var out = [], atual = null;
    String(txt || "").replace(/\r/g, "").split("\n").forEach(function (l) {
      var t = l.trim(), m = t.match(/^([-•*–]|\d{1,2}[.)])\s+(.*)$/);
      if (!t) { atual = null; return; }
      if (m) { atual = { tipo: "item", marca: /\d/.test(m[1]) ? m[1].replace(")", ".") : "•", texto: m[2], recuo: /^\s{2,}|\t/.test(l) ? 1 : 0 }; out.push(atual); return; }
      if (atual && atual.tipo === "par") { atual.texto += "\n" + t; return; }
      if (atual && atual.tipo === "item" && /^\s+/.test(l)) { atual.texto += " " + t; return; }
      atual = { tipo: "par", texto: t }; out.push(atual);
    });
    return out;
  }

  async function pdf(a) {
    await carregar(LIBS.jspdf);
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    var F = await fontes(doc);
    var W = 210, H = 297, M = 20, CW = W - 2 * M, TOPO = 24, BASE = H - 22;
    var cliente = a.cliente.trim();
    doc.setProperties({ title: "ATA de reunião · " + cliente + " · " + dataBR(a.data), author: "VHG · Planejamento Financeiro", creator: "VHG" });
    function cor(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function fundo(c) { doc.setFillColor(c[0], c[1], c[2]); }
    function traco(c) { doc.setDrawColor(c[0], c[1], c[2]); }
    function fonte(f, s, estilo) { doc.setFont(f, estilo || "normal"); doc.setFontSize(s); }
    function espacado(txt, x, y, esp, alinhar) {
      var w = 0, chars = String(txt).split("");
      chars.forEach(function (ch) { w += doc.getTextWidth(ch) + esp; });
      var x0 = alinhar === "right" ? x - w + esp : x;
      chars.forEach(function (ch) { doc.text(ch, x0, y); x0 += doc.getTextWidth(ch) + esp; });
    }
    var y = 0;
    function novaPagina() { doc.addPage(); y = TOPO + 10; }
    function precisa(h) { if (y + h > BASE) novaPagina(); }
    var LH = 1.5, PT = 0.3528;
    function linhas(ls, x, tam, c) {
      // escreve linha a linha, pulando de página quando precisa
      var passo = tam * PT * LH;
      ls.forEach(function (l) { precisa(passo); fonte(F.sans, tam); cor(c || T2); doc.text(l, x, y + tam * PT); y += passo; });
    }
    function secao(rotulo, titulo) {
      precisa(26);
      traco(COB); doc.setLineWidth(0.3); doc.line(M, y - 1.1, M + 8, y - 1.1);
      fonte(F.sans, 7); cor(COB); espacado(rotulo.toUpperCase(), M + 11, y, 0.9);
      y += 7;
      fonte(F.serif, 19); cor(PET); doc.text(titulo, M, y + 4);
      y += 12;
    }

    // ── Cabeçalho da primeira página
    var hCab = 74;
    fundo(PET); doc.rect(0, 0, W, hCab, "F");
    traco([40, 80, 92]); doc.setLineWidth(0.25); doc.circle(W - 6, 6, 52, "S");
    fonte(F.serif, 17); cor(PAP); doc.text("VHG", M, 24);
    fonte(F.sans, 6); cor([200, 196, 188]); espacado("PLANEJAMENTO FINANCEIRO", M + 17, 23.6, 0.9);
    traco(COB2); doc.line(M, 39.9, M + 8, 39.9); fonte(F.sans, 7.5); cor(COB2); espacado("ATA DE REUNIÃO", M + 11, 41, 1);
    fonte(F.serif, 30); cor(PAP);
    var tl = doc.splitTextToSize(cliente, CW);
    if (tl.length > 1) { fonte(F.serif, 24); tl = doc.splitTextToSize(cliente, CW).slice(0, 2); }
    doc.text(tl, M, 53, { lineHeightFactor: 1.1 });
    fonte(F.sans, 9.5); cor([205, 205, 198]);
    var meta = [dataExtenso(a.data), a.formato === "online" ? "Reunião online" : "Reunião presencial"].filter(Boolean).join("  ·  ");
    doc.text(meta, M, hCab - 10 + (tl.length > 1 ? 3 : 0));
    y = hCab + 14;

    if (a.participantes.trim()) {
      fonte(F.sans, 6.6); cor(T4); espacado("PARTICIPANTES", M, y, 0.7);
      y += 2;
      linhas(doc.splitTextToSize(a.participantes.trim(), CW), M, 10, T2);
      y += 10;
    }

    // ── Pontos discutidos
    var bs = blocos(a.pontos);
    if (bs.length) {
      secao("Na reunião", "Pontos discutidos");
      bs.forEach(function (b) {
        if (b.tipo === "par") {
          fonte(F.sans, 10);
          linhas(doc.splitTextToSize(b.texto, CW), M, 10, T2);
          y += 3;
        } else {
          var rx = M + b.recuo * 6, tx = rx + 6;
          fonte(F.sans, 10);
          var ls = doc.splitTextToSize(b.texto, CW - (tx - M));
          precisa(10 * PT * LH);
          if (b.marca === "•") { fundo(COB); doc.circle(rx + 1.2, y + 10 * PT * 0.68, 0.75, "F"); }
          else { fonte(F.sans, 9.5, "bold"); cor(COB); doc.text(b.marca, rx, y + 10 * PT); }
          linhas(ls, tx, 10, T2);
          y += 1.6;
        }
      });
      y += 6;
    }

    // ── Próximos passos
    var ps = a.passos.filter(function (p) { return p.texto.trim(); });
    if (ps.length) {
      secao("Combinados", "Próximos passos");
      ps.forEach(function (p, i) {
        fonte(F.sans, 10);
        var ls = doc.splitTextToSize(p.texto.trim().replace(/\s*\n\s*/g, " "), CW - 22);
        var meta = [p.resp ? "Responsável: " + p.resp : "", p.prazo ? "Prazo: " + dataBR(p.prazo) : ""].filter(Boolean).join("   ·   ");
        var h = ls.length * 10 * PT * LH + (meta ? 5.5 : 0) + 9;
        if (h > BASE - TOPO - 10) h = BASE - TOPO - 10;
        precisa(h + 3);
        fundo(i % 2 ? [255, 255, 255] : [251, 249, 245]); traco(LIN2); doc.setLineWidth(0.2);
        doc.roundedRect(M, y, CW, h, 3, 3, "FD");
        // número num círculo
        fundo(PET); doc.circle(M + 8, y + 7.6, 3.4, "F");
        fonte(F.sans, 8, "bold"); cor(PAP); doc.text(String(i + 1), M + 8, y + 8.7, { align: "center" });
        var yy = y + 6.2;
        fonte(F.sans, 10); cor(PET2);
        ls.forEach(function (l) { doc.text(l, M + 16, yy + 10 * PT * 0.8); yy += 10 * PT * LH; });
        if (meta) { fonte(F.sans, 7.6); cor(T3); doc.text(meta, M + 16, yy + 3); }
        y += h + 3;
      });
      y += 4;
    }

    // ── Fecho
    precisa(22);
    traco(LIN); doc.setLineWidth(0.2); doc.line(M, y + 2, M + 40, y + 2);
    fonte(F.serif, 13); cor(PET); doc.text("Vitor Hugo Germano", M, y + 9);
    fonte(F.sans, 8); cor(T3); doc.text("Planejador financeiro · VHG", M, y + 14);

    // ── Cabeçalho e rodapé das páginas
    var total = doc.getNumberOfPages();
    for (var p = 1; p <= total; p++) {
      doc.setPage(p);
      if (p > 1) {
        fonte(F.serif, 10.5); cor(PET); doc.text("VHG", M, 13);
        fonte(F.sans, 6.3); cor(T4); espacado(("ATA DE REUNIÃO · " + dataBR(a.data)).toUpperCase(), M + 11, 12.7, 0.6);
        espacado(cliente.toUpperCase().slice(0, 48), W - M, 12.7, 0.6, "right");
      }
      traco(LIN); doc.setLineWidth(0.2); doc.line(M, H - 15, W - M, H - 15);
      fonte(F.sans, 6.6); cor(T4);
      doc.text("Vitor Hugo Germano · Planejamento Financeiro · vitorhugogermano.com.br", M, H - 10.5);
      doc.text(String(p).padStart(2, "0") + " · " + String(total).padStart(2, "0"), W - M, H - 10.5, { align: "right" });
    }
    return { blob: doc.output("blob"), nome: nomeArquivo(a) };
  }

  async function buscarClientes() {
    if (!opcoes.clientes) return;
    try {
      var ns = await opcoes.clientes();
      nomesClientes = (ns || []).filter(Boolean).sort(function (x, y) { return x.localeCompare(y, "pt-BR"); });
      var dl = el && el.querySelector("#ata-lista-clientes");
      if (dl) dl.innerHTML = nomesClientes.map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");
    } catch (e) { console.warn("ATA: não consegui carregar a lista de clientes", e); }
  }

  return {
    montar: function (alvo, o) { el = alvo; opcoes = o || {}; render(); buscarClientes(); },
    _estado: function () { return estado; },
    _pdf: pdf
  };
})();

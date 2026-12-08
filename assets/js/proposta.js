// ─────────────────────────────────────────────────────────────
//  proposta.js — aba "Proposta" do painel do admin
//
//  Depois da primeira reunião, o Vitor escolhe o serviço (Pontual,
//  Recorrente ou Patrimonial), o valor e o que está incluído entram
//  sozinhos (os mesmos textos da seção Serviços do site) e ele baixa
//  um PDF no visual VHG para mandar ao prospecto.
//  No Patrimonial ele digita o patrimônio aplicado e a taxa vem da
//  faixa. "Aplicar desconto" deixa digitar à mão o valor cobrado.
//
//  PRIVACIDADE: como na ATA, nada vai para o Supabase. Um rascunho
//  fica só neste navegador (localStorage) até "Nova proposta".
// ─────────────────────────────────────────────────────────────
window.VHG_PROPOSTA = (function () {
  "use strict";

  var CHAVE = "vhg-proposta-rascunho";
  var LIBS = { jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js" };
  var FONTES = {
    "Archivo|normal": "assets/marca/fontes/Archivo-Regular.ttf",
    "Archivo|bold": "assets/marca/fontes/Archivo-SemiBold.ttf",
    "Newsreader|normal": "assets/marca/fontes/Newsreader72pt-Light.ttf",
    "Newsreader|italic": "assets/marca/fontes/Newsreader72pt-LightItalic.ttf"
  };

  // Os três serviços, com os textos da seção Serviços do site (index.html).
  // Se um preço ou item mudar no site, mude aqui também.
  var SERVICOS = {
    pontual: {
      nome: "Planejamento Pontual", prazo: "3 meses",
      desc: "Para pessoas que tenham demandas financeiras pontuais e que querem contar com o acompanhamento de um planejador profissional.",
      itens: ["Diagnóstico inicial da situação financeira", "Relatório de análise do planejador", "Primeira proposta de possíveis melhorias",
        "Passagem por todas as etapas de planejamento", "Ajuda operacional com a Instituição Financeira", "Execução do plano"],
      total: 1020, parcelas: 3, avista: 970
    },
    recorrente: {
      nome: "Planejamento Recorrente", prazo: "12 meses",
      desc: "Para pessoas que tenham demandas financeiras recorrentes e que querem contar com o acompanhamento de um planejador profissional.",
      base: "pontual", titulo: "Tudo do Planejamento Pontual, mais:",
      itens: ["Reuniões mensais de alinhamento", "Contato ilimitado ao planejador financeiro"],
      total: 3000, parcelas: 12
    },
    patrimonial: {
      nome: "Planejamento Patrimonial", prazo: "12 meses",
      desc: "Para quem tem patrimônio a partir de R$ 300 mil e quer a carteira acompanhada de perto, com uma taxa anual sobre o patrimônio, conforme a faixa.",
      base: "recorrente", titulo: "Tudo do Planejamento Recorrente, mais:",
      itens: ["Análise econômica dos planejadores", "Acompanhamento quinzenal da carteira", "Gestão balizada pela Mont Capital Asset"],
      taxaAnual: true
    }
  };
  var FAIXAS = (window.VHG_PLANOS && window.VHG_PLANOS.FAIXAS) || [
    [300000, 500000, 1.00, "R$ 300 mil – R$ 500 mil"], [500000, 1000000, 0.80, "+ R$ 500 mil – R$ 1 milhão"],
    [1000000, 3000000, 0.70, "+ R$ 1 milhão – R$ 3 milhões"], [3000000, 5000000, 0.60, "+ R$ 3 milhões – R$ 5 milhões"], [5000000, Infinity, 0.50, "+ R$ 5 milhões"]
  ];
  function faixa(v) {
    if (!(v >= FAIXAS[0][0])) return null;
    for (var i = 0; i < FAIXAS.length; i++) if (v <= FAIXAS[i][1]) return { taxa: FAIXAS[i][2], rotulo: FAIXAS[i][3] };
    return null;
  }

  var el, opcoes = {}, nomesClientes = [], estado = carregarRascunho() || nova();

  function hojeISO() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function nova() { return { cliente: "", data: hojeISO(), servico: "", patrimonio: "", desconto: false, valorFinal: "", obs: "" }; }
  function esc(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function dataBR(iso) { if (!iso) return ""; var p = iso.split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function dataExtenso(iso) { if (!iso) return ""; var p = iso.split("-"); return Number(p[2]) + " de " + MESES[Number(p[1]) - 1] + " de " + p[0]; }
  // "1.500.000", "R$ 6.500,50", "6500" → número (ou NaN)
  function num(v) {
    var s = String(v === undefined || v === null ? "" : v).replace(/[R$\s]/g, "").trim();
    if (!s) return NaN;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    else if ((s.match(/\./g) || []).length > 1 || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    return Number(s);
  }
  function brl(v, centavos) { return "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: centavos ? 2 : 0, maximumFractionDigits: centavos ? 2 : 0 }); }
  function brlC(v) { return brl(v, Math.round(v * 100) % 100 !== 0 || v < 10000); }
  function pct(t) { return t.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%"; }

  // ── Conta do valor ───────────────────────────────────────────
  // Devolve o que aparece na tela e no PDF: valor de tabela, valor final e condições.
  function valores(e) {
    var s = SERVICOS[e.servico]; if (!s) return null;
    var r = { servico: s, tabela: null, final: null, condicoes: [], detalhe: [], unidade: "" };
    if (s.taxaAnual) {
      var p = num(e.patrimonio), f = faixa(p);
      r.unidade = " por ano";
      if (!(p > 0)) { r.falta = "Informe o patrimônio aplicado."; return r; }
      if (!f) { r.falta = "O Planejamento Patrimonial é para patrimônio a partir de R$ 300 mil."; return r; }
      r.tabela = p * f.taxa / 100;
      r.detalhe = [["Patrimônio aplicado", brl(p)], ["Faixa", f.rotulo], ["Taxa de administração", pct(f.taxa) + " ao ano"]];
    } else {
      r.tabela = s.total;
    }
    var vf = num(e.valorFinal);
    r.comDesconto = !!e.desconto && vf > 0 && Math.abs(vf - r.tabela) > 0.004;
    r.final = r.comDesconto ? vf : r.tabela;
    if (s.taxaAnual) {
      r.condicoes = ["Valor anual de " + brlC(r.final) + ", o equivalente a " + brlC(r.final / 12) + " por mês."];
    } else if (r.comDesconto) {
      r.condicoes = [s.parcelas + "x de " + brlC(r.final / s.parcelas) + ", totalizando " + brlC(r.final) + "."];
    } else {
      r.condicoes = [s.parcelas + " parcelas mensais de " + brlC(s.total / s.parcelas) + ", totalizando " + brlC(s.total) + "."];
      if (s.avista) r.condicoes.push("Ou à vista, " + brlC(s.avista) + " (5% de desconto).");
    }
    if (r.comDesconto) r.economia = r.tabela - r.final;
    return r;
  }
  function itensCompletos(s) {
    // lista do site, com o "tudo do plano anterior" por extenso para o PDF
    var grupos = [], x = s;
    while (x) { grupos.unshift({ nome: x.nome, itens: x.itens }); x = x.base ? SERVICOS[x.base] : null; }
    return grupos;
  }

  // ── Rascunho (só neste navegador) ────────────────────────────
  function carregarRascunho() {
    try { var r = JSON.parse(localStorage.getItem(CHAVE) || "null"); if (r && typeof r.cliente === "string") return Object.assign(nova(), r); } catch (e) { }
    return null;
  }
  var timer = null;
  function salvarRascunho() { clearTimeout(timer); timer = setTimeout(function () { try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch (e) { } }, 400); }
  function apagarRascunho() { clearTimeout(timer); try { localStorage.removeItem(CHAVE); } catch (e) { } }
  function vazio() { return !estado.cliente.trim() && !estado.servico && !estado.obs.trim(); }

  // ── Tela ─────────────────────────────────────────────────────
  var I = {
    file: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
    down: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5"/><path d="M5 20h14"/></svg>',
    lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="3"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>'
  };

  function render() {
    if (!el) return;
    el.innerHTML =
      '<div class="ata pr">' +
      '<div class="ata-principal">' +
        '<div class="card ata-form">' +
          '<div class="ata-topo"><div><div class="eyebrow">PROPOSTA</div><div class="ata-tit">Proposta de serviço</div></div></div>' +
          '<div class="ata-grade">' +
            '<label class="campo ata-cliente"><span>Cliente</span><input class="input" id="pr-cliente" list="pr-lista-clientes" autocomplete="off" placeholder="Nome do cliente" value="' + esc(estado.cliente) + '">' +
              '<datalist id="pr-lista-clientes">' + nomesClientes.map(function (n) { return '<option value="' + esc(n) + '">'; }).join("") + '</datalist></label>' +
            '<label class="campo"><span>Data</span><input type="date" class="input" id="pr-data" value="' + esc(estado.data) + '"></label>' +
          '</div>' +
          '<div class="campo"><span>Serviço</span><div class="pr-servicos" role="radiogroup">' +
            Object.keys(SERVICOS).map(function (k) {
              var s = SERVICOS[k];
              return '<button type="button" role="radio" aria-checked="' + (estado.servico === k) + '" class="pr-servico' + (estado.servico === k ? " on" : "") + '" data-servico="' + k + '">' +
                '<small>' + s.prazo.toUpperCase() + '</small><b>' + s.nome.replace("Planejamento ", "") + '</b><span>' + (s.taxaAnual ? "taxa anual por faixa" : brl(s.total) + " no total") + "</span></button>";
            }).join("") + '</div></div>' +
          '<div id="pr-detalhe"></div>' +
          '<label class="campo"><span>Observações <i>(opcional, aparece no PDF)</i></span><textarea class="input pr-obs" id="pr-obs" rows="3" placeholder="Ex.: início previsto para janeiro, primeira reunião presencial.">' + esc(estado.obs) + '</textarea></label>' +
        '</div>' +
      '</div>' +
      '<aside class="ata-lado">' +
        '<div class="card-escuro"><div class="eyebrow cobre">GERAR A PROPOSTA</div><div class="ext-baixar">' +
          '<button type="button" class="prim" data-pdf>' + I.file + '<span class="tx"><b>Baixar proposta em PDF</b><span>No visual VHG, para o cliente</span></span>' + I.down + '</button>' +
          '<button type="button" data-etapas>' + I.file + '<span class="tx"><b>Etapas do planejamento</b><span>PDF para mandar junto com a proposta</span></span>' + I.down + '</button></div>' +
          '<div class="ext-status" data-status role="status"></div>' +
          '<div class="ext-nota">' + I.lock + '<span>O PDF é criado aqui no navegador e vai direto para Downloads. Nada fica salvo no site.</span></div></div>' +
        '<div class="card ata-dicas"><div class="eyebrow" style="letter-spacing:.22em">COMO FUNCIONA</div><ol class="ext-passos">' +
          '<li>Escolha o serviço: o valor e o que está incluído vêm do site.</li>' +
          '<li>No <b>Patrimonial</b>, digite o patrimônio aplicado e a taxa sai da faixa.</li>' +
          '<li>Para um valor especial, marque <b>Aplicar desconto</b> e digite o valor que vai cobrar.</li></ol>' +
                    '<button type="button" class="btn btn-linha ata-nova" data-nova>NOVA PROPOSTA</button></div>' +
      '</aside></div>';
    ligar();
    detalhe();
  }

  // Parte que muda com o serviço: patrimônio, valor, desconto e itens
  function detalhe() {
    var box = el.querySelector("#pr-detalhe"), s = SERVICOS[estado.servico];
    if (!s) { box.innerHTML = '<p class="texto-apoio pr-escolha">Escolha um serviço para ver o valor e o que está incluído.</p>'; return; }
    var foco = document.activeElement && document.activeElement.id, pos = foco && document.activeElement.selectionStart;
    var v = valores(estado);
    box.innerHTML =
      (s.taxaAnual ? '<label class="campo"><span>Patrimônio aplicado</span><div class="pr-entrada"><b>R$</b><input class="input" id="pr-patrimonio" inputmode="decimal" autocomplete="off" placeholder="1.500.000" value="' + esc(estado.patrimonio) + '"></div></label>' : "") +
      '<div class="pr-valor">' +
        (v.falta ? '<div class="pr-falta">' + esc(v.falta) + "</div>" :
          '<div class="pr-valor-topo"><div><div class="r">' + (v.comDesconto ? "VALOR COM DESCONTO" : "VALOR") + '</div><div class="v">' + brlC(v.final) + '<small>' + v.unidade + "</small></div>" +
          (v.comDesconto ? '<div class="pr-de">De <s>' + brlC(v.tabela) + "</s> · " + (v.economia > 0 ? brlC(v.economia) + " de desconto" : "acima da tabela") + "</div>" : "") + "</div></div>" +
          (v.detalhe.length ? '<div class="pr-det">' + v.detalhe.map(function (d) { return "<div><span>" + d[0] + "</span><b>" + esc(d[1]) + "</b></div>"; }).join("") + "</div>" : "") +
          '<ul class="pr-cond">' + v.condicoes.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul>") +
        '<label class="cv-check pr-desc-check"><input type="checkbox" id="pr-desconto"' + (estado.desconto ? " checked" : "") + "> Aplicar desconto</label>" +
        (estado.desconto ? '<label class="campo pr-desc"><span>Valor que vai cobrar' + (s.taxaAnual ? " por ano" : " no total") + '</span><div class="pr-entrada"><b>R$</b><input class="input" id="pr-valor-final" inputmode="decimal" autocomplete="off" placeholder="' + (v.tabela ? esc(brlC(v.tabela).replace("R$ ", "")) : "") + '" value="' + esc(estado.valorFinal) + '"></div></label>' : "") +
      "</div>" +
      '<div class="pr-itens"><div class="r">O QUE ESTÁ INCLUÍDO</div><p>' + esc(s.desc) + "</p>" +
        (s.titulo ? '<div class="pr-itens-t">' + esc(s.titulo) + "</div>" : "") +
        "<ul>" + s.itens.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul></div>";
    ligarDetalhe();
    if (foco) { var f = el.querySelector("#" + foco); if (f && f !== document.activeElement) { f.focus(); try { f.setSelectionRange(pos, pos); } catch (e) { } } }
  }

  function aviso(msg, tipo) {
    var s = el && el.querySelector("[data-status]"); if (!s) return;
    s.textContent = msg || ""; s.className = "ext-status" + (tipo ? " " + tipo : "");
  }

  function ligar() {
    function campo(id, chave) { var i = el.querySelector(id); i.addEventListener("input", function () { estado[chave] = i.value; salvarRascunho(); }); }
    campo("#pr-cliente", "cliente"); campo("#pr-data", "data"); campo("#pr-obs", "obs");
    el.querySelectorAll("[data-servico]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (estado.servico !== b.dataset.servico) { estado.servico = b.dataset.servico; estado.valorFinal = ""; }
        salvarRascunho();
        el.querySelectorAll("[data-servico]").forEach(function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
        detalhe();
      });
    });
    el.querySelector("[data-etapas]").addEventListener("click", function () {
      var a = document.createElement("a");
      a.href = "assets/docs/etapas-do-planejamento-vhg.pdf"; a.download = "Etapas do planejamento - VHG.pdf";
      document.body.appendChild(a); a.click(); a.remove();
    });
    el.querySelector("[data-nova]").addEventListener("click", function () {
      if (!vazio() && !confirmarNova()) return;
      apagarRascunho(); estado = nova(); render(); el.querySelector("#pr-cliente").focus();
    });
    el.querySelector("[data-pdf]").addEventListener("click", baixarPDF);
  }
  function ligarDetalhe() {
    var p = el.querySelector("#pr-patrimonio");
    if (p) {
      p.addEventListener("input", function () { estado.patrimonio = p.value; salvarRascunho(); detalhe(); });
      p.addEventListener("blur", function () { var n = num(p.value); if (n > 0) { estado.patrimonio = n.toLocaleString("pt-BR", { maximumFractionDigits: 2 }); salvarRascunho(); detalhe(); } });
    }
    var d = el.querySelector("#pr-desconto");
    d.addEventListener("change", function () {
      estado.desconto = d.checked; salvarRascunho(); detalhe();
      if (d.checked) { var f = el.querySelector("#pr-valor-final"); if (f) f.focus(); }
    });
    var vf = el.querySelector("#pr-valor-final");
    if (vf) {
      vf.addEventListener("input", function () { estado.valorFinal = vf.value; salvarRascunho(); detalhe(); });
      vf.addEventListener("blur", function () { var n = num(vf.value); if (n > 0) { estado.valorFinal = n.toLocaleString("pt-BR", { minimumFractionDigits: Math.round(n * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 }); salvarRascunho(); detalhe(); } });
    }
  }

  var confirmando = false;
  function confirmarNova() {
    var b = el.querySelector("[data-nova]");
    if (confirmando) { confirmando = false; return true; }
    confirmando = true;
    b.textContent = "CLIQUE DE NOVO PARA APAGAR"; b.classList.add("perigo");
    setTimeout(function () { confirmando = false; if (b.isConnected) { b.textContent = "NOVA PROPOSTA"; b.classList.remove("perigo"); } }, 4000);
    return false;
  }

  async function baixarPDF() {
    var b = el.querySelector("[data-pdf]");
    if (!estado.cliente.trim()) { aviso("Informe o nome do cliente.", "erro"); el.querySelector("#pr-cliente").focus(); return; }
    if (!estado.servico) { aviso("Escolha o serviço.", "erro"); return; }
    var v = valores(estado);
    if (v.falta) { aviso(v.falta, "erro"); var p = el.querySelector("#pr-patrimonio"); if (p) p.focus(); return; }
    b.disabled = true; aviso("Gerando o PDF…");
    try {
      var r = await pdf(estado);
      baixarBlob(r.blob, r.nome);
      aviso("PDF baixado: " + r.nome + ".", "ok");
    } catch (e) { console.error(e); aviso(e.message || "Não consegui gerar o PDF.", "erro"); }
    finally { b.disabled = false; }
  }
  function baixarBlob(blob, nome) {
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  // ── PDF no visual VHG (mesmo desenho da ATA) ─────────────────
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
    var r = await fetch(url); if (!r.ok) throw new Error("fonte");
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
      Object.keys(cacheFontes).forEach(function (k) { var p = k.split("|"), arq = p[0] + "-" + p[1] + ".ttf"; doc.addFileToVFS(arq, cacheFontes[k]); doc.addFont(arq, p[0], p[1]); });
      return { sans: "Archivo", serif: "Newsreader" };
    } catch (e) { cacheFontes = null; return { sans: "helvetica", serif: "times" }; }
  }

  var PET = [18, 59, 71], PET2 = [11, 37, 48], COB = [192, 138, 78], COB2 = [212, 155, 92], PAP = [242, 237, 228], LIN = [220, 212, 198], LIN2 = [237, 231, 220], T2 = [72, 83, 79], T3 = [107, 99, 88], T4 = [138, 129, 117];

  async function pdf(a) {
    await carregar(LIBS.jspdf);
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true });
    var F = await fontes(doc);
    var W = 210, H = 297, M = 20, CW = W - 2 * M, TOPO = 24, BASE = H - 22;
    var cliente = a.cliente.trim(), v = valores(a), s = v.servico;
    doc.setProperties({ title: "Proposta · " + s.nome + " · " + cliente, author: "VHG · Planejamento Financeiro", creator: "VHG" });
    function cor(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function fundo(c) { doc.setFillColor(c[0], c[1], c[2]); }
    function traco(c) { doc.setDrawColor(c[0], c[1], c[2]); }
    function fonte(f, t, e) { doc.setFont(f, e || "normal"); doc.setFontSize(t); }
    function espacado(txt, x, y, esp, alinhar) {
      var w = 0, cs = String(txt).split(""); cs.forEach(function (ch) { w += doc.getTextWidth(ch) + esp; });
      var x0 = alinhar === "right" ? x - w + esp : x; cs.forEach(function (ch) { doc.text(ch, x0, y); x0 += doc.getTextWidth(ch) + esp; });
    }
    var y = 0, LH = 1.5, PT = 0.3528;
    function precisa(h) { if (y + h > BASE) { doc.addPage(); y = TOPO + 10; } }
    function linhas(ls, x, tam, c) { var passo = tam * PT * LH; ls.forEach(function (l) { precisa(passo); fonte(F.sans, tam); cor(c || T2); doc.text(l, x, y + tam * PT); y += passo; }); }
    function secao(rotulo, titulo) {
      precisa(26);
      traco(COB); doc.setLineWidth(0.3); doc.line(M, y - 1.1, M + 8, y - 1.1);
      fonte(F.sans, 7); cor(COB); espacado(rotulo.toUpperCase(), M + 11, y, 0.9);
      y += 7; fonte(F.serif, 19); cor(PET); doc.text(titulo, M, y + 4); y += 12;
    }

    // ── Cabeçalho
    var hCab = 74;
    fundo(PET); doc.rect(0, 0, W, hCab, "F");
    traco([40, 80, 92]); doc.setLineWidth(0.25); doc.circle(W - 6, 6, 52, "S");
    fonte(F.serif, 17); cor(PAP); doc.text("VHG", M, 24);
    fonte(F.sans, 6); cor([200, 196, 188]); espacado("PLANEJAMENTO FINANCEIRO", M + 17, 23.6, 0.9);
    traco(COB2); doc.line(M, 39.9, M + 8, 39.9); fonte(F.sans, 7.5); cor(COB2); espacado("PROPOSTA DE SERVIÇO", M + 11, 41, 1);
    fonte(F.serif, 30); cor(PAP);
    var tl = doc.splitTextToSize(cliente, CW);
    if (tl.length > 1) { fonte(F.serif, 24); tl = doc.splitTextToSize(cliente, CW).slice(0, 2); }
    doc.text(tl, M, 53, { lineHeightFactor: 1.1 });
    fonte(F.sans, 9.5); cor([205, 205, 198]);
    doc.text([s.nome, dataExtenso(a.data)].join("  ·  "), M, hCab - 10 + (tl.length > 1 ? 3 : 0));
    y = hCab + 14;

    // ── O serviço
    secao("O serviço", s.nome);
    linhas(doc.splitTextToSize(s.desc + " Duração de " + s.prazo + ".", CW), M, 10.5, T2);
    y += 8;

    // ── Investimento (caixa escura)
    var cond = v.condicoes.slice(), det = v.detalhe;
    fonte(F.sans, 9.5);
    var condLs = []; cond.forEach(function (c) { condLs = condLs.concat(doc.splitTextToSize(c, CW - 20)); });
    var hBox = 34 + (v.comDesconto ? 6 : 0) + (det.length ? 15 : 0) + condLs.length * 9.5 * PT * LH;
    precisa(hBox + 6);
    fundo(PET2); doc.roundedRect(M, y, CW, hBox, 4, 4, "F");
    var yy = y + 11;
    fonte(F.sans, 6.8); cor(COB2); espacado(v.comDesconto ? "INVESTIMENTO · CONDIÇÃO ESPECIAL" : "INVESTIMENTO", M + 10, yy, 0.9);
    yy += 12;
    fonte(F.serif, 26); cor(PAP); var tv = brlC(v.final); doc.text(tv, M + 10, yy);
    if (v.unidade) { var wv = doc.getTextWidth(tv); fonte(F.sans, 9.5); cor([190, 196, 192]); doc.text(v.unidade.trim(), M + 12 + wv, yy); }
    if (v.comDesconto) {
      yy += 6.5; fonte(F.sans, 8.5); cor([170, 180, 178]);
      var de = "De " + brlC(v.tabela) + (v.unidade ? v.unidade : ""), wd = doc.getTextWidth(de);
      doc.text(de, M + 10, yy); traco([170, 180, 178]); doc.setLineWidth(0.25); doc.line(M + 10 + doc.getTextWidth("De "), yy - 1.1, M + 10 + wd, yy - 1.1);
      if (v.economia > 0) { cor(COB2); doc.text("·  " + brlC(v.economia) + " de desconto", M + 13 + wd, yy); }
    }
    if (det.length) {
      yy += 9; var cw3 = (CW - 20) / det.length;
      det.forEach(function (d, i) {
        var x = M + 10 + i * cw3;
        fonte(F.sans, 6.2); cor([160, 170, 168]); espacado(d[0].toUpperCase(), x, yy, 0.5);
        fonte(F.sans, 9.5, "bold"); cor(PAP); doc.text(doc.splitTextToSize(d[1], cw3 - 4)[0], x, yy + 5.5);
      });
      yy += 6;
    }
    yy += 7; fonte(F.sans, 9.5); cor([214, 218, 214]);
    condLs.forEach(function (l) { doc.text(l, M + 10, yy); yy += 9.5 * PT * LH; });
    y += hBox + 12;

    // ── O que está incluído
    secao("O que está incluído", "Tudo o que você recebe");
    itensCompletos(s).forEach(function (g, gi, gs) {
      if (gs.length > 1) { precisa(12); fonte(F.sans, 6.8); cor(T4); espacado(g.nome.toUpperCase(), M, y + 2, 0.7); y += 6.5; }
      g.itens.forEach(function (it) {
        fonte(F.sans, 10); var ls = doc.splitTextToSize(it, CW - 8);
        precisa(10 * PT * LH);
        fundo(COB); doc.circle(M + 1.2, y + 10 * PT * 0.68, 0.75, "F");
        linhas(ls, M + 6, 10, T2); y += 1.4;
      });
      y += 4;
    });

    // ── Observações
    if (a.obs.trim()) {
      y += 2; secao("Observações", "Combinados");
      a.obs.trim().replace(/\r/g, "").split(/\n+/).forEach(function (p) { linhas(doc.splitTextToSize(p.trim(), CW), M, 10, T2); y += 2.5; });
      y += 4;
    }

    // ── Próximos passos
    y += 2; secao("Para começar", "Próximos passos");
    ["Você confirma a proposta comigo por WhatsApp ou e-mail.", "Você recebe o convite da área do cliente, preenche a ficha cadastral e assina o contrato on-line.", "Com o primeiro pagamento, marcamos a primeira reunião do planejamento."].forEach(function (t, i) {
      fonte(F.sans, 10); var ls = doc.splitTextToSize(t, CW - 22), h = ls.length * 10 * PT * LH + 9;
      precisa(h + 3);
      fundo(i % 2 ? [255, 255, 255] : [251, 249, 245]); traco(LIN2); doc.setLineWidth(0.2); doc.roundedRect(M, y, CW, h, 3, 3, "FD");
      fundo(PET); doc.circle(M + 8, y + h / 2, 3.4, "F"); fonte(F.sans, 8, "bold"); cor(PAP); doc.text(String(i + 1), M + 8, y + h / 2 + 1.1, { align: "center" });
      var y2 = y + 6.2; fonte(F.sans, 10); cor(PET2); ls.forEach(function (l) { doc.text(l, M + 16, y2 + 10 * PT * 0.8); y2 += 10 * PT * LH; });
      y += h + 3;
    });
    y += 6;

    // ── Fecho
    precisa(20);
    traco(LIN); doc.setLineWidth(0.2); doc.line(M, y + 2, M + 40, y + 2);
    fonte(F.serif, 13); cor(PET); doc.text("Vitor Hugo Germano", M, y + 9);
    fonte(F.sans, 8); cor(T3); doc.text("Planejador financeiro · VHG", M, y + 14);

    var total = doc.getNumberOfPages();
    for (var p = 1; p <= total; p++) {
      doc.setPage(p);
      if (p > 1) {
        fonte(F.serif, 10.5); cor(PET); doc.text("VHG", M, 13);
        fonte(F.sans, 6.3); cor(T4); espacado(("PROPOSTA · " + dataBR(a.data)).toUpperCase(), M + 11, 12.7, 0.6);
        espacado(cliente.toUpperCase().slice(0, 48), W - M, 12.7, 0.6, "right");
      }
      traco(LIN); doc.setLineWidth(0.2); doc.line(M, H - 15, W - M, H - 15);
      fonte(F.sans, 6.6); cor(T4);
      doc.text("Vitor Hugo Germano · Planejamento Financeiro · vitorhugogermano.com.br", M, H - 10.5);
      doc.text(String(p).padStart(2, "0") + " · " + String(total).padStart(2, "0"), W - M, H - 10.5, { align: "right" });
    }
    var nomeArq = "Proposta " + (a.data || hojeISO()) + " - " + cliente.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ") + ".pdf";
    return { blob: doc.output("blob"), nome: nomeArq };
  }

  async function buscarClientes() {
    if (!opcoes.clientes) return;
    try {
      var ns = await opcoes.clientes();
      nomesClientes = (ns || []).filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(function (x, y) { return x.localeCompare(y, "pt-BR"); });
      var dl = el && el.querySelector("#pr-lista-clientes");
      if (dl) dl.innerHTML = nomesClientes.map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");
    } catch (e) { console.warn("Proposta: não consegui carregar a lista de nomes", e); }
  }

  return {
    montar: function (alvo, o) { el = alvo; opcoes = o || {}; render(); buscarClientes(); },
    _estado: function () { return estado; }, _valores: valores, _pdf: pdf
  };
})();

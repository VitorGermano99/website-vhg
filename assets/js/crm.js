// ─────────────────────────────────────────────────────────────
//  crm.js — aba "CRM" do painel do admin
//
//  Substitui a planilha BASE do Vitor:
//    · Funil: Prospecção → Fechamento → Ativo → Encerrados (arrastar)
//    · Base: todas as pessoas com as perguntas de Sim/Não (clique muda)
//    · Pendências: o que falta fazer com cada cliente
//    · Oportunidades e riscos: listas automáticas a partir da base
//    · Números: quantos pagantes, ativos, recorrentes, pontuais...
//  Cada pessoa tem uma ficha com contato, história e registro.
//
//  Os dados ficam na tabela crm_clientes do Supabase (supabase/7-crm.sql),
//  que só administradores leem e escrevem.
// ─────────────────────────────────────────────────────────────
window.VHG_CRM = (function () {
  "use strict";

  var T = "crm_clientes";
  var LIBS = { exceljs: "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js" };
  var ETAPAS = [
    { id: "prospeccao", nome: "Prospecção", desc: "Conheceu o Vitor, ainda não fechou" },
    { id: "fechamento", nome: "Fechamento", desc: "Fechou: falta contrato e pagamento" },
    { id: "ativo", nome: "Ativos", desc: "Já pagou e está em consultoria" },
    { id: "encerrado", nome: "Encerrados", desc: "Terminou, cancelou ou não fechou" }
  ];
  var NOME_ETAPA = { prospeccao: "Prospecção", fechamento: "Fechamento", ativo: "Ativo", encerrado: "Encerrado" };
  var CONSULTORIA = { "": "—", pontual: "Pontual", recorrente: "Recorrente", nao_foi_cliente: "Não foi cliente" };
  var MONT = { "": "Não", xp: "Sim XP", btg: "Sim BTG" };
  // Colunas de Sim/Não, na ordem da planilha
  var CAMPOS = [
    { k: "pagante", r: "Pagante", d: "Já pagou alguma coisa" },
    { k: "contato", r: "Contato", d: "Ainda tem contato" },
    { k: "rv", r: "R.V.", d: "Renda variável" },
    { k: "mont", r: "Mont", d: "Taxa Mont (XP ou BTG)" },
    { k: "seguro", r: "Seguro", d: "Tem seguro" },
    { k: "plan_tec", r: "Plan. Tec.", d: "Planejamento técnico" },
    { k: "carteira", r: "Carteira", d: "Tem investimentos (I.R.)" },
    { k: "investors_trust", r: "Investors Trust", d: "Produto do escritório (risco)" },
    { k: "consorcio", r: "Consórcio", d: "Produto do escritório (risco)" }
  ];
  var LISTAS = [
    // Oportunidades (verde) e riscos (vermelho), como o Vitor separa
    { id: "inativos", t: "Inativos com contato", d: "Não estão ativos, mas o contato continua", f: function (p) { return p.etapa !== "ativo" && p.contato; } },
    { id: "perdi", t: "Pagantes que perdi contato", d: "Já pagaram e o contato se perdeu", f: function (p) { return p.pagante && !p.contato; } },
    { id: "seguro", t: "Seguro", f: function (p) { return p.seguro; } },
    { id: "plan_tec", t: "Plan. Tec.", f: function (p) { return p.plan_tec; } },
    { id: "carteira", t: "Com investimentos (I.R.)", f: function (p) { return p.carteira; } },
    { id: "rv", t: "R.V.", d: "Renda variável", risco: 1, f: function (p) { return p.rv; } },
    { id: "btg", t: "Taxa Mont BTG", risco: 1, f: function (p) { return p.mont === "btg"; } },
    { id: "xp", t: "Taxa Mont XP", risco: 1, f: function (p) { return p.mont === "xp"; } },
    { id: "it", t: "Investors Trust", d: "Risco: produto vendido pelo escritório", risco: 1, f: function (p) { return p.investors_trust; } },
    { id: "cons", t: "Consórcio", d: "Risco: produto vendido pelo escritório", risco: 1, f: function (p) { return p.consorcio; } }
  ];

  // Processo comercial (documento interno do Vitor), passo a passo na ficha.
  // Fica na coluna "processo" (supabase/9-processo-comercial.sql): { "3": "2026-12-08", ... }
  var PASSOS = [
    { t: "Prospecção", d: "Demanda espontânea, indicação ou geração ativa de demanda" },
    { t: "Reunião comercial", d: "Apresentar o serviço e a história do Alexandre, explicar as etapas, alinhar expectativas e apresentar valores. Depois, mandar a proposta e o PDF das etapas" },
    { t: "Follow-up comercial", d: "Se não responder, mandar a mensagem padrão", followup: true },
    { t: "Cadastro e formalização", d: "Pedir o e-mail, criar a conta no site, enviar o acesso, pedir a ficha cadastral e a assinatura do contrato" },
    { t: "Reunião de diagnóstico", d: "Agendar, fazer a reunião e preencher o diagnóstico" },
    { t: "Registro nos CRMs", d: "Completar esta ficha e registrar no Excel como backup" },
    { t: "Execução do planejamento", d: "Etapas da metodologia, reuniões, implementação e ajustes (ATA e Arquivos no painel)" },
    { t: "Encerramento", d: "Registrar todo o histórico aqui e no Excel e finalizar formalmente" }
  ];
  function msgFollowup(nome) {
    var primeiro = String(nome || "").trim().split(/\s+/)[0] || "[nome do cliente]";
    return "Olá, " + primeiro + "! Tudo bem?\n\nPassando apenas para saber se você teve a oportunidade de refletir sobre nossa conversa e se faz sentido para você prosseguirmos com o planejamento financeiro.\n\nFico à disposição para esclarecer qualquer dúvida. Caso não seja o momento ideal, fique à vontade para me dizer também.\n\nObrigado!";
  }
  function temProcesso(p) { return p && p.processo && typeof p.processo === "object"; }
  function proximoPasso(p) { for (var i = 0; i < PASSOS.length; i++) if (!p.processo[i]) return i; return -1; }

  var el, c, pessoas = [], contas = [], statusConta = {}, carregado = false, erroTabela = null;
  var ui = { vista: "funil", busca: "", filtro: "todos", verFeitas: false, lista: null, pendSel: null };

  function esc(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\(.*?\)|\*/g, " ").replace(/[^a-z0-9]+/g, " ").trim(); }
  function hoje() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function dataBR(iso) { if (!iso) return ""; var p = String(iso).slice(0, 10).split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
  function porId(id) { for (var i = 0; i < pessoas.length; i++) if (pessoas[i].id === id) return pessoas[i]; return null; }
  function abertas(p) { return (p.pendencias || []).filter(function (x) { return !x.feito; }); }
  function waLink(tel) { var d = String(tel || "").replace(/\D/g, ""); if (!d) return ""; if (d.length <= 11) d = "55" + d; return "https://wa.me/" + d; }
  function ordenarNome(a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); }

  var I = {
    wa: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3z"/></svg>',
    seta: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>',
    volta: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5m5-5-5 5 5 5"/></svg>',
    mais: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    ok: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
  };

  // ── Banco ────────────────────────────────────────────────────
  var db = {
    listar: function () { return c.from(T).select("*").order("nome"); },
    criar: function (o) { return c.from(T).insert(o).select().single(); },
    criarVarios: function (l) { return c.from(T).insert(l).select(); },
    atualizar: function (id, o) { return c.from(T).update(o).eq("id", id).select().single(); },
    apagar: function (id) { return c.from(T).delete().eq("id", id); }
  };
  function tabelaFalta(e) { return e && (e.code === "42P01" || e.code === "PGRST205" || /crm_clientes/.test(e.message || "")); }

  async function carregar() {
    var r = await db.listar();
    if (r.error) { erroTabela = r.error; carregado = true; render(); return; }
    erroTabela = null; pessoas = r.data || []; carregado = true;
    render();
    carregarContas();
  }
  // Contas do site (para ligar a pessoa à ficha e ao contrato)
  async function carregarContas() {
    try {
      var r = await Promise.all([
        c.from("perfis").select("id, nome, email, papel"),
        c.from("fichas").select("user_id, status"),
        c.from("contratos").select("user_id, assinado_em")
      ]);
      if (r[0].error) return;
      contas = (r[0].data || []).filter(function (p) { return p.papel !== "admin"; });
      statusConta = {};
      (r[1].data || []).forEach(function (f) { (statusConta[f.user_id] = statusConta[f.user_id] || {}).ficha = f.status; });
      (r[2].data || []).forEach(function (k) { (statusConta[k.user_id] = statusConta[k.user_id] || {}).contrato = k.assinado_em; });
      if (ui.vista === "funil") renderVista();
    } catch (e) { console.warn("CRM: contas do site", e); }
  }

  async function salvar(p, campos, msgErro) {
    var antes = {};
    Object.keys(campos).forEach(function (k) { antes[k] = p[k]; p[k] = campos[k]; });
    renderVista();
    var r = await db.atualizar(p.id, campos);
    if (r.error) {
      Object.keys(antes).forEach(function (k) { p[k] = antes[k]; });
      renderVista(); aviso((msgErro || "Não consegui salvar") + ": " + r.error.message, "erro");
      return false;
    }
    Object.assign(p, r.data); renderVista();
    return true;
  }

  function moverPara(p, etapa) {
    if (!p || p.etapa === etapa) return;
    var campos = { etapa: etapa, ordem: Date.now(), registro: (p.registro || []).concat([{ data: hoje(), texto: "Etapa: " + NOME_ETAPA[etapa] }]) };
    // Ao virar cliente ativo, o primeiro pagamento foi feito
    if (etapa === "ativo" && !p.pagante) campos.pagante = true;
    var saiDaProspeccao = p.etapa === "prospeccao" && etapa !== "encerrado";
    salvar(p, campos, "Não consegui mover " + p.nome).then(function (ok) {
      // fechou: agora sim é hora de cadastrar a pessoa na base
      if (ok && saiDaProspeccao) abrirFicha(p);
    });
  }

  // ── Tela ─────────────────────────────────────────────────────
  var VISTAS = [["funil", "FUNIL"], ["base", "BASE"], ["pendencias", "PENDÊNCIAS"], ["oportunidades", "OPORTUNIDADES E RISCOS"], ["numeros", "NÚMEROS"]];

  function render() {
    if (!el) return;
    if (!carregado) { el.innerHTML = '<div class="vazio-tab">Carregando o CRM…</div>'; return; }
    if (erroTabela) {
      el.innerHTML = '<div class="card crm-setup"><div class="eyebrow">CRM</div><div class="crm-setup-t">Falta criar a tabela do CRM no Supabase.</div>' +
        '<ol class="ext-passos"><li>Abra o Supabase › <b>SQL Editor</b> › <b>New query</b>.</li><li>Cole o arquivo <b>supabase/7-crm.sql</b> inteiro e clique em <b>Run</b>.</li><li>Volte aqui e recarregue a página.</li></ol>' +
        (tabelaFalta(erroTabela) ? "" : '<p class="pequeno">Erro: ' + esc(erroTabela.message) + "</p>") + "</div>";
      return;
    }
    el.innerHTML =
      '<div class="crm">' +
      '<div class="crm-topo"><div class="crm-vistas" role="tablist">' + VISTAS.map(function (v) {
        return '<button type="button" role="tab" data-vista="' + v[0] + '" class="' + (ui.vista === v[0] ? "on" : "") + '">' + v[1] + "</button>";
      }).join("") + '</div>' +
      '<div class="crm-acoes"><input type="search" class="crm-busca" data-busca placeholder="Buscar pelo nome" value="' + esc(ui.busca) + '" aria-label="Buscar pelo nome">' +
      '<button type="button" class="btn btn-petroleo crm-novo" data-novo>' + I.mais + " NOVA PESSOA</button></div></div>" +
      '<div class="crm-aviso" data-aviso role="status" hidden></div>' +
      '<div id="crm-vista"></div></div>';
    el.querySelectorAll("[data-vista]").forEach(function (b) {
      b.addEventListener("click", function () { ui.vista = b.dataset.vista; el.querySelectorAll("[data-vista]").forEach(function (x) { x.classList.toggle("on", x === b); }); renderVista(); });
    });
    el.querySelector("[data-busca]").addEventListener("input", function (e) { ui.busca = e.target.value; renderVista(); });
    el.querySelector("[data-novo]").addEventListener("click", function () { abrirFicha(null); });
    renderVista();
  }

  var avisoTimer;
  function aviso(msg, tipo) {
    var a = el && el.querySelector("[data-aviso]"); if (!a) return;
    a.textContent = msg; a.className = "crm-aviso" + (tipo ? " " + tipo : ""); a.hidden = false;
    clearTimeout(avisoTimer); avisoTimer = setTimeout(function () { a.hidden = true; }, tipo === "erro" ? 9000 : 4000);
  }

  // Prospecção é só o nome no funil: a pessoa entra na base quando fecha.
  function naBase(p) { return p.etapa !== "prospeccao"; }
  function filtradas() {
    var b = norm(ui.busca);
    return b ? pessoas.filter(function (p) { return norm(p.nome).indexOf(b) >= 0; }) : pessoas.slice();
  }

  function renderVista() {
    var v = el && el.querySelector("#crm-vista"); if (!v) return;
    var html = ui.vista === "base" ? vistaBase() : ui.vista === "pendencias" ? vistaPendencias() : ui.vista === "oportunidades" ? vistaOportunidades() : ui.vista === "numeros" ? vistaNumeros() : vistaFunil();
    v.innerHTML = html;
    ligarVista(v);
  }

  // ── Funil ────────────────────────────────────────────────────
  function cartao(p) {
    var i = ETAPAS.findIndex(function (e) { return e.id === p.etapa; }), pend = abertas(p).length, st = p.user_id && statusConta[p.user_id];
    var meta = [p.consultoria ? CONSULTORIA[p.consultoria] : "", p.origem || ""].filter(Boolean).join(" · ");
    var selos = [];
    if (temProcesso(p) && p.etapa !== "encerrado") {
      var px = proximoPasso(p);
      if (px >= 0) selos.push('<span class="crm-selo passo" title="Próximo passo do processo comercial">Passo ' + px + " · " + PASSOS[px].t + "</span>");
    }
    if (pend) selos.push('<span class="crm-selo">' + pend + (pend > 1 ? " pendências" : " pendência") + "</span>");
    if (p.investors_trust || p.consorcio) selos.push('<span class="crm-selo risco">risco</span>');
    if (p.etapa === "fechamento") {
      if (!p.user_id) selos.push('<span class="crm-selo falta">sem conta no site</span>');
      else if (st && st.contrato) selos.push('<span class="crm-selo ok">' + I.ok + " contrato assinado</span>");
      else if (st && st.ficha === "enviado") selos.push('<span class="crm-selo falta">ficha enviada · falta contrato</span>');
      else selos.push('<span class="crm-selo falta">convite enviado · falta ficha</span>');
      if (!p.pagante) selos.push('<span class="crm-selo falta">falta pagamento</span>');
    }
    // cartão compacto: nome e detalhes à esquerda, ações na mesma linha
    return '<div class="crm-card" draggable="true" data-id="' + p.id + '">' +
      '<div class="crm-card-tx"><button type="button" class="crm-card-nome" data-abrir="' + p.id + '">' + esc(p.nome) + "</button>" +
      (meta ? '<div class="crm-card-meta">' + esc(meta) + "</div>" : "") +
      (selos.length ? '<div class="crm-selos">' + selos.join("") + "</div>" : "") + "</div>" +
      '<div class="crm-card-pe">' +
        (p.telefone ? '<a class="crm-wa" href="' + waLink(p.telefone) + '" target="_blank" rel="noopener" title="Abrir no WhatsApp">' + I.wa + "</a>" : "") +
        '<span class="crm-mover">' +
          (i > 0 ? '<button type="button" data-mover="' + p.id + '" data-para="' + ETAPAS[i - 1].id + '" title="Voltar para ' + ETAPAS[i - 1].nome + '" aria-label="Voltar para ' + ETAPAS[i - 1].nome + '">' + I.volta + "</button>" : "") +
          (i < ETAPAS.length - 1 ? '<button type="button" data-mover="' + p.id + '" data-para="' + ETAPAS[i + 1].id + '" title="Mover para ' + ETAPAS[i + 1].nome + '" aria-label="Mover para ' + ETAPAS[i + 1].nome + '">' + I.seta + "</button>" : "") +
        "</span></div></div>";
  }

  function vistaFunil() {
    var lista = filtradas();
    if (!pessoas.length) return vazio();
    return '<div class="crm-funil">' + ETAPAS.map(function (e) {
      var col = lista.filter(function (p) { return p.etapa === e.id; });
      // sempre em ordem alfabética; cada coluna rola sozinha quando é longa
      col.sort(ordenarNome);
      var total = col.length;
      return '<section class="crm-col" data-col="' + e.id + '"><header><div class="crm-col-t">' + e.nome + '<span class="cont">' + total + '</span></div><div class="crm-col-d">' + e.desc + "</div></header>" +
        '<div class="crm-col-cards">' + col.map(cartao).join("") +
        (e.id === "prospeccao" ? '<form class="crm-add-rapido" data-add-rapido><input class="input" placeholder="Nome e Enter" aria-label="Nome do prospecto"><button type="submit" class="crm-add-col" aria-label="Adicionar">' + I.mais + "</button></form>" : "") +
        "</div></section>";
    }).join("") + "</div>" +
    '<p class="crm-dica">Em <b>Prospecção</b> basta o nome: a pessoa só entra na base quando fecha. Ao passar para <b>Fechamento</b>, a ficha abre para completar o cadastro. Arraste os cartões entre as colunas, ou use as setas. Ao mover alguém para <b>Ativos</b>, a pessoa passa a contar como pagante.</p>';
  }

  function vazio() {
    return '<div class="card crm-vazio"><div class="crm-setup-t">O CRM ainda está vazio.</div>' +
      '<p class="texto-apoio">Importe a planilha BASE para trazer todo mundo de uma vez, ou cadastre a primeira pessoa.</p>' +
      '<div class="crm-vazio-acoes"><button type="button" class="btn btn-petroleo" data-importar>IMPORTAR PLANILHA</button><button type="button" class="btn btn-linha" data-novo-etapa="prospeccao">NOVA PESSOA</button></div></div>';
  }

  // ── Base ─────────────────────────────────────────────────────
  var FILTROS = [
    ["todos", "Todos", function () { return true; }],
    ["ativos", "Ativos", function (p) { return p.etapa === "ativo"; }],
    ["pagantes", "Pagantes", function (p) { return p.pagante; }],
    ["recorrente", "Recorrente", function (p) { return p.consultoria === "recorrente"; }],
    ["pontual", "Pontual", function (p) { return p.consultoria === "pontual"; }],
    ["nao", "Não foi cliente", function (p) { return p.consultoria === "nao_foi_cliente"; }],
    ["funil", "Em fechamento", function (p) { return p.etapa === "fechamento"; }]
  ];
  function simNao(p, k) {
    if (k === "mont") return '<button type="button" class="crm-sn' + (p.mont ? " sim" : "") + '" data-tg="mont" data-id="' + p.id + '">' + MONT[p.mont || ""] + "</button>";
    return '<button type="button" class="crm-sn' + (p[k] ? " sim" : "") + '" data-tg="' + k + '" data-id="' + p.id + '" aria-pressed="' + !!p[k] + '">' + (p[k] ? "Sim" : "Não") + "</button>";
  }
  function vistaBase() {
    if (!pessoas.length) return vazio();
    var f = FILTROS.filter(function (x) { return x[0] === ui.filtro; })[0] || FILTROS[0];
    var lista = filtradas().filter(naBase).filter(f[2]).sort(ordenarNome);
    return '<div class="crm-base-topo"><div class="crm-filtros">' + FILTROS.map(function (x) {
      var n = filtradas().filter(naBase).filter(x[2]).length;
      return '<button type="button" class="ext-pill' + (x[0] === f[0] ? " on" : "") + '" data-filtro="' + x[0] + '">' + x[1] + ' <span class="n">' + n + "</span></button>";
    }).join("") + '</div><button type="button" class="btn btn-linha crm-imp" data-importar>IMPORTAR PLANILHA</button></div>' +
      '<div class="card crm-tab-card"><div class="crm-tab-scroll"><table class="crm-tab"><thead><tr><th>#</th><th class="nome">Nome</th><th>Etapa</th><th>Ativo</th><th>Consultoria</th>' +
      CAMPOS.map(function (x) { return '<th title="' + esc(x.d) + '">' + x.r + "</th>"; }).join("") + "</tr></thead><tbody>" +
      lista.map(function (p, i) {
        return "<tr><td class=\"n\">" + (i + 1) + '</td><td class="nome"><button type="button" data-abrir="' + p.id + '">' + esc(p.nome) + "</button></td>" +
          '<td><span class="crm-etapa e-' + p.etapa + '">' + NOME_ETAPA[p.etapa] + "</span></td>" +
          '<td><span class="crm-sn fixo' + (p.etapa === "ativo" ? " sim" : "") + '">' + (p.etapa === "ativo" ? "Sim" : "Não") + "</span></td>" +
          '<td><button type="button" class="crm-sn texto" data-tg="consultoria" data-id="' + p.id + '">' + CONSULTORIA[p.consultoria || ""] + "</button></td>" +
          CAMPOS.map(function (x) { return "<td>" + simNao(p, x.k) + "</td>"; }).join("") + "</tr>";
      }).join("") + (lista.length ? "" : '<tr><td colspan="14" class="vazio-linha">Ninguém com esse filtro.</td></tr>') +
      "</tbody></table></div></div>" +
      '<p class="crm-dica">Clique num Sim/Não para trocar. <b>Ativo</b> segue a etapa do funil. Consultoria e Mont mudam a cada clique.</p>';
  }

  // ── Pendências ───────────────────────────────────────────────
  // Caixa de tarefas: pessoas à esquerda (quem tem mais coisa aberta
  // primeiro) e, à direita, as pendências de quem foi escolhido, ou de
  // todos numa lista corrida.
  function vistaPendencias() {
    var lista = filtradas().filter(function (p) { return p.etapa === "ativo" || abertas(p).length || (ui.verFeitas && (p.pendencias || []).length); });
    lista.sort(function (a, b) { return abertas(b).length - abertas(a).length || ordenarNome(a, b); });
    var total = 0, com = 0; lista.forEach(function (p) { var n = abertas(p).length; total += n; if (n) com++; });
    var sel = ui.pendSel && lista.filter(function (p) { return p.id === ui.pendSel; })[0];
    if (!lista.length) return '<div class="vazio-tab">Nenhum cliente ativo ou pendência aberta.</div>';
    function itens(p) {
      return (p.pendencias || []).map(function (x, i) { return { x: x, i: i }; }).filter(function (o) { return ui.verFeitas || !o.x.feito; });
    }
    function linhaItem(p, o) {
      return '<li class="' + (o.x.feito ? "feito" : "") + '" data-pend-de="' + p.id + '"><label><input type="checkbox" data-check="' + o.i + '"' + (o.x.feito ? " checked" : "") + "><span>" + esc(o.x.texto) + "</span></label>" +
        '<small>' + (o.x.feito && o.x.feito_em ? "feito em " + dataBR(o.x.feito_em) : o.x.em ? "desde " + dataBR(o.x.em).slice(0, 5) : "") + "</small></li>";
    }
    var esquerda = '<nav class="card crm-px-pessoas" aria-label="Pessoas">' +
      '<button type="button" class="crm-px-p' + (sel ? "" : " on") + '" data-pend-sel=""><span>Todas as pendências</span><b>' + total + "</b></button>" +
      lista.map(function (p) {
        var n = abertas(p).length;
        return '<button type="button" class="crm-px-p' + (sel === p ? " on" : "") + (n ? "" : " zero") + '" data-pend-sel="' + p.id + '"><span>' + esc(p.nome) + "</span><b>" + (n || "✓") + "</b></button>";
      }).join("") + "</nav>";
    var direita;
    if (sel) {
      var its = itens(sel);
      direita = '<div class="card crm-px-painel"><div class="crm-px-cab"><div><div class="crm-px-nome">' + esc(sel.nome) + '</div><div class="crm-px-sub"><span class="crm-etapa e-' + sel.etapa + '">' + NOME_ETAPA[sel.etapa] + "</span> " +
        abertas(sel).length + (abertas(sel).length === 1 ? " pendência aberta" : " pendências abertas") + '</div></div><button type="button" class="btn btn-linha crm-px-ficha" data-abrir="' + sel.id + '">ABRIR FICHA</button></div>' +
        '<form class="crm-nova-pend crm-px-nova" data-nova-pend="' + sel.id + '"><input class="input" placeholder="Nova pendência para ' + esc(sel.nome.split(" ")[0]) + ' e Enter" aria-label="Nova pendência"></form>' +
        (its.length ? '<ul class="crm-checks crm-px-lista">' + its.map(function (o) { return linhaItem(sel, o); }).join("") + "</ul>" : '<p class="crm-px-vazio">Nada pendente. ✓</p>') + "</div>";
    } else {
      var comItens = lista.filter(function (p) { return itens(p).length; });
      direita = '<div class="card crm-px-painel">' + (comItens.length ? comItens.map(function (p) {
        return '<div class="crm-px-grupo"><button type="button" class="crm-px-gt" data-pend-sel="' + p.id + '">' + esc(p.nome) + " <span>" + abertas(p).length + "</span></button>" +
          '<ul class="crm-checks crm-px-lista">' + itens(p).map(function (o) { return linhaItem(p, o); }).join("") + "</ul></div>";
      }).join("") : '<p class="crm-px-vazio">Nada pendente. ✓</p>') + "</div>";
    }
    return '<div class="crm-base-topo"><div class="crm-pend-resumo"><b>' + total + "</b> " + (total === 1 ? "pendência aberta" : "pendências abertas") + " com " + com + (com === 1 ? " pessoa" : " pessoas") + "</div>" +
      '<label class="cv-check"><input type="checkbox" data-ver-feitas' + (ui.verFeitas ? " checked" : "") + "> Mostrar as concluídas</label></div>" +
      '<div class="crm-px">' + esquerda + direita + "</div>";
  }

  // ── Oportunidades e riscos ───────────────────────────────────
  // Em cima, o resumo de cada lista (clicável para filtrar). Embaixo, uma
  // linha por pessoa com as oportunidades em verde e os riscos em vermelho.
  function vistaOportunidades() {
    var lista = filtradas().filter(naBase), sel = LISTAS.filter(function (l) { return l.id === ui.lista; })[0] || null;
    function tiles(risco) {
      return '<div class="crm-ox-grupo ' + (risco ? "risco" : "oport") + '"><div class="crm-ops-sec ' + (risco ? "risco" : "oport") + '">' + (risco ? "Riscos" : "Oportunidades") + "</div><div class=\"crm-ox-tiles\">" +
        LISTAS.filter(function (l) { return !!l.risco === risco; }).map(function (l) {
          var n = lista.filter(l.f).length;
          return '<button type="button" class="crm-ox-tile' + (sel === l ? " on" : "") + '" data-op-lista="' + l.id + '" aria-pressed="' + (sel === l) + '"><b>' + n + "</b><span>" + l.t + "</span></button>";
        }).join("") + "</div></div>";
    }
    var linhas = lista.map(function (p) {
      return { p: p, op: LISTAS.filter(function (l) { return !l.risco && l.f(p); }), ri: LISTAS.filter(function (l) { return l.risco && l.f(p); }) };
    }).filter(function (x) { return sel ? sel.f(x.p) : x.op.length || x.ri.length; });
    linhas.sort(function (a, b) { return b.ri.length - a.ri.length || b.op.length - a.op.length || ordenarNome(a.p, b.p); });
    function pills(ls, cls) { return ls.map(function (l) { return '<span class="crm-ox-pill ' + cls + (sel === l ? " on" : "") + '">' + l.t + "</span>"; }).join(""); }
    return '<div class="crm-ox-topo">' + tiles(false) + tiles(true) + "</div>" +
      '<div class="crm-ox-filtro">' + (sel ? "Mostrando <b>" + linhas.length + "</b> em <b>" + sel.t + '</b><button type="button" class="link-discreto" data-op-lista="">Ver todos</button>' : "<b>" + linhas.length + "</b> pessoas com alguma oportunidade ou risco · clique num número para filtrar") + "</div>" +
      '<div class="card crm-tab-card"><div class="crm-tab-scroll"><table class="crm-tab crm-ox-tab"><thead><tr><th class="nome">Nome</th><th>Oportunidades</th><th>Riscos</th></tr></thead><tbody>' +
      linhas.map(function (x) {
        return '<tr><td class="nome"><button type="button" data-abrir="' + x.p.id + '">' + esc(x.p.nome) + "</button></td><td>" + (pills(x.op, "op") || '<span class="crm-ox-nada">—</span>') + "</td><td>" + (pills(x.ri, "ri") || '<span class="crm-ox-nada">—</span>') + "</td></tr>";
      }).join("") + (linhas.length ? "" : '<tr><td colspan="3" class="vazio-linha">Ninguém nesta lista.</td></tr>') +
      "</tbody></table></div></div>" +
      '<p class="crm-dica">Investors Trust e Consórcio são marcados na ficha de cada pessoa ou na aba Base.</p>';
  }

  // ── Números ──────────────────────────────────────────────────
  function vistaNumeros() {
    var ps = pessoas.filter(naBase), n = ps.length || 1;
    function conta(f) { return ps.filter(f).length; }
    var pag = conta(function (p) { return p.pagante; }), at = conta(function (p) { return p.etapa === "ativo"; });
    var rec = conta(function (p) { return p.consultoria === "recorrente"; }), pon = conta(function (p) { return p.consultoria === "pontual"; }), nfc = conta(function (p) { return p.consultoria === "nao_foi_cliente"; });
    var ks = [["NA BASE", ps.length, "pessoas que passaram por você"], ["PAGANTES", pag, Math.round(pag / n * 100) + "% da base", 1], ["ATIVOS HOJE", at, pag ? Math.round(at / pag * 100) + "% dos pagantes" : ""], ["NO FUNIL", pessoas.filter(function (p) { return p.etapa === "prospeccao" || p.etapa === "fechamento"; }).length, "em prospecção ou fechamento"]];
    function barras(t, linhas) {
      var max = Math.max.apply(null, linhas.map(function (l) { return l[1]; }).concat([1]));
      return '<div class="card crm-barras"><div class="crm-op-t">' + t + "</div>" + linhas.map(function (l) {
        return '<div class="crm-barra"><span class="r">' + l[0] + '</span><span class="b"><i style="width:' + (l[1] / max * 100).toFixed(1) + '%"></i></span><span class="v">' + l[1] + "</span></div>";
      }).join("") + "</div>";
    }
    return '<div class="cv-kpis crm-kpis">' + ks.map(function (k) { return '<div class="cv-kpi' + (k[3] ? " escuro" : "") + '"><div class="r">' + k[0] + '</div><div class="v">' + k[1] + '</div><div class="s">' + k[2] + "</div></div>"; }).join("") + "</div>" +
      '<div class="crm-ops">' +
      barras("Por etapa", ETAPAS.map(function (e) { return [e.nome, conta(function (p) { return p.etapa === e.id; })]; })) +
      barras("Tipo de consultoria", [["Recorrente", rec], ["Pontual", pon], ["Não foi cliente", nfc], ["Sem informação", ps.length - rec - pon - nfc]]) +
      barras("Oportunidades", LISTAS.filter(function (l) { return !l.risco; }).map(function (l) { return [l.t, conta(l.f)]; })) +
      barras("Riscos", LISTAS.filter(function (l) { return l.risco; }).map(function (l) { return [l.t, conta(l.f)]; })) +
      "</div>";
  }

  // ── Eventos da vista ─────────────────────────────────────────
  function ligarVista(v) {
    v.querySelectorAll("[data-abrir]").forEach(function (b) { b.addEventListener("click", function () { abrirFicha(porId(b.dataset.abrir)); }); });
    v.querySelectorAll("[data-mover]").forEach(function (b) { b.addEventListener("click", function () { moverPara(porId(b.dataset.mover), b.dataset.para); }); });
    v.querySelectorAll("[data-add-rapido]").forEach(function (f) {
      f.addEventListener("submit", async function (e) {
        e.preventDefault();
        var inp = f.querySelector("input"), nome = inp.value.trim(); if (!nome) return;
        inp.disabled = true;
        var o = vazia("prospeccao"); o.nome = nome; o.ordem = Date.now(); o.registro = [{ data: hoje(), texto: "Entrou no funil em Prospecção" }];
        if (pessoas.some(temProcesso)) o.processo = { 0: hoje() }; else delete o.processo;
        var r = await db.criar(o);
        if (r.error) { inp.disabled = false; aviso("Não consegui adicionar " + nome + ": " + r.error.message, "erro"); return; }
        pessoas.push(r.data); renderVista();
        var novo = el.querySelector("[data-add-rapido] input"); if (novo) novo.focus();
      });
    });
    v.querySelectorAll("[data-novo-etapa]").forEach(function (b) { b.addEventListener("click", function () { abrirFicha(null, b.dataset.novoEtapa); }); });
    v.querySelectorAll("[data-importar]").forEach(function (b) { b.addEventListener("click", abrirImportar); });
    v.querySelectorAll("[data-filtro]").forEach(function (b) { b.addEventListener("click", function () { ui.filtro = b.dataset.filtro; renderVista(); }); });
    v.querySelectorAll("[data-tg]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = porId(b.dataset.id), k = b.dataset.tg, o = {};
        if (k === "mont") o.mont = p.mont === "" ? "xp" : p.mont === "xp" ? "btg" : "";
        else if (k === "consultoria") { var ord = ["", "pontual", "recorrente", "nao_foi_cliente"]; o.consultoria = ord[(ord.indexOf(p.consultoria || "") + 1) % ord.length]; }
        else o[k] = !p[k];
        salvar(p, o);
      });
    });
    v.querySelectorAll("[data-op-lista]").forEach(function (b) { b.addEventListener("click", function () { ui.lista = b.dataset.opLista && ui.lista !== b.dataset.opLista ? b.dataset.opLista : null; renderVista(); }); });
    v.querySelectorAll("[data-pend-sel]").forEach(function (b) {
      b.addEventListener("click", function () {
        ui.pendSel = b.dataset.pendSel || null; renderVista();
        var f = el.querySelector(".crm-px-nova input"); if (f && window.innerWidth > 860) f.focus();
      });
    });
    var vf = v.querySelector("[data-ver-feitas]"); if (vf) vf.addEventListener("change", function () { ui.verFeitas = vf.checked; renderVista(); });
    v.querySelectorAll("li[data-pend-de] [data-check]").forEach(function (cb) {
      cb.addEventListener("change", function () {
        var p = porId(cb.closest("[data-pend-de]").dataset.pendDe);
        var l = (p.pendencias || []).map(function (x) { return Object.assign({}, x); }), it = l[Number(cb.dataset.check)];
        it.feito = cb.checked; if (cb.checked) it.feito_em = hoje(); else delete it.feito_em;
        salvar(p, { pendencias: l });
      });
    });
    v.querySelectorAll("form[data-nova-pend]").forEach(function (f) {
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        var p = porId(f.dataset.novaPend), inp = f.querySelector("input"), t = inp.value.trim(); if (!t || !p) return;
        salvar(p, { pendencias: (p.pendencias || []).concat([{ texto: t, feito: false, em: hoje() }]) }).then(function () {
          var novo = el.querySelector(".crm-px-nova input"); if (novo) novo.focus();
        });
      });
    });
    // arrastar e soltar entre colunas
    v.querySelectorAll(".crm-card").forEach(function (cd) {
      cd.addEventListener("dragstart", function (e) { e.dataTransfer.setData("text/plain", cd.dataset.id); e.dataTransfer.effectAllowed = "move"; cd.classList.add("arrastando"); });
      cd.addEventListener("dragend", function () { cd.classList.remove("arrastando"); });
    });
    v.querySelectorAll(".crm-col").forEach(function (col) {
      col.addEventListener("dragover", function (e) { e.preventDefault(); col.classList.add("sobre"); });
      col.addEventListener("dragleave", function (e) { if (!col.contains(e.relatedTarget)) col.classList.remove("sobre"); });
      col.addEventListener("drop", function (e) { e.preventDefault(); col.classList.remove("sobre"); moverPara(porId(e.dataTransfer.getData("text/plain")), col.dataset.col); });
    });
  }

  // ── Ficha (diálogo) ──────────────────────────────────────────
  var dlg, fichaAtual = null, rascunho = null;
  function garantirDialogo() {
    if (dlg) return dlg;
    dlg = document.createElement("dialog"); dlg.className = "crm-dlg"; dlg.setAttribute("aria-labelledby", "crm-dlg-t");
    document.body.appendChild(dlg);
    dlg.addEventListener("cancel", function () { fichaAtual = null; });
    return dlg;
  }
  function vazia(etapa) {
    return { nome: "", etapa: etapa || "prospeccao", telefone: "", email: "", origem: "", user_id: null, consultoria: "", pagante: false, contato: true, rv: false, mont: "", seguro: false,
      plan_tec: false, carteira: false, investors_trust: false, consorcio: false, risco_nota: "", historia: "", pendencias: [], registro: [], processo: {} };
  }
  function abrirFicha(p, etapa) {
    garantirDialogo();
    fichaAtual = p;
    rascunho = JSON.parse(JSON.stringify(p || vazia(etapa)));
    desenharFicha();
    if (!dlg.open) dlg.showModal();
    if (!p) dlg.querySelector('[data-f="nome"]').focus();
  }
  function desenharFicha() {
    var p = rascunho, st = p.user_id && statusConta[p.user_id];
    var contaOps = '<option value="">Sem conta no site</option>' + contas.slice().sort(function (a, b) { return String(a.nome || a.email).localeCompare(String(b.nome || b.email), "pt-BR"); })
      .map(function (k) { return '<option value="' + k.id + '"' + (p.user_id === k.id ? " selected" : "") + ">" + esc((k.nome || "Sem nome") + " · " + k.email) + "</option>"; }).join("");
    dlg.innerHTML =
      '<form method="dialog" class="crm-ficha" data-ficha novalidate>' +
      '<div class="crm-ficha-topo"><div><div class="eyebrow" style="margin-bottom:4px">' + (fichaAtual ? "FICHA NO CRM" : "NOVA PESSOA") + '</div><h2 id="crm-dlg-t">' + esc(p.nome || "Nova pessoa") + "</h2></div>" +
      '<button type="button" class="crm-fechar" data-fechar aria-label="Fechar">×</button></div>' +
      '<div class="crm-ficha-corpo">' +
        '<div class="crm-grade">' +
          '<label class="campo crm-largo"><span>Nome</span><input class="input" data-f="nome" value="' + esc(p.nome) + '" required></label>' +
          '<label class="campo"><span>Etapa</span><select class="input" data-f="etapa">' + ETAPAS.map(function (e) { return '<option value="' + e.id + '"' + (p.etapa === e.id ? " selected" : "") + ">" + NOME_ETAPA[e.id] + "</option>"; }).join("") + "</select></label>" +
          '<label class="campo"><span>Consultoria</span><select class="input" data-f="consultoria">' + Object.keys(CONSULTORIA).map(function (k) { return '<option value="' + k + '"' + ((p.consultoria || "") === k ? " selected" : "") + ">" + (k ? CONSULTORIA[k] : "Ainda não definido") + "</option>"; }).join("") + "</select></label>" +
          '<label class="campo"><span>WhatsApp</span><input class="input" data-f="telefone" inputmode="tel" value="' + esc(p.telefone) + '" placeholder="(14) 99999-9999"></label>' +
          '<label class="campo"><span>E-mail</span><input class="input" data-f="email" type="email" value="' + esc(p.email) + '"></label>' +
          '<label class="campo crm-largo"><span>Como chegou</span><input class="input" data-f="origem" value="' + esc(p.origem) + '" placeholder="Ex.: indicação da Ana, palestra na SBC, Instagram"></label>' +
          '<label class="campo crm-largo"><span>Conta no site</span><select class="input" data-f="user_id">' + contaOps + "</select>" +
            (p.user_id ? '<small class="crm-conta-st">' + (st && st.contrato ? "Contrato assinado em " + dataBR(st.contrato) : st && st.ficha === "enviado" ? "Ficha enviada, contrato ainda não assinado" : st && st.ficha ? "Ficha em andamento" : "Ainda não começou a ficha") + "</small>" : "") + "</label>" +
        "</div>" +
        blocoProcesso(p) +
        '<div class="crm-bloco"><div class="crm-bloco-t">Perguntas da base</div><div class="crm-sns">' +
          CAMPOS.map(function (x) {
            if (x.k === "mont") return '<div class="crm-sn-linha"><span>' + x.r + '<small>' + x.d + '</small></span><span class="cv-toggle">' + Object.keys(MONT).map(function (m) { return '<button type="button" data-mont="' + m + '" class="' + ((p.mont || "") === m ? "on" : "") + '">' + (m ? m.toUpperCase() : "Não") + "</button>"; }).join("") + "</span></div>";
            return '<div class="crm-sn-linha"><span>' + x.r + "<small>" + x.d + '</small></span><span class="cv-toggle"><button type="button" data-sn="' + x.k + '" data-v="1" class="' + (p[x.k] ? "on" : "") + '">Sim</button><button type="button" data-sn="' + x.k + '" data-v="0" class="' + (!p[x.k] ? "on" : "") + '">Não</button></span></div>';
          }).join("") + "</div>" +
          (p.investors_trust || p.consorcio ? '<label class="campo" style="margin-top:12px"><span>Observação sobre o risco</span><input class="input" data-f="risco_nota" value="' + esc(p.risco_nota) + '"></label>' : "") +
        "</div>" +
        '<div class="crm-bloco"><div class="crm-bloco-t">Pendências</div><ul class="crm-checks">' +
          (p.pendencias || []).map(function (x, i) {
            return '<li class="' + (x.feito ? "feito" : "") + '"><label><input type="checkbox" data-fp="' + i + '"' + (x.feito ? " checked" : "") + "><span>" + esc(x.texto) + '</span></label><button type="button" class="cv-x" data-fp-rem="' + i + '" aria-label="Apagar pendência">×</button></li>';
          }).join("") + '</ul><div class="crm-nova-pend"><input class="input" data-fp-nova placeholder="Nova pendência e Enter"><button type="button" class="btn btn-linha" data-fp-add aria-label="Adicionar">' + I.mais + "</button></div></div>" +
        '<div class="crm-bloco"><div class="crm-bloco-t">História</div><textarea class="input" data-f="historia" rows="5" placeholder="Quem é, como conheceu o Vitor, o que aconteceu no caminho">' + esc(p.historia) + "</textarea></div>" +
        '<div class="crm-bloco"><div class="crm-bloco-t">Registro</div><div class="crm-reg-novo"><input type="date" class="input" data-reg-data value="' + hoje() + '"><input class="input" data-reg-texto placeholder="Ex.: reunião de revisão, mandou extratos"><button type="button" class="btn btn-linha" data-reg-add aria-label="Adicionar ao registro">' + I.mais + "</button></div>" +
          '<ul class="crm-reg">' + (p.registro || []).map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) { return String(b.r.data).localeCompare(String(a.r.data)) || b.i - a.i; }).map(function (o) {
            return "<li><b>" + dataBR(o.r.data) + "</b><span>" + esc(o.r.texto) + '</span><button type="button" class="cv-x" data-reg-rem="' + o.i + '" aria-label="Apagar">×</button></li>';
          }).join("") + "</ul></div>" +
      "</div>" +
      '<div class="crm-ficha-pe"><div class="erro" data-ficha-erro hidden></div>' +
        (fichaAtual ? '<button type="button" class="btn-apagar crm-apagar" data-apagar>Apagar</button>' : "<span></span>") +
        '<div class="botoes"><button type="button" class="btn btn-linha" data-fechar>CANCELAR</button><button type="submit" class="btn btn-petroleo" data-salvar>SALVAR</button></div></div>' +
      "</form>";
    ligarFicha();
  }
  function blocoProcesso(p) {
    if (fichaAtual && !temProcesso(fichaAtual)) {
      return '<div class="crm-bloco"><div class="crm-bloco-t">Processo comercial</div><p class="crm-proc-aviso">Para marcar os passos aqui, rode uma vez o arquivo <b>supabase/9-processo-comercial.sql</b> no Supabase (SQL Editor) e recarregue a página.</p></div>';
    }
    var feitos = PASSOS.filter(function (x, i) { return p.processo && p.processo[i]; }).length, prox = proximoPasso(p);
    return '<div class="crm-bloco"><div class="crm-bloco-t crm-proc-t">Processo comercial <span>' + feitos + " de " + PASSOS.length + "</span></div>" +
      '<div class="crm-proc-barra"><i style="width:' + Math.round(feitos / PASSOS.length * 100) + '%"></i></div>' +
      '<ol class="crm-proc">' + PASSOS.map(function (x, i) {
        var d = p.processo && p.processo[i];
        var extra = "";
        if (x.followup && !d) {
          var link = p.telefone ? waLink(p.telefone) + "?text=" + encodeURIComponent(msgFollowup(p.nome)) : "";
          extra = '<div class="crm-proc-acoes">' + (link ? '<a class="crm-proc-bt" href="' + link + '" target="_blank" rel="noopener">' + I.wa + " Enviar no WhatsApp</a>" : "") +
            '<button type="button" class="crm-proc-bt" data-copiar-fu>Copiar mensagem</button></div>';
        }
        return '<li class="' + (d ? "feito" : i === prox ? "agora" : "") + '"><label><input type="checkbox" data-passo="' + i + '"' + (d ? " checked" : "") + ">" +
          '<span class="crm-proc-n">' + i + "</span><span class=\"crm-proc-tx\"><b>" + x.t + "</b><small>" + x.d + "</small></span></label>" +
          (d ? '<input type="date" class="crm-proc-data" data-passo-data="' + i + '" value="' + esc(d) + '" aria-label="Data em que o passo foi concluído">' : "") + extra + "</li>";
      }).join("") + "</ol></div>";
  }
  function lerCampos() {
    dlg.querySelectorAll("[data-f]").forEach(function (i) { rascunho[i.dataset.f] = i.dataset.f === "user_id" ? (i.value || null) : i.value; });
  }
  function ligarFicha() {
    var f = dlg.querySelector("[data-ficha]");
    function redesenhar() { lerCampos(); var sc = dlg.querySelector(".crm-ficha-corpo").scrollTop; desenharFicha(); dlg.querySelector(".crm-ficha-corpo").scrollTop = sc; }
    dlg.querySelectorAll("[data-fechar]").forEach(function (b) { b.addEventListener("click", function () { dlg.close(); fichaAtual = null; }); });
    dlg.querySelectorAll("[data-sn]").forEach(function (b) { b.addEventListener("click", function () { rascunho[b.dataset.sn] = b.dataset.v === "1"; redesenhar(); }); });
    dlg.querySelectorAll("[data-mont]").forEach(function (b) { b.addEventListener("click", function () { rascunho.mont = b.dataset.mont; redesenhar(); }); });
    dlg.querySelector('[data-f="user_id"]').addEventListener("change", redesenhar);
    dlg.querySelectorAll("[data-passo]").forEach(function (cb) {
      cb.addEventListener("change", function () {
        var i = cb.dataset.passo; rascunho.processo = rascunho.processo || {};
        if (cb.checked) { rascunho.processo[i] = hoje(); rascunho.registro.push({ data: hoje(), texto: "Passo " + i + " concluído: " + PASSOS[i].t }); }
        else delete rascunho.processo[i];
        redesenhar();
      });
    });
    dlg.querySelectorAll("[data-passo-data]").forEach(function (inp) { inp.addEventListener("change", function () { if (inp.value) rascunho.processo[inp.dataset.passoData] = inp.value; }); });
    var cf = dlg.querySelector("[data-copiar-fu]");
    if (cf) cf.addEventListener("click", function () {
      lerCampos();
      var t = msgFollowup(rascunho.nome);
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { cf.textContent = "Copiada ✓"; }, function () { window.prompt("Copie a mensagem:", t); });
    });
    dlg.querySelectorAll("[data-fp]").forEach(function (cb) { cb.addEventListener("change", function () { var it = rascunho.pendencias[Number(cb.dataset.fp)]; it.feito = cb.checked; if (cb.checked) it.feito_em = hoje(); else delete it.feito_em; redesenhar(); }); });
    dlg.querySelectorAll("[data-fp-rem]").forEach(function (b) { b.addEventListener("click", function () { rascunho.pendencias.splice(Number(b.dataset.fpRem), 1); redesenhar(); }); });
    function addPend() { var i = dlg.querySelector("[data-fp-nova]"), t = i.value.trim(); if (!t) return; rascunho.pendencias.push({ texto: t, feito: false, em: hoje() }); redesenhar(); dlg.querySelector("[data-fp-nova]").focus(); }
    dlg.querySelector("[data-fp-add]").addEventListener("click", addPend);
    dlg.querySelector("[data-fp-nova]").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addPend(); } });
    function addReg() { var t = dlg.querySelector("[data-reg-texto]").value.trim(), d = dlg.querySelector("[data-reg-data]").value || hoje(); if (!t) return; rascunho.registro.push({ data: d, texto: t }); redesenhar(); }
    dlg.querySelector("[data-reg-add]").addEventListener("click", addReg);
    dlg.querySelector("[data-reg-texto]").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addReg(); } });
    dlg.querySelectorAll("[data-reg-rem]").forEach(function (b) { b.addEventListener("click", function () { rascunho.registro.splice(Number(b.dataset.regRem), 1); redesenhar(); }); });
    var ap = dlg.querySelector("[data-apagar]");
    if (ap) ap.addEventListener("click", async function () {
      if (ap.dataset.conf !== "1") { ap.dataset.conf = "1"; ap.textContent = "Clique de novo para apagar " + fichaAtual.nome; return; }
      var r = await db.apagar(fichaAtual.id);
      if (r.error) { erroFicha("Não consegui apagar: " + r.error.message); return; }
      pessoas = pessoas.filter(function (x) { return x.id !== fichaAtual.id; });
      aviso(fichaAtual.nome + " foi apagado do CRM."); dlg.close(); fichaAtual = null; renderVista();
    });
    f.addEventListener("submit", async function (e) {
      e.preventDefault(); lerCampos();
      // Enter num campo de texto não deve fechar a ficha sem querer
      rascunho.nome = (rascunho.nome || "").trim();
      if (!rascunho.nome) { erroFicha("Informe o nome."); return; }
      var bt = dlg.querySelector("[data-salvar]"); bt.disabled = true;
      var dados = {}, campos = ["nome", "etapa", "telefone", "email", "origem", "user_id", "consultoria", "pagante", "contato", "rv", "mont", "seguro", "plan_tec", "carteira", "investors_trust", "consorcio", "risco_nota", "historia", "pendencias", "registro"];
      campos.forEach(function (k) { dados[k] = rascunho[k]; });
      ["telefone", "email", "origem", "risco_nota", "historia"].forEach(function (k) { dados[k] = (dados[k] || "").trim() || null; });
      // só manda os passos se a coluna já existe (9-processo-comercial.sql rodado)
      var comProcesso = fichaAtual ? temProcesso(fichaAtual) : pessoas.some(temProcesso);
      if (comProcesso) dados.processo = rascunho.processo || {};
      if (fichaAtual && fichaAtual.etapa !== dados.etapa) {
        dados.ordem = Date.now(); dados.registro = dados.registro.concat([{ data: hoje(), texto: "Etapa: " + NOME_ETAPA[dados.etapa] }]);
        if (dados.etapa === "ativo") dados.pagante = true;
      }
      if (!fichaAtual && comProcesso && !Object.keys(dados.processo).length) dados.processo = { 0: hoje() };
      if (!fichaAtual) { dados.ordem = Date.now(); dados.registro = dados.registro.concat([{ data: hoje(), texto: "Entrou no CRM em " + NOME_ETAPA[dados.etapa] }]); if (dados.etapa === "ativo") dados.pagante = true; }
      var r = fichaAtual ? await db.atualizar(fichaAtual.id, dados) : await db.criar(dados);
      bt.disabled = false;
      if (r.error) { erroFicha("Não consegui salvar: " + r.error.message); return; }
      if (fichaAtual) Object.assign(fichaAtual, r.data); else pessoas.push(r.data);
      aviso((fichaAtual ? "Ficha de " : "") + r.data.nome + (fichaAtual ? " salva." : " entrou no CRM."));
      dlg.close(); fichaAtual = null; renderVista();
    });
    // Enter nos campos simples não envia o formulário
    f.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT" && !e.target.matches("[data-fp-nova],[data-reg-texto]")) e.preventDefault(); });
  }
  function erroFicha(m) { var e = dlg.querySelector("[data-ficha-erro]"); e.textContent = m; e.hidden = false; }

  // ── Importar a planilha BASE ─────────────────────────────────
  var scripts = {};
  function carregarLib(url) {
    if (!scripts[url]) scripts[url] = new Promise(function (ok, erro) {
      var s = document.createElement("script"); s.src = url; s.async = true; s.crossOrigin = "anonymous";
      s.onload = ok; s.onerror = function () { delete scripts[url]; erro(new Error("Não consegui carregar uma biblioteca. Verifique a internet e tente de novo.")); };
      document.head.appendChild(s);
    });
    return scripts[url];
  }
  function txt(cell) {
    var v = cell && cell.value;
    if (v === null || v === undefined) return "";
    if (typeof v === "object") {
      if (v.richText) v = v.richText.map(function (r) { return r.text; }).join("");
      else if ("result" in v) v = v.result;
      else if (v.text) v = v.text;
      else if (v instanceof Date) v = v.toISOString().slice(0, 10);
      else v = "";
    }
    return v === null || v === undefined ? "" : String(v).trim();
  }
  function aba(wb, nome) { var n = norm(nome), achada = null; wb.eachSheet(function (ws) { if (!achada && norm(ws.name) === n) achada = ws; }); return achada; }
  function acharCelula(ws, f) { var r = null; ws.eachRow({ includeEmpty: false }, function (row, rn) { if (r) return; row.eachCell(function (cell, cn) { if (!r && f(txt(cell))) r = { row: rn, col: cn }; }); }); return r; }
  function sim(v) { return /^sim/i.test(v); }
  function limparNome(s) { return String(s || "").replace(/\*/g, "").replace(/\s+/g, " ").trim(); }
  function semParenteses(s) { return limparNome(String(s).replace(/\(.*?\)/g, "")); }
  function parenteses(s) { var m = String(s).match(/\((.*?)\)/); return m ? m[1].trim() : ""; }

  // Lê o arquivo e devolve o que existe em cada aba, por nome
  async function lerPlanilha(buf) {
    await carregarLib(LIBS.exceljs);
    var wb = new window.ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    var dados = {}, ordem = [];
    function de(nome) { var k = norm(semParenteses(nome)); if (!dados[k]) { dados[k] = { nome: semParenteses(nome), pend: [], hist: [], listas: [] }; ordem.push(k); } return dados[k]; }

    var base = aba(wb, "Base");
    if (!base) throw new Error("Não encontrei a aba \"Base\" na planilha.");
    var h = acharCelula(base, function (t) { return norm(t) === "nome"; });
    if (!h) throw new Error("Na aba Base, não encontrei a coluna \"Nome\".");
    var cols = {};
    base.getRow(h.row).eachCell(function (cell, cn) { cols[norm(txt(cell)).replace(/ /g, "")] = cn; });
    for (var r = h.row + 1; r <= base.rowCount; r++) {
      var row = base.getRow(r), nome = limparNome(txt(row.getCell(h.col)));
      if (!nome) continue;
      function v(k) { return cols[k] ? txt(row.getCell(cols[k])) : ""; }
      var d = de(nome), cons = norm(v("consultoria"));
      // Linha só com o nome (as verdes da planilha, sem nenhuma informação):
      // é alguém em prospecção, que ainda não fez nada.
      var semInfo = Object.keys(cols).every(function (k) { return cols[k] === h.col || !v(k); });
      d.base = {
        prospeccao: semInfo,
        ativo: sim(v("ativo")), pagante: sim(v("pagante")), contato: semInfo || !cols.contato ? true : sim(v("contato")),
        consultoria: /recorr/.test(cons) ? "recorrente" : /pontual/.test(cons) ? "pontual" : /nao foi/.test(cons) ? "nao_foi_cliente" : "",
        rv: sim(v("rv")), mont: /btg/i.test(v("mont")) ? "btg" : /xp/i.test(v("mont")) ? "xp" : "",
        seguro: sim(v("seguro")), plan_tec: sim(v("plantec")), carteira: sim(v("carteira"))
      };
    }

    var an = aba(wb, "Análises");
    if (an) {
      [["quem me pagou"], ["quem nao me pagou"]].forEach(function (q) {
        var c0 = acharCelula(an, function (t) { return norm(t) === q[0]; });
        if (!c0) return;
        for (var r = c0.row + 1; r <= an.rowCount; r++) {
          var row = an.getRow(r), nome = limparNome(txt(row.getCell(c0.col))), desc = txt(row.getCell(c0.col + 1));
          if (nome && desc) de(nome).hist.push(desc);
        }
      });
    }

    var da = aba(wb, "Demandas Ativas");
    if (da) {
      var ca = acharCelula(da, function (t) { return norm(t) === "clientes ativos"; });
      if (ca) {
        var rowN = da.getRow(ca.row), rowT = da.getRow(ca.row + 1);
        for (var cn = ca.col + 1; cn <= da.columnCount; cn++) {
          var nm = limparNome(txt(rowN.getCell(cn))), tx = txt(rowT.getCell(cn));
          if (!nm || nm === "0" || !tx) continue;
          tx.split(/\r?\n/).forEach(function (l) { var t = l.replace(/^\s*\d+\s*[-–.)]\s*/, "").trim(); if (t) de(nm).pend.push(t); });
        }
      }
    }

    var op = aba(wb, "Oportunidades e Riscos");
    if (op) {
      // A coluna "Riscos" (amarela) fica de fora: o Vitor pediu para desconsiderar.
      [["investor trust", "investors_trust", "Investors Trust"], ["consorcio", "consorcio", "Consórcio"]].forEach(function (q) {
        var c0 = acharCelula(op, function (t) { return norm(t) === q[0] || norm(t) === q[0] + "s"; });
        if (!c0) return;
        for (var r = c0.row + 1; r <= op.rowCount; r++) {
          var bruto = txt(op.getRow(r).getCell(c0.col));
          if (!bruto || /sem resultados/i.test(bruto)) continue;
          de(bruto).listas.push({ campo: q[1], rotulo: q[2], nota: parenteses(bruto) });
        }
      });
    }
    return ordem.map(function (k) { return dados[k]; });
  }

  // Compara com o CRM e monta o plano: quem entra, quem é atualizado
  function planejar(lidos) {
    var existentes = {};
    pessoas.forEach(function (p) { existentes[norm(p.nome)] = p; });
    var novos = [], atualiza = [], resumo = { novos: 0, atualizados: 0, pend: 0, hist: 0, foraDaBase: [] };
    lidos.forEach(function (d) {
      var ex = existentes[norm(d.nome)], o = {};
      if (d.base) {
        var b = d.base;
        ["pagante", "contato", "consultoria", "rv", "mont", "seguro", "plan_tec", "carteira"].forEach(function (k) { o[k] = b[k]; });
        if (b.ativo) o.etapa = "ativo";
        else if (b.prospeccao) { if (!ex || ex.etapa === "ativo" || ex.etapa === "encerrado") o.etapa = "prospeccao"; }
        else if (!ex || ex.etapa === "ativo") o.etapa = "encerrado";
      } else if (!ex) {
        // Nome só nas listas de Investors Trust/Consórcio, fora da aba Base: são
        // clientes do escritório, não do Vitor. Não entram no CRM.
        resumo.foraDaBase.push(d.nome); return;
      }
      var notas = [];
      d.listas.forEach(function (l) { o[l.campo] = true; if (l.nota) notas.push(l.rotulo + ": " + l.nota); });
      if (notas.length) o.risco_nota = [ex && ex.risco_nota].concat(notas).filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(" · ");
      var pendAtuais = ex ? ex.pendencias || [] : [], txts = pendAtuais.map(function (x) { return norm(x.texto); });
      var novasP = d.pend.filter(function (t) { return txts.indexOf(norm(t)) < 0; }).map(function (t) { return { texto: t, feito: false, em: hoje() }; });
      if (novasP.length) { o.pendencias = pendAtuais.concat(novasP); resumo.pend += novasP.length; }
      var hist = d.hist.join("\n\n");
      if (hist && !(ex && ex.historia && ex.historia.indexOf(hist) >= 0)) { o.historia = ex && ex.historia ? ex.historia + "\n\n" + hist : hist; resumo.hist++; }
      if (ex) { if (Object.keys(o).some(function (k) { return JSON.stringify(ex[k]) !== JSON.stringify(o[k]); })) { atualiza.push({ p: ex, o: o }); resumo.atualizados++; } }
      else {
        // Num envio em lote, o Supabase grava null em todo campo que falta em
        // alguma linha. Por isso toda linha nova leva todos os campos.
        o = Object.assign({ telefone: null, email: null, origem: null, consultoria: "", pagante: false, contato: true, rv: false, mont: "", seguro: false,
          plan_tec: false, carteira: false, investors_trust: false, consorcio: false, risco_nota: null, historia: null, pendencias: [] }, o);
        o.nome = d.nome; o.ordem = 0; o.registro = [{ data: hoje(), texto: "Importado da planilha BASE" }];
        if (!o.etapa) o.etapa = "encerrado";
        novos.push(o); resumo.novos++;
      }
    });
    return { novos: novos, atualiza: atualiza, resumo: resumo };
  }

  function abrirImportar() {
    garantirDialogo(); fichaAtual = null;
    dlg.innerHTML = '<div class="crm-ficha crm-imp-dlg"><div class="crm-ficha-topo"><div><div class="eyebrow" style="margin-bottom:4px">IMPORTAR</div><h2 id="crm-dlg-t">Planilha BASE</h2></div><button type="button" class="crm-fechar" data-fechar aria-label="Fechar">×</button></div>' +
      '<div class="crm-ficha-corpo"><p class="texto-apoio">Escolha a planilha (.xlsx) com as abas <b>Base</b>, <b>Demandas Ativas</b>, <b>Oportunidades e Riscos</b> e <b>Análises</b>. Antes de gravar, você vê o resumo do que vai entrar.</p>' +
      '<p class="texto-apoio pequeno">Pode importar de novo depois: quem já está no CRM é atualizado pelo nome, sem duplicar, e pendências e histórias que já existem não se repetem.</p>' +
      '<label class="btn btn-linha crm-arquivo">ESCOLHER ARQUIVO<input type="file" accept=".xlsx" data-arquivo hidden></label>' +
      '<div data-imp-res></div></div></div>';
    dlg.querySelector("[data-fechar]").addEventListener("click", function () { dlg.close(); });
    dlg.querySelector("[data-arquivo]").addEventListener("change", async function (e) {
      var f = e.target.files[0], res = dlg.querySelector("[data-imp-res]"); if (!f) return;
      res.innerHTML = '<div class="ext-lendo">Lendo ' + esc(f.name) + "…</div>";
      try {
        var lidos = await lerPlanilha(await f.arrayBuffer()), plano = planejar(lidos), s = plano.resumo;
        res.innerHTML = '<div class="crm-imp-res"><div class="crm-bloco-t">O que vai acontecer</div><ul>' +
          "<li><b>" + s.novos + "</b> " + (s.novos === 1 ? "pessoa nova" : "pessoas novas") + "</li>" +
          "<li><b>" + s.atualizados + "</b> " + (s.atualizados === 1 ? "pessoa atualizada" : "pessoas atualizadas") + " (já estavam no CRM)</li>" +
          "<li><b>" + s.pend + "</b> pendências de Demandas Ativas</li>" +
          "<li><b>" + s.hist + "</b> histórias da aba Análises</li></ul>" +
          (s.foraDaBase.length ? '<p class="pequeno">' + s.foraDaBase.length + (s.foraDaBase.length > 1 ? " nomes estão" : " nome está") + ' em Investors Trust ou Consórcio mas não na aba Base, então ficam de fora (são do escritório, não da sua base): ' + s.foraDaBase.map(esc).join(", ") + ".</p>" : "") +
          (s.novos + s.atualizados ? '<button type="button" class="btn btn-petroleo" data-confirmar>IMPORTAR AGORA</button>' : '<p class="texto-apoio">Nada novo para importar: o CRM já está igual à planilha.</p>') + "</div>";
        var bt = res.querySelector("[data-confirmar]");
        if (bt) bt.addEventListener("click", function () { gravar(plano, bt, res); });
      } catch (err) { console.error(err); res.innerHTML = '<p class="erro">' + esc(err.message || "Não consegui ler a planilha.") + "</p>"; }
    });
    if (!dlg.open) dlg.showModal();
  }

  async function gravar(plano, bt, res) {
    bt.disabled = true; bt.textContent = "IMPORTANDO…";
    var erros = [];
    for (var i = 0; i < plano.novos.length; i += 50) {
      var r = await db.criarVarios(plano.novos.slice(i, i + 50));
      if (r.error) { erros.push(r.error.message); break; }
      pessoas = pessoas.concat(r.data || []);
    }
    for (var j = 0; j < plano.atualiza.length && !erros.length; j++) {
      var a = plano.atualiza[j], u = await db.atualizar(a.p.id, a.o);
      if (u.error) erros.push(a.p.nome + ": " + u.error.message); else Object.assign(a.p, u.data);
    }
    renderVista();
    if (erros.length) { res.insertAdjacentHTML("beforeend", '<p class="erro">Parte não foi gravada: ' + esc(erros.join("; ")) + "</p>"); bt.textContent = "IMPORTAR AGORA"; bt.disabled = false; return; }
    dlg.close(); aviso("Planilha importada: " + plano.resumo.novos + " novas e " + plano.resumo.atualizados + " atualizadas.");
  }

  return {
    montar: function (alvo, cliente) { el = alvo; c = cliente; render(); carregar(); },
    _pessoas: function () { return pessoas; },
    _lerPlanilha: lerPlanilha, _planejar: planejar
  };
})();

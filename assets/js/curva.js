// ─────────────────────────────────────────────────────────────
//  curva.js — aba "Curva" do painel do admin
//
//  Ferramenta de projeção de liberdade financeira: patrimônio,
//  aporte, taxa (mensal ou anual), período, renda desejada na
//  independência e projetos de vida (saídas e entradas de
//  dinheiro em uma idade). Mostra a curva, os números-chave e
//  baixa um PDF no visual VHG.
//
//  Nada vai para o Supabase: a simulação fica só neste navegador
//  (localStorage), para não perder o que foi digitado.
// ─────────────────────────────────────────────────────────────
window.VHG_CURVA = (function () {
  "use strict";

  var K = window.VHG_CURVA_CALC;
  var CHAVE = "vhg-curva-simulacao", publico = false, enviarFn = null;
  var LIBS = {
    jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
    autotable: "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js"
  };
  var FONTES = {
    "Archivo|normal": "assets/marca/fontes/Archivo-Regular.ttf",
    "Archivo|bold": "assets/marca/fontes/Archivo-SemiBold.ttf",
    "Newsreader|normal": "assets/marca/fontes/Newsreader72pt-Light.ttf",
    "Newsreader|italic": "assets/marca/fontes/Newsreader72pt-LightItalic.ttf"
  };

  // Na página aberta do site, cada visita começa em branco (os exemplos
  // aparecem só como dica dentro dos campos) e nada fica guardado.
  function vazio() {
    return { nome: "", idade: "", patrimonio: "", aporte: "", reajuste: "", taxa: "", taxaTipo: "anual",
      periodo: "", periodoTipo: "anos", independencia: "", renda: "", modo: "renda", ateIdade: "90", custos: "", taxaSaque: "", heranca: "", cenarios: true, projetos: [] };
  }
  function inicial() { return publico ? vazio() : padrao(); }
  function padrao() {
    return { nome: "", idade: "30", patrimonio: "100.000", aporte: "2.000", reajuste: "", taxa: "6", taxaTipo: "anual",
      periodo: "40", periodoTipo: "anos", independencia: "60", renda: "10.000", modo: "renda", ateIdade: "90", custos: "", taxaSaque: "", heranca: "", cenarios: true, projetos: [] };
  }
  var el, estado = padrao(), ultimo = null, tabelaAberta = false, comoAberto = false, GW = 760, GH = 360;
  var zoom = null;   // { de, ate }: trecho de idades aproximado no gráfico da tela (o PDF mostra tudo)

  function carregar() {
    try { var r = JSON.parse(localStorage.getItem(CHAVE) || "null"); if (r && Array.isArray(r.projetos)) return Object.assign(padrao(), r); } catch (e) { }
    return null;
  }
  var timer = null;
  function guardar() { if (publico) return; clearTimeout(timer); timer = setTimeout(function () { try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch (e) { } }, 400); }

  function esc(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function brl(v) { return (v < 0 ? "−" : "") + "R$ " + Math.round(Math.abs(v)).toLocaleString("pt-BR"); }
  function curto(v) {
    var a = Math.abs(v), s = v < 0 ? "−" : "";
    if (a >= 1e6) return s + "R$ " + (a / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: a >= 1e7 ? 1 : 2 }) + " mi";
    if (a >= 1e3) return s + "R$ " + Math.round(a / 1e3).toLocaleString("pt-BR") + " mil";
    return s + "R$ " + Math.round(a);
  }
  function pct(v, casas) { return (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: casas === undefined ? 2 : casas, maximumFractionDigits: casas === undefined ? 2 : casas }) + "%"; }
  function idadeTxt(x) { var a = Math.floor(x + 1e-9), m = Math.round((x - a) * 12); if (m === 12) { a++; m = 0; } return a + " anos" + (m ? " e " + m + (m > 1 ? " meses" : " mês") : ""); }
  function fmtCampo(v, casas) { var x = K.num(v); return isFinite(x) ? x.toLocaleString("pt-BR", { maximumFractionDigits: casas || 2 }) : v; }

  // ── Formulário ───────────────────────────────────────────────
  function campo(id, rotulo, opts) {
    opts = opts || {};
    return '<label class="campo cv-campo' + (opts.cls ? " " + opts.cls : "") + '"><span>' + rotulo + (opts.opc ? " <i>(opcional)</i>" : "") + '</span>' +
      '<div class="cv-entrada">' + (opts.pre ? '<b class="cv-pre">' + opts.pre + '</b>' : "") +
      '<input class="input" data-k="' + id + '" inputmode="decimal" autocomplete="off" value="' + esc(estado[id]) + '"' + (opts.ph ? ' placeholder="' + esc(opts.ph) + '"' : "") + '>' +
      (opts.suf ? '<b class="cv-suf">' + opts.suf + '</b>' : "") + (opts.toggle || "") + '</div>' + (opts.dica ? '<small>' + opts.dica + '</small>' : "") + '</label>';
  }
  function toggle(chave, ops) {
    return '<span class="cv-toggle" role="radiogroup">' + ops.map(function (o) {
      return '<button type="button" role="radio" data-toggle="' + chave + '" data-v="' + o[0] + '" aria-checked="' + (estado[chave] === o[0]) + '" class="' + (estado[chave] === o[0] ? "on" : "") + '">' + o[1] + '</button>';
    }).join("") + '</span>';
  }
  function linhaProjeto(p, i) {
    return '<div class="cv-proj" data-i="' + i + '">' +
      '<div class="cv-proj-topo"><input class="input" data-p="nome" placeholder="Ex.: Entrada do imóvel" value="' + esc(p.nome) + '" aria-label="Nome do projeto">' +
      '<button type="button" class="cv-x" data-rem="' + i + '" aria-label="Remover projeto">×</button></div>' +
      '<div class="cv-proj-grade">' +
        '<label><span>Tipo</span><select class="input" data-p="tipo"><option value="saida"' + (p.tipo !== "entrada" ? " selected" : "") + '>Saída</option><option value="entrada"' + (p.tipo === "entrada" ? " selected" : "") + '>Entrada</option></select></label>' +
        '<label><span>Com que idade</span><input class="input" data-p="idade" inputmode="decimal" value="' + esc(p.idade) + '" placeholder="35"></label>' +
        '<label><span>Valor' + (p.recorrencia === "mensal" ? " por mês" : "") + '</span><input class="input" data-p="valor" inputmode="decimal" value="' + esc(p.valor) + '" placeholder="80.000"></label>' +
        '<label><span>Quantas vezes</span><select class="input" data-p="recorrencia"><option value="unica"' + (p.recorrencia !== "mensal" ? " selected" : "") + '>Uma vez</option><option value="mensal"' + (p.recorrencia === "mensal" ? " selected" : "") + '>Todo mês</option></select></label>' +
        (p.recorrencia === "mensal" ? '<label><span>Por quantos meses</span><input class="input" data-p="meses" inputmode="numeric" value="' + esc(p.meses || "") + '" placeholder="48"></label>' : "") +
      '</div></div>';
  }

  function render() {
    if (!el) return;
    el.innerHTML =
      '<div class="cv">' +
      '<div class="card cv-form">' +
        '<div class="eyebrow">CURVA DE LIBERDADE FINANCEIRA</div>' +
        '<label class="campo cv-campo"><span>' + (publico ? "Seu nome" : "Nome") + ' <i>(opcional, aparece no PDF)</i></span><input class="input" data-k="nome" data-texto value="' + esc(estado.nome) + '" placeholder="' + (publico ? "Como você quer aparecer no PDF" : "Nome do cliente") + '"></label>' +
        '<div class="cv-sec">Hoje</div>' +
        '<div class="cv-par">' + campo("idade", "Idade", { suf: "anos", ph: "30" }) + campo("patrimonio", "Patrimônio investido", { pre: "R$", ph: "100.000" }) + '</div>' +
        '<div class="cv-sec">Acumulação</div>' +
        '<div class="cv-par">' + campo("aporte", "Aporte por mês", { pre: "R$", ph: "2.000" }) + campo("reajuste", "Reajuste do aporte", { suf: "% a.a.", opc: true, ph: "0" }) + '</div>' +
        campo("taxa", "Taxa de juros", { suf: "%", ph: "6", toggle: toggle("taxaTipo", [["anual", "ao ano"], ["mensal", "ao mês"]]) }) +
        campo("custos", "Custos e IR sobre o rendimento", { suf: "%", opc: true, ph: "0", dica: "Sai do rendimento antes da projeção. 15% aproxima o IR da renda fixa de longo prazo." }) +
        campo("periodo", "Período da análise", { ph: "40", toggle: toggle("periodoTipo", [["anos", "anos"], ["meses", "meses"]]) }) +
        '<div class="cv-sec">Independência <i>(opcional)</i></div>' +
        '<div class="cv-par">' + campo("independencia", "Parar de aportar aos", { suf: "anos", ph: "60" }) + campo("renda", "Renda desejada por mês", { pre: "R$", ph: "10.000" }) + '</div>' +
        '<div class="campo cv-campo"><span>Na independência</span><div class="cv-modo">' + toggle("modo", [["renda", "Viver só da renda"], ["consumir", "Consumir o patrimônio"]]) + '</div>' +
          '<small>' + (estado.modo === "consumir" ? "O patrimônio é usado aos poucos e acaba na idade abaixo." : "Vive só dos rendimentos: o patrimônio não diminui (renda perpétua).") + '</small></div>' +
        (estado.modo === "consumir"
          ? '<div class="cv-par">' + campo("ateIdade", "Consumir até os", { suf: "anos", ph: "90" }) + campo("heranca", "Deixar de herança", { pre: "R$", opc: true, ph: "0" }) + '</div>'
          : campo("taxaSaque", "Taxa de saque", { suf: "% a.a.", opc: true, ph: "todo o rendimento", dica: "Quanto do patrimônio sai por ano para a renda. 4% é a regra clássica do FIRE; vazio usa todo o rendimento da carteira." })) +
        '<div class="cv-sec">Projetos de vida</div>' +
        '<div class="cv-projs" id="cv-projs">' + estado.projetos.map(linhaProjeto).join("") + '</div>' +
        '<button type="button" class="btn btn-linha cv-add" data-add>+ ADICIONAR PROJETO</button>' +
        '<label class="cv-check"><input type="checkbox" data-cenarios' + (estado.cenarios ? " checked" : "") + '> Mostrar cenários com 2 p.p. a menos e a mais na taxa</label>' +
        '<div class="cv-limpar-bts"><button type="button" class="link-discreto cv-limpar" data-limpar="branco">' + (publico ? "Apagar e começar de novo" : "Deixar tudo em branco") + '</button>' +
        (publico ? "" : '<button type="button" class="link-discreto cv-limpar" data-limpar="exemplo">Recomeçar com os valores de exemplo</button>') + '</div>' +
      '</div>' +
      '<div class="cv-res" id="cv-res"></div>' +
      '</div>';
    ligar();
    atualizar();
  }

  function atualizar() {
    var box = el.querySelector("#cv-res");
    // em branco: espera a idade e algum valor antes de desenhar a curva
    var idd = K.num(estado.idade);
    if (!isFinite(idd) || !(K.num(estado.patrimonio) > 0 || K.num(estado.aporte) > 0)) {
      ultimo = null;
      box.innerHTML = '<div class="card cv-espera"><div class="eyebrow" style="margin-bottom:8px">SUA CURVA</div><p class="corpo">Preencha a sua idade e o patrimônio que já tem investido ou quanto consegue guardar por mês. A curva, os números e o PDF aparecem aqui na hora.</p></div>';
      return;
    }
    var r = ultimo = K.resultado(estado);
    // no celular, um gráfico mais estreito deixa os textos legíveis
    var larg = box.clientWidth || el.clientWidth || 760;
    GW = larg < 560 ? 420 : 760; GH = larg < 560 ? 320 : 360;
    box.innerHTML = resultados(r);
    ligarResultados();
  }

  // ── Resultados ───────────────────────────────────────────────
  function kpis(r) {
    var b = r.base, out = [], idade = K.num(estado.idade);
    if (r.fire) {
      out.push(["PATRIMÔNIO NECESSÁRIO", curto(r.fire), "Para " + brl(K.num(estado.renda)) + " por mês, " + (estado.modo === "consumir" ? "consumindo até os " + fmtCampo(estado.ateIdade) + " anos" : "vivendo só da renda")]);
      out.push(r.alcanca
        ? ["PODE PARAR AOS", idadeTxt(r.alcanca.idade), "Quando o patrimônio alcança o necessário, mantendo o aporte", 1]
        : ["PODE PARAR AOS", "Não alcança", "Mantendo o aporte, o patrimônio não chega ao necessário até os 100 anos", 1]);
    }
    if (r.naIndependencia) {
      var falta = r.fire ? r.fire - r.naIndependencia.p : 0;
      out.push(["AOS " + fmtCampo(estado.independencia) + " ANOS", curto(r.naIndependencia.p), r.independenciaForaDoPeriodo ? "Depois do fim do período: aumente o período"
        : !r.fire ? "Patrimônio quando para de aportar" : falta > 0 ? "Faltam " + curto(falta) + " para o necessário" : "Acima do necessário"]);
      if (r.aporteNecessario !== null && r.aporteNecessario !== undefined)
        out.push(["APORTE NECESSÁRIO", brl(r.aporteNecessario) + "/mês", r.aporteNecessario <= K.num(estado.aporte) ? "Já está dentro do aporte atual" : "Para ter o necessário aos " + fmtCampo(estado.independencia) + " anos"]);
    }
    out.push(["NO FIM DO PERÍODO", curto(b.final), "Aos " + idadeTxt(idade + b.meses / 12) + (b.esgotou ? " · acabou aos " + idadeTxt(idade + b.esgotou / 12) : "")]);
    if (!r.fire) {
      out.push(["TOTAL INVESTIDO", curto(b.investido), "Patrimônio de hoje + aportes"]);
      out.push(["JUROS GANHOS", curto(b.juros), b.final > 0 ? pct(b.juros / Math.max(1, b.investido + b.juros + b.projetos - b.retirado) * 1, 0) + " do patrimônio final vem dos juros" : ""]);
    }
    return out.slice(0, 4);
  }

  function resultados(r) {
    var b = r.base, ks = kpis(r);
    var taxaA = b.taxaAnual;
    var custos = K.custosDe(estado);
    var premissa = "Taxa de " + pct(taxaA) + " ao ano (" + pct(Math.pow(1 + taxaA, 1 / 12) - 1, 3) + " ao mês)" +
      (custos ? ", já sem " + pct(custos, 0) + " de custos e IR sobre os " + pct(K.taxaBrutaDe(estado)) + " brutos" : "") + ", constante em todo o período." +
      (b.estendido ? " A análise vai até os " + idadeTxt(K.num(estado.idade) + b.meses / 12) + ", além do período digitado, para incluir todas as idades informadas." : "");
    if (K.num(estado.renda) > 0 && !r.fire && estado.modo === "consumir") premissa += " Para calcular o patrimônio necessário, informe a idade em que para de aportar e até quando consumir.";
    var avisos = [];
    var fimIdade = K.num(estado.idade) + b.meses / 12, indepN = K.num(estado.independencia);
    if (K.num(estado.renda) > 0 && isFinite(indepN) && indepN > K.num(estado.idade) && fimIdade <= indepN + 1)
      avisos.push("O período termina aos " + idadeTxt(fimIdade) + ", " + (fimIdade < indepN - 1e-9 ? "antes da independência" : fimIdade <= indepN + 1e-9 ? "junto com a independência" : "logo depois da independência") + ". Aumente o período da análise para ver a fase de renda no gráfico e na tabela.");
    if (b.esgotou) avisos.push("O patrimônio acaba aos " + idadeTxt(K.num(estado.idade) + b.esgotou / 12) + ". Reduza a renda, aumente o aporte ou adie a independência.");
    if (r.eventos.length && r.semProjetos) {
      var dif = r.semProjetos.final - b.final;
      if (Math.abs(dif) > 1) avisos.push("Os projetos de vida mudam o patrimônio final em " + (dif > 0 ? "−" : "+") + curto(Math.abs(dif)) + " (sem eles: " + curto(r.semProjetos.final) + ").");
    }
    return '<div class="cv-kpis">' + ks.map(function (k) {
      return '<div class="cv-kpi' + (k[3] ? " escuro" : "") + '"><div class="r">' + k[0] + '</div><div class="v">' + k[1] + '</div><div class="s">' + k[2] + '</div></div>';
    }).join("") + '</div>' + plano(r) +
      '<div class="card cv-graf"><div class="cv-graf-topo"><div><div class="eyebrow" style="margin-bottom:6px">PROJEÇÃO</div><div class="cv-graf-t">Evolução do patrimônio</div></div>' +
      '<div class="cv-legenda">' + legenda(r) + '</div></div>' + controleZoom(r) +
      '<div class="cv-svg" id="cv-svg">' + grafico(r, GW, GH) + '<div class="cv-tip" id="cv-tip" hidden></div></div>' +
      '<div class="cv-premissa">' + premissa + '</div>' +
      (avisos.length ? '<ul class="cv-avisos">' + avisos.map(function (a) { return "<li>" + a + "</li>"; }).join("") + '</ul>' : "") + '</div>' +
      '<div class="card-escuro cv-baixar"><div><div class="eyebrow cobre" style="margin-bottom:6px">' + (publico ? "SUA SIMULAÇÃO" : "PARA O CLIENTE") + '</div><div class="cv-baixar-t">PDF com a curva, os números e as premissas</div></div>' +
      '<div class="cv-baixar-bts"><button type="button" class="btn btn-cobre" data-pdf>BAIXAR PDF</button>' + (enviarFn ? '<button type="button" class="btn btn-linha-clara" data-enviar>ENVIAR AO CLIENTE</button>' : "") + '</div><div class="ext-status" data-status role="status"></div></div>' +
      '<div class="card cv-tabela"><button type="button" class="cv-tabela-bt" data-tabela aria-expanded="' + tabelaAberta + '">' + (tabelaAberta ? "Esconder" : "Ver") + ' a tabela ano a ano</button>' +
      (tabelaAberta ? tabela(r) : "") + '</div>' + comoFunciona();
  }

  // ── O plano em uma frase e os números de apoio ───────────────
  function frase(r) {
    var renda = K.num(estado.renda), indep = fmtCampo(estado.independencia), consumir = estado.modo === "consumir";
    if (!r.fire || !r.naIndependencia || r.independenciaForaDoPeriodo) return "";
    var t = "Para ter " + brl(renda) + " por mês a partir dos " + indep + " anos" +
      (consumir ? ", consumindo o patrimônio até os " + fmtCampo(estado.ateIdade) + (K.num(estado.heranca) > 0 ? " e deixando " + curto(K.num(estado.heranca)) + " de herança" : "") : " sem consumir o patrimônio") +
      ", " + (publico ? "você precisa" : "é preciso") + " juntar <b>" + curto(r.fire) + "</b>. ";
    var tem = r.naIndependencia.p, ap = K.num(estado.aporte) || 0;
    t += "Com " + (ap ? brl(ap) + " por mês" : "o patrimônio de hoje, sem aportes") + ", o patrimônio chega a " + curto(tem) + " aos " + indep + " anos";
    if (tem >= r.fire) t += ", <b>acima do necessário</b>" + (r.alcanca ? ": dá para parar aos " + idadeTxt(r.alcanca.idade) : "") + ".";
    else {
      t += ", e faltam " + curto(r.fire - tem) + ".";
      if (r.aporteNecessario) t += " Para chegar lá, o aporte precisa ser de <b>" + brl(r.aporteNecessario) + " por mês</b>" + (ap ? " (" + brl(r.aporteNecessario - ap) + " a mais)" : "") + ".";
      if (r.alcanca) t += " Mantendo o aporte de hoje, o necessário chega aos " + idadeTxt(r.alcanca.idade) + ".";
    }
    return t;
  }
  function detalhes(r) {
    var out = [], idade = K.num(estado.idade), indep = fmtCampo(estado.independencia), consumir = estado.modo === "consumir";
    if (r.prazo !== undefined) out.push(["Prazo de acumulação", idadeTxt(r.prazo).replace(" anos", " anos"), "Dos " + fmtCampo(estado.idade) + " aos " + indep + " anos"]);
    if (r.fire) out.push(["Você já tem", pct(Math.min(r.progresso, 9.99), 0), "do patrimônio necessário", Math.min(1, r.progresso)]);
    if (r.rendaPossivel !== undefined && r.rendaPossivel !== null) out.push(["Renda com o aporte de hoje", brl(r.rendaPossivel) + "/mês", "A partir dos " + indep + (consumir ? ", até os " + fmtCampo(estado.ateIdade) : ", sem consumir o patrimônio")]);
    if (r.aportadoAte !== undefined) out.push(["Total aportado até os " + indep, curto(r.aportadoAte), "Com o aporte de hoje" + (K.num(estado.reajuste) ? " e o reajuste" : "")]);
    if (r.jurosAte !== undefined) out.push(["Juros até os " + indep, curto(r.jurosAte), "Rendimento sobre o patrimônio e os aportes"]);
    if (r.fire) {
      out.push(["Múltiplo da renda", r.multiplo.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "×", "Patrimônio necessário ÷ renda de um ano"]);
      out.push(["Taxa de saque", pct(r.saquePrimeiroAno, 1) + " ao ano", "Renda de um ano ÷ patrimônio necessário"]);
      if (r.outroModo) {
        var dif = r.outroModo / r.fire - 1;
        out.push([consumir ? "Se fosse renda perpétua" : "Se consumisse até os " + fmtCampo(K.num(estado.ateIdade) > K.num(estado.independencia) ? estado.ateIdade : "90"), curto(r.outroModo), pct(Math.abs(dif), 0) + (dif >= 0 ? " a mais" : " a menos") + " de patrimônio"]);
      }
    }
    if (r.plano) out.push(["Com o aporte necessário", curto(r.planoAportado), "Aportados até os " + indep + ", com " + curto(r.planoJuros) + " de juros"]);
    return out;
  }
  function plano(r) {
    var f = frase(r), ds = detalhes(r);
    if (!f && !ds.length) return "";
    return '<div class="card cv-plano">' + (f ? '<div class="eyebrow" style="margin-bottom:8px">' + (publico ? "O SEU PLANO EM UMA FRASE" : "O PLANO EM UMA FRASE") + '</div><p class="cv-frase">' + f + "</p>" : "") +
      (ds.length ? '<div class="cv-det">' + ds.map(function (d) {
        return '<div><div class="r">' + esc(d[0]) + '</div><div class="v">' + d[1] + '</div>' + (d[3] !== undefined ? '<div class="cv-barra"><i style="width:' + (d[3] * 100).toFixed(1) + '%"></i></div>' : "") + '<div class="s">' + esc(d[2]) + "</div></div>";
      }).join("") + "</div>" : "") + "</div>";
  }

  // ── Como funciona o cálculo ──────────────────────────────────
  function comoFunciona() {
    return '<div class="card cv-como"><button type="button" class="cv-tabela-bt" data-como aria-expanded="' + comoAberto + '">Como funciona o cálculo</button>' +
      (comoAberto ? '<div class="cv-como-tx">' +
        "<h4>Duas formas de viver do patrimônio</h4>" +
        "<p><b>Viver só da renda (renda perpétua).</b> Você saca só o que o patrimônio rende, e ele fica intacto: pode virar herança. É o FIRE clássico.</p>" +
        '<p class="cv-form-f">Patrimônio necessário = renda por mês ÷ taxa do mês<br>ou, com taxa de saque: renda de um ano ÷ taxa de saque</p>' +
        "<p><b>Consumir o patrimônio.</b> Você gasta o principal aos poucos, até uma idade escolhida, terminando com zero ou com a herança que quiser deixar. Exige bem menos dinheiro. É a mesma conta de valor presente usada em planos de previdência.</p>" +
        '<p class="cv-form-f">Patrimônio necessário = renda × [1 − (1 + i)<sup>−n</sup>] ÷ i + herança ÷ (1 + i)<sup>n</sup><br><small>i = taxa do mês · n = meses de renda</small></p>' +
        "<h4>De onde sai o aporte necessário</h4>" +
        "<p>Com o patrimônio necessário definido, a calculadora faz a conta ao contrário: quanto guardar por mês, a partir do que você já tem, para chegar lá na idade em que quer parar. Os aportes entram no fim de cada mês e sobem com o reajuste, se você informar um.</p>" +
        "<h4>Taxa de saque e a regra dos 4%</h4>" +
        "<p>Um estudo da Universidade de Trinity (1998) mostrou que uma carteira diversificada aguentou saques de 4% ao ano por 30 anos na grande maioria dos cenários. Daí vem o múltiplo de 25 vezes a renda de um ano. Para o Brasil, muitos planejadores usam de 3% a 3,5%, mais conservador. Se a taxa de saque for menor que o rendimento, o patrimônio continua crescendo mesmo com os saques.</p>" +
        "<h4>Custos e imposto</h4>" +
        "<p>O campo de custos e IR tira uma porcentagem do rendimento antes da projeção: taxa usada = taxa × (1 − custos). É uma média: o imposto de verdade depende do produto, do prazo e de quando o dinheiro é resgatado.</p>" +
        "<h4>O que a simulação não considera</h4>" +
        "<ul><li><b>Inflação.</b> Os valores não são corrigidos. Para ver tudo em dinheiro de hoje, use uma taxa já descontada da inflação.</li>" +
        "<li><b>Oscilações do mercado.</b> A taxa é constante. Uma queda forte logo no começo dos saques pesa mais do que a mesma queda dez anos depois.</li>" +
        "<li><b>Outras rendas.</b> Se você terá INSS, aluguel ou previdência, desconte da renda desejada antes de digitar.</li>" +
        "<li><b>Gastos que mudam com a idade.</b> Saúde costuma pesar mais no fim; viagens, no começo. Use os projetos de vida para isso.</li></ul>" +
        "<p>Use o resultado como um alvo, não como uma promessa. Revisar as premissas uma vez por ano vale mais do que acertar a terceira casa decimal hoje.</p>" +
      "</div>" : "") + "</div>";
  }

  function controleZoom(r) {
    var jn = janela(r, zoom), n = function (v) { return Math.round(v * 10) / 10; };
    return '<div class="cv-zoom"><span>Ver dos</span><input class="input" data-zoom="de" inputmode="numeric" value="' + n(jn.x0) + '" aria-label="Idade inicial do gráfico">' +
      '<span>aos</span><input class="input" data-zoom="ate" inputmode="numeric" value="' + n(jn.x1) + '" aria-label="Idade final do gráfico"><span>anos</span>' +
      (jn.zoom ? '<button type="button" class="cv-zoom-tudo" data-zoom-tudo>Ver tudo</button>' : '<small class="cv-zoom-dica">ou arraste sobre o gráfico para aproximar</small>') + "</div>";
  }
  function legenda(r) {
    var it = ['<span><i class="l-base"></i>Patrimônio</span>'];
    if (r.plano) it.push('<span><i class="l-plano"></i>Com o aporte necessário</span>');
    if (r.semProjetos) it.push('<span><i class="l-sem"></i>Sem os projetos</span>');
    if (r.conservador) it.push('<span><i class="l-otim"></i>Com ' + pct(r.otimista.taxaAnual, 1) + ' a.a.</span><span><i class="l-cons"></i>Com ' + pct(r.conservador.taxaAnual, 1) + ' a.a.</span>');
    if (r.fire) it.push('<span><i class="l-fire"></i>Necessário</span>');
    return it.join("");
  }

  function tabela(r) {
    var linhas = K.anual(r.base), proj = r.eventos.length > 0;
    return '<div class="cv-tab-scroll"><table class="cv-tab"><thead><tr><th>Idade</th><th>Saldo inicial</th><th>Aportes</th><th>Saques</th>' + (proj ? "<th>Projetos</th>" : "") + '<th>Rendimento</th><th>Saldo final</th></tr></thead><tbody>' +
      linhas.map(function (l) {
        return '<tr class="' + (l.renda ? "renda" : "") + (l.inicioRenda ? " inicio" : "") + '"><td>' + idadeTxt(l.idadeInicio) + "</td><td>" + brl(l.inicial) + "</td><td>" + (l.aportes ? brl(l.aportes) : "—") + "</td><td>" + (l.saques ? brl(-l.saques) : "—") + "</td>" +
          (proj ? "<td>" + (l.projetos ? brl(l.projetos) : "—") + "</td>" : "") + "<td>" + brl(l.jurosNoAno) + "</td><td><b>" + brl(l.p) + "</b></td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="cv-tab-nota">As linhas em destaque são os anos em que a renda já está sendo sacada' + (K.num(estado.renda) > 0 ? "" : " (informe a renda desejada para vê-los)") + ".</p>";
  }

  // ── Gráfico (SVG próprio) ───────────────────────────────────
  function escalaNice(max) {
    if (max <= 0) return { max: 1, passo: 1 };
    var bruto = max / 4, p10 = Math.pow(10, Math.floor(Math.log10(bruto))), f = bruto / p10;
    var passo = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p10;
    return { max: Math.ceil(max / passo) * passo, passo: passo };
  }
  // Trecho visível: tudo, ou o zoom escolhido (só na tela)
  function janela(r, z) {
    var s = r.base.serie, ini = s[0].idade, fim = s[s.length - 1].idade || ini + 1;
    if (z) { var de = Math.max(ini, z.de), ate = Math.min(fim, z.ate); if (ate - de >= 0.5) return { x0: de, x1: ate, zoom: true }; }
    return { x0: ini, x1: fim, zoom: false };
  }
  function geometria(r, W, H, pad, z) {
    pad = pad || { l: 64, r: 16, t: 26, b: 34 };
    var jn = janela(r, z), x0 = jn.x0, x1 = jn.x1;
    var max = 0;
    function maxVis(x) { var mx = 0; x.serie.forEach(function (p) { if (p.idade >= x0 - 1e-9 && p.idade <= x1 + 1e-9 && p.p > mx) mx = p.p; }); return mx; }
    // a escala segue a curva principal e, se couber sem esmagá-la, os cenários
    [r.base, r.semProjetos, r.plano].forEach(function (x) { if (x) max = Math.max(max, maxVis(x)); });
    [r.otimista, r.conservador].forEach(function (x) { if (x) { var mx = maxVis(x); if (mx > max && mx <= max * 2.5) max = mx; } });
    // a linha do necessário entra na escala, a não ser que esmague o trecho aproximado
    if (r.fire && r.fire < max * (jn.zoom ? 1.5 : 3)) max = Math.max(max, r.fire);
    var esc_ = escalaNice(max * 1.04);
    return {
      pad: pad, W: W, H: H, x0: x0, x1: Math.max(x1, x0 + 1 / 12), ymax: esc_.max, passo: esc_.passo, zoom: jn.zoom,
      X: function (idade) { return pad.l + (idade - x0) / (Math.max(x1, x0 + 1 / 12) - x0) * (W - pad.l - pad.r); },
      Y: function (v) { return pad.t + (1 - Math.min(v, esc_.max) / esc_.max) * (H - pad.t - pad.b); },
      Ylivre: function (v) { return pad.t + (1 - v / esc_.max) * (H - pad.t - pad.b); }   // sem cortar no topo
    };
  }
  function caminho(serie, g, passo) {
    var pts = [];
    for (var i = 0; i < serie.length; i += passo) pts.push(serie[i]);
    if (pts[pts.length - 1] !== serie[serie.length - 1]) pts.push(serie[serie.length - 1]);
    return pts.map(function (p, i) { return (i ? "L" : "M") + g.X(p.idade).toFixed(1) + " " + g.Y(p.p).toFixed(1); }).join(" ");
  }
  function grafico(r, W, H) {
    var g = geometria(r, W, H, null, zoom), s = r.base.serie, passo = (g.x1 - g.x0) * 12 > 240 ? 3 : 1, out = [];
    out.push('<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Gráfico da evolução do patrimônio">');
    // tudo o que é curva fica dentro da área do gráfico (importa no zoom)
    out.push('<defs><clipPath id="cv-clip"><rect x="' + g.pad.l + '" y="' + (g.pad.t - 2) + '" width="' + (W - g.pad.l - g.pad.r) + '" height="' + (H - g.pad.t - g.pad.b + 2) + '"/></clipPath></defs>');
    // grade e eixo y
    for (var v = 0; v <= g.ymax + 1e-6; v += g.passo) {
      var y = g.Y(v).toFixed(1);
      out.push('<line x1="' + g.pad.l + '" x2="' + (W - g.pad.r) + '" y1="' + y + '" y2="' + y + '" class="g-grade"/>');
      out.push('<text x="' + (g.pad.l - 10) + '" y="' + (+y + 4) + '" class="g-eixo" text-anchor="end">' + (v ? curto(v).replace("R$ ", "") : "0") + "</text>");
    }
    // eixo x: idades
    var anos = g.x1 - g.x0, pa = anos > 50 ? 10 : anos > 20 ? 5 : anos > 8 ? 2 : 1;
    for (var a = Math.ceil(g.x0 / pa - 1e-9) * pa; a <= g.x1 + 1e-6; a += pa) {
      out.push('<text x="' + g.X(a).toFixed(1) + '" y="' + (H - 12) + '" class="g-eixo" text-anchor="middle">' + a + "</text>");
    }
    out.push('<text x="' + (W - g.pad.r) + '" y="' + (H - 0) + '" class="g-eixo" text-anchor="end">idade</text>');
    // independência
    var indep = K.num(estado.independencia);
    if (isFinite(indep) && indep > g.x0 && indep < g.x1) {
      var xi = g.X(indep).toFixed(1);
      out.push('<line x1="' + xi + '" x2="' + xi + '" y1="' + g.pad.t + '" y2="' + (H - g.pad.b) + '" class="g-indep"/>');
      out.push('<text x="' + (+xi + 6) + '" y="' + (g.pad.t + 10) + '" class="g-rot">' + (K.num(estado.renda) > 0 ? "início da renda" : "para de aportar") + "</text>");
    }
    // cenários: uma linha tracejada para cada taxa (2 p.p. a mais e a menos).
    // Se o otimista for muito maior que a curva principal, ele sai pelo topo.
    if (r.conservador && r.otimista) {
      var so = r.otimista.serie, sc = r.conservador.serie;
      var ptL = function (q) { return g.X(q.idade).toFixed(1) + " " + g.Ylivre(q.p).toFixed(1); };
      var trilha = function (serie) { return "M" + serie.filter(function (q, k) { return k % passo === 0 || k === serie.length - 1; }).map(ptL).join(" L"); };
      out.push('<g clip-path="url(#cv-clip)"><path d="' + trilha(so) + '" class="g-cen otim"/><path d="' + trilha(sc) + '" class="g-cen cons"/></g>');
    }
    // área e linha principal
    var d = caminho(s, g, passo);
    out.push('<g clip-path="url(#cv-clip)"><path d="' + d + " L" + g.X(s[s.length - 1].idade).toFixed(1) + " " + g.Y(0).toFixed(1) + " L" + g.X(s[0].idade).toFixed(1) + " " + g.Y(0).toFixed(1) + 'Z" class="g-area"/>');
    if (r.semProjetos) out.push('<path d="' + caminho(r.semProjetos.serie, g, passo) + '" class="g-sem"/>');
    if (r.plano) out.push('<path d="' + caminho(r.plano.serie, g, passo) + '" class="g-plano"/>');
    out.push('<path d="' + d + '" class="g-linha"/></g>');
    // patrimônio necessário
    if (r.fire && r.fire <= g.ymax) {
      var yf = g.Y(r.fire).toFixed(1);
      out.push('<line x1="' + g.pad.l + '" x2="' + (W - g.pad.r) + '" y1="' + yf + '" y2="' + yf + '" class="g-fire"/>');
      // rótulo à direita: à esquerda ele batia nos nomes dos projetos de vida
      out.push('<text x="' + (W - g.pad.r - 4) + '" y="' + (yf - 6) + '" class="g-rot cobre" text-anchor="end">necessário · ' + curto(r.fire) + "</text>");
    }
    if (r.alcanca && r.fire <= g.ymax && r.alcanca.idade <= g.x1 && r.alcanca.idade >= g.x0) out.push('<circle cx="' + g.X(r.alcanca.idade).toFixed(1) + '" cy="' + g.Y(r.fire).toFixed(1) + '" r="5" class="g-alc"><title>Alcança o necessário aos ' + idadeTxt(r.alcanca.idade) + '</title></circle>');
    // projetos de vida (marca no primeiro mês de cada um)
    var vistos = {};
    r.eventos.forEach(function (ev) {
      var k = (ev.projeto.nome || "") + "|" + ev.projeto.idade;
      if (vistos[k]) return; vistos[k] = 1;
      var pt = s[Math.min(ev.mes, s.length - 1)];
      if (!pt || ev.mes > s.length - 1 || pt.idade < g.x0 || pt.idade > g.x1) return;
      var x = g.X(pt.idade), y = g.Y(pt.p);
      out.push('<g class="g-proj ' + (ev.valor < 0 ? "saida" : "entrada") + '"><line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (y - 7).toFixed(1) + '" y2="' + (y - 22).toFixed(1) + '"/>' +
        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4.5"/>' +
        '<text x="' + x.toFixed(1) + '" y="' + (y - 26).toFixed(1) + '" text-anchor="middle">' + esc((ev.projeto.nome || (ev.valor < 0 ? "Saída" : "Entrada")).slice(0, 26)) + "</text></g>");
    });
    out.push('<rect id="cv-sel" class="g-sel" x="0" y="' + g.pad.t + '" width="0" height="' + (H - g.pad.t - g.pad.b) + '" visibility="hidden"/>');
    out.push('<line id="cv-cursor" class="g-cursor" y1="' + g.pad.t + '" y2="' + (H - g.pad.b) + '" x1="0" x2="0" visibility="hidden"/>');
    out.push('<rect x="' + g.pad.l + '" y="' + g.pad.t + '" width="' + (W - g.pad.l - g.pad.r) + '" height="' + (H - g.pad.t - g.pad.b) + '" fill="transparent" id="cv-hover"/>');
    out.push("</svg>");
    return out.join("");
  }

  function ligarResultados() {
    var hov = el.querySelector("#cv-hover"), svg = hov && hov.ownerSVGElement, tip = el.querySelector("#cv-tip"), cur = el.querySelector("#cv-cursor"), sel = el.querySelector("#cv-sel");
    var arrasto = null;
    function localX(ev) { var pt = svg.createSVGPoint(), t = ev.touches ? ev.touches[0] : ev; pt.x = t.clientX; pt.y = t.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()).x; }
    if (hov) {
      // arrastar sobre o gráfico (mouse) aproxima o trecho escolhido
      hov.addEventListener("mousedown", function (ev) { ev.preventDefault(); arrasto = { x: localX(ev) }; });
      var soltar = function () {
        window.removeEventListener("mouseup", soltar);
        var a = arrasto; arrasto = null; if (!a) return;
        sel.setAttribute("visibility", "hidden");
        if (a.fim === undefined || Math.abs(a.fim - a.x) < 12) return;
        var g = geometria(ultimo, GW, GH, null, zoom);
        function idadeEm(x) { return g.x0 + (Math.max(g.pad.l, Math.min(GW - g.pad.r, x)) - g.pad.l) / (GW - g.pad.l - g.pad.r) * (g.x1 - g.x0); }
        var de = idadeEm(Math.min(a.x, a.fim)), ate = idadeEm(Math.max(a.x, a.fim));
        if (ate - de >= 1) { zoom = { de: Math.floor(de), ate: Math.ceil(ate) }; atualizar(); }
      };
      hov.addEventListener("mousedown", function () { window.addEventListener("mouseup", soltar); });
      var mover = function (ev) {
        var r = ultimo, g = geometria(r, GW, GH, null, zoom), pt = svg.createSVGPoint();
        var t = ev.touches ? ev.touches[0] : ev; pt.x = t.clientX; pt.y = t.clientY;
        var loc = pt.matrixTransform(svg.getScreenCTM().inverse());
        var idade = g.x0 + (loc.x - g.pad.l) / (GW - g.pad.l - g.pad.r) * (g.x1 - g.x0);
        var m = Math.max(0, Math.min(r.base.serie.length - 1, Math.round((idade - r.base.serie[0].idade) * 12)));
        if (arrasto) { var xa = Math.min(arrasto.x, loc.x), xb = Math.max(arrasto.x, loc.x); xa = Math.max(g.pad.l, xa); xb = Math.min(GW - g.pad.r, xb); sel.setAttribute("x", xa); sel.setAttribute("width", Math.max(0, xb - xa)); sel.setAttribute("visibility", "visible"); arrasto.fim = loc.x; }
        var p = r.base.serie[m], x = g.X(p.idade);
        cur.setAttribute("x1", x); cur.setAttribute("x2", x); cur.setAttribute("visibility", "visible");
        tip.hidden = false;
        tip.innerHTML = "<b>" + idadeTxt(p.idade) + "</b><div>Patrimônio: <b>" + brl(p.p) + "</b></div>" +
          (r.plano ? "<div>Com o aporte necessário: " + brl(r.plano.serie[m].p) + "</div>" : "") +
          (r.semProjetos ? "<div>Sem os projetos: " + brl(r.semProjetos.serie[m].p) + "</div>" : "") +
          (r.conservador ? "<div>Cenários: " + curto(r.conservador.serie[m].p) + " a " + curto(r.otimista.serie[m].p) + "</div>" : "") +
          "<div>Investido: " + brl(p.investido) + "</div><div>Juros: " + brl(p.juros) + "</div>";
        var box = el.querySelector("#cv-svg").getBoundingClientRect(), px = x / GW * box.width;
        tip.style.left = Math.min(box.width - tip.offsetWidth - 4, Math.max(4, px + 12)) + "px";
      };
      hov.addEventListener("mousemove", mover);
      hov.addEventListener("touchmove", function (e) { mover(e); }, { passive: true });
      hov.addEventListener("touchstart", mover, { passive: true });
      hov.addEventListener("mouseleave", function () { tip.hidden = true; cur.setAttribute("visibility", "hidden"); });
    }
    // campos do zoom (também servem no celular)
    el.querySelectorAll("[data-zoom]").forEach(function (inp) {
      inp.addEventListener("change", function () {
        var de = K.num(el.querySelector('[data-zoom="de"]').value), ate = K.num(el.querySelector('[data-zoom="ate"]').value), jn = janela(ultimo, null);
        if (!isFinite(de)) de = jn.x0; if (!isFinite(ate)) ate = jn.x1;
        if (ate < de) { var t = de; de = ate; ate = t; }
        // pediu para ver além do fim da análise: estende o período até lá
        if (ate > jn.x1 + 1e-9 && ate <= K.num(estado.idade) + 100) {
          var anos = ate - K.num(estado.idade);
          estado.periodo = fmtCampo(estado.periodoTipo === "meses" ? Math.round(anos * 12) : Math.round(anos * 10) / 10); guardar();
          var cp = el.querySelector('[data-k="periodo"]'); if (cp) cp.value = estado.periodo;
          ultimo = K.resultado(estado); jn = janela(ultimo, null);
        }
        zoom = (de <= jn.x0 + 1e-9 && ate >= jn.x1 - 1e-9) || ate - de < 1 ? null : { de: de, ate: ate };
        atualizar();
      });
    });
    var tudo = el.querySelector("[data-zoom-tudo]");
    if (tudo) tudo.addEventListener("click", function () { zoom = null; atualizar(); });
    var bt = el.querySelector("[data-tabela]");
    if (bt) bt.addEventListener("click", function () { tabelaAberta = !tabelaAberta; atualizar(); });
    var como = el.querySelector("[data-como]");
    if (como) como.addEventListener("click", function () { comoAberto = !comoAberto; atualizar(); });
    var pdfBt = el.querySelector("[data-pdf]");
    if (pdfBt) pdfBt.addEventListener("click", baixarPDF);
    var envBt = el.querySelector("[data-enviar]");
    if (envBt) envBt.addEventListener("click", function () { baixarPDF(true); });
  }

  // ── Eventos do formulário ────────────────────────────────────
  function ligar() {
    var form = el.querySelector(".cv-form");
    form.addEventListener("input", function (e) {
      var t = e.target;
      if (t.dataset.k) { estado[t.dataset.k] = t.value; guardar(); atualizar(); return; }
      var linha = t.closest("[data-i]");
      if (linha && t.dataset.p) {
        estado.projetos[Number(linha.dataset.i)][t.dataset.p] = t.value; guardar();
        if (t.dataset.p === "recorrencia") redesenharProjetos(); else atualizar();
      }
    });
    form.addEventListener("change", function (e) {
      var t = e.target;
      if (t.matches("[data-cenarios]")) { estado.cenarios = t.checked; guardar(); atualizar(); return; }
      var linha = t.closest("[data-i]");
      if (linha && t.dataset.p) { estado.projetos[Number(linha.dataset.i)][t.dataset.p] = t.value; guardar(); if (t.dataset.p === "recorrencia") redesenharProjetos(); else atualizar(); }
    });
    // formata os números ao sair do campo: 100000 → 100.000
    form.addEventListener("focusout", function (e) {
      var t = e.target;
      if (t.dataset.k && !t.hasAttribute("data-texto") && t.value.trim()) { var v = fmtCampo(t.value, 4); if (v !== t.value) { t.value = v; estado[t.dataset.k] = v; guardar(); } }
      if (t.dataset.p === "valor" && t.value.trim()) { var w = fmtCampo(t.value); t.value = w; estado.projetos[Number(t.closest("[data-i]").dataset.i)].valor = w; guardar(); }
    });
    form.addEventListener("click", function (e) {
      var tg = e.target.closest("[data-toggle]");
      if (tg) {
        var k = tg.dataset.toggle, antes = estado[k];
        if (antes === tg.dataset.v) return;
        // ao trocar a unidade, converte o número para continuar valendo o mesmo
        if (k === "taxaTipo") { var t = K.num(estado.taxa) / 100; if (isFinite(t)) estado.taxa = fmtCampo(100 * (tg.dataset.v === "mensal" ? Math.pow(1 + t, 1 / 12) - 1 : Math.pow(1 + t, 12) - 1), tg.dataset.v === "mensal" ? 4 : 2); }
        if (k === "periodoTipo") { var p = K.num(estado.periodo); if (isFinite(p)) estado.periodo = fmtCampo(tg.dataset.v === "meses" ? Math.round(p * 12) : +(p / 12).toFixed(1)); }
        estado[k] = tg.dataset.v; guardar();
        if (k === "modo") { var sc = window.scrollY; render(); window.scrollTo(0, sc); return; }
        var inp = el.querySelector('[data-k="' + (k === "taxaTipo" ? "taxa" : "periodo") + '"]'); inp.value = estado[k === "taxaTipo" ? "taxa" : "periodo"];
        tg.parentNode.querySelectorAll("button").forEach(function (b) { var on = b === tg; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
        atualizar(); return;
      }
      var rem = e.target.closest("[data-rem]");
      if (rem) { estado.projetos.splice(Number(rem.dataset.rem), 1); guardar(); redesenharProjetos(); return; }
      if (e.target.closest("[data-add]")) {
        var id = K.num(estado.idade);
        estado.projetos.push({ nome: "", tipo: "saida", idade: isFinite(id) ? String(Math.round(id) + 5) : "", valor: "", recorrencia: "unica", meses: "" });
        guardar(); redesenharProjetos(); var ns = el.querySelectorAll('.cv-proj [data-p="nome"]'); ns[ns.length - 1].focus(); return;
      }
      if (e.target.closest("[data-limpar]")) {
        var b = e.target.closest("[data-limpar]");
        if (b.dataset.conf !== "1") { var txt0 = b.textContent; b.dataset.conf = "1"; b.textContent = "Clique de novo para apagar esta simulação"; setTimeout(function () { if (b.isConnected) { b.dataset.conf = ""; b.textContent = txt0; } }, 4000); return; }
        estado = b.dataset.limpar === "exemplo" ? padrao() : vazio(); zoom = null; guardar(); render();
      }
    });
  }
  function redesenharProjetos() {
    el.querySelector("#cv-projs").innerHTML = estado.projetos.map(linhaProjeto).join("");
    atualizar();
  }

  // ── PDF ──────────────────────────────────────────────────────
  var scripts = {};
  function carregarLib(url) {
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
      if (!cacheFontes) { var ks = Object.keys(FONTES), bs = await Promise.all(ks.map(function (k) { return base64(FONTES[k]); })); cacheFontes = {}; ks.forEach(function (k, i) { cacheFontes[k] = bs[i]; }); }
      Object.keys(cacheFontes).forEach(function (k) { var p = k.split("|"), arq = p[0] + "-" + p[1] + ".ttf"; doc.addFileToVFS(arq, cacheFontes[k]); doc.addFont(arq, p[0], p[1]); });
      return { sans: "Archivo", serif: "Newsreader" };
    } catch (e) { cacheFontes = null; return { sans: "helvetica", serif: "times" }; }
  }
  function baixarBlob(blob, nome) {
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  async function baixarPDF(paraCliente) {
    var b = el.querySelector(paraCliente === true ? "[data-enviar]" : "[data-pdf]"), st = el.querySelector("[data-status]");
    b.disabled = true; st.className = "ext-status"; st.textContent = "Gerando o PDF…";
    try {
      var r = await pdf(estado, K.resultado(estado));
      if (paraCliente === true) { st.textContent = ""; await enviarFn(r.blob, r.nome, (estado.nome || "").trim()); return; }
      baixarBlob(r.blob, r.nome); st.className = "ext-status ok"; st.textContent = "PDF baixado: " + r.nome; }
    catch (e) { console.error(e); st.className = "ext-status erro"; st.textContent = e.message || "Não consegui gerar o PDF."; }
    finally { b.disabled = false; }
  }

  var PET = [18, 59, 71], PET2 = [11, 37, 48], COB = [192, 138, 78], COB2 = [212, 155, 92], PAP = [242, 237, 228], LIN = [220, 212, 198], LIN2 = [237, 231, 220], T2 = [72, 83, 79], T3 = [107, 99, 88], T4 = [138, 129, 117], VERDE = [47, 107, 76], TERRA = [168, 74, 50];

  async function pdf(e, r) {
    await carregarLib(LIBS.jspdf); await carregarLib(LIBS.autotable);
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true });
    var F = await fontes(doc), W = 210, H = 297, M = 18, CW = W - 2 * M;
    var nome = (e.nome || "").trim();
    doc.setProperties({ title: "Curva de liberdade financeira" + (nome ? " · " + nome : ""), author: "VHG · Planejamento Financeiro", creator: "VHG" });
    function cor(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function fundo(c) { doc.setFillColor(c[0], c[1], c[2]); }
    function traco(c) { doc.setDrawColor(c[0], c[1], c[2]); }
    function fonte(f, s, st) { doc.setFont(f, st || "normal"); doc.setFontSize(s); }
    function espacado(txt, x, y, esp, al) { var w = 0, ch = String(txt).split(""); ch.forEach(function (c) { w += doc.getTextWidth(c) + esp; }); var x0 = al === "right" ? x - w + esp : x; ch.forEach(function (c) { doc.text(c, x0, y); x0 += doc.getTextWidth(c) + esp; }); }

    // cabeçalho
    var hCab = 62;
    fundo(PET); doc.rect(0, 0, W, hCab, "F");
    traco([40, 80, 92]); doc.setLineWidth(0.25); doc.circle(W - 6, 4, 48, "S");
    fonte(F.serif, 17); cor(PAP); doc.text("VHG", M, 22);
    fonte(F.sans, 6); cor([200, 196, 188]); espacado("PLANEJAMENTO FINANCEIRO", M + 17, 21.6, 0.9);
    traco(COB2); doc.line(M, 35.9, M + 8, 35.9); fonte(F.sans, 7.5); cor(COB2); espacado("CURVA DE LIBERDADE FINANCEIRA", M + 11, 37, 1);
    fonte(F.serif, 26); cor(PAP); doc.text(nome || "Projeção do patrimônio", M, 49);
    var hoje = new Date();
    fonte(F.sans, 8.5); cor([205, 205, 198]); doc.text("Simulação de " + hoje.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }), M, 56);
    var y = hCab + 10;

    // números-chave
    var ks = kpis(r), kw = (CW - 3 * 4) / 4;
    ks.forEach(function (k, i) {
      var x = M + i * (kw + 4);
      fundo(k[3] ? PET : PAP); doc.roundedRect(x, y, kw, 26, 3, 3, "F");
      fonte(F.sans, 5.6); cor(k[3] ? COB2 : T4); espacado(k[0], x + 4, y + 6.5, 0.35);
      fonte(F.serif, k[1].length > 13 ? 12 : 14.5); cor(k[3] ? PAP : PET); doc.text(k[1], x + 4, y + 14);
      fonte(F.sans, 6.4); cor(k[3] ? [200, 205, 200] : T3); doc.text(doc.splitTextToSize(k[2], kw - 8).slice(0, 2), x + 4, y + 19, { lineHeightFactor: 1.3 });
    });
    y += 36;

    // gráfico
    fonte(F.serif, 15); cor(PET); doc.text("Evolução do patrimônio", M, y); y += 4;
    var gh = 92, gx = M, gw = CW, g = geometria(r, gw, gh, { l: 13, r: 2, t: 6, b: 8 }), sc = function (p) { return [gx + p[0], y + p[1]]; };
    function lin(serie, passo) { var pts = []; for (var i = 0; i < serie.length; i += passo) pts.push(serie[i]); pts.push(serie[serie.length - 1]); return pts.map(function (p) { return sc([g.X(p.idade), g.Y(p.p)]); }); }
    function poli(pts) { var segs = []; for (var i = 1; i < pts.length; i++) segs.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]); return segs; }
    fonte(F.sans, 6.5); cor(T4); doc.setLineWidth(0.15); traco(LIN2);
    for (var v = 0; v <= g.ymax + 1e-6; v += g.passo) { var p0 = sc([g.pad.l, g.Y(v)]); doc.line(p0[0], p0[1], gx + gw - g.pad.r, p0[1]); doc.text(v ? curto(v).replace("R$ ", "") : "0", p0[0] - 2, p0[1] + 1, { align: "right" }); }
    var anos = g.x1 - g.x0, pa = anos > 50 ? 10 : anos > 20 ? 5 : anos > 8 ? 2 : 1;
    for (var a = Math.ceil(g.x0 / pa) * pa; a <= g.x1 + 1e-6; a += pa) { var pp = sc([g.X(a), gh - g.pad.b + 6]); doc.text(String(a), pp[0], pp[1], { align: "center" }); }
    var passo = r.base.serie.length > 240 ? 6 : 2;
    if (r.conservador) {
      // uma linha tracejada por cenário, só até o topo do gráfico
      [[r.otimista, VERDE], [r.conservador, TERRA]].forEach(function (c) {
        var seg = [];
        function fecha() { if (seg.length > 1) { traco(c[1]); doc.setLineWidth(0.35); doc.setLineDashPattern([1.2, 1], 0); doc.lines(poli(seg), seg[0][0], seg[0][1]); doc.setLineDashPattern([], 0); } seg = []; }
        for (var q = 0; q < c[0].serie.length; q += passo) { var pt = c[0].serie[q]; if (pt.p <= g.ymax) seg.push(sc([g.X(pt.idade), g.Y(pt.p)])); else fecha(); }
        fecha();
      });
    }
    var base = lin(r.base.serie, passo), area = base.concat([sc([g.X(r.base.serie[r.base.serie.length - 1].idade), g.Y(0)]), sc([g.X(r.base.serie[0].idade), g.Y(0)])]);
    doc.setGState(new doc.GState({ opacity: 0.16 })); fundo(PET); doc.lines(poli(area), area[0][0], area[0][1], [1, 1], "F", true); doc.setGState(new doc.GState({ opacity: 1 }));
    if (r.semProjetos) { var sp = lin(r.semProjetos.serie, passo); traco(T4); doc.setLineWidth(0.35); doc.setLineDashPattern([1.2, 1.2], 0); doc.lines(poli(sp), sp[0][0], sp[0][1]); doc.setLineDashPattern([], 0); }
    if (r.plano) { var pl = lin(r.plano.serie, passo); traco(COB); doc.setLineWidth(0.45); doc.lines(poli(pl), pl[0][0], pl[0][1]); }
    traco(PET); doc.setLineWidth(0.6); doc.lines(poli(base), base[0][0], base[0][1]);
    if (r.fire && r.fire <= g.ymax) { var f0 = sc([g.pad.l, g.Y(r.fire)]); traco(COB); doc.setLineWidth(0.35); doc.setLineDashPattern([2, 1.4], 0); doc.line(f0[0], f0[1], gx + gw - g.pad.r, f0[1]); doc.setLineDashPattern([], 0); fonte(F.sans, 6.5); cor(COB); doc.text("necessário · " + curto(r.fire), gx + gw - g.pad.r - 1, f0[1] - 1.5, { align: "right" }); }
    var indep = K.num(e.independencia);
    if (isFinite(indep) && indep > g.x0 && indep < g.x1) { var i0 = sc([g.X(indep), g.pad.t]); traco(LIN); doc.setLineWidth(0.25); doc.setLineDashPattern([0.8, 1], 0); doc.line(i0[0], i0[1], i0[0], y + gh - g.pad.b); doc.setLineDashPattern([], 0); fonte(F.sans, 6); cor(T4); doc.text(K.num(e.renda) > 0 ? "início da renda" : "para de aportar", i0[0] + 1.5, i0[1] + 3); }
    var vistos = {};
    r.eventos.forEach(function (ev) {
      var k = (ev.projeto.nome || "") + "|" + ev.projeto.idade; if (vistos[k]) return; vistos[k] = 1;
      var pt = r.base.serie[ev.mes]; if (!pt) return;
      var c = sc([g.X(pt.idade), g.Y(pt.p)]);
      fundo(ev.valor < 0 ? COB : [47, 107, 76]); doc.circle(c[0], c[1], 1.1, "F");
      fonte(F.sans, 6.2); cor(T2); doc.text((ev.projeto.nome || (ev.valor < 0 ? "Saída" : "Entrada")).slice(0, 28), c[0], c[1] - 3, { align: "center" });
    });
    y += gh + 2;
    // legenda
    fonte(F.sans, 7); var lx = M;
    function leg(t, desenha) { if (lx > M && lx + doc.getTextWidth(t) + 7 > W - M) { lx = M; y += 5; } desenha(lx, y); cor(T3); doc.text(t, lx + 7, y + 1); lx += doc.getTextWidth(t) + 12; }
    leg("Patrimônio", function (x, yy) { traco(PET); doc.setLineWidth(0.6); doc.line(x, yy, x + 5, yy); });
    if (r.plano) leg("Com o aporte necessário", function (x, yy) { traco(COB); doc.setLineWidth(0.45); doc.line(x, yy, x + 5, yy); });
    if (r.semProjetos) leg("Sem os projetos", function (x, yy) { traco(T4); doc.setLineWidth(0.35); doc.setLineDashPattern([1.2, 1.2], 0); doc.line(x, yy, x + 5, yy); doc.setLineDashPattern([], 0); });
    if (r.conservador) {
      leg("Com " + pct(r.otimista.taxaAnual, 1) + " a.a.", function (x, yy) { traco(VERDE); doc.setLineWidth(0.35); doc.setLineDashPattern([1.2, 1], 0); doc.line(x, yy, x + 5, yy); doc.setLineDashPattern([], 0); });
      leg("Com " + pct(r.conservador.taxaAnual, 1) + " a.a.", function (x, yy) { traco(TERRA); doc.setLineWidth(0.35); doc.setLineDashPattern([1.2, 1], 0); doc.line(x, yy, x + 5, yy); doc.setLineDashPattern([], 0); });
    }
    if (r.fire) leg("Patrimônio necessário", function (x, yy) { traco(COB); doc.setLineWidth(0.35); doc.setLineDashPattern([1.4, 1], 0); doc.line(x, yy, x + 5, yy); doc.setLineDashPattern([], 0); });
    y += 9;

    // premissas
    var prem = [
      ["Idade hoje", fmtCampo(e.idade) + " anos"], ["Patrimônio investido hoje", brl(K.num(e.patrimonio) || 0)],
      ["Aporte mensal", brl(K.num(e.aporte) || 0) + (K.num(e.reajuste) ? ", reajustado " + fmtCampo(e.reajuste) + "% ao ano" : "")],
      ["Taxa de juros", fmtCampo(e.taxa) + "% " + (e.taxaTipo === "mensal" ? "ao mês" : "ao ano") + (K.custosDe(e) ? ", menos " + fmtCampo(e.custos) + "% de custos e IR sobre o rendimento (" + pct(K.taxaAnualDe(e)) + " ao ano)" : "")],
      ["Período", fmtCampo(e.periodo) + " " + e.periodoTipo]
    ];
    if (isFinite(K.num(e.independencia))) prem.push(["Para de aportar aos", fmtCampo(e.independencia) + " anos"]);
    if (r.fire) prem.push(["Renda desejada", brl(K.num(e.renda)) + " por mês, " + (e.modo === "consumir" ? "consumindo o patrimônio até os " + fmtCampo(e.ateIdade) + " anos" + (K.num(e.heranca) > 0 ? " e deixando " + brl(K.num(e.heranca)) + " de herança" : "")
      : "vivendo só da renda (o patrimônio não diminui)" + (K.num(e.taxaSaque) > 0 ? ", com taxa de saque de " + fmtCampo(e.taxaSaque) + "% ao ano" : ""))]);
    function tab(head, body, opts) {
      doc.autoTable(Object.assign({ head: [head], body: body, startY: y, margin: { left: M, right: M, top: 24, bottom: 22 }, theme: "plain",
        styles: { font: F.sans, fontSize: 8, textColor: T2, cellPadding: { top: 1.6, bottom: 1.6, left: 0, right: 2.5 }, lineColor: LIN2, lineWidth: { bottom: 0.2 } },
        headStyles: { font: F.sans, fontStyle: "normal", fontSize: 6.4, textColor: T4, lineColor: LIN, lineWidth: { bottom: 0.3 } } }, opts || {}));
      y = doc.lastAutoTable.finalY + 8;
    }
    function titulo(t) { if (y > H - 50) { doc.addPage(); y = 28; } fonte(F.serif, 15); cor(PET); doc.text(t, M, y); y += 3; }
    // o plano em uma frase e os números de apoio
    var fr = frase(r).replace(/<[^>]+>/g, "");
    if (fr) {
      titulo("O plano em uma frase"); y += 3;
      fonte(F.serif, 11.5); cor(PET2); var lf = doc.splitTextToSize(fr, CW); doc.text(lf, M, y, { lineHeightFactor: 1.45 }); y += lf.length * 11.5 * 0.3528 * 1.45 + 6;
    }
    var ds = detalhes(r);
    if (ds.length) { titulo("Números do plano"); tab(["", "", ""], ds.map(function (d) { return [d[0], d[1], d[2]]; }), { showHead: false, columnStyles: { 0: { cellWidth: 52, textColor: T4 }, 1: { cellWidth: 38, textColor: PET2 }, 2: { textColor: T3, fontSize: 7.4 } } }); }
    titulo("Premissas");
    tab(["", ""], prem, { showHead: false, columnStyles: { 0: { cellWidth: 52, textColor: T4 }, 1: { textColor: PET2 } } });
    if (e.projetos.some(function (p) { return K.num(p.valor); })) {
      titulo("Projetos de vida");
      tab(["PROJETO", "IDADE", "TIPO", "VALOR"], e.projetos.filter(function (p) { return K.num(p.valor); }).map(function (p) {
        return [p.nome || "—", fmtCampo(p.idade) + " anos", p.tipo === "entrada" ? "Entrada" : "Saída", brl(Math.abs(K.num(p.valor))) + (p.recorrencia === "mensal" ? " por mês, " + (p.meses || 1) + " meses" : "")];
      }), { columnStyles: { 3: { halign: "right", textColor: PET2 } }, didParseCell: function (h) { if (h.section === "head" && h.column.index === 3) h.cell.styles.halign = "right"; } });
    }
    titulo("Ano a ano");
    var temProj = r.eventos.length > 0, linhasAno = K.anual(r.base);
    var cab = ["IDADE", "SALDO INICIAL", "APORTES", "SAQUES"].concat(temProj ? ["PROJETOS"] : []).concat(["RENDIMENTO", "SALDO FINAL"]), ult = cab.length - 1;
    tab(cab, linhasAno.map(function (l) {
      return [idadeTxt(l.idadeInicio), brl(l.inicial), l.aportes ? brl(l.aportes) : "—", l.saques ? brl(-l.saques) : "—"].concat(temProj ? [l.projetos ? brl(l.projetos) : "—"] : []).concat([brl(l.jurosNoAno), brl(l.p)]);
    }), { styles: { font: F.sans, fontSize: 7.2, textColor: T2, halign: "right", cellPadding: { top: 1.5, bottom: 1.5, left: 0, right: 2 }, lineColor: LIN2, lineWidth: { bottom: 0.2 } },
      columnStyles: (function () { var c = { 0: { halign: "left" } }; c[ult] = { textColor: PET2 }; return c; })(),
      didParseCell: function (h) {
        if (h.section === "head") h.cell.styles.halign = h.column.index > 0 ? "right" : "left";
        if (h.section === "body" && linhasAno[h.row.index].renda) h.cell.styles.fillColor = [249, 242, 233];
      } });

    var total = doc.getNumberOfPages();
    for (var p = 1; p <= total; p++) {
      doc.setPage(p);
      if (p > 1) { fonte(F.serif, 10.5); cor(PET); doc.text("VHG", M, 13); fonte(F.sans, 6.3); cor(T4); espacado("CURVA DE LIBERDADE FINANCEIRA", M + 11, 12.7, 0.6); if (nome) espacado(nome.toUpperCase().slice(0, 40), W - M, 12.7, 0.6, "right"); }
      traco(LIN); doc.setLineWidth(0.2); doc.line(M, H - 15, W - M, H - 15);
      fonte(F.sans, 6.4); cor(T4);
      doc.text("Simulação com taxa constante, para orientar decisões. Rentabilidade passada não garante resultado futuro.", M, H - 10.5);
      doc.text(String(p).padStart(2, "0") + " · " + String(total).padStart(2, "0"), W - M, H - 10.5, { align: "right" });
    }
    var arq = "curva-liberdade-financeira" + (nome ? "-" + nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "") + ".pdf";
    return { blob: doc.output("blob"), nome: arq };
  }

  return {
    // opcoes.enviar(blob, nome, cliente): botão "Enviar ao cliente" (admin)
    // opcoes.publico: página aberta do site (outro rascunho, textos para o visitante)
    montar: function (alvo, opcoes) {
      el = alvo; publico = !!(opcoes && opcoes.publico);
      enviarFn = (opcoes && opcoes.enviar) || null;   // só no admin: envia o PDF para a área de um cliente
      if (publico) CHAVE = "vhg-curva-publica";
      estado = (publico ? null : carregar()) || inicial(); render();
    },
    _estado: function () { return estado; }
  };
})();

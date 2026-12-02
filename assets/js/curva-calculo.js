// ─────────────────────────────────────────────────────────────
//  curva-calculo.js — contas da curva de liberdade financeira
//
//  Simulação mês a mês, em dinheiro de hoje:
//    patrimônio(m) = patrimônio(m-1) × (1 + taxa do mês)
//                    + aporte (até a independência)
//                    − renda (depois da independência)
//                    ± projetos de vida (saídas e entradas)
//  A taxa é a que o Vitor combinar com o cliente: a ferramenta não
//  desconta inflação por conta própria. Custos e IR são opcionais e
//  saem do rendimento: taxa líquida = taxa × (1 − custos).
//  Patrimônio necessário na independência:
//    · viver de renda:  renda ÷ taxa do mês (o patrimônio não diminui),
//                       ou renda anual ÷ taxa de saque, se informada
//    · consumir até X:  valor presente da renda até a idade X
//                       + herança desejada trazida a valor presente
//  Sem DOM: pode ser testado sozinho.
// ─────────────────────────────────────────────────────────────
window.VHG_CURVA_CALC = (function () {
  "use strict";

  // "100.000,50", "R$ 2.000", "6,5", "1500.75" → número (ou NaN)
  function num(v) {
    if (typeof v === "number") return v;
    var s = String(v === undefined || v === null ? "" : v).replace(/[R$\s%]/g, "").trim();
    if (!s) return NaN;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    else if ((s.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, "");
    return Number(s);
  }
  function n0(v, padrao) { var x = num(v); return isFinite(x) ? x : (padrao || 0); }

  // Taxa bruta ao ano (como foi digitada, mais o desvio do cenário)
  function taxaBrutaDe(e, deltaPP) {
    var t = n0(e.taxa) / 100;
    var anual = e.taxaTipo === "mensal" ? Math.pow(1 + t, 12) - 1 : t;
    return anual + (deltaPP || 0) / 100;
  }
  function custosDe(e) { return Math.min(0.9, Math.max(0, n0(e.custos) / 100)); }
  // Taxa usada na projeção: a bruta menos custos e IR sobre o rendimento
  // Os cenários (deltaPP) mexem na taxa já líquida: 2 p.p. são 2 p.p. no resultado.
  function taxaAnualDe(e, deltaPP) { return taxaBrutaDe(e) * (1 - custosDe(e)) + (deltaPP || 0) / 100; }
  function mensal(anual) { return Math.pow(1 + anual, 1 / 12) - 1; }

  function mesesDigitados(e) {
    var p = Math.max(0, n0(e.periodo));
    return Math.round(e.periodoTipo === "meses" ? p : p * 12);
  }
  // Idade mais distante que o usuário digitou em algum campo (independência,
  // consumir até, projetos de vida). A análise vai pelo menos até ela, para
  // nenhuma idade ficar de fora do gráfico só porque o período acabou antes.
  function idadeMaisDistante(e) {
    var idade = n0(e.idade), fim = idade, indep = num(e.independencia), ate = num(e.ateIdade);
    if (isFinite(indep) && indep > idade) {
      fim = Math.max(fim, indep);
      if (n0(e.renda) > 0) fim = Math.max(fim, e.modo === "consumir" && isFinite(ate) && ate > indep ? ate : indep + 10);
    }
    (e.projetos || []).forEach(function (p) {
      var q = num(p.idade);
      if (!isFinite(q) || !n0(p.valor)) return;
      fim = Math.max(fim, q + (p.recorrencia === "mensal" ? Math.max(1, Math.round(n0(p.meses, 1))) / 12 : 0));
    });
    return fim;
  }
  function mesesDoPeriodo(e) {
    var auto = Math.ceil((idadeMaisDistante(e) - n0(e.idade)) * 12 - 1e-9);
    return Math.min(1200, Math.max(mesesDigitados(e), auto));
  }

  // Projetos → lista de { mes, valor } (valor negativo = saída)
  function eventos(e) {
    var idade = n0(e.idade), out = [];
    (e.projetos || []).forEach(function (p) {
      var v = Math.abs(n0(p.valor)), quando = num(p.idade);
      if (!v || !isFinite(quando)) return;
      var ini = Math.max(1, Math.round((quando - idade) * 12) + 1);
      var n = p.recorrencia === "mensal" ? Math.max(1, Math.round(n0(p.meses, 1))) : 1;
      for (var k = 0; k < n; k++) out.push({ mes: ini + k, valor: p.tipo === "entrada" ? v : -v, projeto: p });
    });
    return out;
  }

  // Simula; opcoes: { deltaPP, semProjetos, aporte }
  function simular(e, opcoes) {
    opcoes = opcoes || {};
    var idade = n0(e.idade), N = mesesDoPeriodo(e);
    var r = mensal(taxaAnualDe(e, opcoes.deltaPP));
    var aporte0 = opcoes.aporte !== undefined ? opcoes.aporte : n0(e.aporte);
    var g = n0(e.reajuste) / 100;
    var indep = num(e.independencia), temIndep = isFinite(indep) && indep > idade;
    var renda = Math.max(0, n0(e.renda));
    var evs = opcoes.semProjetos ? [] : eventos(e), porMes = {};
    evs.forEach(function (ev) { porMes[ev.mes] = (porMes[ev.mes] || 0) + ev.valor; });

    var P = Math.max(0, n0(e.patrimonio)), investido = P, juros = 0, retirado = 0, projetos = 0, aportado = 0, esgotou = null;
    var serie = [{ m: 0, idade: idade, p: P, investido: investido, juros: 0, aportado: 0, retirado: 0, projetos: 0, renda: false }];
    for (var m = 1; m <= N; m++) {
      var idM = idade + m / 12;
      var j = P * r; P += j; juros += j;
      var acumulando = !temIndep || idM <= indep + 1e-9;
      if (acumulando) { var a = aporte0 * Math.pow(1 + g, Math.floor((m - 1) / 12)); P += a; investido += a; aportado += a; }
      else if (renda) { var saque = Math.min(renda, Math.max(0, P)); P -= saque; retirado += saque; if (saque < renda && esgotou === null) esgotou = m; }
      if (porMes[m]) { P += porMes[m]; projetos += porMes[m]; }
      if (P < 0) { if (esgotou === null) esgotou = m; P = 0; }
      serie.push({ m: m, idade: idM, p: P, investido: investido, juros: juros, aportado: aportado, retirado: retirado, projetos: projetos, renda: !acumulando });
    }
    return { serie: serie, estendido: N > mesesDigitados(e), final: P, investido: investido, aportado: aportado, juros: juros, retirado: retirado, projetos: projetos, esgotou: esgotou, taxaAnual: taxaAnualDe(e, opcoes.deltaPP), meses: N };
  }

  // Patrimônio necessário na independência. modo: "renda" ou "consumir"
  // (sem modo, usa o escolhido na tela)
  function numeroFire(e, modo) {
    var renda = n0(e.renda), r = mensal(taxaAnualDe(e));
    modo = modo || e.modo;
    if (!(renda > 0)) return null;
    if (modo === "consumir") {
      var indep = num(e.independencia), ate = num(e.ateIdade);
      if (!isFinite(indep) || !isFinite(ate) || ate <= indep) return null;
      var n = Math.round((ate - indep) * 12), heranca = Math.max(0, n0(e.heranca));
      return (r > 0 ? renda * (1 - Math.pow(1 + r, -n)) / r : renda * n) + heranca / Math.pow(1 + r, n);
    }
    var saque = n0(e.taxaSaque) / 100;
    if (saque > 0) return renda * 12 / saque;
    return r > 0 ? renda / r : null;
  }

  // Renda por mês que um patrimônio P sustenta na independência
  function rendaQueSustenta(e, P) {
    var r = mensal(taxaAnualDe(e));
    if (!(P > 0)) return 0;
    if (e.modo === "consumir") {
      var indep = num(e.independencia), ate = num(e.ateIdade);
      if (!isFinite(indep) || !isFinite(ate) || ate <= indep) return null;
      var n = Math.round((ate - indep) * 12), heranca = Math.max(0, n0(e.heranca));
      var resto = Math.max(0, P - heranca / Math.pow(1 + r, n));
      return r > 0 ? resto * r / (1 - Math.pow(1 + r, -n)) : resto / n;
    }
    var saque = n0(e.taxaSaque) / 100;
    return saque > 0 ? P * saque / 12 : P * r;
  }

  // Primeiro mês em que o patrimônio alcança o alvo (ou null)
  function mesQueAlcanca(serie, alvo) {
    if (!alvo) return null;
    for (var i = 0; i < serie.length; i++) if (serie[i].p >= alvo) return serie[i];
    return null;
  }

  // Aporte mensal necessário para ter `alvo` na idade de independência
  function aporteNecessario(e, alvo) {
    var indep = num(e.independencia), idade = n0(e.idade);
    if (!alvo || !isFinite(indep) || indep <= idade) return null;
    var mAlvo = Math.round((indep - idade) * 12);
    if (mAlvo > mesesDoPeriodo(e)) e = Object.assign({}, e, { periodoTipo: "meses", periodo: mAlvo });
    function noAlvo(ap) { var s = simular(e, { aporte: ap }).serie; return s[Math.min(mAlvo, s.length - 1)].p; }
    if (noAlvo(0) >= alvo) return 0;
    var lo = 0, hi = Math.max(1000, n0(e.aporte) * 2);
    for (var k = 0; k < 40 && noAlvo(hi) < alvo; k++) hi *= 2;
    for (var it = 0; it < 60; it++) { var mid = (lo + hi) / 2; if (noAlvo(mid) >= alvo) hi = mid; else lo = mid; }
    return hi;
  }

  function resultado(e) {
    var base = simular(e);
    var fire = numeroFire(e);
    var temProj = eventos(e).length > 0;
    var r = {
      base: base,
      semProjetos: temProj ? simular(e, { semProjetos: true }) : null,
      conservador: e.cenarios ? simular(e, { deltaPP: -2 }) : null,
      otimista: e.cenarios ? simular(e, { deltaPP: 2 }) : null,
      fire: fire,
      // Idade em que o patrimônio alcança o necessário mantendo os aportes (sem parar
      // para retirar), olhando até os 100 anos: é a "idade da independência" possível.
      alcanca: fire ? mesQueAlcanca(simular(Object.assign({}, e, { independencia: "", periodoTipo: "meses", periodo: Math.max(12, Math.round((100 - n0(e.idade)) * 12)) })).serie, fire) : null,
      eventos: eventos(e)
    };
    var indep = num(e.independencia), idade = n0(e.idade);
    if (isFinite(indep) && indep > idade) {
      var mI = Math.round((indep - idade) * 12);
      r.naIndependencia = base.serie[Math.min(mI, base.serie.length - 1)];
      r.independenciaForaDoPeriodo = mI > base.meses;
      r.aporteNecessario = fire ? aporteNecessario(e, fire) : null;
      r.prazo = indep - idade;
      // até a independência, com o aporte de hoje
      var ate = base.serie[Math.min(mI, base.serie.length - 1)];
      r.aportadoAte = ate.aportado; r.jurosAte = ate.juros;
      r.rendaPossivel = rendaQueSustenta(e, r.naIndependencia.p);
      // curva com o aporte necessário, quando ele é maior que o de hoje
      var ap = r.aporteNecessario, hoje = n0(e.aporte);
      if (ap !== null && ap !== undefined && ap - hoje > Math.max(1, hoje * 0.01)) {
        r.plano = simular(e, { aporte: ap });
        var pp = r.plano.serie[Math.min(mI, r.plano.serie.length - 1)];
        r.planoAportado = pp.aportado; r.planoJuros = pp.juros;
      }
    }
    if (fire) {
      var renda = n0(e.renda);
      r.progresso = Math.max(0, n0(e.patrimonio)) / fire;
      r.multiplo = fire / (renda * 12);
      r.saquePrimeiroAno = renda * 12 / fire;
      r.outroModo = numeroFire(Object.assign({}, e, { ateIdade: isFinite(num(e.ateIdade)) ? e.ateIdade : "90" }), e.modo === "consumir" ? "renda" : "consumir");
    }
    return r;
  }

  // Resumo ano a ano (último mês de cada ano da simulação)
  function anual(sim) {
    var out = [], s = sim.serie, ant = s[0];
    for (var i = 12; i < s.length; i += 12) { out.push(linha(s[i], ant, s.slice(i - 11, i + 1))); ant = s[i]; }
    if ((s.length - 1) % 12) out.push(linha(s[s.length - 1], ant, s.slice(ant.m + 1)));
    function linha(x, a, meses) {
      return { m: x.m, idade: x.idade, idadeInicio: a.idade, inicial: a.p, p: x.p, investido: x.investido, juros: x.juros, jurosNoAno: x.juros - a.juros,
        aportes: x.aportado - a.aportado, saques: x.retirado - a.retirado, projetos: x.projetos - a.projetos,
        renda: meses.some(function (q) { return q.renda; }), inicioRenda: !a.renda && meses.some(function (q) { return q.renda; }) };
    }
    return out;
  }

  return { num: num, simular: simular, resultado: resultado, anual: anual, numeroFire: numeroFire, rendaQueSustenta: rendaQueSustenta, taxaAnualDe: taxaAnualDe, taxaBrutaDe: taxaBrutaDe, custosDe: custosDe, eventos: eventos };
})();

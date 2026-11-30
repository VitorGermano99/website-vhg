// ─────────────────────────────────────────────────────────────
//  curva-calculo.js — contas da curva de liberdade financeira
//
//  Simulação mês a mês, em dinheiro de hoje:
//    patrimônio(m) = patrimônio(m-1) × (1 + taxa do mês)
//                    + aporte (até a independência)
//                    − renda (depois da independência)
//                    ± projetos de vida (saídas e entradas)
//  A taxa é a que o Vitor combinar com o cliente: a ferramenta não
//  desconta inflação nem imposto por conta própria.
//  Patrimônio necessário na independência:
//    · viver de renda:  renda ÷ taxa do mês (o patrimônio não diminui)
//    · consumir até X:  valor presente da renda até a idade X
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

  function taxaAnualDe(e, deltaPP) {
    var t = n0(e.taxa) / 100;
    var anual = e.taxaTipo === "mensal" ? Math.pow(1 + t, 12) - 1 : t;
    return anual + (deltaPP || 0) / 100;
  }
  function mensal(anual) { return Math.pow(1 + anual, 1 / 12) - 1; }

  function mesesDoPeriodo(e) {
    var p = Math.max(0, n0(e.periodo));
    return Math.min(1200, Math.round(e.periodoTipo === "meses" ? p : p * 12));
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

    var P = Math.max(0, n0(e.patrimonio)), investido = P, juros = 0, retirado = 0, projetos = 0, esgotou = null;
    var serie = [{ m: 0, idade: idade, p: P, investido: investido, juros: 0 }];
    for (var m = 1; m <= N; m++) {
      var idM = idade + m / 12;
      var j = P * r; P += j; juros += j;
      var acumulando = !temIndep || idM <= indep + 1e-9;
      if (acumulando) { var a = aporte0 * Math.pow(1 + g, Math.floor((m - 1) / 12)); P += a; investido += a; }
      else if (renda) { P -= renda; retirado += renda; }
      if (porMes[m]) { P += porMes[m]; projetos += porMes[m]; }
      if (P < 0) { if (esgotou === null) esgotou = m; P = 0; }
      serie.push({ m: m, idade: idM, p: P, investido: investido, juros: juros });
    }
    return { serie: serie, final: P, investido: investido, juros: juros, retirado: retirado, projetos: projetos, esgotou: esgotou, taxaAnual: taxaAnualDe(e, opcoes.deltaPP), meses: N };
  }

  function numeroFire(e) {
    var renda = n0(e.renda), r = mensal(taxaAnualDe(e));
    if (!(renda > 0)) return null;
    if (e.modo === "consumir") {
      var indep = num(e.independencia), ate = num(e.ateIdade);
      if (!isFinite(indep) || !isFinite(ate) || ate <= indep) return null;
      var n = Math.round((ate - indep) * 12);
      return r > 0 ? renda * (1 - Math.pow(1 + r, -n)) / r : renda * n;
    }
    return r > 0 ? renda / r : null;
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
    }
    return r;
  }

  // Resumo ano a ano (último mês de cada ano da simulação)
  function anual(sim) {
    var out = [], s = sim.serie, ant = s[0];
    for (var i = 12; i < s.length; i += 12) { out.push(linha(s[i], ant)); ant = s[i]; }
    if ((s.length - 1) % 12) out.push(linha(s[s.length - 1], ant));
    function linha(x, a) { return { m: x.m, idade: x.idade, p: x.p, investido: x.investido, juros: x.juros, jurosNoAno: x.juros - a.juros }; }
    return out;
  }

  return { num: num, simular: simular, resultado: resultado, anual: anual, numeroFire: numeroFire, taxaAnualDe: taxaAnualDe, eventos: eventos };
})();

// ─────────────────────────────────────────────────────────────
//  link-bio-admin.js — aba "Link na bio" do painel do admin
//
//  Mostra quantas pessoas abriram vitorhugogermano.com.br/links e
//  em quais botões clicaram. Os números vêm já somados da função
//  link_resumo (supabase/10-link-bio.sql), que só o admin pode usar.
// ─────────────────────────────────────────────────────────────
window.VHG_LINK_BIO = (function () {
  "use strict";

  var URL_PAGINA = "https://vitorhugogermano.com.br/links";
  var PERIODOS = [[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [0, "Tudo"]];
  var ORIGENS = { instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp", google: "Google", youtube: "YouTube", linkedin: "LinkedIn", direto: "Direto ou desconhecido" };

  var el, c, dias = 30, tip;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function num(n) { return Number(n || 0).toLocaleString("pt-BR"); }
  function pct(a, b) { return b ? Math.round(100 * a / b) + "%" : "–"; }
  function nomeLink(id) {
    var l = (window.VHG_LINKS_BIO || []).filter(function (x) { return x.id === id; })[0];
    var extras = window.VHG_LINKS_BIO_EXTRAS || {};
    return l ? l.titulo : (extras[id] || id || "–");
  }
  function isoDia(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function diaBR(iso) { var p = iso.split("-"); return p[2] + "/" + p[1]; }

  function montar(alvo, cliente) {
    el = alvo; c = cliente;
    el.innerHTML =
      '<div class="lb">' +
        '<div class="lb-topo"><div><div class="eyebrow">LINK NA BIO</div>' +
          '<div class="lb-url">vitorhugogermano.com.br/links</div>' +
          '<small>Coloque este endereço na bio do Instagram. Mostra quantas pessoas abriram a página e onde clicaram.</small></div>' +
          '<div class="botoes"><button type="button" class="btn btn-cobre" id="lb-copiar">COPIAR LINK</button>' +
          '<a class="btn btn-contorno-papel" href="links.html" target="_blank" rel="noopener">ABRIR PÁGINA</a></div></div>' +
        '<div class="lb-periodo" role="tablist">' + PERIODOS.map(function (p) {
          return '<button type="button" data-dias="' + p[0] + '"' + (p[0] === dias ? ' class="on"' : "") + '>' + p[1] + '</button>';
        }).join("") + '</div>' +
        '<div id="lb-corpo"><div class="lb-vazio">Carregando…</div></div>' +
        '<p class="lb-nota">Acessos deste navegador não entram na conta (ele está marcado como do Vitor). Para testar a página sem contar, abra vitorhugogermano.com.br/links?teste.</p>' +
      '</div>';
    tip = document.createElement("div"); tip.className = "lb-tip"; tip.hidden = true; document.body.appendChild(tip);
    el.querySelector("#lb-copiar").addEventListener("click", function (e) {
      var b = e.currentTarget;
      (navigator.clipboard ? navigator.clipboard.writeText(URL_PAGINA) : Promise.reject()).then(function () {
        b.textContent = "COPIADO"; setTimeout(function () { b.textContent = "COPIAR LINK"; }, 1600);
      }).catch(function () { prompt("Copie o link:", URL_PAGINA); });
    });
    el.querySelectorAll("[data-dias]").forEach(function (b) {
      b.addEventListener("click", function () {
        dias = Number(b.dataset.dias);
        el.querySelectorAll("[data-dias]").forEach(function (x) { x.classList.toggle("on", x === b); });
        carregar();
      });
    });
    carregar();
  }

  async function carregar() {
    var corpo = el.querySelector("#lb-corpo");
    corpo.innerHTML = '<div class="lb-vazio">Carregando…</div>';
    var desde = dias ? new Date(Date.now() - (dias - 1) * 864e5) : new Date("2020-01-01T00:00:00Z");
    if (dias) desde.setHours(0, 0, 0, 0);
    var r = await c.rpc("link_resumo", { desde: desde.toISOString() });
    if (r.error) {
      console.error(r.error);
      var falta = /link_resumo|link_eventos|schema cache|does not exist/i.test(r.error.message || "");
      corpo.innerHTML = '<div class="lb-aviso">' + (falta
        ? 'O contador ainda não foi ligado no Supabase. Rode o arquivo <code>supabase/10-link-bio.sql</code> no SQL Editor (New query › cole › Run) e recarregue esta página.'
        : 'Não foi possível carregar os números: ' + esc(r.error.message)) + '</div>';
      return;
    }
    desenhar(corpo, r.data || {}, desde);
  }

  function desenhar(corpo, d, desde) {
    var visitas = d.visitas || 0, pessoas = d.pessoas || 0, cliques = d.cliques || 0, quem = d.quem_clicou || 0;
    var html =
      '<div class="lb-kpis">' +
        kpi("Acessos", num(visitas), "vezes que a página abriu") +
        kpi("Pessoas", num(pessoas), "aparelhos diferentes") +
        kpi("Cliques", num(cliques), "em qualquer botão") +
        kpi("Clicaram", pct(quem, pessoas), num(quem) + " de " + num(pessoas) + " pessoas") +
      '</div>';

    // Acessos por dia (inclui os dias sem nenhum acesso)
    var porDia = {}; (d.por_dia || []).forEach(function (x) { porDia[x.dia] = x; });
    var inicio = dias ? new Date(desde) : (d.por_dia && d.por_dia.length ? new Date(d.por_dia[0].dia + "T12:00:00") : new Date());
    var serie = [], hoje = new Date();
    for (var t = new Date(inicio); isoDia(t) <= isoDia(hoje); t.setDate(t.getDate() + 1)) {
      var k = isoDia(t); serie.push({ dia: k, visitas: (porDia[k] || {}).visitas || 0, cliques: (porDia[k] || {}).cliques || 0 });
    }
    var max = Math.max.apply(null, serie.map(function (s) { return s.visitas; }).concat([1]));
    html += '<div class="lb-card"><h3>Acessos por dia</h3><p class="lb-sub">Passe o mouse (ou toque) numa barra para ver os cliques do dia.</p>';
    if (!visitas) html += '<div class="lb-vazio">Nenhum acesso neste período ainda.</div>';
    else {
      html += '<div class="lb-graf"><span class="lb-max">' + num(max) + '</span>' + serie.map(function (s) {
        return '<div class="lb-dia" data-tip="' + esc(diaBR(s.dia) + "|" + s.visitas + "|" + s.cliques) + '" aria-label="' + diaBR(s.dia) + ": " + s.visitas + ' acessos">' +
          '<i style="height:' + (s.visitas ? Math.max(2, 100 * s.visitas / max) : 0) + '%"></i></div>';
      }).join("") + '</div><div class="lb-eixo"><span>' + diaBR(serie[0].dia) + '</span><span>' + diaBR(serie[serie.length - 1].dia) + '</span></div>';
    }
    html += '</div>';

    // Cliques por botão
    var links = d.por_link || [], maxL = links.length ? links[0].cliques : 1;
    html += '<div class="lb-duas"><div class="lb-card"><h3>Cliques por botão</h3><p class="lb-sub">Quais links as pessoas mais abrem.</p>' +
      (links.length ? '<ul class="lb-barras">' + links.map(function (l) {
        return '<li><span class="nome">' + esc(nomeLink(l.link)) + '</span><span class="num">' + num(l.cliques) + ' · ' + pct(l.cliques, cliques) + '</span>' +
          '<span class="trilho"><i style="width:' + (100 * l.cliques / maxL) + '%"></i></span></li>';
      }).join("") + '</ul>' : '<div class="lb-vazio">Nenhum clique neste período.</div>') + '</div>';

    // De onde vieram + aparelho
    var orig = d.por_origem || [], disp = d.por_dispositivo || [];
    html += '<div class="lb-card"><h3>De onde vieram</h3><p class="lb-sub">Acessos por origem e aparelho.</p>' +
      (orig.length ? '<ul class="lb-barras">' + orig.map(function (o) {
        return '<li><span class="nome">' + esc(ORIGENS[o.origem] || o.origem) + '</span><span class="num">' + num(o.visitas) + ' · ' + pct(o.visitas, visitas) + '</span>' +
          '<span class="trilho"><i style="width:' + (100 * o.visitas / orig[0].visitas) + '%"></i></span></li>';
      }).join("") + '</ul>' : '<div class="lb-vazio">Sem acessos ainda.</div>') +
      (disp.length ? '<p class="lb-sub" style="margin:16px 0 0">' + disp.map(function (x) {
        return (x.dispositivo === "celular" ? "Celular" : "Computador") + ": " + pct(x.visitas, visitas);
      }).join(" · ") + '</p>' : "") +
      '</div></div>';

    corpo.innerHTML = html;
    corpo.querySelectorAll("[data-tip]").forEach(function (b) {
      function mostrar(e) {
        var p = b.dataset.tip.split("|");
        tip.innerHTML = "<b>" + p[0] + "</b><br>" + num(p[1]) + " acesso" + (p[1] === "1" ? "" : "s") + " · " + num(p[2]) + " clique" + (p[2] === "1" ? "" : "s");
        tip.hidden = false;
        var x = (e.touches ? e.touches[0].clientX : e.clientX), y = (e.touches ? e.touches[0].clientY : e.clientY);
        tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, x - tip.offsetWidth / 2)) + "px";
        tip.style.top = Math.max(8, y - tip.offsetHeight - 14) + "px";
      }
      b.addEventListener("mousemove", mostrar);
      b.addEventListener("touchstart", mostrar, { passive: true });
      b.addEventListener("mouseleave", function () { tip.hidden = true; });
    });
  }

  function kpi(rot, valor, sub) { return '<div class="lb-kpi"><span>' + rot + '</span><b>' + valor + '</b><small>' + esc(sub) + '</small></div>'; }

  return { montar: montar };
})();

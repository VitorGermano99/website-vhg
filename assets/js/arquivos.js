// ─────────────────────────────────────────────────────────────
//  arquivos.js — arquivos de cada cliente (Supabase Storage)
//
//  Pasta privada "arquivos" (supabase/8-arquivos.sql), uma subpasta
//  por cliente: arquivos/<id do cliente>/<data>_<nome>.
//  O Vitor envia e apaga pelo painel do admin (aba Clientes, ATA e
//  Curva). O cliente vê e baixa os seus na área do cliente.
//  O nome original (com acentos) vai codificado no nome do arquivo.
// ─────────────────────────────────────────────────────────────
window.VHG_ARQUIVOS = (function () {
  "use strict";

  var B = "arquivos";
  function esc(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  // nome → base64url (aceito como chave do Storage) e de volta
  function codificar(nome) {
    var b = new TextEncoder().encode(nome), s = "";
    b.forEach(function (x) { s += String.fromCharCode(x); });
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodificar(k) {
    try {
      var s = atob(k.replace(/-/g, "+").replace(/_/g, "/")), b = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
      return new TextDecoder().decode(b);
    } catch (e) { return k; }
  }
  function nomeDe(objeto) { var m = objeto.match(/^\d+_(.+)$/); return m ? decodificar(m[1]) : objeto; }
  function tamanho(n) { return n > 1048576 ? (n / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function semTabela(e) { return e && /bucket not found|not found/i.test(e.message || ""); }

  async function listar(c, userId) {
    var r = await c.storage.from(B).list(userId, { limit: 200, sortBy: { column: "created_at", order: "desc" } });
    if (r.error) throw r.error;
    return (r.data || []).filter(function (o) { return o.name && o.id; }).map(function (o) {
      return { caminho: userId + "/" + o.name, nome: nomeDe(o.name), criado: o.created_at, tamanho: (o.metadata && o.metadata.size) || 0 };
    });
  }
  async function enviar(c, userId, blob, nome) {
    var caminho = userId + "/" + Date.now() + "_" + codificar(nome);
    var r = await c.storage.from(B).upload(caminho, blob, { contentType: blob.type || "application/octet-stream", upsert: false });
    if (r.error) throw r.error;
    return caminho;
  }
  async function baixar(c, caminho, nome) {
    var r = await c.storage.from(B).createSignedUrl(caminho, 120, { download: nome });
    if (r.error) throw r.error;
    var a = document.createElement("a"); a.href = r.data.signedUrl; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }
  async function apagar(c, caminho) { var r = await c.storage.from(B).remove([caminho]); if (r.error) throw r.error; }

  function linhas(lista, admin) {
    if (!lista.length) return '<div class="arq-vazio">' + (admin ? "Nenhum arquivo enviado ainda." : "Nenhum arquivo por enquanto.") + "</div>";
    return '<ul class="arq-lista">' + lista.map(function (a, i) {
      return '<li><span class="arq-ic" aria-hidden="true">' + esc(((a.nome.match(/\.([a-z0-9]{1,4})$/i) || [])[1] || "ARQ").toUpperCase()) + '</span><span class="arq-tx"><b>' + esc(a.nome) + "</b><small>" +
        (a.criado ? new Date(a.criado).toLocaleDateString("pt-BR") : "") + (a.tamanho ? " · " + tamanho(a.tamanho) : "") + "</small></span>" +
        '<button type="button" class="btn btn-linha arq-bt" data-baixar="' + i + '">BAIXAR</button>' +
        (admin ? '<button type="button" class="arq-x" data-apagar="' + i + '" aria-label="Apagar ' + esc(a.nome) + '">×</button>' : "") + "</li>";
    }).join("") + "</ul>";
  }

  // ── Área do cliente: "Seus arquivos" ─────────────────────────
  async function montarCliente(alvo, c, userId) {
    var lista;
    try { lista = await listar(c, userId); } catch (e) { if (!semTabela(e)) console.warn("arquivos", e); alvo.hidden = true; return; }
    alvo.hidden = false;
    alvo.innerHTML = '<div class="eyebrow" style="margin:40px 0 18px">SEUS ARQUIVOS</div><div class="card arq-card">' + linhas(lista, false) + "</div>";
    alvo.querySelectorAll("[data-baixar]").forEach(function (b) {
      b.addEventListener("click", function () { var a = lista[Number(b.dataset.baixar)]; baixar(c, a.caminho, a.nome).catch(function (e) { b.textContent = "ERRO"; console.error(e); }); });
    });
  }

  // ── Diálogos do admin ────────────────────────────────────────
  var dlg;
  function dialogo(html) {
    if (!dlg) { dlg = document.createElement("dialog"); dlg.className = "arq-dlg"; document.body.appendChild(dlg); }
    dlg.innerHTML = '<div class="arq-dlg-in">' + html + "</div>";
    if (!dlg.open) dlg.showModal();
    dlg.querySelectorAll("[data-fechar]").forEach(function (b) { b.addEventListener("click", function () { dlg.close(); }); });
    return dlg;
  }
  function erroTexto(e) { return semTabela(e) ? "A pasta de arquivos ainda não existe: rode supabase/8-arquivos.sql no Supabase." : (e.message || String(e)); }

  // Arquivos de um cliente: listar, enviar (qualquer PDF/arquivo) e apagar
  async function painelAdmin(c, conta) {
    var lista = [];
    async function desenhar(msg) {
      dialogo('<div class="arq-topo"><div><div class="eyebrow" style="margin-bottom:4px">ARQUIVOS NA ÁREA DO CLIENTE</div><h2>' + esc(conta.nome || conta.email) + '</h2></div><button type="button" class="arq-fechar" data-fechar aria-label="Fechar">×</button></div>' +
        '<p class="arq-nota">O cliente vê e baixa estes arquivos na área dele. Só você pode enviar e apagar.</p>' +
        '<div data-lista><div class="ext-lendo">Carregando…</div></div>' +
        '<label class="btn btn-petroleo arq-enviar">ENVIAR ARQUIVO<input type="file" data-arquivo hidden></label><div class="arq-msg" data-msg>' + (msg || "") + "</div>");
      try { lista = await listar(c, conta.id); dlg.querySelector("[data-lista]").innerHTML = linhas(lista, true); }
      catch (e) { dlg.querySelector("[data-lista]").innerHTML = '<p class="erro">' + esc(erroTexto(e)) + "</p>"; return; }
      dlg.querySelectorAll("[data-baixar]").forEach(function (b) { b.addEventListener("click", function () { var a = lista[Number(b.dataset.baixar)]; baixar(c, a.caminho, a.nome); }); });
      dlg.querySelectorAll("[data-apagar]").forEach(function (b) {
        b.addEventListener("click", async function () {
          if (b.dataset.conf !== "1") { b.dataset.conf = "1"; b.textContent = "Apagar?"; b.classList.add("conf"); return; }
          try { await apagar(c, lista[Number(b.dataset.apagar)].caminho); desenhar("Arquivo apagado."); } catch (e) { desenhar('<span class="erro">' + esc(erroTexto(e)) + "</span>"); }
        });
      });
      dlg.querySelector("[data-arquivo]").addEventListener("change", async function (e) {
        var f = e.target.files[0]; if (!f) return;
        dlg.querySelector("[data-msg]").textContent = "Enviando " + f.name + "…";
        try { await enviar(c, conta.id, f, f.name); desenhar(esc(f.name) + " enviado."); } catch (err) { desenhar('<span class="erro">' + esc(erroTexto(err)) + "</span>"); }
      });
    }
    desenhar();
  }

  // Envia um PDF gerado (ATA, curva) para a área de um cliente.
  // sugestao: nome digitado, para já deixar o cliente certo escolhido.
  async function enviarDialogo(c, blob, nome, sugestao) {
    function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim(); }
    var r = await c.from("perfis").select("id, nome, email, papel");
    var contas = (r.data || []).filter(function (p) { return p.papel !== "admin"; }).sort(function (a, b) { return String(a.nome || a.email).localeCompare(String(b.nome || b.email), "pt-BR"); });
    var alvo = contas.filter(function (p) { return sugestao && norm(p.nome) === norm(sugestao); })[0] ||
      contas.filter(function (p) { return sugestao && p.nome && (norm(sugestao).indexOf(norm(p.nome)) >= 0 || norm(p.nome).indexOf(norm(sugestao)) >= 0); })[0];
    dialogo('<div class="arq-topo"><div><div class="eyebrow" style="margin-bottom:4px">ENVIAR PARA A ÁREA DO CLIENTE</div><h2>' + esc(nome) + '</h2></div><button type="button" class="arq-fechar" data-fechar aria-label="Fechar">×</button></div>' +
      (contas.length ? '<label class="campo"><span>Cliente</span><select class="input" data-conta><option value="">Escolha o cliente</option>' + contas.map(function (p) {
        return '<option value="' + p.id + '"' + (alvo && alvo.id === p.id ? " selected" : "") + ">" + esc((p.nome || "Sem nome") + " · " + p.email) + "</option>";
      }).join("") + '</select></label><p class="arq-nota">O PDF aparece em <b>Seus arquivos</b>, na área do cliente. Só clientes com conta no site aparecem aqui.</p>' +
      '<div class="arq-botoes"><button type="button" class="btn btn-linha" data-fechar>CANCELAR</button><button type="button" class="btn btn-petroleo" data-ok>ENVIAR</button></div>'
        : '<p class="arq-nota">Nenhum cliente com conta no site ainda.</p>') + '<div class="arq-msg" data-msg></div>');
    var ok = dlg.querySelector("[data-ok]");
    if (ok) ok.addEventListener("click", async function () {
      var id = dlg.querySelector("[data-conta]").value, msg = dlg.querySelector("[data-msg]");
      if (!id) { msg.innerHTML = '<span class="erro">Escolha o cliente.</span>'; return; }
      ok.disabled = true; msg.textContent = "Enviando…";
      try { await enviar(c, id, blob, nome); msg.textContent = "Enviado. O cliente já vê o arquivo na área dele."; ok.textContent = "ENVIADO ✓"; }
      catch (e) { ok.disabled = false; msg.innerHTML = '<span class="erro">' + esc(erroTexto(e)) + "</span>"; }
    });
  }

  return { listar: listar, enviar: enviar, baixar: baixar, apagar: apagar, montarCliente: montarCliente, painelAdmin: painelAdmin, enviarDialogo: enviarDialogo, _codificar: codificar, _nomeDe: nomeDe };
})();

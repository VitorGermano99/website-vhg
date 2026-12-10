// ─────────────────────────────────────────────────────────────
//  meus-dados.js — "Meus dados" na área do cliente
//  O cliente troca o próprio nome (perfis.nome) e a senha de acesso.
//  · Nome: a regra "perfil: dono ou admin edita" já permite; o gatilho
//    sincronizar_display_name copia para o "Display name" do Supabase.
//  · Senha: confere a senha atual (entrando de novo) antes de trocar.
//    Isso também atende a opção "Secure password change" do Supabase,
//    que exige login recente.
// ─────────────────────────────────────────────────────────────
(function () {
  "use strict";

  function traduzErroSenha(e) {
    var m = String((e && (e.code || "")) + " " + (e && e.message || "")).toLowerCase();
    if (/same_password|different from the old/.test(m)) return "A nova senha precisa ser diferente da atual.";
    if (/weak_password|at least|too short|weak/.test(m)) return "Essa senha é fraca demais. Use pelo menos 8 caracteres, misturando letras e números.";
    if (/reauthentication|recent/.test(m)) return "Por segurança, saia e entre de novo antes de trocar a senha.";
    return "Não foi possível salvar a senha: " + ((e && e.message) || "erro desconhecido");
  }

  // c: cliente Supabase · s: sessão · p: perfil (id, nome, email)
  // aoMudarNome(nome): chamado depois de salvar o nome
  function montar(c, s, p, aoMudarNome) {
    var esc = VHG.esc;
    var email = s.user.email;
    var nomeAtual = (p && p.nome) || "";

    var dlg = document.createElement("dialog");
    dlg.className = "arq-dlg md-dlg";
    dlg.setAttribute("aria-labelledby", "md-titulo");
    dlg.innerHTML =
      '<div class="arq-dlg-in">' +
        '<div class="arq-topo"><h2 id="md-titulo">Meus dados</h2>' +
          '<button type="button" class="arq-fechar" aria-label="Fechar" data-fechar>×</button></div>' +
        '<p class="arq-nota">E-mail de acesso: <b>' + esc(email) + '</b>. Para trocar o e-mail, fale comigo.</p>' +

        '<form class="md-bloco" id="md-form-nome" novalidate>' +
          '<div class="eyebrow">NOME</div>' +
          '<label class="campo"><span>COMO VOCÊ QUER SER CHAMADO(A)</span>' +
            '<input class="input" name="nome" autocomplete="name" maxlength="120" value="' + esc(nomeAtual) + '"></label>' +
          '<div class="md-msg" id="md-msg-nome" role="status"></div>' +
          '<div class="arq-botoes"><button type="submit" class="btn btn-petroleo">SALVAR NOME</button></div>' +
        '</form>' +

        '<form class="md-bloco" id="md-form-senha" novalidate>' +
          '<div class="eyebrow">SENHA</div>' +
          // Campo oculto para o gerenciador de senhas saber de qual conta é.
          '<input type="email" name="usuario" value="' + esc(email) + '" autocomplete="username" hidden>' +
          '<label class="campo"><span>SENHA ATUAL</span>' +
            '<input class="input" type="password" name="atual" autocomplete="current-password"></label>' +
          '<label class="campo"><span>NOVA SENHA (MÍNIMO 8 CARACTERES)</span>' +
            '<input class="input" type="password" name="nova" minlength="8" autocomplete="new-password"></label>' +
          '<label class="campo"><span>REPITA A NOVA SENHA</span>' +
            '<input class="input" type="password" name="nova2" minlength="8" autocomplete="new-password"></label>' +
          '<div class="md-msg" id="md-msg-senha" role="status"></div>' +
          '<div class="md-rodape"><a href="entrar.html" class="link-discreto" id="md-esqueci">Esqueci a senha atual</a>' +
            '<button type="submit" class="btn btn-petroleo">SALVAR SENHA</button></div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(dlg);

    function msg(id, texto, erro) {
      var el = document.getElementById(id);
      el.textContent = texto || "";
      el.classList.toggle("erro", !!erro);
      el.classList.toggle("ok", !!texto && !erro);
    }
    function ocupado(form, sim, rotulo) {
      var b = form.querySelector('button[type="submit"]');
      if (!b.dataset.rotulo) b.dataset.rotulo = b.textContent;
      b.disabled = sim;
      b.textContent = sim ? rotulo : b.dataset.rotulo;
    }

    dlg.querySelector("[data-fechar]").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () {
      msg("md-msg-nome", ""); msg("md-msg-senha", "");
      document.getElementById("md-form-senha").reset();
      document.getElementById("md-form-nome").nome.value = nomeAtual;
    });

    // "Esqueci a senha atual": sai e abre o pedido de link de nova senha.
    document.getElementById("md-esqueci").addEventListener("click", async function (e) {
      e.preventDefault();
      await c.auth.signOut();
      location.replace("entrar.html?esqueci=" + encodeURIComponent(email));
    });

    document.getElementById("md-form-nome").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.target;
      var nome = f.nome.value.trim().replace(/\s+/g, " ");
      if (nome.length < 2) return msg("md-msg-nome", "Escreva seu nome.", true);
      if (nome === nomeAtual) return msg("md-msg-nome", "Esse já é o seu nome aqui.");
      ocupado(f, true, "SALVANDO…");
      var r = await c.from("perfis").update({ nome: nome }).eq("id", s.user.id).select("nome").maybeSingle();
      ocupado(f, false);
      if (r.error || !r.data) return msg("md-msg-nome", "Não foi possível salvar o nome" + (r.error ? ": " + r.error.message : ".") , true);
      nomeAtual = r.data.nome || nome;
      f.nome.value = nomeAtual;
      msg("md-msg-nome", "Nome salvo ✓");
      if (aoMudarNome) aoMudarNome(nomeAtual);
    });

    document.getElementById("md-form-senha").addEventListener("submit", async function (e) {
      e.preventDefault();
      var f = e.target;
      msg("md-msg-senha", "");
      if (!f.atual.value) return msg("md-msg-senha", "Digite sua senha atual.", true);
      if (f.nova.value.length < 8) return msg("md-msg-senha", "A nova senha precisa ter pelo menos 8 caracteres.", true);
      if (f.nova.value !== f.nova2.value) return msg("md-msg-senha", "As duas novas senhas não são iguais.", true);
      if (f.nova.value === f.atual.value) return msg("md-msg-senha", "A nova senha precisa ser diferente da atual.", true);
      ocupado(f, true, "SALVANDO…");
      var conf = await c.auth.signInWithPassword({ email: email, password: f.atual.value });
      if (conf.error) { ocupado(f, false); return msg("md-msg-senha", "A senha atual está incorreta.", true); }
      var r = await c.auth.updateUser({ password: f.nova.value });
      ocupado(f, false);
      if (r.error) return msg("md-msg-senha", traduzErroSenha(r.error), true);
      f.reset();
      msg("md-msg-senha", "Senha alterada ✓ Use a nova senha no próximo acesso.");
    });

    return { abrir: function () { if (!dlg.open) dlg.showModal(); } };
  }

  window.VHG_MEUS_DADOS = { montar: montar };
})();

// ─────────────────────────────────────────────────────────────
//  links-bio.js — botões do topo da página "link na bio" (links.html)
//
//  Para mudar os botões, edite só esta lista. O "id" é o nome usado
//  no contador do admin: mantenha o mesmo id quando só mudar o texto,
//  para não perder o histórico de cliques do botão.
//  · wa: mensagem pronta do WhatsApp (o link é montado sozinho)
//  · rede: "youtube" ou "linkedin" (endereços em config.js)
//  · url: endereço do botão (página do site ou externa)
//  · destaque: true deixa o botão cobre (o principal)
// ─────────────────────────────────────────────────────────────
window.VHG_LINKS_BIO = [
  { id: "whatsapp", titulo: "Falar com o Vitor no WhatsApp", destaque: true,
    wa: "Olá, Vitor! Vim pelo Instagram e gostaria de conversar sobre planejamento financeiro." },
  { id: "youtube", titulo: "Assistir no YouTube", rede: "youtube" },
  { id: "linkedin", titulo: "Conectar no LinkedIn", rede: "linkedin" },
  { id: "calculadora", titulo: "Calculadora de liberdade financeira", url: "liberdade-financeira.html" },
  { id: "site", titulo: "Conhecer os planos", url: "index.html#servicos" }
];

// Nomes que aparecem no admin para cliques fora da lista acima
window.VHG_LINKS_BIO_EXTRAS = {
  "whatsapp-2": "WhatsApp (botão do meio da página)",
  "politica": "Política de privacidade",
  "site-rodape": "Site (link do rodapé)"
};

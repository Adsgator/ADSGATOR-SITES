// O combo para quem já tem o Google Ads (src/lib/checkout/pedido.ts e termos.ts; plano da cobrança
// do painel, Fase 3), sem rede e sem banco:
// - o link marcado pelo painel (combo_por_ter_ads) dá o preço do combo na página e no site, no Pix
//   e no cartão, com o preço cheio guardado para riscar e a economia;
// - sem a mensalidade do Google Ads "na aprovação" e sem o ponto dela no aceite;
// - a manutenção junto fica incluída (decisão 1 A do desenho);
// - a marca não vale sem criação, nem muda o combo de sempre (Google Ads no pedido);
// - sem a marca, o preço cheio, como antes.
// O caminho inteiro (a tela, o servidor e o link adulterado) está em tests/checkout.mjs.
// Uso: node tests/combo.mts

import * as modulo from "node:module";

// pedido.ts e termos.ts importam sem a extensão (como o Next resolve): no teste, o Node tenta o ".ts".
// registerHooks existe no Node 24, mas o @types/node do site ainda não o conhece.
type Contexto = { parentURL?: string };
type Proximo = (especificador: string, contexto: Contexto) => unknown;
const { registerHooks } = modulo as unknown as {
  registerHooks(ganchos: { resolve(especificador: string, contexto: Contexto, proximo: Proximo): unknown }): void;
};
registerHooks({
  resolve(especificador, contexto, proximo) {
    if (especificador.startsWith(".") && !/\.\w+$/.test(especificador) && contexto.parentURL?.includes("/src/")) {
      return proximo(`${especificador}.ts`, contexto);
    }
    return proximo(especificador, contexto);
  },
});
const { montarPedido } = await import("../src/lib/checkout/pedido.ts");
const { pontosDosTermos } = await import("../src/lib/checkout/termos.ts");

// Mostra só as falhas e o total.
let total = 0;
let falhas = 0;
function conta(nome: string, ok: boolean, detalhe = "") {
  total++;
  if (ok) return;
  falhas++;
  console.log(`FALHA ${nome}${detalhe ? ` (${detalhe})` : ""}`);
}
const gestao = { centavos: 80000, limiteCentavos: 600000 };
const linha = (p: ReturnType<typeof montarPedido>, slug: string) => p.hoje.find((l) => l.slug === slug);
const daAprovacao = (pontos: string[]) => pontos.some((x) => /começa quando você aprovar/.test(x));

// Página, quem já tem o Google Ads.
for (const [forma, valor, cheio] of [["cartao", 125000, 160000], ["pix", 110000, 140000]] as const) {
  const p = montarPedido(["landing-page"], forma, null, true);
  const l = linha(p, "landing-page");
  conta(`página no ${forma}: preço do combo`, p.totalHoje === valor && l?.valor === valor, String(p.totalHoje));
  conta(`página no ${forma}: o cheio para riscar`, l?.valorCheio === cheio, String(l?.valorCheio));
  conta(`página no ${forma}: a economia`, p.economiaNoCombo === cheio - valor, String(p.economiaNoCombo));
  conta(`página no ${forma}: combo e por já ter`, p.combo && p.porTerAds);
  conta(`página no ${forma}: nada depois`, p.mensalidades.length === 0, JSON.stringify(p.mensalidades));
  conta(`página no ${forma}: sem o ponto da aprovação`, !daAprovacao(pontosDosTermos(p, forma)));
}
const cartao = montarPedido(["landing-page"], "cartao", null, true);
conta("página no cartão: até 12x", cartao.maxParcelas === 12, String(cartao.maxParcelas));

// Site, quem já tem o Google Ads.
conta("site no cartão: R$ 2.550", montarPedido(["site-institucional"], "cartao", null, true).totalHoje === 255000);
conta("site no Pix: R$ 2.250", montarPedido(["site-institucional"], "pix", null, true).totalHoje === 225000);

// Com a manutenção: incluída, nada cobrado por ela.
const comManutencao = montarPedido(["landing-page", "manutencao"], "pix", null, true);
const manutencao = comManutencao.mensalidades.find((m) => m.slug === "manutencao");
conta("com a manutenção: incluída", manutencao?.inicio === "incluida" && manutencao.valor === 0, JSON.stringify(manutencao));
conta("com a manutenção: hoje só a página no combo", comManutencao.totalHoje === 110000, String(comManutencao.totalHoje));
const pontosComManutencao = pontosDosTermos(comManutencao, "pix");
conta("com a manutenção: sem o ponto dos 30 dias depois da entrega", !pontosComManutencao.some((x) => /30 dias depois da entrega/.test(x)));
conta("com a manutenção: sem o ponto do cancelamento (não há mensalidade)", !pontosComManutencao.some((x) => /Sem fidelidade/.test(x)));

// Sem a marca: o preço cheio, e a manutenção 30 dias depois da entrega (como antes).
const semMarca = montarPedido(["landing-page", "manutencao"], "pix", null, false);
conta("sem a marca: preço cheio", semMarca.totalHoje === 140000 && !semMarca.combo && !semMarca.porTerAds, String(semMarca.totalHoje));
conta("sem a marca: nada riscado", linha(semMarca, "landing-page")?.valorCheio === undefined);
conta("sem a marca: manutenção na entrega", semMarca.mensalidades[0]?.inicio === "entrega");
conta("sem passar a marca: preço cheio", montarPedido(["landing-page"], "pix", null).totalHoje === 140000);

// A marca sem criação não faz nada (o painel não marca, mas o site não confia).
const soManutencao = montarPedido(["manutencao"], "pix", null, true);
conta("só a manutenção com a marca: cobrada hoje, sem combo", !soManutencao.porTerAds && soManutencao.mensalidades[0]?.inicio === "hoje" && soManutencao.totalHoje === 15000);

// Com o Google Ads no pedido, é o combo de sempre: a mensalidade na aprovação continua.
const deSempre = montarPedido(["google-ads", "landing-page"], "pix", gestao, true);
conta("Google Ads no pedido: o combo de sempre, não o por já ter", deSempre.combo && !deSempre.porTerAds);
conta("Google Ads no pedido: a gestão começa na aprovação", deSempre.mensalidades.find((m) => m.slug === "google-ads")?.inicio === "aprovacao");
conta("Google Ads no pedido: o ponto da aprovação continua", daAprovacao(pontosDosTermos(deSempre, "pix")));
conta("Google Ads no pedido: mesmo preço da página", deSempre.totalHoje === 110000);

console.log(`${total - falhas} de ${total}${falhas ? `, ${falhas} falharam` : ""}`);
process.exit(falhas ? 1 : 0);

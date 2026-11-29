// A gestão do Google Ads que vem no link (src/lib/checkout/gestao.ts; plano geral do painel,
// "Faixas da gestão", passo 2), sem rede e sem banco:
// - o link com a gestão devolve o par do painel (as três faixas e o sob medida);
// - o link com Google Ads e sem os dois campos (os antigos) fica em R$ 500 até R$ 3.000;
// - os campos quebrados são recusados (um sem o outro, zero, negativo, fração, texto, a
//   gestão num link sem Google Ads), e sem Google Ads e sem campos não há gestão;
// - o limite escrito como se lê ("R$ 6.000", com o espaço que não quebra) e os textos
//   aprovados da linha do resumo e do ponto do aceite.
// O caminho inteiro (a tela, a cobrança no sandbox e o pedido alterado) está em tests/checkout.mjs.
// Uso: node tests/gestao.mts

import { GESTAO_SEM_VALOR_NO_LINK, gestaoDoLink, limiteEmReais, notaDaGestao, pontoDaGestao } from "../src/lib/checkout/gestao.ts";

// Mostra só as falhas e o total.
let total = 0;
let falhas = 0;
function conta(nome: string, ok: boolean, detalhe = "") {
  total++;
  if (ok) return;
  falhas++;
  console.log(`FALHA ${nome}${detalhe ? ` (${detalhe})` : ""}`);
}
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const ads = ["google-ads"];
for (const [g, l] of [[50000, 300000], [80000, 600000], [120000, 1000000], [150000, 1500000]]) {
  const r = gestaoDoLink({ servicos: ads, gestao_centavos: g, limite_verba_centavos: l });
  conta(`link com ${g}/${l}: o par do painel`, igual(r, { centavos: g, limiteCentavos: l }), JSON.stringify(r));
}
const combo = gestaoDoLink({ servicos: ["google-ads", "landing-page"], gestao_centavos: 80000, limite_verba_centavos: 600000 });
conta("combo: a gestão do link", igual(combo, { centavos: 80000, limiteCentavos: 600000 }), JSON.stringify(combo));

// Os links antigos, ou o painel ainda sem a mudança.
for (const link of [{ servicos: ads }, { servicos: ads, gestao_centavos: null, limite_verba_centavos: null }]) {
  const r = gestaoDoLink(link);
  conta(`link sem o valor (${JSON.stringify(link)}): R$ 500 até R$ 3.000`, igual(r, { centavos: 50000, limiteCentavos: 300000 }) && r === GESTAO_SEM_VALOR_NO_LINK, JSON.stringify(r));
}
conta("sem Google Ads e sem campos: sem gestão", gestaoDoLink({ servicos: ["landing-page"] }) === null);
conta("manutenção sem campos: sem gestão", gestaoDoLink({ servicos: ["manutencao"], gestao_centavos: null, limite_verba_centavos: null }) === null);

const quebrados: [string, Record<string, unknown>][] = [
  ["só o valor", { gestao_centavos: 80000 }],
  ["só o limite", { limite_verba_centavos: 600000 }],
  ["valor zero", { gestao_centavos: 0, limite_verba_centavos: 600000 }],
  ["valor negativo", { gestao_centavos: -80000, limite_verba_centavos: 600000 }],
  ["limite zero", { gestao_centavos: 80000, limite_verba_centavos: 0 }],
  ["fração de centavo", { gestao_centavos: 800.5, limite_verba_centavos: 600000 }],
  ["valor em texto", { gestao_centavos: "80000", limite_verba_centavos: 600000 }],
  ["valor enorme", { gestao_centavos: 2 ** 60, limite_verba_centavos: 600000 }],
];
for (const [nome, campos] of quebrados) {
  const r = gestaoDoLink({ servicos: ads, ...campos });
  conta(`recusa: ${nome}`, r === "invalida", JSON.stringify(r));
}
conta("recusa: gestão num link sem Google Ads", gestaoDoLink({ servicos: ["manutencao"], gestao_centavos: 50000, limite_verba_centavos: 300000 }) === "invalida");

// Os textos. O Intl separa "R$" do número com o espaço que não quebra (U+00A0).
const nbsp = " ";
conta("limite: R$ 3.000", limiteEmReais(300000) === `R$${nbsp}3.000`, JSON.stringify(limiteEmReais(300000)));
conta("limite: R$ 10.000", limiteEmReais(1000000) === `R$${nbsp}10.000`, JSON.stringify(limiteEmReais(1000000)));
conta("limite com centavos: R$ 12.500,50", limiteEmReais(1250050) === `R$${nbsp}12.500,50`, JSON.stringify(limiteEmReais(1250050)));
const seis = { centavos: 80000, limiteCentavos: 600000 };
conta("a linha do resumo, com o valor e o \"por mês\" juntos", notaDaGestao(seis) === `Para verbas de até R$${nbsp}6.000${nbsp}por${nbsp}mês.`, notaDaGestao(seis));
conta(
  "o ponto do aceite",
  pontoDaGestao(seis) === `A gestão vale para verbas de até R$${nbsp}6.000 por mês. Para investir mais, a gente combina antes o novo valor.`,
  pontoDaGestao(seis),
);

console.log(`${total - falhas} de ${total}${falhas ? `, ${falhas} falharam` : ""}`);
process.exit(falhas ? 1 : 0);

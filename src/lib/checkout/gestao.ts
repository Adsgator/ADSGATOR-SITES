// A gestão do Google Ads de cada link (plano geral do painel, "Faixas da gestão", passo 2).
// O valor depende da verba por mês, e quem escolhe é o painel, na proposta: o link traz o
// valor e até quanto de verba ele vale (gestao_centavos e limite_verba_centavos). A regra
// das faixas fica só no painel (src/lib/proposta/faixas.ts de lá, repetida no banco, que
// recusa o link fora das faixas). Aqui só se confere que os números chegaram inteiros,
// para nunca cobrar um valor quebrado.
//
// Sem importações, para o teste (tests/gestao.mts) rodar direto no Node.

/** O valor da gestão por mês e até quanto de verba por mês ele vale, os dois em centavos. */
export type Gestao = { centavos: number; limiteCentavos: number };

/** Link sem o valor (os antigos, ou o painel ainda sem a mudança): a gestão de antes das
 * faixas, R$ 500 para verbas de até R$ 3.000. */
export const GESTAO_SEM_VALOR_NO_LINK: Gestao = { centavos: 50000, limiteCentavos: 300000 };

/** O que o link do painel traz sobre a gestão (painel.ts, LinkDoPainel). */
export type GestaoNoLink = {
  servicos: string[];
  gestao_centavos?: unknown;
  limite_verba_centavos?: unknown;
};

const inteiroPositivo = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/**
 * A gestão que o link cobra. Sem Google Ads, null. Com Google Ads e sem os dois campos, a de
 * antes das faixas. "invalida" quando os campos vieram quebrados (um sem o outro, zero, não
 * inteiro, ou a gestão num link sem Google Ads): o checkout recusa, sem cobrar.
 */
export function gestaoDoLink(link: GestaoNoLink): Gestao | null | "invalida" {
  const temAds = link.servicos.includes("google-ads");
  const centavos = link.gestao_centavos ?? null;
  const limite = link.limite_verba_centavos ?? null;
  if (centavos === null && limite === null) return temAds ? GESTAO_SEM_VALOR_NO_LINK : null;
  if (!temAds || !inteiroPositivo(centavos) || !inteiroPositivo(limite)) return "invalida";
  return { centavos, limiteCentavos: limite };
}

/** O limite como se lê: "R$ 3.000", com os centavos só quando houver. O Intl põe um espaço
 * que não quebra entre "R$" e o número. */
export function limiteEmReais(centavos: number) {
  return (centavos / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: centavos % 100 === 0 ? 0 : 2,
  });
}

/** A linha embaixo de "Gestão de Google Ads" (texto aprovado pelo Lucas, 2026-11-29). O valor e
 * "por mês" ficam juntos (espaços que não quebram): no celular, "por mês." não cai sozinho. */
export const notaDaGestao = (g: Gestao) => `Para verbas de até ${limiteEmReais(g.limiteCentavos)} por mês.`;

/** O ponto do aceite sobre o limite (texto aprovado pelo Lucas, 2026-11-29). */
export const pontoDaGestao = (g: Gestao) =>
  `A gestão vale para verbas de até ${limiteEmReais(g.limiteCentavos)} por mês. Para investir mais, a gente combina antes o novo valor.`;

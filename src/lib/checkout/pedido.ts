// Regras do pedido do checkout. As mesmas na tela e no servidor: a tela mostra,
// o servidor confere (o preço nunca vem do navegador). Os preços vêm do catálogo,
// e a gestão do Google Ads, do link (faixas da gestão, 2026-11-29; gestao.ts).
//
// Combinado com o Lucas (2026-11-21) e na Base ("Serviços e preços"):
// - Combo: Google Ads com a criação (página ou site) tem o preço menor na
//   criação. Hoje se paga só a criação; a mensalidade do Google Ads começa
//   quando o cliente aprova a página, por um link que o Lucas manda.
// - Combo por já ter o Google Ads (plano da cobrança do painel, Fase 3; Base, "Descontos",
//   2026-11-30): o link de quem tem o Google Ads ativo vem marcado pelo painel
//   (combo_por_ter_ads, decidido pelo banco). A criação sai pelo preço do combo, sem a
//   mensalidade "na aprovação" (o Google Ads já está pago), e a manutenção fica incluída
//   (decisão 1 A do desenho, 2026-12-01).
// - Só o Google Ads (ou só a manutenção): a primeira mensalidade vence em 3
//   dias, e as seguintes no dia da contratação (Termos, seção 7).
// - Manutenção: incluída para quem tem o Google Ads (página da Adsgator);
//   junto com a criação, sem o Google Ads, a primeira vence um mês depois da
//   entrega.
// - Pix: preço menor na criação. Cartão: até 12 vezes sem juros na criação; a
//   mensalidade não parcela.

import { catalogo, precoDoCatalogo, type Servico } from "./catalogo";
import { notaDaGestao, type Gestao } from "./gestao";

export type Forma = "pix" | "cartao";

export type LinhaDeHoje = {
  slug: string;
  nome: string;
  /** Linha curta embaixo do nome: o prazo da criação, o limite da verba da gestão. */
  nota?: string;
  valor: number;
  /** Preço sem o combo, quando o combo baixou o valor. */
  valorCheio?: number;
  mensal: boolean;
};

export type InicioDaMensalidade = "hoje" | "aprovacao" | "entrega" | "incluida";

export type Mensalidade = {
  slug: string;
  nome: string;
  nota?: string;
  valor: number;
  inicio: InicioDaMensalidade;
};

export type Pedido = {
  servicos: Servico[];
  /** A gestão do Google Ads que veio no link; null sem o Google Ads. */
  gestao: Gestao | null;
  combo: boolean;
  /** O combo vem do Google Ads que o cliente já tem (o link marcado pelo painel), não do pedido. */
  porTerAds: boolean;
  hoje: LinhaDeHoje[];
  totalHoje: number;
  economiaNoCombo: number;
  mensalidades: Mensalidade[];
  maxParcelas: number;
  /** Vencimento do que se paga hoje (3 dias). */
  vencimento: Data;
  /** Dia do mês das próximas mensalidades, quando uma começa hoje. */
  diaDaRenovacao: number;
};

/** Data no calendário de São Paulo, sem hora. */
export type Data = { ano: number; mes: number; dia: number };

export const DIAS_PARA_VENCER = 3;

export function hojeEmSaoPaulo(agora = new Date()): Data {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
  const [ano, mes, dia] = partes.split("-").map(Number);
  return { ano, mes, dia };
}

export function somarDias(data: Data, dias: number): Data {
  const d = new Date(Date.UTC(data.ano, data.mes - 1, data.dia + dias));
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
}

/**
 * O pedido do link. `gestao` é a do link (gestaoDoLink, já conferida): o Google Ads cobra
 * esse valor, no Pix e no cartão; os outros serviços, o do catálogo. `jaTemAds` é o
 * combo_por_ter_ads do link (o painel decide; nunca vem do navegador): só vale com criação e
 * sem o Google Ads no pedido.
 */
export function montarPedido(slugs: string[], forma: Forma, gestao: Gestao | null, jaTemAds = false, agora = new Date()): Pedido {
  const servicos = catalogo.filter((s) => slugs.includes(s.slug));
  const temAds = servicos.some((s) => s.slug === "google-ads");
  if (temAds !== (gestao !== null)) throw new Error("o Google Ads e a gestão do link vêm juntos");
  const criacoes = servicos.filter((s) => s.tipo === "unico");
  const comCombo = criacoes.some((s) => s.precoNoCombo);
  const porTerAds = jaTemAds && !temAds && comCombo;
  const combo = (temAds || porTerAds) && comCombo;

  const hoje: LinhaDeHoje[] = criacoes.map((s) => {
    const noCombo = combo && s.precoNoCombo ? s.precoNoCombo[forma] : undefined;
    return {
      slug: s.slug,
      nome: s.nome,
      nota: s.nota,
      valor: noCombo ?? precoDoCatalogo(s, forma),
      valorCheio: noCombo !== undefined ? precoDoCatalogo(s, forma) : undefined,
      mensal: false,
    };
  });

  const mensalidades: Mensalidade[] = servicos
    .filter((s) => s.tipo === "mensal")
    .map((s) => {
      let inicio: InicioDaMensalidade;
      if (s.slug === "manutencao" && (temAds || porTerAds)) inicio = "incluida";
      else if (criacoes.length > 0) inicio = s.slug === "google-ads" ? "aprovacao" : "entrega";
      else inicio = "hoje";
      const ads = s.slug === "google-ads" && gestao;
      const valor = inicio === "incluida" ? 0 : ads ? ads.centavos : precoDoCatalogo(s, forma);
      return { slug: s.slug, nome: s.nome, nota: ads ? notaDaGestao(ads) : undefined, valor, inicio };
    });

  for (const m of mensalidades) {
    if (m.inicio === "hoje") hoje.push({ slug: m.slug, nome: m.nome, nota: m.nota, valor: m.valor, mensal: true });
  }

  const totalHoje = hoje.reduce((soma, l) => soma + l.valor, 0);
  const economiaNoCombo = hoje.reduce((soma, l) => soma + (l.valorCheio ? l.valorCheio - l.valor : 0), 0);
  const soCriacao = hoje.length > 0 && hoje.every((l) => !l.mensal);
  const maxParcelas = forma === "cartao" && soCriacao ? Math.min(...criacoes.map((s) => s.maxParcelas)) : 1;
  const dataDeHoje = hojeEmSaoPaulo(agora);

  return {
    servicos,
    gestao,
    combo,
    porTerAds,
    hoje,
    totalHoje,
    economiaNoCombo,
    mensalidades,
    maxParcelas,
    vencimento: somarDias(dataDeHoje, DIAS_PARA_VENCER),
    diaDaRenovacao: dataDeHoje.dia,
  };
}

export function reais(centavos: number) {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function dataCurta(data: Data) {
  return `${String(data.dia).padStart(2, "0")}/${String(data.mes).padStart(2, "0")}`;
}

/** Valor de cada parcela, em centavos, como o Asaas calcula: arredondado para
 * baixo, com a diferença na última (conferido no sandbox, 2026-11-21: R$ 1.250
 * em 12x dá parcelas de R$ 104,16). */
export function valorDaParcela(total: number, parcelas: number) {
  return Math.floor(total / parcelas);
}

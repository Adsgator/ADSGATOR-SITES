// A mensalidade pelo link (combo depois da aprovação da página, manutenção
// depois da entrega), no servidor. Decisões do Lucas (2026-11-21): a 1ª vence
// em 3 dias a partir do dia em que o link foi gerado, e esse dia é o das
// próximas; o cliente paga lendo o que contrata, e a assinatura nasce no
// Asaas (no cartão, aqui; no Pix, pelo painel, no dia útil seguinte ao
// pagamento: plano da cobrança, Fase 1). Os Termos já foram aceitos na contratação. O link é o código gerado
// no painel (decisão 1 A, 2026-11-21): é de lá que vêm o cliente, o serviço, o
// dia em que foi gerado e, no Google Ads, a gestão da contratação (faixas da
// gestão, 2026-11-29).

import * as asaas from "./asaas";
import { soDigitos } from "./campos";
import { precoDoCatalogo, servicoPorSlug, type Servico } from "./catalogo";
import {
  assinaturaPrevista,
  cartaoParaOAsaas,
  criarPrimeiraMensalidade,
  dataIso,
  garantirAssinatura,
  mesmoDiaNoMesSeguinte,
  reaisDoAsaas,
  respostaDaCobranca,
  type RespostaDaContratacao,
} from "./contratacao";
import { gestaoDoLink, type Gestao } from "./gestao";
import { avisarAssinaturaQueFalhou, avisarMensalidade, linkDoPainel, type LinkDoPainel } from "./painel";
import { DIAS_PARA_VENCER, hojeEmSaoPaulo, somarDias, type Data, type Forma } from "./pedido";
import { cartaoVazio, validarCartao, type Cartao } from "./validacao";
import { cobrancasDoLink, cobrarUmaVez, SITUACOES_PAGAS } from "./vez";

/** O que o link da mensalidade traz, montado a partir do painel. */
export type DadosDoLink = {
  /** Cliente no Asaas (cus_...). */
  cliente: string;
  /** Serviço mensal do catálogo (google-ads ou manutencao). */
  servico: string;
  /** Dia em que o link foi gerado (aaaa-mm-dd): é o dia das próximas. */
  gerado: string;
  /** O código do link. */
  id: string;
  /** A gestão do Google Ads que veio no link (a da contratação paga); null na manutenção. */
  gestao: Gestao | null;
};

/** O valor da mensalidade do link, em centavos: a gestão que veio nele, ou o preço do catálogo. */
export function valorDaMensalidade(link: DadosDoLink, servico: Servico, forma: Forma) {
  return link.gestao ? link.gestao.centavos : precoDoCatalogo(servico, forma);
}

function data(iso: string): Data {
  const [ano, mes, dia] = iso.split("-").map(Number);
  return { ano, mes, dia };
}

/** As datas da mensalidade deste link: a 1ª no Pix (3 dias depois de gerado,
 * nunca antes de hoje), o dia das próximas e o vencimento da 2ª. */
export function datasDaMensalidade(link: DadosDoLink, hoje = dataIso(hojeEmSaoPaulo())) {
  const noPix = dataIso(somarDias(data(link.gerado), DIAS_PARA_VENCER));
  return {
    vencimentoNoPix: noPix < hoje ? hoje : noPix,
    hoje,
    diaDaRenovacao: data(link.gerado).dia,
    proximo: dataIso(mesmoDiaNoMesSeguinte(data(link.gerado))),
  };
}

export const referenciaDoLink = (link: DadosDoLink) => `mensalidade:${link.id}`;

export type SituacaoDoLink =
  | { tipo: "invalido" }
  | { tipo: "vencido" }
  /** Já ativado; se a 1ª no Pix ainda não foi paga, ela volta para pagar. */
  | { tipo: "ativado"; link: DadosDoLink; pixPendente?: asaas.Cobranca }
  | { tipo: "pronto"; link: DadosDoLink; cliente: asaas.ClienteDoAsaas };

/** Confere o link: no painel (existe, é de mensalidade, vale), o cliente no
 * Asaas e se a mensalidade já foi ativada. */
export async function situacaoDoLink(codigo: string, jaLido?: LinkDoPainel | null): Promise<SituacaoDoLink> {
  const doPainel = jaLido === undefined ? await linkDoPainel(codigo) : jaLido;
  if (!doPainel || doPainel.tipo !== "mensalidade" || !doPainel.cliente.asaas_id) return { tipo: "invalido" };
  // A gestão vem do link (faixas da gestão): quebrada, não cobra nada.
  const gestao = gestaoDoLink(doPainel);
  if (gestao === "invalida") {
    console.error("checkout: gestão do link fora das regras", { codigo, gestao: doPainel.gestao_centavos, limite: doPainel.limite_verba_centavos });
    return { tipo: "invalido" };
  }
  if (!doPainel.valido && !doPainel.pago) return { tipo: "vencido" };
  const link: DadosDoLink = {
    cliente: doPainel.cliente.asaas_id,
    servico: doPainel.servicos[0],
    gerado: doPainel.dia_gerado,
    id: codigo.toUpperCase(),
    gestao,
  };
  const cliente = await asaas.clientePorId(link.cliente).catch(() => null);
  if (!cliente || cliente.deleted) return { tipo: "invalido" };
  const ref = referenciaDoLink(link);
  // Decide pela cobrança, não pela assinatura: se a assinatura não nasceu, a 1ª já
  // existe e não pode ser cobrada de novo (o Lucas cria a assinatura pela tarefa).
  const [cobrancas, assinaturas] = await Promise.all([cobrancasDoLink(ref), asaas.assinaturasDoCliente(link.cliente)]);
  const jaTem = cobrancas.length > 0 || assinaturas.some((a) => a.externalReference === ref && !a.deleted);
  if (!jaTem) return { tipo: "pronto", link, cliente };
  const pixPendente = cobrancas.find((c) => c.billingType === "PIX" && c.status === "PENDING");
  return { tipo: "ativado", link, pixPendente };
}

export type PedidoDaMensalidade = { codigo: string; forma: Forma; cartao: Cartao };

export function lerPedidoDaMensalidade(corpo: unknown): PedidoDaMensalidade | null {
  if (!corpo || typeof corpo !== "object") return null;
  const c = corpo as Record<string, unknown>;
  if (typeof c.codigo !== "string" || (c.forma !== "pix" && c.forma !== "cartao")) return null;
  const k = (c.cartao ?? {}) as Record<string, unknown>;
  const cartao = Object.fromEntries(
    Object.keys(cartaoVazio).map((campo) => [campo, typeof k[campo] === "string" ? (k[campo] as string).slice(0, 100).trim() : ""]),
  ) as Cartao;
  return { codigo: c.codigo.slice(0, 10).trim().toUpperCase(), forma: c.forma, cartao };
}

const MENSAGENS: Record<Exclude<SituacaoDoLink["tipo"], "pronto">, { status: number; erro: string }> = {
  invalido: { status: 400, erro: "Este link não é válido. Fale com a gente no WhatsApp para receber um novo." },
  vencido: { status: 410, erro: "Este link venceu. Fale com a gente no WhatsApp para receber um novo." },
  ativado: { status: 409, erro: "Esta mensalidade já foi ativada. Se precisar mudar algo, fale com a gente no WhatsApp." },
};

export async function pagarMensalidade(
  p: PedidoDaMensalidade,
  ip: string,
): Promise<{ status: number; corpo: RespostaDaContratacao }> {
  const situacao = await situacaoDoLink(p.codigo);
  // Voltou ao link depois de gerar o Pix: o mesmo Pix, para pagar.
  if (situacao.tipo === "ativado" && situacao.pixPendente && p.forma === "pix") {
    const c = situacao.pixPendente;
    return respostaDaCobranca(c, "pix", Math.round(c.value * 100), 1, c.dueDate, datasDaMensalidade(situacao.link).proximo);
  }
  if (situacao.tipo !== "pronto") {
    const { status, erro } = MENSAGENS[situacao.tipo];
    return { status, corpo: { ok: false, erro } };
  }

  const noCartao = p.forma === "cartao";
  if (noCartao) {
    const campos = validarCartao(p.cartao);
    if (Object.keys(campos).length > 0)
      return { status: 400, corpo: { ok: false, erro: "Confira os dados do cartão.", campos } };
  }

  const { link, cliente } = situacao;
  const servico = servicoPorSlug(link.servico);
  if (!servico || servico.tipo !== "mensal") return { status: 400, corpo: { ok: false, erro: MENSAGENS.invalido.erro } };

  const datas = datasDaMensalidade(link);
  const vencimento = noCartao ? datas.hoje : datas.vencimentoNoPix;
  const cartao = noCartao
    ? cartaoParaOAsaas(
        p.cartao,
        {
          name: cliente.name,
          email: cliente.email ?? "",
          cpfCnpj: cliente.cpfCnpj,
          postalCode: soDigitos(cliente.postalCode ?? ""),
          addressNumber: cliente.addressNumber ?? "",
          addressComplement: cliente.complement || undefined,
          mobilePhone: soDigitos(cliente.mobilePhone || cliente.phone || ""),
        },
        ip,
      )
    : {};

  const mensalidade = {
    cliente: cliente.id,
    slugs: [servico.slug],
    total: valorDaMensalidade(link, servico, p.forma),
    billingType: noCartao ? ("CREDIT_CARD" as const) : ("PIX" as const),
    referencia: referenciaDoLink(link),
    cartao,
  };
  const vez = await cobrarUmaVez({
    codigo: link.id,
    forma: p.forma,
    ip,
    referencia: mensalidade.referencia,
    preparar: async () => cliente.id,
    criar: () => criarPrimeiraMensalidade({ ...mensalidade, vencimento }),
  });
  if (!vez.ok) return { status: vez.status, corpo: { ok: false, erro: vez.erro } };
  const { cobranca } = vez;
  // A cobrança que já existia pode ser de outra forma. No Pix, a assinatura nasce pelo painel,
  // no dia útil seguinte ao pagamento; quem não paga não fica com assinatura.
  const forma: Forma = cobranca.billingType === "PIX" ? "pix" : "cartao";
  const assinatura = { ...mensalidade, proximo: datas.proximo };
  const semAssinatura = forma === "cartao" ? await garantirAssinatura({ ...assinatura, conferir: vez.jaExistia }) : "";
  // O painel marca o link (pago no cartão; no Pix, quando o webhook trouxer o pagamento).
  const registrado = await avisarMensalidade({
    codigo: link.id,
    asaas_cobranca: cobranca.id,
    pago: SITUACOES_PAGAS.includes(cobranca.status),
    assinatura_prevista: assinaturaPrevista(assinatura, forma),
  });
  await vez.terminar(registrado);
  if (semAssinatura) {
    await avisarAssinaturaQueFalhou({
      codigo: link.id,
      asaas_cliente: cliente.id,
      asaas_cobranca: cobranca.id,
      valor: reaisDoAsaas(mensalidade.total),
      proximo: datas.proximo,
      forma: p.forma,
      motivo: semAssinatura,
    });
  }
  return respostaDaCobranca(cobranca, p.forma, mensalidade.total, 1, vez.jaExistia ? cobranca.dueDate : vencimento, datas.proximo);
}

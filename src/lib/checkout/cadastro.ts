// O cadastro do Asaas antes da 1ª cobrança da contratação (plano da cobrança, Fase 2; decisões 5 e
// 7 do Lucas, 2026-11-30, e a do chat E, 2026-12-01).
//
// - Documento sem cadastro: cria e deixa as notificações no padrão.
// - Documento com cadastro: troca só o que a pessoa digitou diferente (contato, endereço,
//   empresa). Se o Asaas recusar, nada é cobrado. Se o cadastro nunca teve pagamento recebido
//   (uma tentativa anterior, o cartão recusado e trocado pelo Pix), também vai para o padrão; se
//   já teve, as notificações ficam como estão (o Lucas ajusta as dos clientes à mão) e, quando não
//   é o cadastro do cliente do link e algo mudou, o painel avisa com o antes e o depois.
// - O padrão que falha não segura a cobrança (a pessoa já está pagando): o painel avisa no sino.
//   No Pix, a tarefa "Criar a assinatura" acerta antes da assinatura; no cartão, o Lucas ajusta.
//
// O link de volta não passa por aqui: usa o cadastro do link (atualizarCadastroDoLink).

import * as asaas from "./asaas";
import { casarComOPadrao, contatoQueFalta, itemDoLote, noPadrao, padraoDoCheckout } from "./notificacoes";
import { avisarCadastro } from "./painel";
import { mudancasNoCadastro, type Fonte } from "./volta";

/** O Asaas recusou atualizar o cadastro: nada é cobrado. */
export class CadastroRecusado extends Error {}

/**
 * Deixa as notificações do cliente no padrão do checkout. Nunca lança: devolve o motivo quando não
 * deu (vazio quando deu certo ou já estava certo).
 */
export async function aplicarPadrao(cliente: string, forma: "pix" | "cartao", contato: { email: string; mobilePhone: string }) {
  const padrao = padraoDoCheckout(forma);
  try {
    const falta = contatoQueFalta(padrao, contato);
    if (falta.length > 0) return `o cadastro está sem ${falta.join(" e ")}`;
    const casados = casarComOPadrao(await asaas.notificacoesDoCliente(cliente), padrao);
    if (!casados.ok) return `as notificações fogem do esperado: ${casados.motivo}`;
    if (casados.pares.every(noPadrao)) return "";
    await asaas.atualizarNotificacoes(cliente, casados.pares.map(itemDoLote));
    return "";
  } catch (e) {
    return e instanceof asaas.ErroDoAsaas ? `o Asaas respondeu: ${e.descricao}` : `o Asaas não respondeu (${e instanceof Error ? e.message : String(e)})`;
  }
}

export type PedidoDeCadastro = {
  codigo: string;
  forma: "pix" | "cartao";
  documento: string;
  fonte: Fonte;
  /** O cadastro do Asaas do cliente do link, quando ele já tem. */
  asaasDoLink: string | null;
  /** O cadastro novo, como o Asaas recebe. */
  novo: asaas.DadosDoCliente;
};

/** O cliente do Asaas para cobrar. Lança CadastroRecusado se o Asaas recusar a atualização. */
export async function prepararCadastro(p: PedidoDeCadastro): Promise<string> {
  const contato = { email: p.novo.email, mobilePhone: p.novo.mobilePhone };
  const avisarPadrao = async (cliente: string, motivo: string) => {
    if (!motivo) return;
    console.error("checkout: notificações fora do padrão", { cliente, motivo });
    const ok = await avisarCadastro({ codigo: p.codigo, asaas_cliente: cliente, forma: p.forma, nome: p.fonte.dados.nome, tipo: "padrao", motivo });
    if (!ok) console.error("checkout: o painel não recebeu o aviso do padrão", { cliente });
  };

  const achado = await asaas.clientePorDocumento(p.documento);
  if (!achado) {
    const cliente = await asaas.criarCliente(p.novo);
    await avisarPadrao(cliente, await aplicarPadrao(cliente, p.forma, contato));
    return cliente;
  }

  // Lidos antes de mudar qualquer coisa: se o Asaas não responder aqui, nada mudou e nada é cobrado.
  const [atual, jaPagou] = await Promise.all([asaas.clientePorId(achado), asaas.temPagamentoRecebido(achado)]);
  const { campos, antes } = mudancasNoCadastro(atual, p.fonte);
  if (Object.keys(campos).length > 0) {
    try {
      await asaas.atualizarCliente(achado, campos);
    } catch (e) {
      if (e instanceof asaas.ErroDoAsaas && e.status < 500) {
        console.error("checkout: o Asaas recusou atualizar o cadastro achado pelo documento", { cliente: achado, campos: Object.keys(campos), erro: e.message });
        throw new CadastroRecusado();
      }
      throw e;
    }
    if (jaPagou && achado !== p.asaasDoLink) {
      const ok = await avisarCadastro({
        codigo: p.codigo,
        asaas_cliente: achado,
        forma: p.forma,
        nome: p.fonte.dados.nome,
        tipo: "atualizado",
        antes,
        depois: campos as Record<string, string>,
      });
      if (!ok) console.error("checkout: o painel não recebeu o aviso do cadastro atualizado", { cliente: achado, antes, depois: campos });
    }
  }
  if (!jaPagou) await avisarPadrao(achado, await aplicarPadrao(achado, p.forma, contato));
  return achado;
}

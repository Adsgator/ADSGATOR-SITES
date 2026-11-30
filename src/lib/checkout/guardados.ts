// Os dados guardados do link de volta, só no servidor (plano geral do painel, "Faixas da
// gestão", passo 3b.3). A ordem, grupo a grupo: a última contratação paga (vem do painel com o
// link); sem ela, ou com o grupo incompleto, o cadastro do Asaas do link; para o Contato, por
// último, o e-mail e o telefone da ficha. O grupo que nenhuma fonte tem completo fica aberto.
// A página lê para esconder; a contratação lê de novo, e nunca confia no que vem da tela.

import * as asaas from "./asaas";
import type { LinkDoPainel } from "./painel";
import { daContratacao, daFicha, doAsaas, escolherGuardados, GRUPOS, gruposCompletos, type Fonte, type Guardados } from "./volta";

/**
 * `tolerante`: na página, o Asaas fora do ar só deixa os grupos abertos para preencher; na
 * contratação, a falha sobe (nada é cobrado).
 */
export async function dadosGuardados(link: LinkDoPainel, codigo: string, { tolerante }: { tolerante: boolean }): Promise<Guardados> {
  const fontes: Fonte[] = [];
  if (link.dados_anteriores && typeof link.dados_anteriores === "object") fontes.push(daContratacao(link.dados_anteriores));

  const falta = GRUPOS.some((g) => !fontes.some((f) => gruposCompletos(f).includes(g)));
  if (falta && link.cliente.asaas_id) {
    try {
      const cadastro = await asaas.clientePorId(link.cliente.asaas_id);
      if (!cadastro.deleted) fontes.push(doAsaas(cadastro));
    } catch (e) {
      if (!tolerante) throw e;
      console.error("checkout: o cadastro do Asaas do link de volta não respondeu", { codigo, erro: String(e) });
    }
  }

  if (link.contato) fontes.push(daFicha(link.contato));
  return escolherGuardados(fontes);
}

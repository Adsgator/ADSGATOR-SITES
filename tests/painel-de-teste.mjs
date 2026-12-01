// Ajudante dos testes do checkout: cria no banco do painel (repositório vizinho,
// ../ADSGATOR-PAINEL, no computador do Lucas) os clientes "[TESTE] Checkout ..."
// e os links que os testes abrem, e apaga tudo no fim (os links, as
// contratações, os processos e os avisos saem junto com o cliente).
// O painel precisa estar rodando para o checkout conversar com ele (PAINEL_URL
// do .env.local do site; nos testes, http://localhost:3010).

const { db } = await import(new URL("../../ADSGATOR-PAINEL/tests/sessao.mjs", import.meta.url));

export const PREFIXO = "[TESTE] Checkout";

let conexao;
async function banco() {
  conexao ??= await db();
  return conexao;
}

/** Um contato em negociação com o Comercial andando (como quem recebeu a proposta). Com
 * `situacao: "ativo"` e `servicos: ["google_ads"]`, quem já tem o Google Ads (o combo por já ter). */
export async function criarCliente(nome, { asaasId = null, email = "teste-checkout@exemplo.com", situacao = "negociacao", servicos = [] } = {}) {
  const c = await banco();
  const { rows } = await c.query(
    `insert into public.clientes (nome, empresa, email, situacao, asaas_id, servicos)
     values ($1, $1, $2, $4, $3, $5) returning id`,
    [`${PREFIXO} ${nome}`, email, asaasId, situacao, servicos],
  );
  await c.query("select public.iniciar_processo($1, 'comercial', 'lucas')", [rows[0].id]);
  return rows[0].id;
}

/** Um link como o da ficha. `diaGerado` muda o dia (ex.: 16 dias atrás, para vencido).
 * Com Google Ads, o banco exige a gestão (faixas da gestão): `gestao` é
 * [centavos, limite da verba em centavos], e o padrão é a primeira faixa (R$ 500 até R$ 3.000). */
export async function criarLink(cliente, tipo, servicos, { diaGerado, gestao } = {}) {
  const c = await banco();
  const [centavos, limite] = gestao ?? (servicos.includes("google-ads") ? [50000, 300000] : [null, null]);
  const { rows } = await c.query(
    `insert into public.checkout_links (codigo, tipo, cliente_id, servicos, dia_gerado, valido_ate,
                                        gestao_centavos, limite_verba_centavos)
     values (private.codigo_checkout(), $1, $2, $3,
             coalesce($4::date, private.hoje()), coalesce($4::date, private.hoje()) + 15, $5, $6)
     returning codigo`,
    [tipo, cliente, servicos, diaGerado ?? null, centavos, limite],
  );
  return rows[0].codigo;
}

export async function umDoPainel(sql, params = []) {
  return (await (await banco()).query(sql, params)).rows[0];
}

/** Apaga os clientes de teste do checkout (e tudo o que é deles) e fecha a conexão. */
export async function limparPainel() {
  const c = await banco();
  const { rowCount } = await c.query("delete from public.clientes where nome like $1", [`${PREFIXO}%`]);
  await c.end();
  conexao = undefined;
  return rowCount;
}

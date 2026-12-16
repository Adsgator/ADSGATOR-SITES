// Conversa com o Asaas, só no servidor (plano geral, Parte 4). A chave fica no
// .env.local e na Vercel, sem NEXT_PUBLIC_, e nunca vai ao navegador. O
// checkout é da Adsgator; o Asaas só processa (decisão do Lucas, 2026-11-21).
//
// Conferido na documentação (docs.asaas.com) e no sandbox em 2026-11-21:
// - o cartão é cobrado na hora; recusado, volta HTTP 400 com errors[] e nada é
//   criado;
// - parcelado com totalValue: o Asaas arredonda as parcelas para baixo e põe a
//   diferença na última;
// - a assinatura gera uma cobrança só ao ser criada (a do primeiro vencimento);
// - o QR do Pix precisa de uma chave Pix ativa na conta;
// - a assinatura no cartão aceita remoteIp 127.0.0.1 no sandbox;
// - o Asaas pede tempo limite de pelo menos 60 segundos no cartão;
// - as cobranças podem ser buscadas pela referência (externalReference), e as que a
//   assinatura gera vêm com o campo subscription.

import type { ItemDoLote, Notificacao } from "./notificacoes";
import type { CadastroDoAsaas } from "./volta";

const TEMPO_LIMITE_MS = 65_000;

export class ErroDoAsaas extends Error {
  constructor(
    readonly status: number,
    readonly descricao: string,
    readonly codigo?: string,
  ) {
    super(`Asaas ${status}: ${codigo ?? ""} ${descricao}`);
  }
}

/** true quando o checkout fala com a conta de testes do Asaas. */
export function noSandbox() {
  return (process.env.ASAAS_API_URL ?? "").includes("sandbox");
}

async function chamar<T>(metodo: "GET" | "POST" | "PUT" | "DELETE", caminho: string, corpo?: unknown, tempoLimite = TEMPO_LIMITE_MS): Promise<T> {
  const url = process.env.ASAAS_API_URL;
  const chave = process.env.ASAAS_API_KEY;
  if (!url || !chave) throw new Error("ASAAS_API_URL ou ASAAS_API_KEY não configurada");

  const r = await fetch(url + caminho, {
    method: metodo,
    headers: { access_token: chave, "content-type": "application/json", "user-agent": "adsgator-checkout" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(tempoLimite),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { errors?: { code?: string; description?: string }[] };
  if (!r.ok) {
    const e = j.errors?.[0];
    throw new ErroDoAsaas(r.status, e?.description ?? "resposta sem descrição", e?.code);
  }
  return j as T;
}

export type DadosDoCliente = {
  name: string;
  cpfCnpj: string;
  email: string;
  mobilePhone: string;
  postalCode: string;
  address: string;
  addressNumber: string;
  complement?: string;
  province: string;
  company?: string;
  observations?: string;
  externalReference?: string;
};

export type CartaoDoAsaas = {
  creditCard: { holderName: string; number: string; expiryMonth: string; expiryYear: string; ccv: string };
  creditCardHolderInfo: {
    name: string;
    email: string;
    cpfCnpj: string;
    postalCode: string;
    addressNumber: string;
    addressComplement?: string;
    mobilePhone: string;
  };
  remoteIp: string;
};

export type Cobranca = {
  id: string;
  customer: string;
  billingType: string;
  status: string;
  value: number;
  dueDate: string;
  invoiceUrl?: string;
  installment?: string;
};

export type Assinatura = { id: string; status: string; nextDueDate: string };

export type QrCodeDoPix = { encodedImage: string; payload: string; expirationDate: string };

/** Uma leitura qualquer, só para usar a chave: o Asaas desabilita a que passa 3 meses parada, e
 * sem contratação o checkout não a usaria. */
export async function usarChave() {
  await chamar("GET", "/customers?limit=1", undefined, 10_000);
}

/** O cliente que já existe com este CPF ou CNPJ (o Asaas aceita duplicados). */
export async function clientePorDocumento(cpfCnpj: string) {
  const r = await chamar<{ data: { id: string }[] }>("GET", `/customers?cpfCnpj=${cpfCnpj}&limit=1`);
  return r.data[0]?.id;
}

export async function criarCliente(dados: DadosDoCliente) {
  return (await chamar<{ id: string }>("POST", "/customers", dados)).id;
}

export async function criarCobranca(dados: {
  customer: string;
  billingType: "PIX" | "CREDIT_CARD";
  dueDate: string;
  description: string;
  externalReference: string;
  value?: number;
  installmentCount?: number;
  totalValue?: number;
} & Partial<CartaoDoAsaas>) {
  return chamar<Cobranca>("POST", "/payments", dados);
}

export async function criarAssinatura(dados: {
  customer: string;
  billingType: "PIX" | "CREDIT_CARD";
  value: number;
  nextDueDate: string;
  cycle: "MONTHLY";
  description: string;
  externalReference: string;
} & Partial<CartaoDoAsaas>) {
  return chamar<Assinatura>("POST", "/subscriptions", dados);
}

export async function qrCodeDoPix(cobranca: string) {
  return chamar<QrCodeDoPix>("GET", `/payments/${cobranca}/pixQrCode`);
}

export type ClienteDoAsaas = CadastroDoAsaas & {
  id: string;
  name: string;
  cpfCnpj: string;
  deleted?: boolean;
};

export async function clientePorId(cliente: string) {
  return chamar<ClienteDoAsaas>("GET", `/customers/${cliente}`);
}

/**
 * Atualiza o cadastro no mesmo id (link de volta, decisão B1). Só os campos que vierem mudam;
 * o "" apaga. Não muda as cobranças nem as assinaturas que já existem (docs.asaas.com,
 * "Atualizar cliente existente"). Conferido no sandbox em 2026-11-30: aceita um CPF ou CNPJ
 * que já está em outro cadastro, e recusa (400) só o documento inválido.
 */
export async function atualizarCliente(cliente: string, campos: Partial<Record<keyof DadosDoCliente, string>>) {
  await chamar("PUT", `/customers/${cliente}`, campos);
}

/** As assinaturas do cliente (até 100; um cliente da Adsgator tem poucas). */
export async function assinaturasDoCliente(cliente: string) {
  const r = await chamar<{ data: (Assinatura & { externalReference?: string; deleted?: boolean })[] }>(
    "GET",
    `/subscriptions?customer=${cliente}&limit=100`,
  );
  return r.data;
}

/** As cobranças com esta referência (até 100; um link tem poucas). */
export async function cobrancasPorReferencia(referencia: string) {
  const r = await chamar<{ data: (Cobranca & { deleted?: boolean; subscription?: string })[] }>(
    "GET",
    `/payments?externalReference=${encodeURIComponent(referencia)}&limit=100`,
  );
  return r.data;
}

/** Apaga uma cobrança ainda não paga (o Asaas recusa a paga). */
export async function apagarCobranca(cobranca: string) {
  await chamar("DELETE", `/payments/${cobranca}`);
}

/** As cobranças de uma assinatura, da mais nova para a mais antiga. */
export async function cobrancasDaAssinatura(assinatura: string) {
  return (await chamar<{ data: (Cobranca)[] }>("GET", `/subscriptions/${assinatura}/payments`)).data;
}

export async function situacaoDaCobranca(cobranca: string) {
  return (await chamar<{ status: string }>("GET", `/payments/${cobranca}`)).status;
}

// As notificações do cliente (plano da cobrança, Fase 2). Conferido na documentação e no sandbox em
// 2026-11-30: o Asaas cria as 8 no cadastro, não deixa criar nem apagar, só alterar; o lote muda só
// as listadas e é tudo ou nada (recusa as 8 se faltar o contato de um canal ligado).

/** Para o padrão das notificações, que não pode segurar a cobrança por mais que isto. */
const TEMPO_DOS_AVISOS_MS = 15_000;

export async function notificacoesDoCliente(cliente: string) {
  const r = await chamar<{ data: Notificacao[] }>("GET", `/customers/${cliente}/notifications`, undefined, TEMPO_DOS_AVISOS_MS);
  return r.data;
}

export async function atualizarNotificacoes(cliente: string, notificacoes: ItemDoLote[]) {
  await chamar("PUT", "/notifications/batch", { customer: cliente, notifications: notificacoes }, TEMPO_DOS_AVISOS_MS);
}

/** true se o cliente tem alguma cobrança paga (recebida, confirmada ou em dinheiro). */
export async function temPagamentoRecebido(cliente: string) {
  const situacoes = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];
  const r = await Promise.all(
    situacoes.map((s) => chamar<{ data: unknown[] }>("GET", `/payments?customer=${cliente}&status=${s}&limit=1`)),
  );
  return r.some((x) => x.data.length > 0);
}

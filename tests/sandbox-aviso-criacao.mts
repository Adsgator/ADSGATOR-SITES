// O aviso de "cobrança criada" da cobrança de CRIAÇÃO no Pix x o da 1ª MENSALIDADE no Pix, contra o
// SANDBOX do Asaas (plano da cobrança do painel, chat G, 2026-12-01). Em produção, a 1ª mensalidade
// avisou o cliente e a criação não (só o SMS ao Lucas chegou). Aqui as duas saem pelas mesmas
// chamadas do checkout (cadastro novo, notificações no padrão do Pix pelo notificacoes.ts, POST
// /payments e o QR do Pix), cada uma num cadastro [TESTE] novo, a de criação primeiro (assim ela não
// é a 3ª mensagem do dia para o mesmo contato).
//
// O sandbox manda e-mail e SMS de verdade (WhatsApp não): a prova é a caixa e o celular de teste do
// Lucas (TESTE_EMAIL e TESTE_CELULAR do .env.local do painel). Cada cadastro tem o e-mail com um
// "+" diferente (cai na mesma caixa), para saber de qual cobrança veio cada aviso.
//
// Uso: node tests/sandbox-aviso-criacao.mts          cria e mostra os ids (guardados fora do repositório)
//      node tests/sandbox-aviso-criacao.mts --limpar apaga por id as cobranças e os cadastros criados

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import { casarComOPadrao, itemDoLote, noPadrao, padraoDoCheckout, type Notificacao } from "../src/lib/checkout/notificacoes.ts";

createRequire(import.meta.url)("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error: console.error });
const URL_ = process.env.ASAAS_API_URL ?? "";
const CHAVE = process.env.ASAAS_API_KEY ?? "";
if (!URL_.includes("sandbox") || !CHAVE.startsWith("$aact_hmlg_")) {
  console.error("Recusado: a chave do .env.local não é a do sandbox do Asaas.");
  process.exit(1);
}
const GUARDADOS = path.join(os.tmpdir(), "adsgator-sandbox-aviso-criacao.json");

async function asaas<T = any>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const r = await fetch(URL_ + caminho, {
    method: metodo,
    headers: { access_token: CHAVE, "content-type": "application/json", "user-agent": "adsgator-checkout" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${metodo} ${caminho}: ${r.status} ${JSON.stringify(j.errors ?? j)}`);
  return j as T;
}

if (process.argv.includes("--limpar")) {
  if (!existsSync(GUARDADOS)) throw new Error(`nada guardado em ${GUARDADOS}`);
  const { cobrancas, cadastros } = JSON.parse(readFileSync(GUARDADOS, "utf8")) as { cobrancas: string[]; cadastros: string[] };
  for (const id of cobrancas) {
    const c = await asaas("GET", `/payments/${id}`);
    if (!String(c.description).startsWith("[TESTE]")) throw new Error(`${id} não é [TESTE]: parado`);
    console.log(id, "apagada:", (await asaas("DELETE", `/payments/${id}`)).deleted);
  }
  for (const id of cadastros) {
    const c = await asaas("GET", `/customers/${id}`);
    if (!String(c.name).startsWith("[TESTE]")) throw new Error(`${id} não é [TESTE]: parado`);
    console.log(id, "apagado:", (await asaas("DELETE", `/customers/${id}`)).deleted);
  }
  rmSync(GUARDADOS);
  process.exit(0);
}
if (existsSync(GUARDADOS)) throw new Error(`há uma rodada sem limpar (${GUARDADOS}): rode com --limpar antes`);

const doPainel = Object.fromEntries(
  readFileSync(new URL("../../ADSGATOR-PAINEL/.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
for (const k of ["TESTE_EMAIL", "TESTE_CELULAR"]) if (!doPainel[k]) throw new Error(`falta ${k} no .env.local do painel`);
const comMais = (sufixo: string) => doPainel.TESTE_EMAIL.replace("@", `+${sufixo}@`);
const celular = doPainel.TESTE_CELULAR.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "");

function cpfSorteado() {
  const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const tamanho of [9, 10]) {
    const soma = n.slice(0, tamanho).reduce((s, d, i) => s + d * (tamanho + 1 - i), 0);
    n.push(((soma * 10) % 11) % 10);
  }
  return n.join("");
}

const em3dias = new Date(Date.now() + 3 * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const casos = [
  { sufixo: "criacao", nome: "[TESTE] Aviso da criacao", valor: 1100, descricao: "[TESTE] Landing page · Adsgator" },
  { sufixo: "mensalidade", nome: "[TESTE] Aviso da mensalidade", valor: 150, descricao: "[TESTE] Manutenção e suporte · 1ª mensalidade · Adsgator" },
];
const guardados = { cobrancas: [] as string[], cadastros: [] as string[] };
let falhas = 0;

for (const caso of casos) {
  const cliente = await asaas<{ id: string }>("POST", "/customers", {
    name: caso.nome,
    cpfCnpj: cpfSorteado(),
    email: comMais(caso.sufixo),
    mobilePhone: celular,
    postalCode: "01310100",
    address: "Avenida Paulista",
    addressNumber: "1000",
    province: "Bela Vista",
    observations: "Teste do chat G (aviso da cobrança criada)",
  });
  guardados.cadastros.push(cliente.id);
  writeFileSync(GUARDADOS, JSON.stringify(guardados));

  // O mesmo que o aplicarPadrao do checkout (src/lib/checkout/cadastro.ts), no Pix.
  const padrao = padraoDoCheckout("pix");
  const lidas = (await asaas<{ data: Notificacao[] }>("GET", `/customers/${cliente.id}/notifications`)).data;
  const casados = casarComOPadrao(lidas, padrao);
  if (!casados.ok) throw new Error(`notificações fora do esperado: ${casados.motivo}`);
  await asaas("PUT", "/notifications/batch", { customer: cliente.id, notifications: casados.pares.map(itemDoLote) });
  const depois = casarComOPadrao((await asaas<{ data: Notificacao[] }>("GET", `/customers/${cliente.id}/notifications`)).data, padrao);
  const noPadraoDoPix = depois.ok && depois.pares.every(noPadrao);
  const criada = depois.ok ? depois.pares.find((p) => p.atual.event === "PAYMENT_CREATED")?.atual : undefined;
  const avisaCliente = !!criada?.emailEnabledForCustomer && !!criada?.smsEnabledForCustomer;
  if (!noPadraoDoPix || !avisaCliente) falhas++;

  const cobranca = await asaas<{ id: string; dateCreated: string }>("POST", "/payments", {
    customer: cliente.id,
    billingType: "PIX",
    dueDate: em3dias,
    value: caso.valor,
    description: caso.descricao,
    externalReference: `teste:aviso-${caso.sufixo}`,
  });
  guardados.cobrancas.push(cobranca.id);
  writeFileSync(GUARDADOS, JSON.stringify(guardados));
  await asaas("GET", `/payments/${cobranca.id}/pixQrCode`);

  console.log(
    `${caso.sufixo}: cadastro ${cliente.id}, cobrança ${cobranca.id} (R$ ${caso.valor}), às ${new Date().toISOString()};`,
    `padrão do Pix: ${noPadraoDoPix ? "sim" : "NÃO"}; cobrança criada ao cliente por e-mail e SMS: ${avisaCliente ? "sim" : "NÃO"}`,
  );
  // Um intervalo entre as duas, para os avisos não chegarem colados.
  await new Promise((r) => setTimeout(r, 20_000));
}
console.log(`\nIds guardados em ${GUARDADOS}. Confira a caixa (e-mails com "+criacao" e "+mensalidade") e o celular.`);
console.log(falhas ? `FALHA: ${falhas} cadastro(s) fora do padrão` : "Os dois cadastros ficaram no padrão do Pix.");
process.exit(falhas ? 1 : 0);

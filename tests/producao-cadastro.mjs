// Conferência em PRODUÇÃO do cadastro antes da 1ª cobrança (plano da cobrança do painel, Fase 2,
// passo 4), com cliques no checkout de produção e SEM pagar:
// 1. um link [TESTE] só de manutenção no Pix, com um CPF sem cadastro: o cadastro novo nasce com as
//    8 notificações no padrão, com a "cobrança criada" ligada para o cliente (e-mail, SMS e
//    WhatsApp), e o aviso da 1ª chega (em produção, também o WhatsApp: confira o celular de teste);
// 2. um segundo link [TESTE] com o mesmo CPF e outro e-mail (o de teste com "+cadastro", que cai na
//    mesma caixa): o mesmo cadastro, com o e-mail novo, sem aviso no painel (não tem pagamento) e
//    ainda no padrão;
// 3. o aviso de cadastro trocado no painel de produção: a rota /api/checkout/cadastro, chamada com o
//    segredo do checkout como o site chama, põe o aviso no sino e a nota na linha do tempo do
//    cliente [TESTE] (um cadastro com pagamento recebido não dá para fazer em produção sem pagar).
// - Cria de verdade, no Asaas de produção, um cadastro "[TESTE]" e duas cobranças Pix pendentes, com o
//   e-mail e o celular de teste do Lucas (TESTE_EMAIL e TESTE_CELULAR do .env.local do painel). O
//   teste só lê o Asaas; no fim, mostra os ids, e o Lucas autoriza apagar as cobranças e o cadastro,
//   um por id (regra do plano da cobrança).
// - Para antes de cobrar se o CPF de teste já tiver cadastro no Asaas de produção: o checkout usaria
//   esse cadastro, que pode ser de alguém.
// - Os clientes "[TESTE] Checkout" do painel saem no fim (com os avisos e as notas), também se algo
//   falhar.
// Uso: node tests/producao-cadastro.mjs [https://checkout.adsgator.com.br]

import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { criarCliente, criarLink, limparPainel, umDoPainel } from "./painel-de-teste.mjs";

const CHECKOUT = process.argv[2] ?? "https://checkout.adsgator.com.br";
const PAINEL = "https://painel.adsgator.com.br";
const CPF = "52998224725";
const env = Object.fromEntries(
  readFileSync(new URL("../../ADSGATOR-PAINEL/.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => /^([A-Z_]+)=(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, k, v]) => [k, v.replace(/^"|"$/g, "")]),
);
for (const k of ["ASAAS_API_KEY", "TESTE_EMAIL", "TESTE_CELULAR", "CHECKOUT_PAINEL_SEGREDO"]) if (!env[k]) throw new Error(`falta ${k} no .env.local do painel`);
const EMAIL_NOVO = env.TESTE_EMAIL.replace("@", "+cadastro@");

// Só leitura (GET), como o comando asaas do painel.
const asaas = async (caminho) => {
  const r = await fetch(`https://api.asaas.com/v3${caminho}`, {
    headers: { access_token: env.ASAAS_API_KEY, "User-Agent": "AdsgatorPainel/1.0 (testes do Claude, leitura)" },
  });
  if (!r.ok) throw new Error(`Asaas ${r.status} em ${caminho.split("?")[0]}`);
  return r.json();
};

let falhas = 0;
let total = 0;
function check(nome, ok, detalhe = "") {
  total++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${detalhe ? ` (${detalhe})` : ""}`);
  if (!ok) falhas++;
}

// "evento/dias:canais" (cliente e-mail, SMS, WhatsApp; Lucas e-mail, SMS), na ordem do padrão.
const ORDEM = ["PAYMENT_CREATED", "PAYMENT_DUEDATE_WARNING", "SEND_LINHA_DIGITAVEL", "PAYMENT_OVERDUE", "PAYMENT_RECEIVED", "PAYMENT_UPDATED"];
const resumo = (ns) =>
  ns
    .filter((n) => !n.deleted)
    .sort((a, b) => ORDEM.indexOf(a.event) - ORDEM.indexOf(b.event) || b.scheduleOffset - a.scheduleOffset)
    .map((n) => `${n.event}/${n.scheduleOffset}:${n.enabled ? "" : "OFF "}${[n.emailEnabledForCustomer, n.smsEnabledForCustomer, n.whatsappEnabledForCustomer, n.emailEnabledForProvider, n.smsEnabledForProvider].map((v) => (v ? "x" : "-")).join("")}`)
    .join(" ");
// A tabela da Fase 0 do plano, com a "cobrança criada" do Pix ligada para o cliente (decisão 7).
const PADRAO_DO_PIX = [
  "PAYMENT_CREATED/0:xxx-x",
  "PAYMENT_DUEDATE_WARNING/15:xxx-x",
  "PAYMENT_DUEDATE_WARNING/0:xxx-x",
  "SEND_LINHA_DIGITAVEL/0:-----",
  "PAYMENT_OVERDUE/1:xxx-x",
  "PAYMENT_OVERDUE/0:xxxxx",
  "PAYMENT_RECEIVED/0:xx-xx",
  "PAYMENT_UPDATED/0:xx--x",
].join(" ");

const antes = (await asaas(`/customers?cpfCnpj=${CPF}&limit=10`)).data ?? [];
if (antes.length > 0) {
  console.log(`PARADO: o CPF de teste já tem ${antes.length} cadastro(s) no Asaas de produção (${antes.map((c) => c.id).join(", ")}). Nada foi cobrado.`);
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome" });
const ids = { cliente: null, cobrancas: [] };
const erros = [];

/** Contrata o link no Pix com cliques, como a pessoa faria. Devolve a contratação do painel. */
async function contratarNoPix(codigo, email) {
  const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  p.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  await p.goto(`${CHECKOUT}/${codigo}`, { waitUntil: "networkidle" });
  await p.locator('[data-forma="pix"]').check();
  await p.locator("#whatsapp").fill(env.TESTE_CELULAR);
  await p.locator("#email").fill(email);
  await p.locator("[data-sem-cnpj]").click();
  await p.locator("#cpf").fill(CPF);
  await p.locator("#nome").fill("[TESTE] Cadastro no padrao");
  await p.locator("#cep").pressSequentially("01001000");
  await p.waitForFunction(() => document.getElementById("cidade").value.length > 0, null, { timeout: 15000 }).catch(() => {});
  await p.locator("#numero").fill("100");
  await p.locator("[data-contratar]").click();
  await p.locator("[data-aceite]").check();
  await p.locator("[data-contratar-final]").click();
  await p.locator('[data-resultado="pix"], [data-erro-envio]').first().waitFor({ timeout: 70000 }).catch(() => {});
  const erroEnvio = await p.locator("[data-erro-envio]").first().innerText().catch(() => "");
  const naTela = (await p.locator('[data-resultado="pix"]').count()) === 1 && (await p.locator("[data-qr-pix]").count()) === 1;
  await p.context().close();
  const k = await umDoPainel(
    `select k.situacao, k.cliente_id, k.asaas_cliente, k.asaas_cobranca from public.checkout_contratacoes k
       join public.checkout_links l on l.id = k.link_id where l.codigo = $1`,
    [codigo],
  );
  if (k?.asaas_cobranca) ids.cobrancas.push(k.asaas_cobranca);
  return { naTela, erroEnvio, k };
}

const avisosDo = async (cliente, titulo) =>
  (await umDoPainel("select count(*)::int as n from public.avisos where cliente_id = $1 and titulo = $2", [cliente, titulo])).n;

try {
  // 1. O cadastro novo.
  const cliente1 = await criarCliente("Cadastro no padrao 1", { email: env.TESTE_EMAIL });
  const link1 = await criarLink(cliente1, "contratacao", ["manutencao"]);
  const r1 = await contratarNoPix(link1, env.TESTE_EMAIL);
  check("1: tela do Pix com o QR", r1.naTela, r1.erroEnvio);
  check("1: painel com a contratação esperando o Pix", r1.k?.situacao === "aguardando_pagamento", r1.k?.situacao);
  ids.cliente = r1.k?.asaas_cliente ?? null;
  if (ids.cliente) {
    const cadastro = await asaas(`/customers/${ids.cliente}`);
    check("1: o cadastro é o [TESTE] novo", cadastro.name === "[TESTE] Cadastro no padrao" && cadastro.cpfCnpj === CPF, cadastro.name);
    const n1 = resumo((await asaas(`/customers/${ids.cliente}/notifications`)).data);
    check("1: as 8 notificações no padrão, com a cobrança criada ligada ao cliente (e-mail, SMS e WhatsApp)", n1 === PADRAO_DO_PIX, n1);
  }
  check("1: sem aviso de padrão no painel", (await avisosDo(cliente1, "Notificações fora do padrão")) === 0);

  // 2. O mesmo documento, com outro e-mail.
  const cliente2 = await criarCliente("Cadastro no padrao 2", { email: EMAIL_NOVO });
  const link2 = await criarLink(cliente2, "contratacao", ["manutencao"]);
  const r2 = await contratarNoPix(link2, EMAIL_NOVO);
  check("2: tela do Pix com o QR", r2.naTela, r2.erroEnvio);
  const doCpf = (await asaas(`/customers?cpfCnpj=${CPF}&limit=10`)).data ?? [];
  check("2: o mesmo cadastro, sem criar outro", doCpf.length === 1 && doCpf[0].id === ids.cliente && r2.k?.asaas_cliente === ids.cliente, doCpf.map((c) => c.id).join(", "));
  check("2: com o e-mail novo", doCpf[0]?.email === EMAIL_NOVO);
  check("2: sem aviso no painel (o cadastro não tem pagamento)",
    (await avisosDo(cliente2, "Cadastro do Asaas trocado pelo checkout")) === 0 && (await avisosDo(cliente2, "Notificações fora do padrão")) === 0);
  if (ids.cliente) {
    const n2 = resumo((await asaas(`/customers/${ids.cliente}/notifications`)).data);
    check("2: as notificações continuam no padrão do Pix", n2 === PADRAO_DO_PIX, n2);
  }
  for (const id of ids.cobrancas) {
    const c = await asaas(`/payments/${id}`);
    check(`Asaas: a cobrança ${id} no Pix, pendente, de R$ 150, no cadastro`, c.billingType === "PIX" && c.status === "PENDING" && c.value === 150 && c.customer === ids.cliente,
      `${c.billingType} ${c.status} ${c.value}`);
  }
  const assinaturas = ids.cliente ? (await asaas(`/subscriptions?customer=${ids.cliente}&limit=10`)).data ?? [] : [];
  check("Asaas: nenhuma assinatura", assinaturas.length === 0, assinaturas.map((a) => a.id).join(", "));

  // 3. O aviso de cadastro trocado, no painel de produção.
  const aviso = {
    codigo: link2, asaas_cliente: ids.cliente ?? "cus_000000000000", forma: "pix", nome: "[TESTE] Cadastro no padrao", tipo: "atualizado",
    antes: { email: "antes@exemplo.com" }, depois: { email: "depois@exemplo.com" },
  };
  const rota = await fetch(`${PAINEL}/api/checkout/cadastro`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-checkout-segredo": env.CHECKOUT_PAINEL_SEGREDO },
    body: JSON.stringify(aviso),
  });
  check("3: a rota do painel aceita o aviso com o segredo", rota.status === 200, String(rota.status));
  const a = await umDoPainel("select texto from public.avisos where cliente_id = $1 and titulo = 'Cadastro do Asaas trocado pelo checkout'", [cliente2]);
  check("3: o aviso no sino, com o antes e o depois", /E-mail: antes antes@exemplo\.com, agora depois@exemplo\.com\./.test(a?.texto ?? ""), a?.texto);
  const nota = await umDoPainel("select count(*)::int as n from public.linha_do_tempo where cliente_id = $1 and texto like 'Cadastro do Asaas%trocado pelo checkout%'", [cliente2]);
  check("3: e a nota na linha do tempo", nota.n === 1, String(nota.n));
  check("console sem erros", erros.length === 0, erros[0]);
} finally {
  await browser.close();
  console.log(`(painel: ${await limparPainel()} cliente(s) de teste apagado(s))`);
}
console.log(`\n${total - falhas} de ${total} passaram.`);
if (ids.cliente) console.log(`Para apagar no Asaas de produção, com o sim do Lucas: cobranças ${ids.cobrancas.join(" e ")}, depois o cadastro ${ids.cliente}.`);
process.exit(falhas ? 1 : 0);

// Conferência em PRODUÇÃO do Pix sem assinatura (plano da cobrança do painel, Fase 1, passo 6):
// um link [TESTE] só de manutenção, contratado no Pix com cliques no checkout de produção, SEM
// pagar. Confere que o Asaas ficou sem assinatura e que o painel guardou a assinatura prevista,
// sem abrir a tarefa "Criar a assinatura" (ela só nasce com o Pix pago).
// - Cria de verdade, no Asaas de produção, um cadastro "[TESTE]" e uma cobrança Pix pendente, com o
//   e-mail e o celular de teste do Lucas (TESTE_EMAIL e TESTE_CELULAR do .env.local do painel). O
//   teste só lê o Asaas; no fim, mostra os ids, e o Lucas autoriza apagar a cobrança e o cadastro,
//   um por id (regra do plano da cobrança).
// - Para antes de cobrar se o CPF de teste já tiver cadastro no Asaas de produção: o checkout usaria
//   esse cadastro, que pode ser de alguém.
// - O cliente "[TESTE] Checkout" do painel sai no fim, também se algo falhar.
// Uso: node tests/producao-pix-sem-assinatura.mjs [https://checkout.adsgator.com.br]

import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

import { criarCliente, criarLink, limparPainel, umDoPainel } from "./painel-de-teste.mjs";

const CHECKOUT = process.argv[2] ?? "https://checkout.adsgator.com.br";
const CPF = "52998224725";
const env = Object.fromEntries(
  readFileSync(new URL("../../ADSGATOR-PAINEL/.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => /^([A-Z_]+)=(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, k, v]) => [k, v.replace(/^"|"$/g, "")]),
);
for (const k of ["ASAAS_API_KEY", "TESTE_EMAIL", "TESTE_CELULAR"]) if (!env[k]) throw new Error(`falta ${k} no .env.local do painel`);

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

const antes = (await asaas(`/customers?cpfCnpj=${CPF}&limit=10`)).data ?? [];
if (antes.length > 0) {
  console.log(`PARADO: o CPF de teste já tem ${antes.length} cadastro(s) no Asaas de produção (${antes.map((c) => c.id).join(", ")}). Nada foi cobrado.`);
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome" });
let ids = null;
try {
  const cliente = await criarCliente("Pix sem assinatura", { email: env.TESTE_EMAIL });
  const codigo = await criarLink(cliente, "contratacao", ["manutencao"]);
  const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  const erros = [];
  p.on("console", (m) => m.type() === "error" && erros.push(m.text()));

  await p.goto(`${CHECKOUT}/${codigo}`, { waitUntil: "networkidle" });
  await p.locator('[data-forma="pix"]').check();
  await p.locator("#whatsapp").fill(env.TESTE_CELULAR);
  await p.locator("#email").fill(env.TESTE_EMAIL);
  await p.locator("[data-sem-cnpj]").click();
  await p.locator("#cpf").fill(CPF);
  await p.locator("#nome").fill("[TESTE] Pix sem assinatura");
  await p.locator("#cep").pressSequentially("01001000");
  await p.waitForFunction(() => document.getElementById("cidade").value.length > 0, null, { timeout: 15000 }).catch(() => {});
  await p.locator("#numero").fill("100");
  await p.locator("[data-contratar]").click();
  await p.locator("[data-aceite]").check();
  await p.locator("[data-contratar-final]").click();
  await p.locator('[data-resultado="pix"], [data-erro-envio]').first().waitFor({ timeout: 70000 }).catch(() => {});
  const erroEnvio = await p.locator("[data-erro-envio]").first().innerText().catch(() => "");
  check("tela do Pix", (await p.locator('[data-resultado="pix"]').count()) === 1, erroEnvio);
  check("o QR do Pix na tela", (await p.locator("[data-qr-pix]").count()) === 1);

  const k = await umDoPainel(
    `select k.situacao, k.forma, k.asaas_cliente, k.asaas_cobranca, k.assinatura_prevista, k.assinatura_tarefa_id,
            (select count(*)::int from public.tarefas t where t.cliente_id = k.cliente_id and t.titulo = 'Criar a assinatura') as tarefas,
            (select count(*)::int from public.avisos a where a.cliente_id = k.cliente_id and a.titulo = 'Pix pago sem os dados da assinatura') as avisos_sem
       from public.checkout_contratacoes k join public.checkout_links l on l.id = k.link_id where l.codigo = $1`,
    [codigo],
  );
  ids = k && { cliente: k.asaas_cliente, cobranca: k.asaas_cobranca };
  check("painel: a contratação esperando o Pix", k?.situacao === "aguardando_pagamento" && k.forma === "pix", JSON.stringify(k && { s: k.situacao, f: k.forma }));
  const [ano, mes, dia] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).split("-").map(Number);
  const ultimo = new Date(Date.UTC(mes === 12 ? ano + 1 : ano, mes === 12 ? 1 : mes, 0)).getUTCDate();
  const esperado = `${mes === 12 ? ano + 1 : ano}-${String(mes === 12 ? 1 : mes + 1).padStart(2, "0")}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
  const pv = k?.assinatura_prevista;
  check(
    "painel: a prevista guardada (R$ 150, Pix, mesmo dia do mês seguinte, a referência do link)",
    pv?.valor === 150 && pv.forma === "pix" && pv.proximo === esperado && pv.referencia === `checkout:${codigo}` &&
      pv.descricao === "Manutenção e suporte · mensalidade · Adsgator",
    JSON.stringify(pv),
  );
  check("painel: sem a tarefa \"Criar a assinatura\" e sem aviso de que faltou (o Pix não foi pago)",
    k?.assinatura_tarefa_id === null && k.tarefas === 0 && k.avisos_sem === 0, JSON.stringify(k && { t: k.tarefas, a: k.avisos_sem }));

  if (ids?.cliente && ids?.cobranca) {
    const assinaturas = (await asaas(`/subscriptions?customer=${ids.cliente}&limit=10`)).data ?? [];
    check("Asaas: nenhuma assinatura no cadastro", assinaturas.length === 0, assinaturas.map((a) => a.id).join(", "));
    const cobranca = await asaas(`/payments/${ids.cobranca}`);
    check("Asaas: a 1ª mensalidade no Pix, pendente, de R$ 150", cobranca.billingType === "PIX" && cobranca.status === "PENDING" && cobranca.value === 150 && !cobranca.subscription,
      `${cobranca.billingType} ${cobranca.status} ${cobranca.value}`);
    const cadastro = await asaas(`/customers/${ids.cliente}`);
    check("Asaas: o cadastro é o [TESTE] novo", cadastro.name === "[TESTE] Pix sem assinatura" && cadastro.cpfCnpj === CPF, cadastro.name);
  }
  check("console sem erros", erros.length === 0, erros[0]);
} finally {
  await browser.close();
  console.log(`(painel: ${await limparPainel()} cliente(s) de teste apagado(s))`);
}
console.log(`\n${total - falhas} de ${total} passaram.`);
if (ids) console.log(`Para apagar no Asaas de produção, com o sim do Lucas: cobrança ${ids.cobranca}, depois o cadastro ${ids.cliente}.`);
process.exit(falhas ? 1 : 0);

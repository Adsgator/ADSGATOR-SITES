// Conferência em PRODUÇÃO do combo para quem já tem o Google Ads (plano da cobrança do painel, Fase 3,
// passo 6), com cliques e SEM pagar:
// 1. no painel de produção, como o usuário de teste: na ficha de um cliente [TESTE] ativo com Google
//    Ads, o aviso "Vai com o desconto do combo" ao marcar a página, o link gerado marcado pelo banco e
//    "com o desconto do combo" na lista; no contato [TESTE] sem Google Ads, nada disso;
// 2. no checkout de produção: o link de quem tem mostra a página por R$ 1.250 no cartão (o cheio
//    riscado, a linha do desconto) e R$ 1.100 no Pix, com a manutenção incluída; o de quem não tem,
//    R$ 1.600;
// 3. a contratação no Pix com cliques, sem pagar: o Asaas de produção recebe a cobrança de R$ 1.100 e
//    o painel a contratação esperando o Pix;
// 4. a proposta [TESTE] só da página, gerada pela tela: o link dela marcado e o PDF guardado (salvo em
//    CAPTURA, para conferir a página "O investimento").
// - Cria de verdade, no Asaas de produção, um cadastro "[TESTE]" e uma cobrança Pix pendente, com o
//   e-mail e o celular de teste do Lucas (o aviso da cobrança criada chega neles). O teste só lê o
//   Asaas; no fim, mostra os ids, e o Lucas autoriza apagar a cobrança e o cadastro, um por id.
// - Para antes de cobrar se o CPF de teste já tiver cadastro no Asaas de produção.
// - Os clientes "[TESTE] Checkout" do painel saem no fim (com os links, a proposta, a contratação e
//   os avisos), e o PDF da proposta sai do Storage, também se algo falhar.
// Uso: BASE=https://painel.adsgator.com.br CAPTURA=<pasta fora do repositório> node tests/producao-combo.mjs

import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

import { criarCliente, limparPainel, umDoPainel } from "./painel-de-teste.mjs";

const { contextoLogado } = await import(new URL("../../ADSGATOR-PAINEL/tests/sessao.mjs", import.meta.url));

const CHECKOUT = "https://checkout.adsgator.com.br";
const PAINEL = process.env.BASE;
if (PAINEL !== "https://painel.adsgator.com.br") throw new Error("rode com BASE=https://painel.adsgator.com.br");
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
const limpo = (s) => s.replace(/\s/g, " ").replace(/ +/g, " ").trim();

const antes = (await asaas(`/customers?cpfCnpj=${CPF}&limit=10`)).data ?? [];
if (antes.length > 0) {
  console.log(`PARADO: o CPF de teste já tem ${antes.length} cadastro(s) no Asaas de produção (${antes.map((c) => c.id).join(", ")}). Nada foi cobrado.`);
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome" });
const ids = { cliente: null, cobranca: null };
const erros = [];
let pdfCaminho = null;

try {
  // criarCliente já abre o Comercial (a proposta do passo 4 precisa dele).
  const comAds = await criarCliente("Combo Prod Com Ads", { situacao: "ativo", servicos: ["google_ads"], email: env.TESTE_EMAIL });
  const semAds = await criarCliente("Combo Prod Sem Ads", { email: env.TESTE_EMAIL });

  // 1. O painel de produção, como o usuário de teste.
  const ctx = await contextoLogado(browser, { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => erros.push(`painel: ${e.message}`));
  async function gerarNaFicha(cliente, servicos) {
    await page.goto(`${PAINEL}/clientes/${cliente}`, { waitUntil: "networkidle" });
    await page.locator("[data-gerar-contratacao]").click();
    for (const s of servicos) await page.locator(`[data-servico-do-link="${s}"]`).check();
    const aviso = limpo(await page.locator("[data-aviso-combo]").innerText().catch(() => ""));
    await page.locator("[data-gerar-link]").click();
    await page.locator("[data-link-gerado]").waitFor({ timeout: 20000 });
    const codigo = (await page.locator("[data-link-gerado]").innerText()).match(/\/([A-HJ-NP-Z2-9]{6})\b/)?.[1];
    await page.keyboard.press("Escape");
    await page.reload({ waitUntil: "networkidle" });
    const linha = limpo(await page.locator("[data-links-checkout] li", { hasText: codigo }).innerText().catch(() => ""));
    const marca = (await umDoPainel("select combo_por_ter_ads as v from public.checkout_links where codigo = $1", [codigo]))?.v;
    return { codigo, aviso, linha, marca };
  }
  const com = await gerarNaFicha(comAds, ["landing-page", "manutencao"]);
  check("1: com Google Ads, o aviso do combo no diálogo", com.aviso.startsWith("Vai com o desconto do combo") && com.aviso.includes("R$ 1.250 no cartão ou R$ 1.100 no Pix"), com.aviso);
  check("1: o banco marca o link gerado", com.marca === true, com.codigo);
  check("1: a lista diz que vai com o desconto", com.linha.includes("com o desconto do combo"), com.linha);
  const sem = await gerarNaFicha(semAds, ["landing-page"]);
  check("1: sem Google Ads, sem o aviso, sem a marca e sem o texto na lista", sem.aviso === "" && sem.marca === false && !sem.linha.includes("desconto"), sem.linha);

  // 2. O checkout de produção.
  const c = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  c.on("console", (m) => m.type() === "error" && erros.push(`checkout: ${m.text()}`));
  const totalDe = async () => limpo(await c.locator("[data-resumo] [data-total]").innerText());
  await c.goto(`${CHECKOUT}/${com.codigo}`, { waitUntil: "networkidle" });
  const lp = c.locator('[data-servico="landing-page"]');
  check("2: no cartão, R$ 1.250", (await totalDe()) === "R$ 1.250,00", await totalDe());
  check("2: o cheio riscado e a linha do desconto",
    limpo(await lp.locator(".line-through").innerText().catch(() => "")) === "R$ 1.600,00" &&
      limpo(await lp.locator("[data-desconto]").innerText().catch(() => "")) === "Desconto por ter o Google Ads com a gente.");
  check("2: a economia", limpo(await c.locator("[data-economia-combo]").innerText().catch(() => "")) === "Por ter o Google Ads com a gente, você economiza R$ 350,00 na criação.");
  check("2: a manutenção incluída, sem o Google Ads na aprovação",
    /Incluída/.test(await c.locator('[data-resumo] [data-servico="manutencao"]').innerText().catch(() => "")) && !/aprovar a sua página/.test(await c.locator("[data-resumo]").innerText()));
  await c.locator('[data-forma="pix"]').check();
  check("2: no Pix, R$ 1.100", (await totalDe()) === "R$ 1.100,00", await totalDe());
  if (process.env.CAPTURA) await c.locator("[data-resumo]").screenshot({ path: path.join(process.env.CAPTURA, "producao-resumo.png") });
  await c.goto(`${CHECKOUT}/${sem.codigo}`, { waitUntil: "networkidle" });
  check("2: sem Google Ads, R$ 1.600 e nada de desconto", (await totalDe()) === "R$ 1.600,00" && (await c.locator("[data-desconto]").count()) === 0, await totalDe());

  // 3. A contratação no Pix, sem pagar.
  await c.goto(`${CHECKOUT}/${com.codigo}`, { waitUntil: "networkidle" });
  await c.locator('[data-forma="pix"]').check();
  await c.locator("#whatsapp").fill(env.TESTE_CELULAR);
  await c.locator("#email").fill(env.TESTE_EMAIL);
  await c.locator("[data-sem-cnpj]").click();
  await c.locator("#cpf").fill(CPF);
  await c.locator("#nome").fill("[TESTE] Combo por ter Ads");
  await c.locator("#cep").pressSequentially("01001000");
  await c.waitForFunction(() => document.getElementById("cidade").value.length > 0, null, { timeout: 15000 }).catch(() => {});
  await c.locator("#numero").fill("100");
  await c.locator("[data-contratar]").click();
  const janela = limpo(await c.locator("[data-janela-aceite]").innerText().catch(() => ""));
  check("3: a janela de aceite sem o ponto da aprovação", janela.length > 0 && !/começa quando você aprovar/.test(janela), janela.slice(0, 120));
  await c.locator("[data-aceite]").check();
  await c.locator("[data-contratar-final]").click();
  await c.locator('[data-resultado="pix"], [data-erro-envio]').first().waitFor({ timeout: 70000 }).catch(() => {});
  check("3: a tela do Pix com o QR", (await c.locator('[data-resultado="pix"]').count()) === 1 && (await c.locator("[data-qr-pix]").count()) === 1,
    await c.locator("[data-erro-envio]").first().innerText().catch(() => ""));
  const k = await umDoPainel(
    `select k.situacao, k.valor::text, k.asaas_cliente, k.asaas_cobranca, k.pontos_aceitos from public.checkout_contratacoes k
       join public.checkout_links l on l.id = k.link_id where l.codigo = $1`,
    [com.codigo],
  );
  ids.cliente = k?.asaas_cliente ?? null;
  ids.cobranca = k?.asaas_cobranca ?? null;
  check("3: o painel com a contratação de R$ 1.100 esperando o Pix", k?.situacao === "aguardando_pagamento" && k.valor === "1100.00", `${k?.situacao} ${k?.valor}`);
  check("3: os pontos aceitos sem o da aprovação", Array.isArray(k?.pontos_aceitos) && !k.pontos_aceitos.some((x) => /aprovar a página/.test(x)));
  if (ids.cobranca) {
    const cob = await asaas(`/payments/${ids.cobranca}`);
    check("3: o Asaas com a cobrança Pix pendente de R$ 1.100", cob.billingType === "PIX" && cob.status === "PENDING" && cob.value === 1100 && cob.customer === ids.cliente,
      `${cob.billingType} ${cob.status} ${cob.value}`);
    const cad = await asaas(`/customers/${ids.cliente}`);
    check("3: o cadastro é o [TESTE] novo", cad.name === "[TESTE] Combo por ter Ads" && cad.cpfCnpj === CPF, cad.name);
  }

  // 4. A proposta só da página, gerada pela tela.
  const proposta = (await umDoPainel(
    "insert into public.propostas (cliente_id, servicos, entendemos, ajudar) values ($1, '{landing-page}', $2, $3) returning id",
    [comAds,
      JSON.stringify({ resumo: "Clínica de teste.", hoje: ["Só indicação"], meta: ["Agenda cheia"], identificamos: "Falta uma página." }),
      JSON.stringify([{ problema: "Ninguém acha", fazemos: "A página", muda: "Aparece" }])],
  )).id;
  await page.goto(`${PAINEL}/clientes/${comAds}/proposta/${proposta}`, { waitUntil: "networkidle" });
  await page.locator("[data-gerar]").click();
  await page.locator("[data-confirmar]").click();
  await page.locator("[data-proposta-gerada]").waitFor({ timeout: 90000 }).catch(() => {});
  const gerada = await umDoPainel(
    "select p.situacao, p.pdf_caminho, l.combo_por_ter_ads as marca from public.propostas p left join public.checkout_links l on l.id = p.link_id where p.id = $1",
    [proposta],
  );
  pdfCaminho = gerada?.pdf_caminho ?? null;
  check("4: a proposta gerada, com o link marcado", gerada?.situacao === "gerada" && gerada.marca === true, JSON.stringify(gerada));
  const pdf = await ctx.request.get(`${PAINEL}/api/propostas/${proposta}?baixar`, { timeout: 60000 });
  const corpo = Buffer.from(await pdf.body());
  check("4: o PDF guardado baixa", pdf.status() === 200 && corpo.subarray(0, 5).toString() === "%PDF-", String(pdf.status()));
  if (process.env.CAPTURA) (await import("node:fs")).writeFileSync(path.join(process.env.CAPTURA, "producao-proposta.pdf"), corpo);
  await ctx.close();
  check("console sem erros", erros.length === 0, erros.join(" | "));
} catch (e) {
  check("execução sem erro", false, e.stack ?? String(e));
} finally {
  await browser.close();
  if (pdfCaminho) {
    // O Storage só apaga pela API ou com a trava desligada (como tests/telas/proposta.mjs do painel).
    await umDoPainel("begin");
    await umDoPainel("select set_config('storage.allow_delete_query', 'true', true)");
    await umDoPainel("delete from storage.objects where bucket_id = 'propostas' and name = $1", [pdfCaminho]);
    await umDoPainel("commit");
  }
  console.log(`(painel: ${await limparPainel()} cliente(s) de teste apagado(s)${pdfCaminho ? ", PDF da proposta apagado do Storage" : ""})`);
}
console.log(`\n${total - falhas} de ${total} passaram.`);
if (ids.cliente) console.log(`Para apagar no Asaas de produção, com o sim do Lucas: a cobrança ${ids.cobranca}, depois o cadastro ${ids.cliente}.`);
process.exit(falhas ? 1 : 0);

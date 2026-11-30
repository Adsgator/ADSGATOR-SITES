// Conferência das faixas da gestão no checkout de PRODUÇÃO (plano geral do painel, "Faixas da
// gestão", passo 4), só abrindo as páginas: nenhum pagamento é enviado e o Asaas não é chamado.
// - Proposta com verba de R$ 600 e a landing page junto: a gestão de R$ 500 "para verbas de até
//   R$ 3.000", e a página no combo a R$ 1.250 no cartão (12x) e R$ 1.100 no Pix. O link é gravado
//   com a gestão que o gerar_proposta dá para essa verba (50000/300000).
// - Link de volta de um ex-cliente encerrado, com uma contratação paga antes, verba de R$ 4.000
//   (pelo gerar_link_de_volta, como a ficha): R$ 800, "até R$ 6.000" e os dados em parte, sem os
//   valores completos no HTML. O cadastro do Asaas é fictício (cus_TESTE...): com a contratação
//   paga completa, a página não lê o Asaas.
// Os clientes levam "[TESTE] Checkout" e saem no fim, também se algo falhar.
// Uso: node tests/producao-faixas.mjs [https://checkout.adsgator.com.br]   (FOTOS=<pasta> salva as capturas)

import { join } from "node:path";
import { chromium } from "playwright-core";

import { criarCliente, criarLink, limparPainel, PREFIXO, umDoPainel } from "./painel-de-teste.mjs";

const CHECKOUT = process.argv[2] ?? "https://checkout.adsgator.com.br";
const FOTOS = process.env.FOTOS;
let falhas = 0;
let total = 0;
function check(nome, ok, detalhe = "") {
  total++;
  if (ok) return;
  falhas++;
  console.log(`FALHA ${nome}${detalhe ? ` (${detalhe})` : ""}`);
}
const limpo = (s) => s.replace(/\s+/g, " ");

const browser = await chromium.launch({ channel: "chrome" });
try {
  // Nenhum pagamento sai deste teste: qualquer POST do navegador é barrado.
  const barrar = async (ctx) => ctx.route("**/*", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));

  // ---------- 1. Verba de R$ 600 com a landing page ----------
  const c1 = await criarCliente("Producao Combo");
  const cod1 = await criarLink(c1, "contratacao", ["google-ads", "landing-page"], { gestao: [50000, 300000] });
  for (const reducedMotion of ["reduce", "no-preference"]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
    await barrar(ctx);
    const p = await ctx.newPage();
    const erros = [];
    p.on("pageerror", (e) => erros.push(e.message));
    await p.goto(`${CHECKOUT}/${cod1}`, { waitUntil: "networkidle" });
    const texto = limpo(await p.locator("body").innerText());
    const r = `combo, animações ${reducedMotion === "reduce" ? "reduzidas" : "normais"}`;
    check(`${r}: a gestão de R$ 500`, /R\$ 500,00/.test(texto), texto.slice(0, 300));
    check(`${r}: "Para verbas de até R$ 3.000 por mês."`, texto.includes("Para verbas de até R$ 3.000 por mês."));
    check(`${r}: a página a R$ 1.250 no cartão`, /R\$ 1\.250,00/.test(texto));
    check(`${r}: em 12x`, /12x/.test(texto));
    // O R$ 1.600 aparece riscado: é o preço da página sem o combo.
    check(`${r}: a economia do combo sobre os R$ 1.600`, texto.includes("R$ 1.600,00") && texto.includes("você economiza R$ 350,00 na criação"));
    check(`${r}: nenhuma gestão de R$ 800`, !/R\$ 800,00/.test(texto));
    if (FOTOS) await p.screenshot({ path: join(FOTOS, `combo-${reducedMotion}.png`), fullPage: true });
    const pix = limpo(await p.locator("[data-destaque-pix]").innerText());
    check(`${r}: no Pix, a página a R$ 1.100`, /No Pix sai por R\$ 1\.100,00/.test(pix), pix);
    check(`${r}: sem erro na página`, erros.length === 0, erros.join(" | "));
    console.log(`[${r}] ${texto.match(/O que foi combinado.{0,500}/)?.[0] ?? texto.slice(0, 500)}`);
    await ctx.close();
  }

  // ---------- 2. Link de volta com verba de R$ 4.000 ----------
  const doc = "11222333000181";
  const dados = {
    whatsapp: "(11) 98877-6655", email: "volta-producao@exemplo.com", documento: doc, empresa: "[TESTE] Checkout Producao Volta",
    nome: "[TESTE] Marina Dias", cep: "01001-000", endereco: "Praça da Sé", numero: "100", complemento: "sala 2", bairro: "Sé",
    cidade: "São Paulo", uf: "SP", indicacao: "",
  };
  const asaasId = `cus_TESTEproducao${Date.now().toString(36)}`;
  const { id: c2 } = await umDoPainel(
    `insert into public.clientes (nome, empresa, email, telefone, situacao, asaas_id)
     values ($1, $1, $2, '11988776655', 'encerrado', $3) returning id`,
    [`${PREFIXO} Producao Volta`, dados.email, asaasId],
  );
  await umDoPainel(
    `insert into public.checkout_contratacoes
       (cliente_id, servicos, forma, valor, asaas_cliente, asaas_cobranca, situacao, pago_em, dados, aceite_em, aceite_ip, termos_versao)
     values ($1, '{landing-page}', 'cartao', 1400, $2, $3, 'paga', now() - interval '60 days', $4,
             now() - interval '60 days', '200.100.50.25', '2026-11-21')`,
    [c2, asaasId, `pay_TESTEproducao${Date.now().toString(36)}`, JSON.stringify(dados)],
  );
  await umDoPainel("begin");
  let cod2;
  try {
    await umDoPainel("set local role authenticated");
    await umDoPainel("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: "authenticated", aal: "aal2", sub: "00000000-0000-0000-0000-000000000001" }),
    ]);
    ({ c: cod2 } = await umDoPainel("select public.gerar_link_de_volta($1, $2, $3, null, null) as c", [c2, ["google-ads"], 400000]));
    await umDoPainel("commit");
  } catch (e) {
    await umDoPainel("rollback");
    throw e;
  }
  const link = await umDoPainel("select gestao_centavos, limite_verba_centavos, de_volta from public.checkout_links where codigo = $1", [cod2]);
  check("link de volta: 80000/600000", link.gestao_centavos === 80000 && link.limite_verba_centavos === 600000 && link.de_volta, JSON.stringify(link));

  const html = await (await fetch(`${CHECKOUT}/${cod2}`)).text();
  check("HTML: a página do link de volta", html.includes("data-de-volta"));
  for (const v of [doc, "11.222.333/0001-81", "98877-6655", "988776655", dados.email, "Marina Dias", "Praça da Sé", "sala 2"])
    check(`HTML sem "${v}"`, !html.includes(v));

  for (const tela of [
    { nome: "computador", width: 1280, height: 900 },
    { nome: "celular", width: 390, height: 844 },
  ]) {
    for (const reducedMotion of ["reduce", "no-preference"]) {
      const r = `volta, ${tela.nome}, animações ${reducedMotion === "reduce" ? "reduzidas" : "normais"}`;
      const ctx = await browser.newContext({ viewport: { width: tela.width, height: tela.height }, reducedMotion });
      await barrar(ctx);
      const p = await ctx.newPage();
      const erros = [];
      p.on("pageerror", (e) => erros.push(e.message));
      await p.goto(`${CHECKOUT}/${cod2}`, { waitUntil: "networkidle" });
      const texto = limpo(await p.locator("body").innerText());
      check(`${r}: o título`, /Que bom ter você de volta/.test(texto));
      check(`${r}: R$ 800 e até R$ 6.000`, /R\$ 800,00/.test(texto) && texto.includes("Para verbas de até R$ 6.000 por mês."));
      check(`${r}: os três grupos com "Está certo"`, (await p.locator('[data-estado="certo"]').count()) === 3);
      check(`${r}: os dados em parte`, texto.includes("[TESTE] M•••••") && texto.includes("(11) 9••••-6655") && texto.includes("São Paulo/SP"));
      check(`${r}: sem rolagem para o lado`, (await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
      check(`${r}: sem erro na página`, erros.length === 0, erros.join(" | "));
      if (FOTOS) await p.screenshot({ path: join(FOTOS, `volta-${tela.nome}-${reducedMotion}.png`), fullPage: true });
      await ctx.close();
    }
  }
  const contratacoes = await umDoPainel(
    "select count(*)::int n from public.checkout_contratacoes k join public.checkout_links l on l.id = k.link_id where l.codigo = any($1)",
    [[cod1, cod2]],
  );
  check("nenhuma contratação nova pelos links do teste", contratacoes.n === 0, String(contratacoes.n));
} finally {
  await browser.close();
  const apagados = await limparPainel();
  console.log(`Clientes de teste apagados: ${apagados}`);
}
console.log(falhas === 0 ? `Tudo certo (${total} conferências).` : `${falhas} de ${total} falharam.`);
process.exit(falhas === 0 ? 0 : 1);

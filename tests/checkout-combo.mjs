// O combo para quem já tem o Google Ads no checkout (plano da cobrança do painel, Fase 3), com
// cliques no Chrome, no dev server, conversando com o painel (PAINEL_URL) e o SANDBOX do Asaas:
// - o link de um cliente [TESTE] ativo com Google Ads (o banco do painel marca o combo ao gerar):
//   a página no cartão (R$ 1.250, 12x de R$ 104,16) e no Pix (R$ 1.100), o preço cheio riscado,
//   "Desconto por ter o Google Ads com a gente." e a economia, sem o Google Ads "na aprovação";
//   o site (R$ 2.550 e R$ 2.250); a manutenção junto, incluída; a janela de aceite sem o ponto da
//   aprovação; nas telas de computador e de celular, nos dois modos de animação;
// - o de quem não tem: o preço cheio, sem a linha do desconto, também com "?combo_por_ter_ads=true"
//   no endereço;
// - no servidor: a contratação no cartão (sandbox) cobra o combo e o painel grava o valor e os
//   pontos; o pedido adulterado (os campos do combo e o valor no corpo) num link sem a marca cobra
//   o preço cheio.
// Os clientes [TESTE] do painel saem no fim; os do sandbox, por tests/checkout-limpar.mjs.
// Uso: node tests/checkout-combo.mjs [checkout]   (padrão: http://checkout.localhost:3005)

import { chromium } from "playwright-core";

import { criarCliente, criarLink, limparPainel, umDoPainel } from "./painel-de-teste.mjs";

const CHECKOUT = process.argv[2] ?? "http://checkout.localhost:3005";
let total = 0;
let falhas = 0;
function check(nome, ok, detalhe = "") {
  total++;
  if (ok) return;
  falhas++;
  console.log(`FALHA ${nome}${detalhe ? ` (${detalhe})` : ""}`);
}
const limpo = (s) => s.replace(/\s/g, " ").replace(/ +/g, " ").trim();
const totalDe = async (p) => limpo(await p.locator("[data-resumo] [data-total]").innerText());

const browser = await chromium.launch({ channel: "chrome" });
try {
  const comAds = await criarCliente("Combo Com Ads", { situacao: "ativo", servicos: ["google_ads"], email: "teste-combo@exemplo.com" });
  const semAds = await criarCliente("Combo Sem Ads");
  const link = async (cliente, servicos) => `${CHECKOUT}/${await criarLink(cliente, "contratacao", servicos)}`;
  const marca = async (url) => (await umDoPainel("select combo_por_ter_ads as v from public.checkout_links where codigo = $1", [url.split("/").pop()])).v;

  const lpComAds = await link(comAds, ["landing-page"]);
  const lpManutencao = await link(comAds, ["landing-page", "manutencao"]);
  const siteComAds = await link(comAds, ["site-institucional"]);
  const lpSemAds = await link(semAds, ["landing-page"]);
  check("o painel marca o link de quem tem Google Ads", (await marca(lpComAds)) === true);
  check("e não marca o de quem não tem", (await marca(lpSemAds)) === false);

  const telas = [
    { nome: "computador", width: 1280, height: 900 },
    { nome: "celular", width: 390, height: 844 },
  ];
  for (const reducedMotion of ["reduce", "no-preference"]) {
    for (const tela of telas) {
      const rotulo = `${tela.nome}, animações ${reducedMotion === "reduce" ? "reduzidas" : "normais"}`;
      const ctx = await browser.newContext({ viewport: { width: tela.width, height: tela.height }, reducedMotion });
      const p = await ctx.newPage();
      const erros = [];
      p.on("pageerror", (e) => erros.push(e.message));
      p.on("console", (m) => m.type() === "error" && erros.push(m.text()));

      // A página, quem tem Google Ads: o cartão vem escolhido.
      await p.goto(lpComAds, { waitUntil: "networkidle" });
      check(`${rotulo}: página no cartão, R$ 1.250`, (await totalDe(p)) === "R$ 1.250,00", await totalDe(p));
      const lpLinha = p.locator('[data-servico="landing-page"]');
      check(`${rotulo}: o cheio riscado`, limpo(await lpLinha.locator(".line-through").innerText()) === "R$ 1.600,00");
      check(`${rotulo}: 12x de R$ 104,16`, /12x de R\$ 104,16/.test(limpo(await lpLinha.innerText())), limpo(await lpLinha.innerText()));
      check(`${rotulo}: a linha do desconto`, limpo(await lpLinha.locator("[data-desconto]").innerText()) === "Desconto por ter o Google Ads com a gente.");
      check(
        `${rotulo}: a economia no cartão`,
        limpo(await p.locator("[data-economia-combo]").innerText()) === "Por ter o Google Ads com a gente, você economiza R$ 350,00 na criação.",
        limpo(await p.locator("[data-economia-combo]").innerText()),
      );
      const resumo = limpo(await p.locator("[data-resumo]").innerText());
      check(`${rotulo}: sem o Google Ads na aprovação`, !/aprovar a sua página/.test(resumo) && !/Gestão de Google Ads/.test(resumo), resumo);
      check(`${rotulo}: sem o "Depois"`, (await p.locator('[data-resumo] [data-servico="google-ads"]').count()) === 0);
      await p.locator('[data-forma="pix"]').check();
      check(`${rotulo}: página no Pix, R$ 1.100`, (await totalDe(p)) === "R$ 1.100,00", await totalDe(p));
      check(`${rotulo}: o cheio riscado no Pix`, limpo(await lpLinha.locator(".line-through").innerText()) === "R$ 1.400,00");
      check(`${rotulo}: a economia no Pix`, /você economiza R\$ 300,00 na criação/.test(limpo(await p.locator("[data-economia-combo]").innerText())));
      // Captura do resumo para conferir o visual, só quando pedida (CAPTURA=pasta, fora do repositório).
      if (process.env.CAPTURA && reducedMotion === "reduce") await p.locator("[data-resumo]").screenshot({ path: `${process.env.CAPTURA}/resumo-${tela.nome}.png` });
      if (tela.nome === "celular") {
        check(`${rotulo}: sem rolagem para o lado`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      }

      // Com a manutenção: incluída.
      await p.goto(lpManutencao, { waitUntil: "networkidle" });
      await p.locator('[data-forma="pix"]').check();
      check(`${rotulo}: com a manutenção, hoje só a página`, (await totalDe(p)) === "R$ 1.100,00", await totalDe(p));
      check(`${rotulo}: a manutenção incluída`, /Incluída/.test(await p.locator('[data-resumo] [data-servico="manutencao"]').innerText()));
      check(`${rotulo}: sem os 30 dias depois da entrega`, !/30 dias depois da entrega/.test(await p.locator("[data-resumo]").innerText()));

      // O site.
      await p.goto(siteComAds, { waitUntil: "networkidle" });
      check(`${rotulo}: site no cartão, R$ 2.550`, (await totalDe(p)) === "R$ 2.550,00", await totalDe(p));
      await p.locator('[data-forma="pix"]').check();
      check(`${rotulo}: site no Pix, R$ 2.250`, (await totalDe(p)) === "R$ 2.250,00", await totalDe(p));

      // Quem não tem: o preço cheio, também com o endereço adulterado.
      for (const url of [lpSemAds, `${lpSemAds}?combo_por_ter_ads=true&combo=1`]) {
        await p.goto(url, { waitUntil: "networkidle" });
        const qual = url.includes("?") ? " (endereço adulterado)" : "";
        check(`${rotulo}: sem Google Ads${qual}, R$ 1.600`, (await totalDe(p)) === "R$ 1.600,00", await totalDe(p));
        check(`${rotulo}: sem Google Ads${qual}, nada de desconto`,
          (await p.locator("[data-desconto]").count()) === 0 && (await p.locator("[data-economia-combo]").count()) === 0 &&
          (await p.locator('[data-servico="landing-page"] .line-through').count()) === 0);
      }

      // A janela de aceite, uma vez: sem o ponto da aprovação.
      if (tela.nome === "computador" && reducedMotion === "reduce") {
        await p.goto(lpComAds, { waitUntil: "networkidle" });
        await p.locator('[data-forma="pix"]').check();
        await p.locator("[data-sem-cnpj]").click();
        await p.locator("#cpf").fill("529.982.247-25");
        await p.locator("#cep").pressSequentially("01001000");
        await p.waitForFunction(() => /Sé/.test(document.getElementById("endereco").value), null, { timeout: 15000 }).catch(() => {});
        await p.locator("#whatsapp").fill("19999990000");
        await p.locator("#email").fill("teste@exemplo.com.br");
        await p.locator("#nome").fill("[TESTE] Pessoa de Teste");
        await p.locator("#numero").fill("100");
        await p.locator("[data-contratar]").click();
        await p.locator("[data-janela-aceite]").waitFor({ timeout: 5000 }).catch(() => {});
        const janela = limpo(await p.locator("[data-janela-aceite]").innerText().catch(() => ""));
        check(`${rotulo}: a janela de aceite abre`, janela.length > 0);
        check(`${rotulo}: a janela sem o ponto da aprovação`, !/começa quando você aprovar/.test(janela) && /Garantia de 7 dias/.test(janela), janela);
        check(`${rotulo}: a janela sem mensalidade (sem fidelidade não se aplica)`, !/Sem fidelidade/.test(janela));
      }

      check(`${rotulo}: console sem erros`, erros.length === 0, erros.join(" | "));
      await ctx.close();
    }
  }

  // No servidor (SANDBOX): o combo cobrado, e o pedido adulterado com o preço cheio.
  const dados = {
    whatsapp: "(19) 99999-0000", email: "teste-combo@exemplo.com.br", cpf: "529.982.247-25", nome: "[TESTE] Pessoa do Combo",
    cep: "01001-000", endereco: "Praça da Sé", numero: "100", bairro: "Sé", cidade: "São Paulo", uf: "SP",
  };
  const cartao = { numero: "4444 4444 4444 4444", nome: "PESSOA DE TESTE", validade: "12/30", codigo: "123" };
  const enviar = (corpo) =>
    fetch(`${CHECKOUT}/contratar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })
      .then(async (x) => ({ status: x.status, j: await x.json() }));
  const codigoCom = await criarLink(comAds, "contratacao", ["landing-page"]);
  const comCombo = await enviar({ codigo: codigoCom, forma: "cartao", parcelas: 12, semCnpj: true, dados, cartao, aceite: true });
  check("servidor: quem tem Google Ads paga o combo (R$ 1.250 em 12x)", comCombo.j.ok && comCombo.j.valor === 125000, JSON.stringify(comCombo.j));
  const noPainel = await umDoPainel(
    `select k.valor::text, k.pontos_aceitos from public.checkout_contratacoes k join public.checkout_links l on l.id = k.link_id where l.codigo = $1`,
    [codigoCom],
  );
  check("painel: grava R$ 1.250", noPainel?.valor === "1250.00", JSON.stringify(noPainel));
  check("painel: os pontos aceitos sem o da aprovação", Array.isArray(noPainel?.pontos_aceitos) && !noPainel.pontos_aceitos.some((x) => /aprovar a página/.test(x)), JSON.stringify(noPainel?.pontos_aceitos));

  const codigoSem = await criarLink(semAds, "contratacao", ["landing-page"]);
  const adulterado = await enviar({
    codigo: codigoSem, forma: "cartao", parcelas: 1, semCnpj: true, dados, cartao, aceite: true,
    combo_por_ter_ads: true, jaTemAds: true, porTerAds: true, combo: true, valor: 110000, totalHoje: 110000,
  });
  check("servidor: o pedido adulterado sem a marca cobra o preço cheio (R$ 1.600)", adulterado.j.ok && adulterado.j.valor === 160000, JSON.stringify(adulterado.j));
} catch (e) {
  check("execução sem erro", false, e.stack ?? String(e));
} finally {
  await browser.close();
  const apagados = await limparPainel();
  console.log(`(painel: ${apagados} clientes [TESTE] apagados)`);
}

console.log(`${total - falhas} de ${total}${falhas ? `, ${falhas} falharam` : ""}`);
process.exitCode = falhas ? 1 : 0;

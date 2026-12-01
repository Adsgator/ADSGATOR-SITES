// Checkout (checkout.adsgator.com.br; plano geral, Parte 4), a prévia da tela:
// - só os serviços do link (sem trocar), e a mensagem quando o link vem vazio;
// - os preços: o cartão como referência, com as parcelas, e o Pix com a
//   economia e o ícone ("Pagar no Pix" troca), combo no Pix e no cartão (até 12x), só a página, a página com a
//   manutenção (30 dias depois da entrega), o site no combo, só o Google Ads
//   (1ª mensalidade, sem parcelas) e a manutenção incluída no Google Ads;
// - Contratar com o formulário vazio mostra os erros e não abre a janela;
// - "Não tenho CNPJ" troca para CPF; o CNPJ e o CEP preenchem sozinhos;
// - a janela de aceite: o botão final só funciona com "Li e aceito" marcado,
//   e o Contratar leva à tela do Pix ou do cartão aprovado;
// - a contratação de verdade no SANDBOX do Asaas (Pix e cartão em 12x), com o
//   aviso "Ambiente de testes"; os clientes de teste levam "[TESTE]" e as
//   cobranças são apagadas por tests/checkout-limpar.mjs;
// - o link pelo código gerado no painel (os serviços vêm de lá; vencido e já
//   contratado recusam), e o painel recebe a contratação com o aceite, deixa o
//   cliente ativo e começa a Entrada (clientes "[TESTE] Checkout", apagados no
//   fim; o painel precisa estar rodando em PAINEL_URL);
// - a gestão do Google Ads pelo link (faixas da gestão): R$ 500, 800, 1.200 e o sob
//   medida na tela, com "Para verbas de até R$ ..." embaixo, no combo e no ponto do
//   aceite; no servidor, cobrada pelo valor do link (1ª mensalidade e assinatura no
//   sandbox) mesmo com o pedido alterado, e gravada no painel com o aceite. O link sem
//   a gestão (R$ 500) e a gestão quebrada estão em tests/gestao.mts;
// - fora do Google (noindex), nenhum pedido ao Google, nenhum cookie;
// - um cartão só, o Resumo (sem a seção "O que foi combinado"), sem ícones, com
//   a parcela da criação em destaque e a garantia de 7 dias; os seletores com o
//   desenho dos campos;
// - celular sem rolagem para o lado e o pedido antes dos dados,
//   console sem erros, nos dois modos de animação.
// Uso: node tests/checkout.mjs [checkout]
//   padrão: http://checkout.localhost:3005

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

import { criarCliente, criarLink, limparPainel, umDoPainel } from "./painel-de-teste.mjs";

// A chave do sandbox, para conferir no Asaas o que o checkout criou.
createRequire(import.meta.url)("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error: console.error });
const asaas = (caminho) =>
  fetch(process.env.ASAAS_API_URL + caminho, { headers: { access_token: process.env.ASAAS_API_KEY, "user-agent": "adsgator-checkout" } }).then((x) => x.json());

const CHECKOUT = process.argv[2] ?? "http://checkout.localhost:3005";
let falhas = 0;
function check(nome, ok, detalhe = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${detalhe ? ` (${detalhe})` : ""}`);
  if (!ok) falhas++;
}
const total = (p) => p.locator("[data-resumo] [data-total]").innerText();
const limpo = (s) => s.replace(/\s/g, " ");

const browser = await chromium.launch({ channel: "chrome" });
try {
  // Um contato no painel, com o Comercial andando; cada abertura usa um link novo.
  // Muda a cada tela (mais abaixo): as contratações deixam o cliente ativo e com Google Ads, e
  // aí o painel marca o combo por já ter o Google Ads (plano da cobrança, Fase 3; tests/checkout-combo.mjs).
  let clienteDoPainel = await criarCliente("Contratação");
  const codigo = (servicos, opcoes) => criarLink(clienteDoPainel, "contratacao", servicos, opcoes);
  const abrir = async (servicos) => `${CHECKOUT}/${await codigo(servicos)}`;

  // A versão dos Termos registrada com o aceite é a data da página dos Termos.
  const versao = readFileSync("src/config/checkout.ts", "utf8").match(/VERSAO_DOS_TERMOS = "(\d{4})-(\d{2})-(\d{2})"/);
  const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const dataDosTermos = versao && `${Number(versao[3])} de ${meses[Number(versao[2]) - 1]} de ${versao[1]}`;
  check("a versão dos Termos do aceite é a da página", readFileSync("src/content/termos.mdx", "utf8").includes(`Última atualização: ${dataDosTermos}.`), dataDosTermos);

  // Cabeçalhos.
  const r = await fetch(await abrir(["google-ads"]));
  check("abre no endereço do checkout", r.status === 200, String(r.status));
  check("fora do Google (noindex)", /noindex/.test(r.headers.get("x-robots-tag") ?? ""));
  check("CSP sem endereços do Google", !/google/.test(r.headers.get("content-security-policy") ?? ""));

  // O servidor confere de novo, sem passar pela tela (requisição alterada).
  const dadosOk = {
    whatsapp: "(19) 99999-0000", email: "teste@exemplo.com.br", cpf: "529.982.247-25", nome: "[TESTE] Pessoa de Teste",
    cep: "01001-000", endereco: "Praça da Sé", numero: "100", bairro: "Sé", cidade: "São Paulo", uf: "SP",
  };
  const cartaoOk = { numero: "4444 4444 4444 4444", nome: "PESSOA DE TESTE", validade: "12/30", codigo: "123" };
  const enviar = (corpo) =>
    fetch(`${CHECKOUT}/contratar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })
      .then(async (x) => ({ status: x.status, j: await x.json() }));
  const base = { codigo: await codigo(["google-ads"]), forma: "cartao", parcelas: 1, semCnpj: true, dados: dadosOk, cartao: cartaoOk, aceite: true };
  const semAceite = await enviar({ ...base, aceite: false });
  check("servidor: sem o aceite dos Termos, recusa", semAceite.status === 400 && !semAceite.j.ok, JSON.stringify(semAceite.j));
  const linkRuim = await enviar({ ...base, codigo: "ZZZZZZ", servicos: ["landing-page"] });
  check("servidor: código que não existe, recusa (e ignora serviços vindos da tela)", linkRuim.status === 400, JSON.stringify(linkRuim.j));
  const vencido = await enviar({ ...base, codigo: await codigo(["google-ads"], { diaGerado: new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10) }) });
  check("servidor: link vencido, recusa", vencido.status === 410, JSON.stringify(vencido.j));
  const cpfRuim = await enviar({ ...base, dados: { ...dadosOk, cpf: "111.111.111-11" } });
  check("servidor: CPF errado, recusa com o campo", cpfRuim.status === 400 && cpfRuim.j.campos?.cpf, JSON.stringify(cpfRuim.j));
  const parcelasRuins = await enviar({ ...base, parcelas: 12 });
  check("servidor: mensalidade em 12x, recusa", parcelasRuins.status === 400, JSON.stringify(parcelasRuins.j));
  const codigoDaPagina = await codigo(["landing-page"]);
  const comPreco = await enviar({ ...base, codigo: codigoDaPagina, valor: 1, totalHoje: 1, parcelas: 1 });
  check("servidor: preço vindo da tela é ignorado (cobra o do catálogo)", comPreco.j.ok && comPreco.j.valor === 160000, JSON.stringify(comPreco.j));
  const deNovo = await enviar({ ...base, codigo: codigoDaPagina });
  check("servidor: link já contratado, recusa", deNovo.status === 409, JSON.stringify(deNovo.j));

  // No painel: a contratação com o aceite, o cliente ativo e a Entrada.
  const noPainel = await umDoPainel(
    `select k.situacao, k.aceite_ip, k.termos_versao, k.valor::text, c.situacao as cliente,
            (select cp.situacao from public.cliente_processos cp join public.processos pr on pr.id = cp.processo_id
              where cp.cliente_id = c.id and pr.slug = 'entrada' order by cp.iniciado_em desc limit 1) as entrada,
            l.pago_em is not null as link_pago
       from public.checkout_contratacoes k
       join public.clientes c on c.id = k.cliente_id
       join public.checkout_links l on l.id = k.link_id
      where l.codigo = $1`,
    [codigoDaPagina],
  );
  check("painel: a contratação chega com o aceite (IP e versão dos Termos)", noPainel?.situacao === "paga" && noPainel.aceite_ip && noPainel.termos_versao === versao?.slice(1).join("-") && noPainel.valor === "1600.00", JSON.stringify(noPainel));
  check("painel: o cliente fica ativo, a Entrada começa e o link fica pago", noPainel?.cliente === "ativo" && noPainel.entrada === "andamento" && noPainel.link_pago, JSON.stringify(noPainel));

  // Só o Google Ads no cartão: 1ª mensalidade cobrada agora e a assinatura no
  // mesmo dia do mês seguinte (conferido direto no Asaas).
  const soAds = await enviar({ ...base, codigo: await codigo(["google-ads"]) });
  check("sandbox: Google Ads no cartão aprovado", soAds.j.ok && soAds.j.situacao === "aprovado", JSON.stringify(soAds.j));
  const [ano, mes, dia] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).split("-").map(Number);
  const ultimo = new Date(Date.UTC(mes === 12 ? ano + 1 : ano, mes === 12 ? 1 : mes, 0)).getUTCDate();
  const esperado = `${mes === 12 ? ano + 1 : ano}-${String(mes === 12 ? 1 : mes + 1).padStart(2, "0")}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
  const cliente = (await asaas("/customers?cpfCnpj=52998224725&limit=1")).data?.[0]?.id;
  const assinaturas = (await asaas(`/subscriptions?customer=${cliente}&limit=100`)).data ?? [];
  const vencimentos = (await Promise.all(assinaturas.map((a) => asaas(`/subscriptions/${a.id}/payments`))))
    .flatMap((x) => x.data ?? [])
    .map((x) => x.dueDate);
  check("sandbox: assinatura no mesmo dia do mês seguinte, no cartão", vencimentos.includes(esperado) && assinaturas.every((a) => a.billingType === "CREDIT_CARD"), `${esperado} · ${vencimentos.join(", ")}`);

  // Só o Google Ads no Pix: nenhuma assinatura no Asaas. O painel guarda a prevista e cria a
  // assinatura no dia útil seguinte ao pagamento (plano da cobrança do painel, Fase 1).
  const codPix = await codigo(["google-ads"]);
  const soAdsPix = await enviar({ ...base, codigo: codPix, forma: "pix", cartao: {} });
  check("sandbox: Google Ads no Pix gera o Pix", soAdsPix.j.ok && soAdsPix.j.forma === "pix", JSON.stringify(soAdsPix.j));
  const assinaturasDoPix = ((await asaas(`/subscriptions?customer=${cliente}&limit=100`)).data ?? []).filter((a) => a.externalReference === `checkout:${codPix}`);
  check("sandbox: no Pix, nenhuma assinatura antes do pagamento", assinaturasDoPix.length === 0, JSON.stringify(assinaturasDoPix.map((a) => a.id)));
  const prevista = (await umDoPainel(
    "select k.assinatura_prevista from public.checkout_contratacoes k join public.checkout_links l on l.id = k.link_id where l.codigo = $1",
    [codPix],
  ))?.assinatura_prevista;
  check(
    "painel: no Pix, a prevista guardada (R$ 500, no Pix, no mesmo dia do mês seguinte)",
    prevista?.forma === "pix" && prevista.valor === 500 && prevista.proximo === esperado && prevista.referencia === `checkout:${codPix}`,
    JSON.stringify(prevista),
  );

  // A gestão vem do link (faixas da gestão): as três faixas e o sob medida, cobradas pelo
  // valor do link no Asaas, com o pedido alterado à mão (o valor e a gestão no corpo são
  // ignorados), e a contratação no painel com a gestão e o ponto do limite no aceite.
  for (const [centavos, limite, limiteEscrito] of [
    [50000, 300000, "3.000"],
    [80000, 600000, "6.000"],
    [120000, 1000000, "10.000"],
    [150000, 1500000, "15.000"],
  ]) {
    const emReais = centavos / 100;
    const cod = await codigo(["google-ads"], { gestao: [centavos, limite] });
    const alterado = await enviar({ ...base, codigo: cod, valor: 1, totalHoje: 1, gestao_centavos: 1, limite_verba_centavos: 999999900, gestao: { centavos: 1, limiteCentavos: 999999900 } });
    check(`servidor: gestão de R$ ${emReais} pelo link, com o pedido alterado`, alterado.j.ok && alterado.j.valor === centavos, JSON.stringify(alterado.j));
    const k = await umDoPainel(
      `select k.asaas_cobranca, k.gestao_centavos, k.limite_verba_centavos, k.pontos_aceitos
         from public.checkout_contratacoes k join public.checkout_links l on l.id = k.link_id
        where l.codigo = $1`,
      [cod],
    );
    const cobranca = k ? await asaas(`/payments/${k.asaas_cobranca}`) : null;
    const assinatura = ((await asaas(`/subscriptions?customer=${cliente}&limit=100`)).data ?? []).find((a) => a.externalReference === `checkout:${cod}`);
    check(`sandbox: a 1ª mensalidade e a assinatura de R$ ${emReais}`, cobranca?.value === emReais && assinatura?.value === emReais, `${cobranca?.value} · ${assinatura?.value}`);
    check(
      `painel: a contratação de R$ ${emReais} com a gestão do link e o ponto "até R$ ${limiteEscrito}" no aceite`,
      k?.gestao_centavos === centavos && k.limite_verba_centavos === limite && (k.pontos_aceitos ?? []).some((x) => limpo(x).includes(`A gestão vale para verbas de até R$ ${limiteEscrito} por mês.`)),
      JSON.stringify(k),
    );
  }

  for (const reducedMotion of ["reduce", "no-preference"]) {
    for (const tela of [
      { nome: "computador", width: 1366, height: 900 },
      { nome: "celular", width: 390, height: 844 },
    ]) {
      const rotulo = `${tela.nome}, animações ${reducedMotion === "reduce" ? "reduzidas" : "normais"}`;
      // Um contato novo, em negociação, como quem recebe a proposta: os preços desta tela são os sem o combo por já ter.
      clienteDoPainel = await criarCliente(`Contratação ${rotulo}`);
      const ctx = await browser.newContext({ viewport: { width: tela.width, height: tela.height }, reducedMotion });
      const p = await ctx.newPage();
      const erros = [];
      const doGoogle = [];
      p.on("console", (m) => m.type() === "error" && erros.push(m.text()));
      p.on("pageerror", (e) => erros.push(e.message));
      p.on("request", (q) => /google|doubleclick|gtm/.test(new URL(q.url()).hostname) && doGoogle.push(q.url()));

      // Link sem serviços: a mensagem, sem formulário.
      await p.goto(`${CHECKOUT}/`, { waitUntil: "networkidle" });
      check(`${rotulo}: link sem serviços`, (await p.locator("[data-link-vazio]").count()) === 1 && (await p.locator("#whatsapp").count()) === 0);

      // Só a página: cartão como referência, o Pix com a economia.
      await p.goto(await abrir(["landing-page"]), { waitUntil: "networkidle" });
      check(`${rotulo}: só o que veio no link`, (await p.locator("[data-servico]").count()) === 1);
      check(`${rotulo}: sem caixas para trocar serviço`, (await p.locator("[data-servicos] input").count()) === 0);
      check(`${rotulo}: cartão vem escolhido`, await p.locator('[data-forma="cartao"]').isChecked());
      check(`${rotulo}: só a página no cartão`, limpo(await total(p)) === "R$ 1.600,00", await total(p));
      check(`${rotulo}: Pix com a economia`, /No Pix sai por R\$ 1\.400,00/.test(limpo(await p.locator("[data-destaque-pix]").innerText())));
      check(`${rotulo}: selo de economia no Pix`, /Economize R\$ 200,00/.test(limpo(await p.locator("fieldset").innerText())));
      check(`${rotulo}: um cartão só, o Resumo`, (await p.getByRole("heading", { name: "O que foi combinado" }).count()) === 0 && (await p.getByRole("heading", { name: "Resumo", exact: true }).count()) === 1);
      check(`${rotulo}: serviço sem ícone, só com o prazo`, (await p.locator("[data-servicos] svg").count()) === 0 && /Pronta em até 7 dias úteis\./.test(await p.locator('[data-servico="landing-page"]').innerText()));
      check(`${rotulo}: parcela em destaque e o cartão de referência`, /12x de R\$ 133,33.*R\$ 1\.600,00 no cartão/s.test(limpo(await p.locator('[data-servico="landing-page"]').innerText())));
      check(`${rotulo}: total com a forma numa linha e as parcelas embaixo`, /Total hoje\s+R\$ 1\.600,00\s+no cartão\s+ou 12x de R\$ 133,33 sem juros/.test(limpo(await p.locator("[data-bloco-total]").innerText())), limpo(await p.locator("[data-bloco-total]").innerText()));
      check(`${rotulo}: garantia de 7 dias`, /Garantia de 7 dias/.test(await p.locator("[data-resumo]").innerText()));
      check(`${rotulo}: seletores com o desenho dos campos`, (await p.evaluate(() => ["uf", "parcelas"].map((id) => getComputedStyle(document.getElementById(id)).appearance))).every((a) => a === "none"));
      check(`${rotulo}: ícone do Pix no destaque`, (await p.locator("[data-destaque-pix] svg").count()) === 1);
      check(`${rotulo}: sem passos numerados e sem o atalho de dúvida`, (await p.locator("main ol").count()) === 0 && !/Ficou alguma dúvida/.test(await p.locator("main").innerText()));
      await p.getByRole("button", { name: "Pagar no Pix" }).click();
      check(`${rotulo}: "Pagar no Pix" troca para o Pix`, (await p.locator('[data-forma="pix"]').isChecked()) && limpo(await total(p)) === "R$ 1.400,00", await total(p));

      // Página com manutenção: começa 30 dias depois da entrega.
      await p.goto(await abrir(["landing-page", "manutencao"]), { waitUntil: "networkidle" });
      check(`${rotulo}: página com manutenção, hoje só a página`, limpo(await total(p)) === "R$ 1.600,00", await total(p));
      check(`${rotulo}: manutenção 30 dias depois da entrega`, /30 dias depois da entrega/.test(await p.locator("[data-resumo]").innerText()));

      // Site no combo.
      await p.goto(await abrir(["google-ads", "site-institucional"]), { waitUntil: "networkidle" });
      check(`${rotulo}: site no combo, cartão`, limpo(await total(p)) === "R$ 2.550,00", await total(p));
      await p.locator('[data-forma="pix"]').check();
      check(`${rotulo}: site no combo, Pix`, limpo(await total(p)) === "R$ 2.250,00", await total(p));

      // A gestão de cada faixa e a do sob medida, pelo link, com o limite embaixo.
      for (const [gestao, valor, limiteEscrito] of [
        [[80000, 600000], "R$ 800,00", "6.000"],
        [[120000, 1000000], "R$ 1.200,00", "10.000"],
        [[150000, 1500000], "R$ 1.500,00", "15.000"],
      ]) {
        await p.goto(`${CHECKOUT}/${await codigo(["google-ads"], { gestao })}`, { waitUntil: "networkidle" });
        check(`${rotulo}: gestão de ${valor} pelo link`, limpo(await total(p)) === valor, await total(p));
        const linha = limpo(await p.locator('[data-servico="google-ads"]').innerText());
        check(`${rotulo}: embaixo da gestão de ${valor}, "até R$ ${limiteEscrito}"`, linha.includes(`Para verbas de até R$ ${limiteEscrito} por mês.`), linha);
      }

      // Só o Google Ads (o link com a primeira faixa), e com a manutenção.
      await p.goto(await abrir(["google-ads"]), { waitUntil: "networkidle" });
      check(`${rotulo}: só o Google Ads`, limpo(await total(p)) === "R$ 500,00", await total(p));
      check(`${rotulo}: embaixo da gestão, "até R$ 3.000"`, limpo(await p.locator('[data-servico="google-ads"]').innerText()).includes("Para verbas de até R$ 3.000 por mês."));
      check(`${rotulo}: 1ª mensalidade`, /1ª mensalidade/.test(await p.locator("[data-resumo]").innerText()));
      check(`${rotulo}: no cartão, a 1ª é cobrada hoje`, /cobrada hoje no cartão/.test(await p.locator("[data-resumo]").innerText()));
      await p.locator('[data-forma="pix"]').check();
      check(`${rotulo}: no Pix, a 1ª vence em 3 dias`, /1ª mensalidade: vence em/.test(await p.locator("[data-resumo]").innerText()));
      await p.locator('[data-forma="cartao"]').check();
      check(`${rotulo}: mensalidade sem parcelas`, (await p.locator("#parcelas").count()) === 0);
      check(`${rotulo}: mensalidade sem destaque do Pix`, (await p.locator("[data-destaque-pix]").count()) === 0);
      await p.goto(await abrir(["google-ads", "manutencao"]), { waitUntil: "networkidle" });
      check(`${rotulo}: manutenção incluída no Google Ads`, /Incluída/.test(await p.locator("[data-resumo]").innerText()));
      check(`${rotulo}: total sem a manutenção`, limpo(await total(p)) === "R$ 500,00", await total(p));

      // Combo, com a gestão de R$ 800 no link (a janela de aceite, mais abaixo, é deste link).
      await p.goto(`${CHECKOUT}/${await codigo(["google-ads", "landing-page"], { gestao: [80000, 600000] })}`, { waitUntil: "networkidle" });
      check(`${rotulo}: combo no cartão`, limpo(await total(p)) === "R$ 1.250,00", await total(p));
      const resumo = limpo(await p.locator("[data-resumo]").innerText());
      check(`${rotulo}: Google Ads começa na aprovação`, /aprovar a sua página/.test(resumo));
      const depoisNoCombo = limpo(await p.locator('[data-servico="google-ads"]').innerText());
      check(`${rotulo}: no combo, depois a gestão do link, com o limite`, depoisNoCombo.includes("R$ 800,00/mês") && depoisNoCombo.includes("Para verbas de até R$ 6.000 por mês."), depoisNoCombo);
      const opcoes = await p.locator("#parcelas option").allInnerTexts();
      check(`${rotulo}: até 12x`, opcoes.length === 12 && /12x de R\$\s104,16/.test(opcoes[11]), opcoes.at(-1));
      await p.locator('[data-forma="pix"]').check();
      check(`${rotulo}: combo no Pix`, limpo(await total(p)) === "R$ 1.100,00", await total(p));

      // Celular: o pedido antes dos dados, sem rolagem para o lado.
      if (tela.nome === "celular") {
        const ordem = await p.evaluate(() => {
          const r = document.querySelector("[data-resumo]").getBoundingClientRect().top;
          const d = document.getElementById("whatsapp").getBoundingClientRect().top;
          return r < d;
        });
        check(`${rotulo}: o pedido antes dos dados`, ordem);
      }
      const largura = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`${rotulo}: sem rolagem para o lado`, largura <= 0, `${largura}px`);

      // Vazio: erros, sem janela.
      await p.locator("[data-contratar]").click();
      check(`${rotulo}: erros no formulário vazio`, (await p.locator("[aria-invalid=true]").count()) >= 5);
      check(`${rotulo}: leva ao primeiro erro`, await p.evaluate(() => document.activeElement?.id === "whatsapp"));
      check(`${rotulo}: janela não abre com erro`, (await p.locator("[data-janela-aceite]").count()) === 0);

      // CNPJ e CEP preenchem sozinhos.
      await p.locator("#cnpj").fill("00.000.000/0001-91");
      await p.waitForFunction(() => document.getElementById("empresa").value.length > 0, null, { timeout: 15000 }).catch(() => {});
      check(`${rotulo}: CNPJ preenche a empresa`, /BANCO DO BRASIL/.test(await p.locator("#empresa").inputValue()));
      await p.waitForFunction(() => document.getElementById("cidade").value.length > 0, null, { timeout: 15000 }).catch(() => {});
      check(`${rotulo}: CNPJ leva ao endereço pelo CEP`, /Bras[ií]lia/.test(await p.locator("#cidade").inputValue()), await p.locator("#cidade").inputValue());

      // Sem CNPJ: CPF; e o CEP de novo.
      await p.locator("[data-sem-cnpj]").click();
      check(`${rotulo}: "Não tenho CNPJ" mostra o CPF`, (await p.locator("#cpf").count()) === 1 && (await p.locator("#cnpj").count()) === 0);
      await p.locator("#cpf").fill("529.982.247-25");
      await p.locator("#cep").fill("");
      await p.locator("#endereco").fill("");
      await p.locator("#cep").pressSequentially("01001000");
      await p.waitForFunction(() => /Sé/.test(document.getElementById("endereco").value), null, { timeout: 15000 }).catch(() => {});
      check(`${rotulo}: CEP preenche o endereço`, /Praça da Sé/.test(await p.locator("#endereco").inputValue()));

      await p.locator("#whatsapp").fill("19999990000");
      await p.locator("#email").fill("teste@exemplo.com.br");
      await p.locator("#nome").fill("[TESTE] Pessoa de Teste");
      await p.locator("#numero").fill("100");

      // Janela de aceite (Pix).
      await p.locator("[data-contratar]").click();
      await p.locator("[data-janela-aceite]").waitFor({ timeout: 5000 }).catch(() => {});
      check(`${rotulo}: janela de aceite abre`, (await p.locator("[data-janela-aceite]").count()) === 1);
      check(`${rotulo}: Contratar travado sem o aceite`, await p.locator("[data-contratar-final]").isDisabled());
      const textoDaJanela = await p.locator("[data-janela-aceite]").innerText();
      check(`${rotulo}: janela traz os Termos`, /Sem fidelidade/.test(textoDaJanela) && /Garantia de 7 dias/.test(textoDaJanela));
      check(
        `${rotulo}: janela traz o limite da gestão do link`,
        limpo(textoDaJanela).includes("A gestão vale para verbas de até R$ 6.000 por mês. Para investir mais, a gente combina antes o novo valor."),
      );
      await p.locator("[data-aceite]").check();
      check(`${rotulo}: Contratar liberado com o aceite`, await p.locator("[data-contratar-final]").isEnabled());
      await p.locator("[data-contratar-final]").click();
      await p.locator('[data-resultado="pix"], [data-erro-envio]').first().waitFor({ timeout: 70000 }).catch(() => {});
      const erroPix = await p.locator("[data-erro-envio]").first().innerText().catch(() => "");
      check(`${rotulo}: tela do Pix (sandbox)`, (await p.locator('[data-resultado="pix"]').count()) === 1, erroPix);
      // O QR só vem com a chave Pix ativa na conta; sem ela, a tela mostra o link da cobrança.
      const temQr = (await p.locator("[data-qr-pix]").count()) === 1;
      check(`${rotulo}: QR do Pix ou o link da cobrança`, temQr || (await p.getByRole("link", { name: "Abrir a cobrança" }).count()) === 1, temQr ? "QR" : "link");

      // Cartão: de novo, até o aprovado.
      await p.goto(await abrir(["landing-page"]), { waitUntil: "networkidle" });
      await p.locator('[data-forma="cartao"]').check();
      await p.locator("#whatsapp").fill("19999990000");
      await p.locator("#email").fill("teste@exemplo.com.br");
      await p.locator("[data-sem-cnpj]").click();
      await p.locator("#cpf").fill("529.982.247-25");
      await p.locator("#nome").fill("[TESTE] Pessoa de Teste");
      await p.locator("#cep").pressSequentially("01001000");
      await p.waitForFunction(() => document.getElementById("cidade").value.length > 0, null, { timeout: 15000 }).catch(() => {});
      await p.locator("#numero").fill("100");
      await p.locator("#cartao-numero").fill("4111 1111 1111 1112");
      await p.locator("#cartao-nome").fill("PESSOA DE TESTE");
      await p.locator("#cartao-validade").fill("12/30");
      await p.locator("#cartao-codigo").fill("123");
      await p.locator("[data-contratar]").click();
      check(`${rotulo}: cartão com número errado é barrado`, (await p.locator("#cartao-numero[aria-invalid=true]").count()) === 1);
      await p.locator("#cartao-numero").fill("4444 4444 4444 4444");
      await p.locator("[data-contratar]").click();
      await p.locator("[data-aceite]").check();
      await p.locator("[data-contratar-final]").click();
      await p.locator('[data-resultado="cartao"], [data-erro-envio]').first().waitFor({ timeout: 70000 }).catch(() => {});
      const aprovado = (await p.locator('[data-resultado="cartao"]').innerText().catch(() => "")).replace(/\s/g, " ");
      check(`${rotulo}: tela do cartão aprovado em 12x`, /12x de R\$ 133,33/.test(aprovado), aprovado.slice(0, 120));
      check(`${rotulo}: a faixa diz "Contratação confirmada"`, /Contratação confirmada/.test(await p.locator("[data-titulo]").innerText()));
      check(`${rotulo}: o que acontece agora, com o e-mail`, /teste@exemplo\.com\.br/.test(aprovado) && /O que acontece agora/i.test(aprovado));

      check(`${rotulo}: nenhum pedido ao Google`, doGoogle.length === 0, doGoogle[0]);
      check(`${rotulo}: nenhum cookie`, (await ctx.cookies()).length === 0);
      check(`${rotulo}: console sem erros`, erros.length === 0, erros[0]);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  console.log(`(painel: ${await limparPainel()} cliente(s) de teste apagado(s))`);
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);

// O link de volta, para quem já foi cliente (plano geral do painel, "Faixas da gestão", passo
// 3b.3), de ponta a ponta: o painel (PAINEL_URL, http://localhost:3010), o site
// (http://checkout.localhost:3005) e o SANDBOX do Asaas.
// - O critério de pronto do 3b: um ex-cliente encerrado, com uma contratação paga antes, recebe
//   um link de volta com Google Ads e verba de R$ 4.000 (pelo gerar_link_de_volta, a função que
//   a ficha chama). O checkout mostra R$ 800, "até R$ 6.000" e os dados em parte. Ele troca o
//   endereço e o CNPJ na tela e paga no cartão. O cadastro do sandbox é o mesmo, com o endereço
//   e o CNPJ novos, e a cobrança sai nele. No painel, a contratação tem 80000/600000, o cliente
//   está ativo, a Entrada começou e a linha do tempo diz o que mudou.
// - O HTML e tudo o que o Next manda ao navegador não têm o documento, o telefone, o e-mail, o
//   responsável nem a rua completos (procurados nas respostas).
// - "Está certo" com o corpo alterado usa o guardado, e o cadastro do Asaas não muda.
// - Quem só tem o cadastro do Asaas (sem contratação paga): os dados vêm de lá (o responsável
//   das observações, a cidade do CEP).
// - Quem não tem nada guardado: todos os grupos abertos; o pedido sem os grupos é recusado; com
//   eles, o cadastro do Asaas é completado.
// - O Asaas recusando a atualização do cadastro: nada é cobrado, com "Fale com a gente".
// - A tela no computador e no celular, nos dois modos de animação: sem rolagem para o lado,
//   "Mudou" e "Manter o de antes", a frase do CNPJ e o console sem erros.
// Os clientes do painel levam "[TESTE] Checkout" e saem no fim; os do sandbox levam "[TESTE]" e
// saem com tests/checkout-limpar.mjs (rodar depois deste).
// Uso: node tests/checkout-volta.mjs [checkout]   (FOTOS=<pasta> salva as capturas da tela)

import { createRequire } from "node:module";
import { join } from "node:path";
import { chromium } from "playwright-core";

import { limparPainel, PREFIXO, umDoPainel } from "./painel-de-teste.mjs";

createRequire(import.meta.url)("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error: console.error });
const URL_ASAAS = process.env.ASAAS_API_URL ?? "";
if (!URL_ASAAS.includes("sandbox") || !(process.env.ASAAS_API_KEY ?? "").startsWith("$aact_hmlg_")) {
  console.error("Recusado: a chave do .env.local não é a do sandbox do Asaas.");
  process.exit(1);
}
const asaas = (metodo, caminho, corpo) =>
  fetch(URL_ASAAS + caminho, {
    method: metodo,
    headers: { access_token: process.env.ASAAS_API_KEY, "content-type": "application/json", "user-agent": "adsgator-checkout" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }).then((x) => x.json());

const CHECKOUT = process.argv[2] ?? "http://checkout.localhost:3005";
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

/** Um CNPJ válido a partir de 12 dígitos. */
function cnpj(base) {
  const d = base.split("").map(Number);
  const dv = (n) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = pesos.reduce((s, p, i) => s + p * d[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  d.push(dv(12));
  d.push(dv(13));
  return d.join("");
}
const formatarCnpj = (d) => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

// Um ex-cliente encerrado no painel, com ou sem uma contratação paga antes.
async function exCliente(nome, { asaasId, email = "", telefone = "", dados = null }) {
  const { id } = await umDoPainel(
    `insert into public.clientes (nome, empresa, email, telefone, situacao, asaas_id)
     values ($1, $1, $2, $3, 'encerrado', $4) returning id`,
    [`${PREFIXO} ${nome}`, email, telefone, asaasId],
  );
  if (dados)
    await umDoPainel(
      `insert into public.checkout_contratacoes
         (cliente_id, servicos, forma, valor, asaas_cliente, asaas_cobranca, situacao, pago_em, dados, aceite_em, aceite_ip, termos_versao)
       values ($1, '{landing-page}', 'cartao', 1400, $2, $3, 'paga', now() - interval '60 days', $4,
               now() - interval '60 days', '200.100.50.25', '2026-11-21')`,
      [id, asaasId, `pay_TESTEvolta${Math.random().toString(36).slice(2, 10)}`, JSON.stringify(dados)],
    );
  return id;
}

// O link de volta como a ficha gera: o gerar_link_de_volta com o usuário logado com MFA.
async function linkDeVolta(cliente, servicos = ["google-ads"], verba = 400000) {
  await umDoPainel("begin");
  try {
    await umDoPainel("set local role authenticated");
    await umDoPainel("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: "authenticated", aal: "aal2", sub: "00000000-0000-0000-0000-000000000001" }),
    ]);
    const { c } = await umDoPainel("select public.gerar_link_de_volta($1, $2, $3, null, null) as c", [cliente, servicos, verba]);
    await umDoPainel("commit");
    return c;
  } catch (e) {
    await umDoPainel("rollback");
    throw e;
  }
}

const enviar = (corpo) =>
  fetch(`${CHECKOUT}/contratar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }).then(
    async (x) => ({ status: x.status, j: await x.json() }),
  );
const cartaoOk = { numero: "4444 4444 4444 4444", nome: "PESSOA DE TESTE", validade: "12/30", codigo: "123" };
const cartaoVazio = { numero: "", nome: "", validade: "", codigo: "" };
const contratacaoDoLink = (codigo) =>
  umDoPainel(
    `select k.situacao, k.dados, k.asaas_cliente, k.gestao_centavos, k.limite_verba_centavos, c.situacao as cliente,
            (select cp.situacao from public.cliente_processos cp join public.processos pr on pr.id = cp.processo_id
              where cp.cliente_id = c.id and pr.slug = 'entrada' order by cp.iniciado_em desc limit 1) as entrada,
            (select string_agg(t.texto, ' | ') from public.linha_do_tempo t where t.cliente_id = c.id and t.tipo = 'nota') as notas
       from public.checkout_contratacoes k
       join public.checkout_links l on l.id = k.link_id
       join public.clientes c on c.id = k.cliente_id
      where l.codigo = $1`,
    [codigo],
  );

const browser = await chromium.launch({ channel: "chrome" });
const sandbox = [];
try {
  const ts = Date.now().toString().slice(-6);
  const docA = cnpj(`4477${ts}01`.slice(0, 12));
  const docNovo = cnpj(`5588${ts}01`.slice(0, 12));
  const docB = cnpj(`6699${ts}01`.slice(0, 12));
  const docC = cnpj(`7711${ts}01`.slice(0, 12));

  // ---------- 1. O critério de pronto, pela tela ----------
  const cadA = await asaas("POST", "/customers", {
    name: "[TESTE] Volta Padaria", company: "[TESTE] Volta Padaria", cpfCnpj: docA, email: `volta-a-${ts}@exemplo.com`,
    mobilePhone: "11988776655", postalCode: "01001000", address: "Praça da Sé", addressNumber: "100", complement: "sala 2",
    province: "Sé", observations: "Responsável: [TESTE] Marina Dias · Cadastro pelo checkout",
  });
  sandbox.push(cadA.id);
  const dadosA = {
    whatsapp: "(11) 98877-6655", email: `volta-a-${ts}@exemplo.com`, documento: docA, empresa: "[TESTE] Volta Padaria",
    nome: "[TESTE] Marina Dias", cep: "01001-000", endereco: "Praça da Sé", numero: "100", complemento: "sala 2", bairro: "Sé",
    cidade: "São Paulo", uf: "SP", indicacao: "",
  };
  const e1 = await exCliente("Volta Padaria", { asaasId: cadA.id, email: dadosA.email, telefone: "11988776655", dados: dadosA });
  const cod1 = await linkDeVolta(e1);

  // O que vai ao navegador: o HTML com os dados do Next, sem os valores completos.
  const completosA = [docA, formatarCnpj(docA), "98877-6655", "988776655", dadosA.email, "Marina Dias", "Praça da Sé", "sala 2"];
  // A página tem de ser a do link de volta, senão as buscas abaixo passam sem testar nada.
  const r1 = await fetch(`${CHECKOUT}/${cod1}`);
  const html = await r1.text();
  check("HTML: a página do link de volta", r1.status === 200 && html.includes("de volta") && html.includes("data-de-volta"), String(r1.status));
  for (const v of completosA) check(`HTML sem "${v}"`, !html.includes(v));
  for (const v of ["(11) 9••••-6655", "vo•••@exemplo.com", `${docA.slice(0, 2)}.•••.•••/${docA.slice(8, 12)}-${docA.slice(12)}`, "[TESTE] M•••••"])
    check(`HTML com "${v}"`, html.includes(v));

  for (const tela of [
    { nome: "computador", width: 1280, height: 900 },
    { nome: "celular", width: 390, height: 844 },
  ]) {
    for (const reducedMotion of ["reduce", "no-preference"]) {
      const rotulo = `${tela.nome}, animações ${reducedMotion === "reduce" ? "reduzidas" : "normais"}`;
      const ctx = await browser.newContext({ viewport: { width: tela.width, height: tela.height }, reducedMotion });
      const p = await ctx.newPage();
      const erros = [];
      const respostas = [];
      p.on("pageerror", (e) => erros.push(e.message));
      p.on("console", (m) => m.type() === "error" && erros.push(`${m.text()} ${m.location()?.url ?? ""}`));
      p.on("response", (r) => {
        if (["document", "fetch", "xhr"].includes(r.request().resourceType())) respostas.push(r.text().catch(() => ""));
      });
      await p.goto(`${CHECKOUT}/${cod1}`, { waitUntil: "networkidle" });
      const texto = limpo(await p.locator("body").innerText());
      check(`${rotulo}: o título`, /Que bom ter você de volta/.test(limpo(await p.locator("[data-titulo]").innerText())));
      check(`${rotulo}: "O que foi combinado" com R$ 800 e até R$ 6.000`, (await p.getByRole("heading", { name: "O que foi combinado" }).count()) === 1 && /R\$ 800,00/.test(texto) && texto.includes("Para verbas de até R$ 6.000 por mês."));
      check(`${rotulo}: a frase dos dados`, texto.includes("São os da sua última contratação. Confira e troque só o que mudou."));
      check(`${rotulo}: os três grupos com "Está certo"`, (await p.locator('[data-estado="certo"]').count()) === 3);
      check(`${rotulo}: o responsável e a rua em parte`, texto.includes("[TESTE] M•••••") && texto.includes("Praça d•••, nº •••") && texto.includes("São Paulo/SP"));
      check(`${rotulo}: a frase do CNPJ embaixo da Empresa`, (await p.locator('[data-grupo="empresa"]').innerText()).includes("Mudou o CNPJ? É só escolher Mudou e preencher de novo."));
      check(`${rotulo}: a frase da segurança`, texto.includes("Por segurança, uma parte dos dados fica escondida."));
      check(`${rotulo}: sem o campo da indicação`, (await p.locator("#indicacao").count()) === 0);
      check(`${rotulo}: sem rolagem para o lado`, (await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
      if (FOTOS) await p.screenshot({ path: join(FOTOS, `volta-${tela.nome}-${reducedMotion}.png`), fullPage: true });

      // "Mudou" abre os campos vazios, com o foco no primeiro; "Manter o de antes" volta.
      await p.locator('[data-grupo="endereco"] [data-mudou]').click();
      check(`${rotulo}: Mudou abre o endereço vazio`, (await p.locator('[data-grupo="endereco"][data-estado="mudou"]').count()) === 1 && (await p.locator("#cep").inputValue()) === "");
      check(`${rotulo}: o foco vai para o CEP`, await p.evaluate(() => document.activeElement?.id === "cep"));
      if (FOTOS) await p.screenshot({ path: join(FOTOS, `volta-${tela.nome}-${reducedMotion}-mudou.png`), fullPage: true });
      await p.locator('[data-grupo="endereco"] [data-manter]').click();
      check(`${rotulo}: Manter o de antes volta`, (await p.locator('[data-grupo="endereco"][data-estado="certo"]').count()) === 1);

      if (tela.nome === "celular" && reducedMotion === "no-preference") {
        // O critério, na última passada (depois dela o link está pago): troca o CNPJ e o
        // endereço e paga no cartão, no celular.
        await p.locator('[data-grupo="empresa"] [data-mudou]').click();
        await p.locator("#cnpj").fill(formatarCnpj(docNovo));
        await p.waitForFunction(() => !document.body.innerText.includes("Buscando a empresa"), null, { timeout: 15000 }).catch(() => {});
        await p.locator("#empresa").fill("[TESTE] Volta Padaria Nova");
        await p.locator("#nome").fill("[TESTE] Ana Nova");
        await p.locator('[data-grupo="endereco"] [data-mudou]').click();
        await p.locator("#cep").pressSequentially("30130010");
        await p.waitForFunction(() => document.getElementById("cidade").value.length > 0, null, { timeout: 15000 }).catch(() => {});
        await p.locator("#endereco").fill("Avenida Afonso Pena");
        await p.locator("#numero").fill("1");
        await p.locator("#bairro").fill("Centro");
        await p.locator("#cidade").fill("Belo Horizonte");
        await p.locator("#uf").selectOption("MG");
        await p.locator("#cartao-numero").fill(cartaoOk.numero);
        await p.locator("#cartao-nome").fill(cartaoOk.nome);
        await p.locator("#cartao-validade").fill(cartaoOk.validade);
        await p.locator("#cartao-codigo").fill(cartaoOk.codigo);
        await p.locator("[data-contratar]").click();
        await p.locator("[data-janela-aceite]").waitFor({ timeout: 5000 }).catch(() => {});
        check("critério: a janela de aceite com o limite", limpo(await p.locator("[data-janela-aceite]").innerText()).includes("A gestão vale para verbas de até R$ 6.000 por mês."));
        await p.locator("[data-aceite]").check();
        await p.locator("[data-contratar-final]").click();
        await p.locator('[data-resultado="cartao"], [data-erro-envio]').first().waitFor({ timeout: 90000 }).catch(() => {});
        const resultado = limpo(await p.locator('[data-resultado="cartao"]').innerText().catch(() => ""));
        const erroEnvio = await p.locator("[data-erro-envio]").first().innerText().catch(() => "");
        check("critério: cartão aprovado com R$ 800", /R\$ 800,00/.test(resultado), erroEnvio || resultado.slice(0, 120));
        check("critério: o e-mail da tela do resultado escondido", resultado.includes("vo•••@exemplo.com") && !resultado.includes(dadosA.email));
      }

      const corpos = (await Promise.all(respostas)).join("\n");
      for (const v of completosA) check(`${rotulo}: nenhuma resposta ao navegador tem "${v}"`, !corpos.includes(v));
      // O CNPJ novo do teste é inventado: a consulta não acha a empresa e responde 404, como
      // para qualquer CNPJ que a Receita não tem (a tela pede o nome). Esse é esperado.
      const inesperados = erros.filter((x) => !/404.*\/consulta\/cnpj\/\d{14}$/.test(x));
      check(`${rotulo}: console sem erros`, inesperados.length === 0, inesperados[0]);
      await ctx.close();
    }
  }

  // O critério, conferido no sandbox e no painel.
  const depois = await asaas("GET", `/customers/${cadA.id}`);
  check("sandbox: o mesmo cadastro com o CNPJ novo", depois.id === cadA.id && depois.cpfCnpj === docNovo, depois.cpfCnpj);
  check("sandbox: o endereço novo (a cidade pelo CEP) e o complemento apagado", depois.postalCode === "30130010" && depois.cityName === "Belo Horizonte" && depois.addressNumber === "1" && !depois.complement, JSON.stringify({ c: depois.postalCode, n: depois.addressNumber, x: depois.complement }));
  check("sandbox: o responsável novo nas observações, o resto mantido", depois.observations === "Responsável: [TESTE] Ana Nova · Cadastro pelo checkout", depois.observations);
  check("sandbox: o contato não mudou", depois.email === dadosA.email && depois.mobilePhone === "11988776655");
  // Sem a que a assinatura gera (o mês seguinte, com o campo subscription).
  const cobrancas = ((await asaas("GET", `/payments?externalReference=checkout:${cod1}&limit=10`)).data ?? []).filter((c) => !c.subscription);
  check("sandbox: a cobrança de R$ 800 nesse cadastro", cobrancas.length === 1 && cobrancas[0].customer === cadA.id && cobrancas[0].value === 800, JSON.stringify(cobrancas.map((c) => [c.customer, c.value])));
  const assinaturas = (await asaas("GET", `/subscriptions?customer=${cadA.id}&limit=10`)).data ?? [];
  check("sandbox: a assinatura de R$ 800 nesse cadastro", assinaturas.length === 1 && assinaturas[0].value === 800, JSON.stringify(assinaturas.map((a) => a.value)));
  const k1 = await contratacaoDoLink(cod1);
  check("painel: a contratação com 80000/600000, no mesmo cadastro", k1?.situacao === "paga" && k1.gestao_centavos === 80000 && k1.limite_verba_centavos === 600000 && k1.asaas_cliente === cadA.id, JSON.stringify(k1 && { s: k1.situacao, g: k1.gestao_centavos }));
  check("painel: os dados novos e o contato guardado", k1?.dados.documento === docNovo && k1.dados.cep === "30130-010" && k1.dados.email === dadosA.email && k1.dados.nome === "[TESTE] Ana Nova");
  check("painel: o cliente ativo e a Entrada começou", k1?.cliente === "ativo" && k1.entrada === "andamento", JSON.stringify(k1 && [k1.cliente, k1.entrada]));
  check("painel: a linha do tempo diz o que mudou", /Voltou pelo link de volta\./.test(k1?.notas ?? "") && /Documento trocado \(antes: CNPJ/.test(k1?.notas ?? "") && /Endereço trocado/.test(k1?.notas ?? "") && /Responsável trocado/.test(k1?.notas ?? ""), k1?.notas);
  check("painel: o contato da ficha ficou", (await umDoPainel("select email from public.clientes where id = $1", [e1])).email === dadosA.email);

  // ---------- 2. "Está certo" com o corpo alterado ----------
  const cadB = await asaas("POST", "/customers", {
    name: "[TESTE] Volta Clínica", company: "[TESTE] Volta Clínica", cpfCnpj: docB, email: `volta-b-${ts}@exemplo.com`,
    mobilePhone: "11977665544", postalCode: "01310100", address: "Avenida Paulista", addressNumber: "1000", province: "Bela Vista",
    observations: "Responsável: [TESTE] Paula Reis · Cadastro pelo checkout",
  });
  sandbox.push(cadB.id);
  const dadosB = {
    whatsapp: "(11) 97766-5544", email: `volta-b-${ts}@exemplo.com`, documento: docB, empresa: "[TESTE] Volta Clínica",
    nome: "[TESTE] Paula Reis", cep: "01310-100", endereco: "Avenida Paulista", numero: "1000", complemento: "", bairro: "Bela Vista",
    cidade: "São Paulo", uf: "SP", indicacao: "",
  };
  const e2 = await exCliente("Volta Clínica", { asaasId: cadB.id, email: dadosB.email, telefone: "11977665544", dados: dadosB });
  const cod2 = await linkDeVolta(e2);
  const adulterado = {
    whatsapp: "(21) 90000-0000", email: "outro@exemplo.com", cnpj: formatarCnpj(docNovo), cpf: "529.982.247-25", empresa: "Outra",
    nome: "Outra Pessoa", cep: "20040-002", endereco: "Rua Nova", numero: "5", complemento: "", bairro: "Centro", cidade: "Rio de Janeiro", uf: "RJ", indicacao: "",
  };
  const r2 = await enviar({ codigo: cod2, forma: "pix", parcelas: 1, semCnpj: true, dados: adulterado, cartao: cartaoVazio, aceite: true, mudou: [], valor: 1 });
  check("Está certo: aceita e cobra R$ 800", r2.status === 200 && r2.j.ok && r2.j.valor === 80000, JSON.stringify(r2.j).slice(0, 200));
  const k2 = await contratacaoDoLink(cod2);
  check("Está certo: o painel recebe o guardado, não o corpo", k2?.dados.documento === docB && k2.dados.email === dadosB.email && k2.dados.cep === "01310-100" && k2.dados.nome === dadosB.nome, JSON.stringify(k2?.dados));
  check("Está certo: a nota sem mudança", /Conferiu os dados guardados, sem mudança\./.test(k2?.notas ?? ""), k2?.notas);
  const cadB2 = await asaas("GET", `/customers/${cadB.id}`);
  check("Está certo: o cadastro do Asaas não muda", cadB2.cpfCnpj === docB && cadB2.postalCode === "01310100" && cadB2.email === dadosB.email);
  check("Está certo: a cobrança no cadastro do link", ((await asaas("GET", `/payments?externalReference=checkout:${cod2}&limit=10`)).data ?? [])[0]?.customer === cadB.id);

  // ---------- 3. Só o cadastro do Asaas ----------
  const cadC = await asaas("POST", "/customers", {
    name: "[TESTE] Volta Oficina", company: "[TESTE] Volta Oficina", cpfCnpj: docC, email: `volta-c-${ts}@exemplo.com`,
    mobilePhone: "21966554433", postalCode: "20040002", address: "Rua da Assembleia", addressNumber: "10", province: "Centro",
    observations: "Responsável: [TESTE] Bruno Lima · Cliente antigo",
  });
  sandbox.push(cadC.id);
  const e3 = await exCliente("Volta Oficina", { asaasId: cadC.id, email: `ficha-c-${ts}@exemplo.com`, telefone: "21911112222" });
  const cod3 = await linkDeVolta(e3);
  const html3 = await (await fetch(`${CHECKOUT}/${cod3}`)).text();
  check("só o Asaas: os dados vêm de lá, escondidos", html3.includes("(21) 9••••-4433") && html3.includes("[TESTE] B•••••") && html3.includes("Rio de Janeiro/RJ") && html3.includes("Rua d•••, nº •••"));
  check("só o Asaas: sem os completos", ![docC, "96655-4433", `volta-c-${ts}@exemplo.com`, "Bruno Lima", "Rua da Assembleia"].some((v) => html3.includes(v)));
  const r3 = await enviar({ codigo: cod3, forma: "pix", parcelas: 1, semCnpj: false, dados: adulterado, cartao: cartaoVazio, aceite: true, mudou: [] });
  check("só o Asaas: Está certo aceita", r3.j.ok === true, JSON.stringify(r3.j).slice(0, 200));
  const k3 = await contratacaoDoLink(cod3);
  check("só o Asaas: o painel recebe os dados do cadastro", k3?.dados.documento === docC && k3.dados.nome === "[TESTE] Bruno Lima" && k3.dados.cidade === "Rio de Janeiro" && k3.dados.uf === "RJ" && k3.dados.email === `volta-c-${ts}@exemplo.com`, JSON.stringify(k3?.dados));

  // ---------- 4. Nada guardado ----------
  // Só o CPF e um nome de uma palavra (não passa como nome completo): nenhum grupo completo.
  const cadD = await asaas("POST", "/customers", { name: "[TESTE]", cpfCnpj: "52998224725" });
  sandbox.push(cadD.id);
  const e4 = await exCliente("Volta Vazio", { asaasId: cadD.id });
  const cod4 = await linkDeVolta(e4);
  const ctx4 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p4 = await ctx4.newPage();
  await p4.goto(`${CHECKOUT}/${cod4}`, { waitUntil: "networkidle" });
  const texto4 = limpo(await p4.locator("body").innerText());
  check("nada guardado: os três grupos abertos", (await p4.locator('[data-estado="vazio"]').count()) === 3);
  check("nada guardado: 'Preencha os seus dados.' sem a frase da segurança", texto4.includes("Preencha os seus dados.") && !texto4.includes("Por segurança"));
  if (FOTOS) await p4.screenshot({ path: join(FOTOS, "volta-nada-guardado.png"), fullPage: true });
  await ctx4.close();
  const preenchido = { ...adulterado, whatsapp: "(31) 98888-1111", email: `volta-d-${ts}@exemplo.com`, nome: "[TESTE] Carla Melo", cpf: "529.982.247-25" };
  const r4a = await enviar({ codigo: cod4, forma: "pix", parcelas: 1, semCnpj: true, dados: preenchido, cartao: cartaoVazio, aceite: true, mudou: ["contato"] });
  check("nada guardado: sem os grupos abertos, recusa sem cobrar", r4a.status === 409 && !r4a.j.ok, JSON.stringify(r4a.j));
  const r4 = await enviar({ codigo: cod4, forma: "pix", parcelas: 1, semCnpj: true, dados: preenchido, cartao: cartaoVazio, aceite: true, mudou: ["contato", "empresa", "endereco"] });
  check("nada guardado: com os três grupos, aceita", r4.j.ok === true, JSON.stringify(r4.j).slice(0, 200));
  const cadD2 = await asaas("GET", `/customers/${cadD.id}`);
  check("nada guardado: o cadastro do Asaas completado", cadD2.email === preenchido.email && cadD2.postalCode === "20040002" && cadD2.mobilePhone === "31988881111", JSON.stringify({ e: cadD2.email, c: cadD2.postalCode }));

  // ---------- 5. O Asaas recusa a atualização ----------
  const e5 = await exCliente("Volta Recusa", { asaasId: "cus_TESTEinexistente", email: dadosB.email, dados: { ...dadosB, documento: docC } });
  const cod5 = await linkDeVolta(e5);
  const r5 = await enviar({ codigo: cod5, forma: "pix", parcelas: 1, semCnpj: false, dados: { ...adulterado, cnpj: formatarCnpj(docNovo) }, cartao: cartaoVazio, aceite: true, mudou: ["empresa"] });
  check("recusa: não cobra e manda falar no WhatsApp", r5.status === 422 && /nada foi cobrado/.test(r5.j.erro ?? "") && /Fale com a gente no WhatsApp/.test(r5.j.erro ?? ""), JSON.stringify(r5.j));
  check("recusa: nenhuma cobrança no sandbox", ((await asaas("GET", `/payments?externalReference=checkout:${cod5}&limit=10`)).data ?? []).length === 0);
  const t5 = await umDoPainel(
    "select t.resultado from public.checkout_tentativas t join public.checkout_links l on l.id = t.link_id where l.codigo = $1",
    [cod5],
  );
  check("recusa: a tentativa fica como erro e não há contratação", t5?.resultado === "erro" && !(await contratacaoDoLink(cod5)), JSON.stringify(t5));
} catch (e) {
  check("o teste rodou até o fim", false, e.stack ?? String(e));
} finally {
  await browser.close();
  const apagados = await limparPainel();
  console.log(`(painel: ${apagados} clientes de teste apagados; sandbox: ${sandbox.length} cadastros, apagar com tests/checkout-limpar.mjs)`);
}

console.log(`\n${total - falhas} de ${total} passaram.`);
process.exit(falhas ? 1 : 0);

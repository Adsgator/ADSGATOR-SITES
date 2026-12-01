// O cadastro antes da 1ª cobrança contra o SANDBOX do Asaas (plano da cobrança, Fase 2), com um
// painel falso na memória deste teste (o banco do painel tem o teste dele:
// ADSGATOR-PAINEL/tests/banco/aviso-do-cadastro.mjs):
// - Pix, documento novo: o cadastro nasce com as 8 notificações no padrão, com a "cobrança criada"
//   ligada para o cliente (e-mail, SMS e WhatsApp), e o aviso da 1ª chega (o sandbox manda e-mail e
//   SMS de verdade, WhatsApp não: confira a caixa e o celular de teste);
// - cartão, documento novo: o padrão com a "cobrança criada" desligada para o cliente;
// - o mesmo documento de novo, com outro e-mail, sem pagamento recebido: o mesmo cadastro,
//   atualizado, sem aviso;
// - documento com pagamento recebido e de outro cliente: atualizado, o painel recebe o antes e o
//   depois, e as notificações ficam como estavam.
// O que o sandbox não deixa provocar (o padrão recusado, o Asaas sem responder, a atualização
// recusada) está em tests/checkout-falhas.mjs.
//
// Envios de verdade só para o e-mail e o celular de teste do Lucas (TESTE_EMAIL e TESTE_CELULAR do
// .env.local do painel; o e-mail com "+" cai na mesma caixa). Os cadastros levam "[TESTE]" e os
// CPFs são sorteados a cada vez. Depois, rodar tests/checkout-limpar.mjs (estorna o cartão e apaga
// o resto); a cobrança recebida em dinheiro é desfeita e apagada aqui.
// Sobe o próprio site (next dev, porta 3007); pare o next dev da porta 3005 antes (um por pasta).
// Uso: node tests/checkout-cadastro.mjs

import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";

createRequire(import.meta.url)("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error: console.error });
const URL_ = process.env.ASAAS_API_URL ?? "";
const CHAVE = process.env.ASAAS_API_KEY ?? "";
if (!URL_.includes("sandbox") || !CHAVE.startsWith("$aact_hmlg_")) {
  console.error("Recusado: a chave do .env.local não é a do sandbox do Asaas.");
  process.exit(1);
}
const doPainel = Object.fromEntries(
  readFileSync(new URL("../../ADSGATOR-PAINEL/.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
for (const k of ["TESTE_EMAIL", "TESTE_CELULAR"]) if (!doPainel[k]) throw new Error(`falta ${k} no .env.local do painel`);
const EMAIL = doPainel.TESTE_EMAIL;
const comMais = (sufixo) => EMAIL.replace("@", `+${sufixo}@`);
const cel = doPainel.TESTE_CELULAR.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "");
const WHATSAPP = `(${cel.slice(0, 2)}) ${cel.slice(2, 7)}-${cel.slice(7)}`;

const PORTA_FALSA = 4017;
const PORTA = 3007;
const SITE = `http://checkout.localhost:${PORTA}`;
let falhas = 0;
function check(nome, ok, detalhe = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${detalhe ? ` (${detalhe})` : ""}`);
  if (!ok) falhas++;
}

async function asaas(metodo, caminho, corpo) {
  const r = await fetch(URL_ + caminho, {
    method: metodo,
    headers: { access_token: CHAVE, "content-type": "application/json", "user-agent": "adsgator-checkout" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${metodo} ${caminho}: ${r.status} ${JSON.stringify(j.errors ?? j)}`);
  return j;
}

/** Um CPF válido sorteado (para não cair num cadastro de outro teste). */
function cpfSorteado() {
  const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const tamanho of [9, 10]) {
    const soma = n.slice(0, tamanho).reduce((s, d, i) => s + d * (tamanho + 1 - i), 0);
    n.push(((soma * 10) % 11) % 10);
  }
  return n.join("").replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
}

// O painel falso --------------------------------------------------------------------------------

const links = new Map();
const contratacoes = [];
const avisosDoCadastro = [];
let proximo = 1;
const servidor = http.createServer(async (req, res) => {
  let bruto = "";
  for await (const pedaco of req) bruto += pedaco;
  const corpo = bruto ? JSON.parse(bruto) : {};
  const caminho = new URL(req.url, "http://x").pathname;
  let r = [404, {}];
  const link = /^\/api\/checkout\/link\/(.+)$/.exec(caminho);
  if (link) r = links.has(link[1]) ? [200, links.get(link[1])] : [404, {}];
  else if (caminho === "/api/checkout/tentativa") r = [200, corpo.acao === "reservar" ? { ok: true, tentativa: `t${proximo++}`, conferir: false } : { ok: true }];
  else if (caminho === "/api/checkout/contratacao") {
    contratacoes.push(corpo);
    r = [200, { id: "x" }];
  } else if (caminho === "/api/checkout/cadastro") {
    avisosDoCadastro.push(corpo);
    r = [200, { ok: true }];
  } else if (caminho === "/api/checkout/assinatura") r = [200, { ok: true }];
  res.writeHead(r[0], { "content-type": "application/json" }).end(JSON.stringify(r[1]));
});
await new Promise((ok) => servidor.listen(PORTA_FALSA, ok));

const site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORTA)], {
  env: { ...process.env, PAINEL_URL: `http://localhost:${PORTA_FALSA}`, CHECKOUT_PAINEL_SEGREDO: "falso" },
  stdio: "ignore",
});

const novoLink = (codigo, asaas_id = null) =>
  links.set(codigo, { tipo: "contratacao", servicos: ["google-ads"], dia_gerado: new Date().toISOString().slice(0, 10), valido: true, pago: false, cliente: { nome: "[TESTE] Cadastro", empresa: "", asaas_id } });
const dados = (cpf, nome, extra = {}) => ({
  whatsapp: WHATSAPP, email: EMAIL, cpf, nome, cep: "01001-000", endereco: "Praça da Sé", numero: "100", bairro: "Sé", cidade: "São Paulo", uf: "SP", ...extra,
});
const cartao = { numero: "4444 4444 4444 4444", nome: "PESSOA DE TESTE", validade: "12/30", codigo: "123" };
const contratar = (codigo, forma, d) =>
  fetch(`${SITE}/contratar`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ codigo, forma, parcelas: 1, semCnpj: true, dados: d, cartao: forma === "cartao" ? cartao : {}, aceite: true }),
  }).then(async (x) => ({ status: x.status, j: await x.json().catch(() => ({})) }));

const cadastrosDo = async (cpf) => (await asaas("GET", `/customers?cpfCnpj=${cpf.replace(/\D/g, "")}&limit=10`)).data;
const notificacoes = async (cliente) => (await asaas("GET", `/customers/${cliente}/notifications`)).data;
/** "evento/dias: canais do cliente (e-mail, SMS, WhatsApp) e do Lucas (e-mail, SMS)", na ordem do padrão. */
const ORDEM = ["PAYMENT_CREATED", "PAYMENT_DUEDATE_WARNING", "SEND_LINHA_DIGITAVEL", "PAYMENT_OVERDUE", "PAYMENT_RECEIVED", "PAYMENT_UPDATED"];
const resumo = (ns) =>
  ns
    .filter((n) => !n.deleted)
    .sort((a, b) => ORDEM.indexOf(a.event) - ORDEM.indexOf(b.event) || b.scheduleOffset - a.scheduleOffset)
    .map((n) => `${n.event}/${n.scheduleOffset}:${n.enabled ? "" : "OFF "}${[n.emailEnabledForCustomer, n.smsEnabledForCustomer, n.whatsappEnabledForCustomer, n.emailEnabledForProvider, n.smsEnabledForProvider].map((v) => (v ? "x" : "-")).join("")}`)
    .join(" ");
// A tabela da Fase 0 (plano da cobrança), sem a ligação ao cliente (o checkout não liga).
const padrao = (criada) =>
  [
    `PAYMENT_CREATED/0:${criada}-x`,
    "PAYMENT_DUEDATE_WARNING/15:xxx-x",
    "PAYMENT_DUEDATE_WARNING/0:xxx-x",
    "SEND_LINHA_DIGITAVEL/0:-----",
    "PAYMENT_OVERDUE/1:xxx-x",
    "PAYMENT_OVERDUE/0:xxxxx",
    "PAYMENT_RECEIVED/0:xx-xx",
    "PAYMENT_UPDATED/0:xx--x",
  ].join(" ");

let recebida = null;
try {
  for (let i = 0; i < 90; i++) {
    const ok = await fetch(`${SITE}/ZZZZZZ`, { signal: AbortSignal.timeout(30000) }).then((r) => r.status === 200, () => false);
    if (ok) break;
    await new Promise((x) => setTimeout(x, 1000));
  }

  // Pix, documento novo.
  const cpfPix = cpfSorteado();
  novoLink("CADPX2");
  const pix = await contratar("CADPX2", "pix", dados(cpfPix, "[TESTE] Cadastro Pix"));
  const [cPix] = await cadastrosDo(cpfPix);
  check("Pix: cobrou e criou um cadastro", pix.j.ok === true && pix.j.forma === "pix" && !!cPix, JSON.stringify(pix.j).slice(0, 200));
  const nPix = resumo(await notificacoes(cPix.id));
  check("Pix: as 8 no padrão, com a cobrança criada ligada ao cliente por e-mail, SMS e WhatsApp", nPix === padrao("xxx"), nPix);
  check("Pix: sem aviso ao painel", avisosDoCadastro.length === 0, JSON.stringify(avisosDoCadastro));
  console.log(`  -> confira: o e-mail e o SMS da cobrança criada de R$ 500 (cliente ${cPix.id}) no e-mail e no celular de teste`);

  // Cartão, documento novo.
  const cpfCartao = cpfSorteado();
  novoLink("CADCT2");
  const noCartao = await contratar("CADCT2", "cartao", dados(cpfCartao, "[TESTE] Cadastro Cartao"));
  const [cCartao] = await cadastrosDo(cpfCartao);
  check("cartão: aprovado e com um cadastro", noCartao.j.ok === true && noCartao.j.situacao === "aprovado" && !!cCartao, JSON.stringify(noCartao.j));
  const nCartao = resumo(await notificacoes(cCartao.id));
  check("cartão: as 8 no padrão, com a cobrança criada desligada para o cliente", nCartao === padrao("---"), nCartao);

  // O mesmo documento do Pix, sem pagamento recebido, com outro e-mail.
  novoLink("CADMS2");
  const mesmo = await contratar("CADMS2", "pix", dados(cpfPix, "[TESTE] Cadastro Pix", { email: comMais("cadastro") }));
  const doMesmo = await cadastrosDo(cpfPix);
  check("o mesmo documento: cobrou no mesmo cadastro, sem criar outro", mesmo.j.ok === true && doMesmo.length === 1 && doMesmo[0].id === cPix.id, JSON.stringify(mesmo.j).slice(0, 200));
  check("e o e-mail novo está no cadastro", doMesmo[0].email === comMais("cadastro"));
  check("sem pagamento recebido: sem aviso, e as notificações no padrão do Pix", avisosDoCadastro.length === 0 && resumo(await notificacoes(cPix.id)) === padrao("xxx"));

  // Documento com pagamento recebido, de outro cliente.
  const cpfHist = cpfSorteado();
  const hist = await asaas("POST", "/customers", {
    name: "[TESTE] Cadastro Com Historico", cpfCnpj: cpfHist.replace(/\D/g, ""), email: comMais("historico"), mobilePhone: cel, postalCode: "01001000",
    address: "Praça da Sé", addressNumber: "100", province: "Sé", notificationDisabled: true,
  });
  const hoje = new Date().toISOString().slice(0, 10);
  recebida = await asaas("POST", "/payments", { customer: hist.id, billingType: "PIX", value: 5, dueDate: hoje, description: "[TESTE] histórico", externalReference: "teste-historico" });
  await asaas("POST", `/payments/${recebida.id}/receiveInCash`, { paymentDate: hoje, value: 5, notifyCustomer: false });
  const antes = resumo(await notificacoes(hist.id));
  novoLink("CADHS2");
  const comHist = await contratar("CADHS2", "pix", dados(cpfHist, "[TESTE] Cadastro Com Historico", { complemento: "Sala 9" }));
  const depois = await asaas("GET", `/customers/${hist.id}`);
  check("com histórico: cobrou no mesmo cadastro, atualizado", comHist.j.ok === true && depois.email === EMAIL && depois.complement === "Sala 9", JSON.stringify(comHist.j).slice(0, 200));
  const a = avisosDoCadastro[0];
  check(
    "e o painel recebe o antes e o depois",
    avisosDoCadastro.length === 1 && a.tipo === "atualizado" && a.codigo === "CADHS2" && a.asaas_cliente === hist.id &&
      a.antes.email === comMais("historico") && a.depois.email === EMAIL && a.antes.complement === "" && a.depois.complement === "Sala 9" &&
      Object.keys(a.depois).sort().join() === "complement,email",
    JSON.stringify(Object.keys(a?.depois ?? {})),
  );
  check("com histórico: as notificações ficam como estavam", resumo(await notificacoes(hist.id)) === antes, resumo(await notificacoes(hist.id)));
} catch (e) {
  check("execução sem erro", false, e instanceof Error ? e.message : String(e));
} finally {
  // A recebida em dinheiro é desfeita e apagada aqui; o resto sai pelo checkout-limpar.
  if (recebida) {
    try {
      await asaas("POST", `/payments/${recebida.id}/undoReceivedInCash`);
      await asaas("DELETE", `/payments/${recebida.id}`);
    } catch (e) {
      console.error(`não deu para desfazer a cobrança ${recebida.id}:`, e instanceof Error ? e.message : e);
    }
  }
  servidor.close();
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/PID", String(site.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // Já fechou.
    }
  } else site.kill();
}
console.log(falhas === 0 ? "\nTudo certo. Agora: node tests/checkout-limpar.mjs" : `\n${falhas} falha(s). Depois: node tests/checkout-limpar.mjs`);
process.exit(falhas ? 1 : 0);

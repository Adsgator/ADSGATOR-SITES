// O cadastro antes da 1ª cobrança, a parte pura (src/lib/checkout/notificacoes.ts e
// mudancasNoCadastro em volta.ts; plano da cobrança, Fase 2), sem rede:
// - o padrão é o mesmo do painel (quando o painel está na pasta ao lado);
// - no Pix, a "cobrança criada" ligada para o cliente por e-mail, SMS e WhatsApp; no cartão, não;
// - do jeito que o Asaas cria (10 e 7 dias) ao padrão (15 e 1), e o offset só vai quando muda;
// - casar recusa o que não é uma para uma; o contato que falta;
// - o cadastro achado: só o que mudou, comparando sem maiúsculas, máscara ou 55.
// O caminho inteiro (Asaas e painel falsos) está em tests/checkout-falhas.mjs, e contra o sandbox
// em tests/checkout-cadastro.mjs.
// Uso: node tests/cadastro.mts

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { CANAIS, PADRAO, casarComOPadrao, contatoQueFalta, itemDoLote, noPadrao, padraoDoCheckout, type Notificacao } from "../src/lib/checkout/notificacoes.ts";
import { mudancasNoCadastro } from "../src/lib/checkout/volta.ts";
import { dadosVazios } from "../src/lib/checkout/validacao.ts";

let falhas = 0;
function check(nome: string, ok: boolean, detalhe = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${detalhe ? ` (${detalhe})` : ""}`);
  if (!ok) falhas++;
}

// O padrão do painel --------------------------------------------------------------------------

const doPainel = path.join(import.meta.dirname, "..", "..", "ADSGATOR-PAINEL", "src", "lib", "asaas-notificacoes.ts");
if (fs.existsSync(doPainel)) {
  const painel = (await import(pathToFileURL(doPainel).href)) as { PADRAO: { evento: string; dias: number; canais: Record<string, boolean> }[]; CANAIS: readonly string[] };
  check("os canais são os mesmos do painel", JSON.stringify(painel.CANAIS) === JSON.stringify(CANAIS));
  const sem = (p: { evento: string; dias: number; canais: Record<string, boolean> }[]) => p.map(({ evento, dias, canais }) => ({ evento, dias, canais }));
  check("o padrão é o mesmo do painel, linha a linha", JSON.stringify(sem(painel.PADRAO)) === JSON.stringify(sem(PADRAO)));
} else {
  console.log("(sem o painel na pasta ao lado: a comparação com ele fica de fora)");
}

// Pix e cartão --------------------------------------------------------------------------------

const criada = (forma: "pix" | "cartao") => padraoDoCheckout(forma).find((l) => l.evento === "PAYMENT_CREATED")!.canais;
check(
  "Pix: cobrança criada ao cliente por e-mail, SMS e WhatsApp, e SMS ao Lucas",
  JSON.stringify(criada("pix")) ===
    JSON.stringify({ emailEnabledForCustomer: true, smsEnabledForCustomer: true, whatsappEnabledForCustomer: true, phoneCallEnabledForCustomer: false, emailEnabledForProvider: false, smsEnabledForProvider: true }),
);
check("cartão: cobrança criada só com o SMS ao Lucas", Object.entries(criada("cartao")).every(([c, v]) => v === (c === "smsEnabledForProvider")));
check(
  "Pix: o resto é igual ao cartão",
  JSON.stringify(padraoDoCheckout("pix").filter((l) => l.evento !== "PAYMENT_CREATED")) === JSON.stringify(PADRAO.filter((l) => l.evento !== "PAYMENT_CREATED")),
);

// Do jeito que o Asaas cria ao padrão ---------------------------------------------------------

// Como o cadastro nasce com e-mail e celular (sandbox, Fase 0, teste 2.1): e-mail e SMS do cliente
// nas 8, WhatsApp desligado, e-mail ao Lucas na vencida do dia e na paga; a linha digitável sem o
// campo do WhatsApp.
const comoNasce = (): Notificacao[] =>
  [
    ["PAYMENT_CREATED", 0],
    ["PAYMENT_DUEDATE_WARNING", 10],
    ["PAYMENT_DUEDATE_WARNING", 0],
    ["SEND_LINHA_DIGITAVEL", 0],
    ["PAYMENT_OVERDUE", 0],
    ["PAYMENT_OVERDUE", 7],
    ["PAYMENT_RECEIVED", 0],
    ["PAYMENT_UPDATED", 0],
  ].map(([event, scheduleOffset], i) => {
    const n: Notificacao = {
      id: `not_${i}`,
      event: event as string,
      scheduleOffset: scheduleOffset as number,
      enabled: true,
      emailEnabledForCustomer: true,
      smsEnabledForCustomer: true,
      whatsappEnabledForCustomer: false,
      phoneCallEnabledForCustomer: false,
      emailEnabledForProvider: (event === "PAYMENT_OVERDUE" && scheduleOffset === 0) || event === "PAYMENT_RECEIVED",
      smsEnabledForProvider: false,
    };
    if (event === "SEND_LINHA_DIGITAVEL") delete n.whatsappEnabledForCustomer;
    return n;
  });

for (const forma of ["pix", "cartao"] as const) {
  const padrao = padraoDoCheckout(forma);
  const r = casarComOPadrao(comoNasce(), padrao);
  check(`${forma}: casa as 8 de como o Asaas cria`, r.ok && r.pares.length === 8);
  if (!r.ok) continue;
  const lote = r.pares.map(itemDoLote);
  const offsets = lote.filter((i) => i.scheduleOffset !== undefined).map((i) => `${r.pares.find((p) => p.atual.id === i.id)!.atual.scheduleOffset}->${i.scheduleOffset}`);
  check(`${forma}: só dois offsets vão no lote (10 vira 15, 7 vira 1)`, offsets.sort().join(",") === "10->15,7->1", offsets.join(","));
  check(`${forma}: as 8 vão ligadas, cada uma com os canais da linha dela`, lote.every((i, k) => i.enabled && CANAIS.every((c) => i[c] === r.pares[k].padrao.canais[c])));
  // Depois de gravar, o cadastro fica como o lote: nada mais a mudar.
  const depois = r.pares.map((p, k) => ({ ...p, atual: { ...p.atual, ...lote[k], scheduleOffset: lote[k].scheduleOffset ?? p.atual.scheduleOffset } }));
  check(`${forma}: depois do lote, todas no padrão`, depois.every(noPadrao));
  check(`${forma}: antes do lote, alguma fora`, !r.pares.every(noPadrao));
}

// O cadastro do cartão (já no padrão) num Pix: só a cobrança criada fica fora.
{
  const r = casarComOPadrao(comoNasce(), PADRAO);
  if (r.ok) {
    const noCartao = r.pares.map((p) => ({ ...p, atual: { ...p.atual, ...itemDoLote(p), scheduleOffset: p.padrao.dias } }));
    const noPix = casarComOPadrao(noCartao.map((p) => p.atual), padraoDoCheckout("pix"));
    const fora = noPix.ok ? noPix.pares.filter((p) => !noPadrao(p)).map((p) => p.padrao.evento) : [];
    check("cadastro no padrão do cartão, num Pix: só a cobrança criada muda", fora.join() === "PAYMENT_CREATED", fora.join());
  }
}

const semUma = comoNasce().filter((n) => !(n.event === "PAYMENT_OVERDUE" && n.scheduleOffset === 7));
const r1 = casarComOPadrao(semUma, PADRAO);
check("falta uma: recusa e diz qual", !r1.ok && /PAYMENT_OVERDUE/.test(r1.motivo), r1.ok ? "" : r1.motivo);
const duasNoDia = comoNasce().map((n) => (n.event === "PAYMENT_DUEDATE_WARNING" ? { ...n, scheduleOffset: 0 } : n));
check("duas no dia e nenhuma antes: recusa", !casarComOPadrao(duasNoDia, PADRAO).ok);
const apagada = comoNasce().map((n, i) => (i === 0 ? { ...n, deleted: true } : n));
check("a apagada não conta", !casarComOPadrao(apagada, PADRAO).ok);

check("contato completo: nada falta", contatoQueFalta(padraoDoCheckout("pix"), { email: "a@b.com", mobilePhone: "19999990000" }).length === 0);
check("sem e-mail nem celular: falta os dois", contatoQueFalta(PADRAO, { email: "", mobilePhone: null }).join() === "e-mail,celular");

// O cadastro achado ---------------------------------------------------------------------------

const fonte = (extra: Partial<typeof dadosVazios>, semCnpj = true) => ({
  semCnpj,
  dados: {
    ...dadosVazios,
    whatsapp: "(19) 99999-0000",
    email: "Teste@Exemplo.com.br",
    cpf: "529.982.247-25",
    nome: "Pessoa de Teste",
    cep: "01001-000",
    endereco: "Praça da Sé",
    numero: "100",
    bairro: "Sé",
    cidade: "São Paulo",
    uf: "SP",
    ...extra,
  },
});
const doAsaas = {
  name: "Pessoa de Teste",
  email: "teste@exemplo.com.br",
  mobilePhone: "5519999990000",
  postalCode: "01001000",
  address: "Praça da Sé",
  addressNumber: "100",
  complement: null,
  province: "Sé",
  company: "Empresa Antiga",
};

const igual = mudancasNoCadastro(doAsaas, fonte({}));
check("igual (maiúsculas, máscara, 55 e null): nada muda, e o company do CPF não conta", Object.keys(igual.campos).length === 0, JSON.stringify(igual.campos));

const outro = mudancasNoCadastro(doAsaas, fonte({ email: "novo@exemplo.com.br", whatsapp: "(11) 98888-7777", complemento: "Sala 2" }));
check(
  "contato e complemento trocados: só eles vão, já no formato do Asaas",
  JSON.stringify(outro.campos) === JSON.stringify({ email: "novo@exemplo.com.br", mobilePhone: "11988887777", complement: "Sala 2" }),
  JSON.stringify(outro.campos),
);
check(
  "o antes guarda o valor do Asaas",
  JSON.stringify(outro.antes) === JSON.stringify({ email: "teste@exemplo.com.br", mobilePhone: "5519999990000", complement: "" }),
  JSON.stringify(outro.antes),
);

const semComplemento = mudancasNoCadastro({ ...doAsaas, complement: "Fundos" }, fonte({}));
check("complemento apagado na tela: vai vazio", JSON.stringify(semComplemento.campos) === JSON.stringify({ complement: "" }), JSON.stringify(semComplemento.campos));

const cnpj = mudancasNoCadastro(
  { ...doAsaas, name: "Empresa Antiga", company: "Empresa Antiga" },
  fonte({ cpf: "", cnpj: "11.222.333/0001-81", empresa: "Empresa Nova" }, false),
);
check(
  "CNPJ: a empresa nova troca o nome e o company",
  JSON.stringify(cnpj.campos) === JSON.stringify({ name: "Empresa Nova", company: "Empresa Nova" }),
  JSON.stringify(cnpj.campos),
);

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);

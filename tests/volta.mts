// O link de volta, a parte pura (src/lib/checkout/volta.ts; plano geral do painel, "Faixas da
// gestão", passo 3b.3), sem rede e sem banco:
// - esconder cada dado pelas regras do desenho (CNPJ, CPF, WhatsApp, e-mail, responsável, rua);
// - ler a contratação paga (a chave "documento"), o cadastro do Asaas (o responsável nas
//   observações, a cidade em cityName) e a ficha (só o contato);
// - escolher por grupo a primeira fonte completa, e o grupo sem fonte fica vazio;
// - juntar: "Está certo" usa o guardado e ignora o que veio do navegador; "Mudou" usa o digitado;
//   o grupo sem dado guardado precisa vir como mudado;
// - a atualização do Asaas só com os grupos que mudaram, e o responsável nas observações.
// O caminho inteiro (a tela, o sandbox e o painel) está em tests/checkout-volta.mjs.
// Uso: node tests/volta.mts

import { dadosVazios } from "../src/lib/checkout/validacao.ts";
import {
  cadastroParaOAsaas,
  daContratacao,
  daFicha,
  doAsaas,
  errosDosAbertos,
  escolherGuardados,
  esconder,
  esconderCnpj,
  esconderCpf,
  esconderEmail,
  esconderNome,
  esconderRua,
  esconderWhatsApp,
  gruposCompletos,
  juntar,
  lerMudou,
  observacoesComResponsavel,
} from "../src/lib/checkout/volta.ts";

let total = 0;
let falhas = 0;
function conta(nome: string, ok: boolean, detalhe = "") {
  total++;
  if (ok) return;
  falhas++;
  console.log(`FALHA ${nome}${detalhe ? ` (${detalhe})` : ""}`);
}
const igual = (nome: string, valor: unknown, esperado: unknown) =>
  conta(nome, JSON.stringify(valor) === JSON.stringify(esperado), `${JSON.stringify(valor)} != ${JSON.stringify(esperado)}`);

// Esconder.
igual("CNPJ: 2 primeiros e 6 últimos", esconderCnpj("11.222.333/0001-81"), "11.•••.•••/0001-81");
igual("CPF: só os 4 últimos", esconderCpf("529.982.247-25"), "•••.•••.•47-25");
igual("WhatsApp celular: DDD, o 9 e os 4 últimos", esconderWhatsApp("(11) 98765-4321"), "(11) 9••••-4321");
igual("WhatsApp fixo: DDD e os 4 últimos", esconderWhatsApp("(11) 3456-7890"), "(11) ••••-7890");
igual("e-mail: 2 letras e o domínio", esconderEmail("marina@exemplo.com"), "ma•••@exemplo.com");
igual("e-mail curto: 1 letra", esconderEmail("ab@exemplo.com"), "a•••@exemplo.com");
igual("responsável: primeiro nome e inicial", esconderNome("Marina Dias Souza"), "Marina D•••••");
igual("responsável: pula o 'de'", esconderNome("Marina de Souza"), "Marina S•••••");
igual("rua: só o começo e o número escondido", esconderRua("Rua das Flores"), "Rua d•••, nº •••");
igual("rua de uma palavra", esconderRua("Alameda"), "Alam•••, nº •••");

// As fontes.
const contratacao = {
  whatsapp: "(11) 98765-4321", email: "marina@exemplo.com", documento: "11222333000181", empresa: "Padaria Exemplo",
  nome: "Marina Dias", cep: "01001-000", endereco: "Praça da Sé", numero: "100", complemento: "sala 2", bairro: "Sé",
  cidade: "São Paulo", uf: "SP", indicacao: "João",
};
const daPaga = daContratacao(contratacao);
igual("contratação: o documento de 14 dígitos vai no CNPJ", [daPaga.semCnpj, daPaga.dados.cnpj, daPaga.dados.cpf], [false, "11.222.333/0001-81", ""]);
igual("contratação: os três grupos completos", gruposCompletos(daPaga), ["contato", "empresa", "endereco"]);
const comCpf = daContratacao({ ...contratacao, documento: "52998224725", empresa: "" });
igual("contratação: o documento de 11 dígitos vai no CPF", [comCpf.semCnpj, comCpf.dados.cpf], [true, "529.982.247-25"]);
igual("contratação sem documento: a Empresa fica incompleta", gruposCompletos(daContratacao({ ...contratacao, documento: "" })), ["contato", "endereco"]);

const asaas = doAsaas({
  name: "Padaria Exemplo", company: "Padaria Exemplo", cpfCnpj: "11222333000181", email: "marina@exemplo.com",
  mobilePhone: "5511987654321", postalCode: "01001000", address: "Praça da Sé", addressNumber: "100", complement: null,
  province: "Sé", cityName: "São Paulo", state: "SP", observations: "Responsável: Marina Dias · Cadastro pelo checkout",
});
igual("Asaas: o responsável das observações", asaas.dados.nome, "Marina Dias");
igual("Asaas: o telefone sem o 55 e a cidade de cityName", [asaas.dados.whatsapp, asaas.dados.cidade, asaas.dados.uf], ["(11) 98765-4321", "São Paulo", "SP"]);
igual("Asaas: completo", gruposCompletos(asaas), ["contato", "empresa", "endereco"]);
const asaasSemResponsavel = doAsaas({ name: "Padaria", cpfCnpj: "11222333000181", observations: "" });
igual("Asaas sem o responsável, o contato e o endereço: nenhum grupo completo", gruposCompletos(asaasSemResponsavel), []);
const asaasCpf = doAsaas({ name: "Marina Dias", cpfCnpj: "52998224725" });
igual("Asaas com CPF: o nome é o do cadastro e não há empresa", [asaasCpf.semCnpj, asaasCpf.dados.nome, asaasCpf.dados.empresa], [true, "Marina Dias", ""]);

// Escolher por grupo.
const soFicha = escolherGuardados([asaasSemResponsavel, daFicha({ email: "ficha@exemplo.com", telefone: "11912345678" })]);
igual("sem contratação e com o Asaas pela metade: o Contato da ficha, o resto aberto", soFicha.completos, ["contato"]);
igual("o contato da ficha", soFicha.dados.email, "ficha@exemplo.com");
const nada = escolherGuardados([]);
igual("sem nada guardado: todos os grupos abertos", nada.completos, []);
const misto = escolherGuardados([daContratacao({ ...contratacao, numero: "" }), asaas]);
igual("contratação sem o número: o Endereço vem do Asaas", [misto.completos, misto.dados.numero, misto.dados.indicacao], [["contato", "empresa", "endereco"], "100", "João"]);

// Esconder o guardado: nada completo vai ao navegador.
const guardados = escolherGuardados([daPaga]);
const vistos = esconder(guardados);
const visto = JSON.stringify(vistos);
for (const completo of ["11222333000181", "11.222.333/0001-81", "98765-4321", "987654321", "marina@exemplo.com", "Marina Dias", "Praça da Sé", "100", "01001"])
  conta(`escondido: sem "${completo}"`, !visto.includes(completo), visto);
igual("escondido: a empresa por inteiro, o bairro e a cidade", [vistos.empresa?.nome, vistos.endereco?.bairro, vistos.endereco?.cidade], ["Padaria Exemplo", "Sé", "São Paulo/SP"]);
igual("escondido: o grupo vazio vai como null", esconder(soFicha).empresa, null);

// Juntar.
const adulterado = { ...dadosVazios, whatsapp: "(21) 90000-0000", email: "outro@exemplo.com", cnpj: "00.000.000/0001-91", empresa: "Outra", nome: "Outra Pessoa", cep: "20040-002", endereco: "Rua Nova", numero: "5", bairro: "Centro", cidade: "Rio de Janeiro", uf: "RJ" };
const certo = juntar(guardados, adulterado, true, []);
igual("Está certo: usa o guardado e ignora o corpo", [certo?.dados.email, certo?.dados.cnpj, certo?.dados.cep, certo?.semCnpj], ["marina@exemplo.com", "11.222.333/0001-81", "01001-000", false]);
const mudouEndereco = juntar(guardados, adulterado, true, ["endereco"]);
igual("Mudou o endereço: o digitado só no endereço", [mudouEndereco?.dados.cep, mudouEndereco?.dados.email, mudouEndereco?.semCnpj], ["20040-002", "marina@exemplo.com", false]);
const mudouEmpresa = juntar(guardados, { ...adulterado, cpf: "529.982.247-25" }, true, ["empresa"]);
igual("Mudou a empresa para CPF", [mudouEmpresa?.semCnpj, mudouEmpresa?.dados.cpf], [true, "529.982.247-25"]);
igual("a indicação é a guardada", mudouEmpresa?.dados.indicacao, "João");
igual("grupo sem dado guardado e não mudado: recusa", juntar(soFicha, adulterado, false, ["empresa"]), null);
conta("grupo sem dado guardado, vindo como mudado: aceita", juntar(soFicha, adulterado, false, ["empresa", "endereco"]) !== null);
igual("lerMudou: só os grupos, sem repetir", lerMudou(["endereco", "x", "contato", "endereco"]), ["contato", "endereco"]);
igual("lerMudou: sem a lista, null", lerMudou(undefined), null);
igual("os erros da tela: só dos grupos abertos e do cartão", Object.keys(errosDosAbertos({ email: "a", cep: "b", "cartao-numero": "c" }, ["endereco"])), ["cep", "cartao-numero"]);

// O Asaas.
igual("Asaas: nada mudou, nada a mandar", cadastroParaOAsaas(guardados, []), {});
igual(
  "Asaas: o endereço novo, com o complemento vazio",
  mudouEndereco && cadastroParaOAsaas(mudouEndereco, ["endereco"]),
  { postalCode: "20040002", address: "Rua Nova", addressNumber: "5", complement: "", province: "Centro" },
);
igual("Asaas: a empresa trocada para CPF", mudouEmpresa && cadastroParaOAsaas(mudouEmpresa, ["empresa"]), { cpfCnpj: "52998224725", name: "Outra Pessoa", company: "" });
igual(
  "observações: troca o responsável e mantém o resto",
  observacoesComResponsavel("Responsável: Marina Dias · Indicado por: João · Cadastro pelo checkout", "Ana Lima"),
  "Responsável: Ana Lima · Indicado por: João · Cadastro pelo checkout",
);
igual("observações sem o responsável: entra na frente", observacoesComResponsavel("Cliente desde 2024", "Ana Lima"), "Responsável: Ana Lima · Cliente desde 2024");
igual("observações vazias", observacoesComResponsavel("", "Ana Lima"), "Responsável: Ana Lima");

console.log(`\n${total - falhas} de ${total} passaram.`);
process.exit(falhas ? 1 : 0);

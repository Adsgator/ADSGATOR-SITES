// O link de volta, para quem já foi cliente (plano geral do painel, "Faixas da gestão",
// passo 3b; decisões do Lucas, 2026-11-29). O checkout mostra os dados guardados em parte,
// em três grupos (Contato, Empresa, Endereço), e a pessoa diz "Está certo" ou "Mudou" em
// cada um. O valor completo nunca vai ao navegador: a página manda só o escondido, e o
// servidor relê os dados guardados na hora de contratar.
//
// Aqui fica o que é puro (sem rede): ler os dados guardados de cada fonte, escolher por
// grupo, esconder, juntar com o que mudou e montar a atualização do cadastro do Asaas.
// Quem busca as fontes é o servidor (guardados.ts). O teste roda direto no Node
// (tests/volta.mts), por isso as importações levam ".ts".

import { mascaraCep, mascaraCnpj, mascaraCpf, mascaraWhatsApp, soDigitos } from "./campos.ts";
import { cartaoVazio, dadosVazios, validarDados, type Dados } from "./validacao.ts";

export type Grupo = "contato" | "empresa" | "endereco";
export const GRUPOS: readonly Grupo[] = ["contato", "empresa", "endereco"];

/** Os campos de cada grupo (os ids da tela). A indicação não é de grupo: fica a guardada. */
export const camposDoGrupo: Record<Grupo, readonly (keyof Dados)[]> = {
  contato: ["whatsapp", "email"],
  empresa: ["cnpj", "cpf", "empresa", "nome"],
  endereco: ["cep", "endereco", "numero", "complemento", "bairro", "cidade", "uf"],
};

const grupoDoCampo = (campo: string) => GRUPOS.find((g) => (camposDoGrupo[g] as readonly string[]).includes(campo));

/** Dados no formato da tela, com o CPF ou o CNPJ no campo dele. */
export type Fonte = { dados: Dados; semCnpj: boolean };

const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** O telefone sem o 55 do país, quando vier com ele. */
function telefoneNacional(v: unknown) {
  const d = soDigitos(txt(v));
  return d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
}

function comDocumento(documento: string, dados: Omit<Dados, "cnpj" | "cpf">): Fonte {
  const semCnpj = documento.length === 11;
  return {
    semCnpj,
    dados: { ...dados, cnpj: semCnpj ? "" : mascaraCnpj(documento), cpf: semCnpj ? mascaraCpf(documento) : "" },
  };
}

/** Os dados da última contratação paga, como o checkout gravou (o CPF ou o CNPJ na chave
 * "documento", só os dígitos; 11 é CPF, 14 é CNPJ). */
export function daContratacao(d: Record<string, unknown>): Fonte {
  return comDocumento(soDigitos(txt(d.documento)), {
    whatsapp: mascaraWhatsApp(telefoneNacional(d.whatsapp)),
    email: txt(d.email),
    empresa: txt(d.empresa),
    nome: txt(d.nome),
    cep: mascaraCep(txt(d.cep)),
    endereco: txt(d.endereco),
    numero: txt(d.numero),
    complemento: txt(d.complemento),
    bairro: txt(d.bairro),
    cidade: txt(d.cidade),
    uf: txt(d.uf).toUpperCase(),
    indicacao: txt(d.indicacao),
  });
}

/** O que o GET /v3/customers/{id} do Asaas devolve e interessa aqui (conferido no sandbox em
 * 2026-11-30: a cidade vem em cityName e o estado em state, tirados do CEP). */
export type CadastroDoAsaas = {
  name?: string | null;
  company?: string | null;
  cpfCnpj?: string | null;
  email?: string | null;
  mobilePhone?: string | null;
  phone?: string | null;
  postalCode?: string | null;
  address?: string | null;
  addressNumber?: string | null;
  complement?: string | null;
  province?: string | null;
  cityName?: string | null;
  state?: string | null;
  observations?: string | null;
};

/** No cliente com CNPJ, o Asaas guarda o responsável só nas observações ("Responsável: ..."). */
export const responsavelDasObservacoes = (obs: string) => obs.match(/Responsável:\s*([^·\n]+)/)?.[1]?.trim() ?? "";

/** Os dados do cadastro do Asaas (quem é de antes do checkout, ou sem a contratação paga). */
export function doAsaas(c: CadastroDoAsaas): Fonte {
  const documento = soDigitos(txt(c.cpfCnpj));
  const semCnpj = documento.length === 11;
  return comDocumento(documento, {
    whatsapp: mascaraWhatsApp(telefoneNacional(c.mobilePhone) || telefoneNacional(c.phone)),
    email: txt(c.email),
    empresa: semCnpj ? "" : txt(c.company) || txt(c.name),
    nome: semCnpj ? txt(c.name) : responsavelDasObservacoes(txt(c.observations)),
    cep: mascaraCep(txt(c.postalCode)),
    endereco: txt(c.address),
    numero: txt(c.addressNumber),
    complemento: txt(c.complement),
    bairro: txt(c.province),
    cidade: txt(c.cityName),
    uf: txt(c.state).toUpperCase(),
    indicacao: "",
  });
}

/** O e-mail e o telefone da ficha do painel: só servem para o Contato, por último. */
export function daFicha(c: { email?: unknown; telefone?: unknown }): Fonte {
  return comDocumento("", {
    ...dadosVazios,
    whatsapp: mascaraWhatsApp(telefoneNacional(c.telefone)),
    email: txt(c.email),
  });
}

/** Os grupos que passam nas mesmas checagens do checkout (validarDados). */
export function gruposCompletos(f: Fonte): Grupo[] {
  const comErro = new Set(Object.keys(validarDados(f.dados, cartaoVazio, f.semCnpj, "pix")).map(grupoDoCampo));
  return GRUPOS.filter((g) => !comErro.has(g));
}

export type Guardados = Fonte & { completos: Grupo[] };

/** Os dados guardados, grupo a grupo, da primeira fonte em que o grupo está completo. O grupo
 * que nenhuma fonte tem completo fica vazio, e a tela o abre para preencher. */
export function escolherGuardados(fontes: Fonte[]): Guardados {
  const dados: Dados = { ...dadosVazios };
  let semCnpj = false;
  const completos: Grupo[] = [];
  for (const g of GRUPOS) {
    const f = fontes.find((x) => gruposCompletos(x).includes(g));
    if (!f) continue;
    for (const campo of camposDoGrupo[g]) dados[campo] = f.dados[campo];
    if (g === "empresa") semCnpj = f.semCnpj;
    completos.push(g);
  }
  dados.indicacao = fontes.find((x) => x.dados.indicacao)?.dados.indicacao ?? "";
  return { dados, semCnpj, completos };
}

// --- Esconder (as regras do desenho autorizado, 2026-11-29) ---

const P = "•••";

/** O DDD e os 4 últimos; no celular, o 9 da frente também (não diz nada). */
export function esconderWhatsApp(v: string) {
  const d = soDigitos(v);
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d[2]}••••-${d.slice(-4)}` : `(${d.slice(0, 2)}) ••••-${d.slice(-4)}`;
}

/** As 2 primeiras letras e o domínio (1 letra, se o nome for curto). */
export function esconderEmail(v: string) {
  const i = v.lastIndexOf("@");
  const nome = v.slice(0, i);
  return `${nome.slice(0, nome.length > 2 ? 2 : 1)}${P}@${v.slice(i + 1)}`;
}

/** Os 2 primeiros e os 6 últimos dígitos. */
export function esconderCnpj(v: string) {
  const d = soDigitos(v);
  return `${d.slice(0, 2)}.${P}.${P}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
}

/** Só os 4 últimos dígitos. */
export function esconderCpf(v: string) {
  const d = soDigitos(v);
  return `${P}.${P}.•${d.slice(7, 9)}-${d.slice(9, 11)}`;
}

/** O primeiro nome e a inicial do sobrenome (pulando "de", "da", "dos"...). */
export function esconderNome(v: string) {
  const [primeiro, ...resto] = v.trim().split(/\s+/);
  const sobrenome = resto.find((p) => !/^(d[aeo]s?|e)$/i.test(p));
  return sobrenome ? `${primeiro} ${sobrenome[0].toUpperCase()}•••••` : primeiro;
}

/** A rua só no começo (a primeira palavra e a inicial da segunda) e o número escondido. */
export function esconderRua(v: string) {
  const [primeira, segunda] = v.trim().split(/\s+/);
  const comeco = segunda ? `${primeira} ${segunda[0]}${P}` : `${primeira.slice(0, 4)}${P}`;
  return `${comeco}, nº ${P}`;
}

/** O que vai ao navegador: só o escondido, e null no grupo que não está guardado. */
export type Vistos = {
  contato: { whatsapp: string; email: string } | null;
  empresa: { nome: string; tipo: "cnpj" | "cpf"; documento: string; responsavel: string } | null;
  endereco: { rua: string; bairro: string; cidade: string } | null;
};

export function esconder(g: Guardados): Vistos {
  const d = g.dados;
  const tem = (x: Grupo) => g.completos.includes(x);
  return {
    contato: tem("contato") ? { whatsapp: esconderWhatsApp(d.whatsapp), email: esconderEmail(d.email) } : null,
    empresa: tem("empresa")
      ? {
          // O nome da empresa vai por inteiro: o link já mostra hoje.
          nome: g.semCnpj ? "" : d.empresa,
          tipo: g.semCnpj ? "cpf" : "cnpj",
          documento: g.semCnpj ? esconderCpf(d.cpf) : esconderCnpj(d.cnpj),
          responsavel: esconderNome(d.nome),
        }
      : null,
    endereco: tem("endereco") ? { rua: esconderRua(d.endereco), bairro: d.bairro, cidade: `${d.cidade}/${d.uf}` } : null,
  };
}

// --- Juntar o guardado com o que mudou (no servidor) ---

/** A lista "mudou" do pedido, sem confiar: só os nomes de grupo, sem repetir. null se não veio. */
export function lerMudou(v: unknown): Grupo[] | null {
  if (!Array.isArray(v)) return null;
  return GRUPOS.filter((g) => v.includes(g));
}

/**
 * Os dados da contratação: nos grupos "Está certo", o guardado (o que veio do navegador é
 * ignorado); nos que mudaram, o que a pessoa digitou. null quando um grupo sem dado guardado
 * não veio como mudado (a página estava desatualizada, ou o pedido foi alterado).
 */
export function juntar(g: Guardados, recebidos: Dados, semCnpjRecebido: boolean, mudou: Grupo[]): Fonte | null {
  if (GRUPOS.some((x) => !mudou.includes(x) && !g.completos.includes(x))) return null;
  const dados: Dados = { ...recebidos, indicacao: g.dados.indicacao };
  for (const x of GRUPOS) {
    if (mudou.includes(x)) continue;
    for (const campo of camposDoGrupo[x]) dados[campo] = g.dados[campo];
  }
  return { dados, semCnpj: mudou.includes("empresa") ? semCnpjRecebido : g.semCnpj };
}

/** Os erros que a tela mostra: os dos grupos abertos e os do cartão. */
export function errosDosAbertos(erros: Record<string, string>, abertos: Grupo[]) {
  return Object.fromEntries(
    Object.entries(erros).filter(([campo]) => {
      const g = grupoDoCampo(campo);
      return !g || abertos.includes(g);
    }),
  );
}

// --- O cadastro do Asaas (decisão B1: o mesmo cadastro, atualizado) ---

/** Os campos do PUT /v3/customers/{id}, só dos grupos que mudaram. O complemento vai mesmo
 * vazio: com o endereço novo, o de antes não vale (o Asaas apaga com ""; sandbox, 2026-11-30). */
export function cadastroParaOAsaas(f: Fonte, grupos: Grupo[]) {
  const d = f.dados;
  const c: Record<string, string> = {};
  if (grupos.includes("contato")) {
    c.email = d.email;
    c.mobilePhone = soDigitos(d.whatsapp);
  }
  if (grupos.includes("empresa")) {
    c.cpfCnpj = soDigitos(f.semCnpj ? d.cpf : d.cnpj);
    c.name = f.semCnpj ? d.nome : d.empresa;
    c.company = f.semCnpj ? "" : d.empresa;
  }
  if (grupos.includes("endereco")) {
    c.postalCode = soDigitos(d.cep);
    c.address = d.endereco;
    c.addressNumber = d.numero;
    c.complement = d.complemento;
    c.province = d.bairro;
  }
  return c;
}

/** Os campos que o checkout confere no cadastro achado pelo documento (plano da cobrança, Fase 2,
 * decisão 5): o contato, o endereço e a empresa. O documento é o mesmo (foi por ele que achou), e
 * as observações ficam como estão. */
export type CampoDoCadastro = "email" | "mobilePhone" | "postalCode" | "address" | "addressNumber" | "complement" | "province" | "name" | "company";

/** Cada campo como dá para comparar: o e-mail sem maiúsculas, o telefone e o CEP só com os
 * dígitos (o telefone sem o 55), o vazio e o null iguais. */
function comparavel(campo: CampoDoCadastro, v: unknown) {
  if (campo === "email") return txt(v).toLowerCase();
  if (campo === "mobilePhone") return telefoneNacional(v);
  if (campo === "postalCode") return soDigitos(txt(v));
  return txt(v);
}

/**
 * O que a pessoa digitou e o cadastro achado não tem, campo a campo: `campos` vai no
 * PUT /v3/customers/{id} (só o que mudou) e `antes` guarda o valor do Asaas, para o aviso ao
 * Lucas. A empresa é o nome do cadastro (no CNPJ, também o `company`); no CPF, o nome é o da
 * pessoa, como no cadastro novo. O complemento vazio apaga o de antes (o Asaas apaga com "").
 */
export function mudancasNoCadastro(atual: CadastroDoAsaas, f: Fonte) {
  const d = f.dados;
  const desejado: Partial<Record<CampoDoCadastro, string>> = {
    email: d.email,
    mobilePhone: soDigitos(d.whatsapp),
    postalCode: soDigitos(d.cep),
    address: d.endereco,
    addressNumber: d.numero,
    complement: d.complemento,
    province: d.bairro,
    name: f.semCnpj ? d.nome : d.empresa,
    ...(f.semCnpj ? {} : { company: d.empresa }),
  };
  const campos: Partial<Record<CampoDoCadastro, string>> = {};
  const antes: Partial<Record<CampoDoCadastro, string>> = {};
  for (const [campo, valor] of Object.entries(desejado) as [CampoDoCadastro, string][]) {
    if (comparavel(campo, atual[campo]) === comparavel(campo, valor)) continue;
    campos[campo] = valor;
    antes[campo] = txt(atual[campo]);
  }
  return { campos, antes };
}

/** As observações com o responsável novo, sem perder o resto do que está escrito lá. */
export function observacoesComResponsavel(obs: string, nome: string) {
  const linha = `Responsável: ${nome}`;
  if (/Responsável:/.test(obs)) return obs.replace(/Responsável:[^·\n]*?(?=\s*·|\n|$)/, linha);
  return obs.trim() ? `${linha} · ${obs.trim()}` : linha;
}

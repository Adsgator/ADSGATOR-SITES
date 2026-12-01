"use client";

import { useMemo, useState } from "react";
import { LockIcon } from "lucide-react";

import { cnpjValido, mascaraCep, mascaraCnpj, soDigitos } from "@/lib/checkout/campos";
import { dataCurta, montarPedido, reais, valorDaParcela, type Forma } from "@/lib/checkout/pedido";
import type { RespostaDaContratacao } from "@/lib/checkout/contratacao";
import type { Gestao } from "@/lib/checkout/gestao";
import { cartaoVazio, dadosVazios, validarDados, type Cartao, type Dados } from "@/lib/checkout/validacao";
import { camposDoGrupo, errosDosAbertos, GRUPOS, type Grupo, type Vistos } from "@/lib/checkout/volta";

import { Campo, estiloDoCampo, Seletor } from "./campo";
import { CamposDaEmpresa, CamposDoContato, CamposDoEndereco, type Consulta } from "./campos-dos-dados";
import { GrupoDeVolta } from "./grupo-de-volta";
import { JanelaDeAceite } from "./janela-de-aceite";
import { CamposDoCartao, EscolhaDaForma } from "./pagamento";
import { ConteudoDaFaixa, Faixa } from "./faixa";
import { TelaDoResultado } from "./resultado";
import { ResumoDoPedido } from "./resumo";

/** Ordem dos campos na tela, para levar ao primeiro erro. */
const ordemDosCampos = [
  "whatsapp", "email", "cnpj", "cpf", "empresa", "nome", "cep", "numero", "endereco",
  "bairro", "cidade", "uf", "cartao-numero", "cartao-nome", "cartao-validade", "cartao-codigo",
];

export function FormularioDoCheckout({
  codigo,
  escolhidos,
  gestao,
  jaTemAds = false,
  deVolta,
}: {
  codigo: string;
  escolhidos: string[];
  /** A gestão do Google Ads que veio no link (só mostra: o servidor lê do link de novo). */
  gestao: Gestao | null;
  /** O combo por já ter o Google Ads, marcado pelo painel no link (só mostra: o servidor relê). */
  jaTemAds?: boolean;
  /** Só no link de volta: os dados guardados, escondidos (o servidor relê os completos). */
  deVolta?: Vistos;
}) {
  // O cartão vem escolhido, e o preço dele é a referência; o Pix aparece como
  // a forma mais barata (Lucas, 2026-11-21).
  const [forma, setForma] = useState<Forma>("cartao");
  const [parcelasEscolhidas, setParcelas] = useState(12);
  const [semCnpj, setSemCnpj] = useState(false);
  const [dados, setDados] = useState<Dados>(dadosVazios);
  const [cartao, setCartao] = useState<Cartao>(cartaoVazio);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [tentou, setTentou] = useState(false);
  const [consultaCnpj, setConsultaCnpj] = useState<Consulta>("parada");
  const [consultaCep, setConsultaCep] = useState<Consulta>("parada");
  const [janela, setJanela] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erroDoEnvio, setErroDoEnvio] = useState<string | null>(null);
  const [resposta, setResposta] = useState<Extract<RespostaDaContratacao, { ok: true }> | null>(null);
  // Link de volta: os grupos em que a pessoa escolheu "Mudou".
  const [mudou, setMudou] = useState<Grupo[]>([]);
  const abertosCom = (m: Grupo[]) => GRUPOS.filter((g) => !deVolta || !deVolta[g] || m.includes(g));
  const abertos = abertosCom(mudou);

  /** As checagens de hoje; no link de volta, só nos grupos abertos (o resto é o guardado). */
  const validar = (d: Dados, c: Cartao, sem: boolean, f: Forma, m = mudou) =>
    deVolta ? errosDosAbertos(validarDados(d, c, sem, f), abertosCom(m)) : validarDados(d, c, sem, f);

  const pedido = useMemo(() => montarPedido(escolhidos, forma, gestao, jaTemAds), [escolhidos, forma, gestao, jaTemAds]);
  const noCartao = useMemo(() => montarPedido(escolhidos, "cartao", gestao, jaTemAds), [escolhidos, gestao, jaTemAds]);
  const noPix = useMemo(() => montarPedido(escolhidos, "pix", gestao, jaTemAds), [escolhidos, gestao, jaTemAds]);
  const economiaNoPix = noCartao.totalHoje - noPix.totalHoje;
  const parcelas = Math.min(parcelasEscolhidas, pedido.maxParcelas);

  function escolherForma(f: Forma) {
    setForma(f);
    if (tentou) setErros(validar(dados, cartao, semCnpj, f));
  }

  function mudarDados(campo: keyof Dados, valor: string) {
    const novos = { ...dados, [campo]: valor };
    setDados(novos);
    if (tentou) setErros(validar(novos, cartao, semCnpj, forma));
  }

  /** "Mudou" abre o grupo com os campos vazios; "Manter o de antes" fecha e limpa. */
  function mudarGrupo(g: Grupo, aberto: boolean) {
    const m = aberto ? [...mudou, g] : mudou.filter((x) => x !== g);
    const novos = { ...dados, ...Object.fromEntries(camposDoGrupo[g].map((c) => [c, ""])) };
    const sem = g === "empresa" ? false : semCnpj;
    setMudou(m);
    setDados(novos);
    setSemCnpj(sem);
    if (tentou) setErros(validar(novos, cartao, sem, forma, m));
  }

  function mudarCartao(campo: keyof Cartao, valor: string) {
    const novo = { ...cartao, [campo]: valor };
    setCartao(novo);
    if (tentou) setErros(validar(dados, novo, semCnpj, forma));
  }

  async function buscarCep(cep: string, base: Dados) {
    setConsultaCep("buscando");
    try {
      const r = await fetch(`/consulta/cep/${cep}`);
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { endereco: string; bairro: string; cidade: string; uf: string };
      const novos = {
        ...base,
        endereco: j.endereco || base.endereco,
        bairro: j.bairro || base.bairro,
        cidade: j.cidade || base.cidade,
        uf: j.uf || base.uf,
      };
      setDados(novos);
      setConsultaCep("achou");
      if (tentou) setErros(validar(novos, cartao, semCnpj, forma));
    } catch {
      setConsultaCep("falhou");
    }
  }

  async function aoDigitarCep(valor: string) {
    const novos = { ...dados, cep: mascaraCep(valor) };
    setDados(novos);
    if (soDigitos(valor).length === 8) await buscarCep(soDigitos(valor), novos);
    else setConsultaCep("parada");
  }

  async function aoDigitarCnpj(valor: string) {
    const cnpj = mascaraCnpj(valor);
    const novos = { ...dados, cnpj };
    setDados(novos);
    if (!cnpjValido(cnpj)) {
      setConsultaCnpj("parada");
      return;
    }
    setConsultaCnpj("buscando");
    try {
      const r = await fetch(`/consulta/cnpj/${soDigitos(cnpj)}`);
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { empresa: string; cep: string; numero: string };
      const preenchidos = {
        ...novos,
        empresa: novos.empresa || j.empresa,
        numero: novos.numero || j.numero,
        cep: novos.cep || mascaraCep(j.cep),
      };
      setDados(preenchidos);
      setConsultaCnpj("achou");
      if (!novos.cep && j.cep.length === 8) await buscarCep(j.cep, preenchidos);
    } catch {
      setConsultaCnpj("falhou");
    }
  }

  function levarAoPrimeiroErro(e: Record<string, string>) {
    const primeiro = ordemDosCampos.find((c) => e[c]);
    if (!primeiro) return false;
    const el = document.getElementById(primeiro);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
    return true;
  }

  function aoClicarEmContratar() {
    setTentou(true);
    setErroDoEnvio(null);
    const e = validar(dados, cartao, semCnpj, forma);
    setErros(e);
    if (!levarAoPrimeiroErro(e)) setJanela(true);
  }

  async function aoContratar() {
    if (enviando) return;
    setEnviando(true);
    setErroDoEnvio(null);
    try {
      const r = await fetch("/contratar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          codigo,
          forma,
          parcelas,
          semCnpj,
          dados,
          cartao: forma === "cartao" ? cartao : cartaoVazio,
          aceite: true,
          ...(deVolta ? { mudou: abertos } : {}),
        }),
      });
      const j = (await r.json()) as RespostaDaContratacao;
      if (!j.ok) {
        setErroDoEnvio(j.erro);
        if (j.campos) {
          setErros(j.campos);
          setJanela(false);
          levarAoPrimeiroErro(j.campos);
        }
        return;
      }
      setJanela(false);
      setResposta(j);
      window.scrollTo({ top: 0 });
    } catch {
      setErroDoEnvio(
        "A conexão caiu antes da resposta. Para não cobrar duas vezes, fale com a gente no WhatsApp antes de tentar de novo.",
      );
    } finally {
      setEnviando(false);
    }
  }

  if (resposta) {
    // No link de volta com o contato guardado, o e-mail aparece escondido, como na tela.
    const email = deVolta?.contato && !abertos.includes("contato") ? deVolta.contato.email : dados.email.trim();
    return <TelaDoResultado resposta={resposta} contexto={{ tipo: "contratacao", email }} />;
  }

  const campos = { dados, erros, aoMudar: mudarDados };
  const camposDaEmpresa = (
    <CamposDaEmpresa {...campos} semCnpj={semCnpj} aoMudarSemCnpj={setSemCnpj} consultaCnpj={consultaCnpj} aoDigitarCnpj={aoDigitarCnpj} />
  );
  const camposDoEndereco = <CamposDoEndereco {...campos} consultaCep={consultaCep} aoDigitarCep={aoDigitarCep} />;

  const cartaoDaSecao = "rounded-2xl border bg-card p-5 shadow-sm sm:p-7";

  return (
    <>
      {deVolta ? (
        <Faixa
          rotulo="Contratação"
          titulo={
            <>
              Que bom ter você <span className="highlight">de volta</span>
            </>
          }
        />
      ) : (
        <Faixa
          rotulo="Contratação"
          titulo={
            <>
              Falta pouco para <span className="highlight">começar</span>
            </>
          }
          texto="Confira o que foi combinado, preencha os seus dados e escolha como pagar."
        />
      )}
      <ConteudoDaFaixa>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8">
          {/* O pedido: em cima no celular, ao lado no computador. Um cartão só com os
              serviços, os preços e quando cada mensalidade começa, sem repetir numa
              seção à parte (Lucas, 2026-11-21). */}
          <aside className="lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1 lg:self-start" aria-label="Seu pedido">
            <ResumoDoPedido
              titulo={deVolta ? "O que foi combinado" : undefined}
              pedido={pedido}
              forma={forma}
              parcelas={parcelas}
              economiaNoPix={economiaNoPix}
              aoEscolherPix={() => escolherForma("pix")}
            />
          </aside>

          <div className="space-y-6 lg:col-start-1">
            {/* Dados */}
            {deVolta ? (
              <DadosDeVolta
                vistos={deVolta}
                abertos={abertos}
                aoMudarGrupo={mudarGrupo}
                className={cartaoDaSecao}
                contato={<CamposDoContato {...campos} />}
                empresa={camposDaEmpresa}
                endereco={camposDoEndereco}
              />
            ) : (
              <section aria-labelledby="titulo-dados" className={cartaoDaSecao}>
                <h2 id="titulo-dados" className="text-lg font-semibold">
                  Seus dados
                </h2>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <CamposDoContato {...campos} />
                  {camposDaEmpresa}
                </div>
  
                <h3 className="mt-7 text-sm font-semibold">Endereço</h3>
                <div className="mt-3 grid gap-4 sm:grid-cols-6">{camposDoEndereco}</div>
  
                <Campo id="indicacao" rotulo="Alguém indicou você? (opcional)" className="mt-7" ajuda="O nome de quem indicou, para a gente agradecer.">
                  <input
                    id="indicacao"
                    value={dados.indicacao}
                    onChange={(e) => mudarDados("indicacao", e.target.value)}
                    className={estiloDoCampo}
                  />
                </Campo>
              </section>
            )}

            {/* Pagamento */}
            <section aria-labelledby="titulo-pagamento" className={cartaoDaSecao}>
              <h2 id="titulo-pagamento" className="text-lg font-semibold">
                Pagamento
              </h2>
              <EscolhaDaForma
                forma={forma}
                aoEscolher={escolherForma}
                economiaNoPix={economiaNoPix}
                descricao={{
                  pix: `${reais(noPix.totalHoje)} à vista · vence em ${dataCurta(noPix.vencimento)}`,
                  cartao:
                    noCartao.maxParcelas > 1
                      ? `até ${noCartao.maxParcelas}x de ${reais(valorDaParcela(noCartao.totalHoje, noCartao.maxParcelas))} sem juros`
                      : reais(noCartao.totalHoje),
                }}
              />

              {forma === "pix" ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  O QR Code e o código para copiar aparecem logo depois de você contratar.
                  {pedido.hoje.some((l) => l.mensal) &&
                    ` As próximas mensalidades chegam por e-mail, com o Pix para pagar, todo dia ${pedido.diaDaRenovacao}.`}
                </p>
              ) : (
                <div className="mt-5 grid gap-4 sm:grid-cols-6">
                  <CamposDoCartao cartao={cartao} erros={erros} aoMudar={mudarCartao} />
                  {pedido.maxParcelas > 1 && (
                    <Campo id="parcelas" rotulo="Parcelas" className="sm:col-span-6">
                      <Seletor id="parcelas" value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))}>
                        {Array.from({ length: pedido.maxParcelas }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n === 1 ? `À vista, ${reais(pedido.totalHoje)}` : `${n}x de ${reais(valorDaParcela(pedido.totalHoje, n))} sem juros`}
                          </option>
                        ))}
                      </Seletor>
                    </Campo>
                  )}
                  {pedido.hoje.some((l) => l.mensal) && (
                    <p className="text-sm leading-6 text-muted-foreground sm:col-span-6">
                      As próximas mensalidades são cobradas neste cartão, todo dia {pedido.diaDaRenovacao}.
                    </p>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={aoClicarEmContratar}
                className="mt-7 inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-brand px-7 text-base font-semibold text-brand-foreground transition-colors hover:bg-brand/90"
                data-contratar
              >
                <LockIcon className="size-4" aria-hidden="true" />
                Contratar · {reais(pedido.totalHoje)}
              </button>
              {erroDoEnvio && !janela && (
                <p role="alert" className="mt-4 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive" data-erro-envio>
                  {erroDoEnvio}
                </p>
              )}
              <p className="mt-3 text-center text-sm text-muted-foreground">
                Antes de pagar, você revisa tudo e aceita os Termos.
              </p>
            </section>
          </div>

          <JanelaDeAceite
            aberta={janela}
            aoMudar={setJanela}
            pedido={pedido}
            forma={forma}
            parcelas={parcelas}
            aoContratar={aoContratar}
            enviando={enviando}
            erro={erroDoEnvio}
          />
        </div>
      </ConteudoDaFaixa>
    </>
  );
}

/** "Seus dados" no link de volta: um cartão por grupo, com os dados em parte (desenho
 * autorizado, Tela 2A). Sem nada guardado, todos abrem para preencher. */
function DadosDeVolta({
  vistos,
  abertos,
  aoMudarGrupo,
  className,
  contato,
  empresa,
  endereco,
}: {
  vistos: Vistos;
  abertos: Grupo[];
  aoMudarGrupo: (g: Grupo, aberto: boolean) => void;
  className: string;
  contato: React.ReactNode;
  empresa: React.ReactNode;
  endereco: React.ReactNode;
}) {
  const { contato: c, empresa: e, endereco: a } = vistos;
  const nadaGuardado = !c && !e && !a;
  return (
    <section aria-labelledby="titulo-dados" className={className} data-de-volta>
      <h2 id="titulo-dados" className="text-lg font-semibold">
        Seus dados
      </h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        {nadaGuardado ? "Preencha os seus dados." : "São os da sua última contratação. Confira e troque só o que mudou."}
      </p>
      <div className="mt-5 space-y-4">
        <GrupoDeVolta
          grupo="contato"
          linhas={c && [["WhatsApp", c.whatsapp], ["E-mail", c.email]]}
          aberto={abertos.includes("contato")}
          aoMudar={(x) => aoMudarGrupo("contato", x)}
          primeiroCampo="whatsapp"
        >
          <div className="grid gap-4 sm:grid-cols-2">{contato}</div>
        </GrupoDeVolta>
        <GrupoDeVolta
          grupo="empresa"
          linhas={
            e && [
              ...(e.nome ? [["Nome", e.nome] as [string, string]] : []),
              [e.tipo === "cnpj" ? "CNPJ" : "CPF", e.documento],
              [e.tipo === "cnpj" ? "Responsável" : "Nome", e.responsavel],
            ]
          }
          aberto={abertos.includes("empresa")}
          aoMudar={(x) => aoMudarGrupo("empresa", x)}
          primeiroCampo="cnpj"
          // A frase da decisão 3 do Lucas (2026-11-29), pelo documento guardado.
          nota={
            e?.tipo === "cpf"
              ? "Agora tem CNPJ? É só escolher Mudou e preencher de novo."
              : "Mudou o CNPJ? É só escolher Mudou e preencher de novo."
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">{empresa}</div>
        </GrupoDeVolta>
        <GrupoDeVolta
          grupo="endereco"
          linhas={a && [["Endereço", a.rua], ["Bairro", a.bairro], ["Cidade", a.cidade]]}
          aberto={abertos.includes("endereco")}
          aoMudar={(x) => aoMudarGrupo("endereco", x)}
          primeiroCampo="cep"
        >
          <div className="grid gap-4 sm:grid-cols-6">{endereco}</div>
        </GrupoDeVolta>
      </div>
      {!nadaGuardado && (
        <p className="mt-4 text-xs leading-5 text-muted-foreground">
          Por segurança, uma parte dos dados fica escondida. Os dados completos já estão guardados com a gente.
        </p>
      )}
    </section>
  );
}

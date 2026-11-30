"use client";

import { LoaderCircleIcon } from "lucide-react";

import { estados, mascaraCpf, mascaraWhatsApp } from "@/lib/checkout/campos";
import type { Dados } from "@/lib/checkout/validacao";

import { ariaDoErro, Campo, estiloDoCampo, Seletor } from "./campo";

// Os campos dos dados, em três grupos (contato, empresa, endereço), iguais no checkout do
// cliente novo (tudo junto) e no link de volta (um grupo por cartão, quando "Mudou"). Quem
// chama põe a grade em volta e guarda o estado; aqui só os campos.

export type Consulta = "parada" | "buscando" | "achou" | "falhou";

type Base = {
  dados: Dados;
  erros: Record<string, string>;
  aoMudar: (campo: keyof Dados, valor: string) => void;
};

export function CamposDoContato({ dados, erros, aoMudar }: Base) {
  return (
    <>
      <Campo id="whatsapp" rotulo="WhatsApp" erro={erros.whatsapp}>
        <input
          id="whatsapp"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="(00) 00000-0000"
          value={dados.whatsapp}
          onChange={(e) => aoMudar("whatsapp", mascaraWhatsApp(e.target.value))}
          className={estiloDoCampo}
          {...ariaDoErro("whatsapp", erros.whatsapp)}
        />
      </Campo>
      <Campo id="email" rotulo="E-mail" erro={erros.email}>
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="voce@empresa.com.br"
          value={dados.email}
          onChange={(e) => aoMudar("email", e.target.value)}
          className={estiloDoCampo}
          {...ariaDoErro("email", erros.email)}
        />
      </Campo>
    </>
  );
}

export function CamposDaEmpresa({
  dados,
  erros,
  aoMudar,
  semCnpj,
  aoMudarSemCnpj,
  consultaCnpj,
  aoDigitarCnpj,
}: Base & {
  semCnpj: boolean;
  aoMudarSemCnpj: (sem: boolean) => void;
  consultaCnpj: Consulta;
  aoDigitarCnpj: (valor: string) => void;
}) {
  return (
    <>
      {semCnpj ? (
        <Campo
          id="cpf"
          rotulo="CPF"
          erro={erros.cpf}
          className="sm:col-span-2"
          ajuda={
            <button type="button" onClick={() => aoMudarSemCnpj(false)} className="font-medium text-foreground underline underline-offset-4">
              Tenho CNPJ
            </button>
          }
        >
          <input
            id="cpf"
            inputMode="numeric"
            placeholder="000.000.000-00"
            value={dados.cpf}
            onChange={(e) => aoMudar("cpf", mascaraCpf(e.target.value))}
            className={estiloDoCampo}
            {...ariaDoErro("cpf", erros.cpf)}
          />
        </Campo>
      ) : (
        <>
          <Campo
            id="cnpj"
            rotulo="CNPJ"
            erro={erros.cnpj}
            ajuda={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => aoMudarSemCnpj(true)}
                  className="font-medium text-foreground underline underline-offset-4"
                  data-sem-cnpj
                >
                  Não tenho CNPJ
                </button>
                {consultaCnpj === "buscando" && (
                  <span className="inline-flex items-center gap-1">
                    <LoaderCircleIcon className="size-3 animate-spin" aria-hidden="true" /> Buscando a empresa…
                  </span>
                )}
                {consultaCnpj === "falhou" && <span>Não achamos a empresa: preencha o nome abaixo.</span>}
              </span>
            }
          >
            <input
              id="cnpj"
              inputMode="numeric"
              placeholder="00.000.000/0000-00"
              value={dados.cnpj}
              onChange={(e) => aoDigitarCnpj(e.target.value)}
              className={estiloDoCampo}
              {...ariaDoErro("cnpj", erros.cnpj)}
            />
          </Campo>
          <Campo id="empresa" rotulo="Nome da empresa" erro={erros.empresa}>
            <input
              id="empresa"
              autoComplete="organization"
              value={dados.empresa}
              onChange={(e) => aoMudar("empresa", e.target.value)}
              className={estiloDoCampo}
              {...ariaDoErro("empresa", erros.empresa)}
            />
          </Campo>
        </>
      )}

      <Campo id="nome" rotulo="Seu nome completo" erro={erros.nome} className="sm:col-span-2">
        <input
          id="nome"
          autoComplete="name"
          value={dados.nome}
          onChange={(e) => aoMudar("nome", e.target.value)}
          className={estiloDoCampo}
          {...ariaDoErro("nome", erros.nome)}
        />
      </Campo>
    </>
  );
}

export function CamposDoEndereco({
  dados,
  erros,
  aoMudar,
  consultaCep,
  aoDigitarCep,
}: Base & { consultaCep: Consulta; aoDigitarCep: (valor: string) => void }) {
  return (
    <>
      <Campo
        id="cep"
        rotulo="CEP"
        erro={erros.cep}
        className="sm:col-span-3"
        ajuda={
          consultaCep === "buscando" ? (
            <span className="inline-flex items-center gap-1">
              <LoaderCircleIcon className="size-3 animate-spin" aria-hidden="true" /> Buscando o endereço…
            </span>
          ) : consultaCep === "falhou" ? (
            "Não achamos o CEP: preencha o endereço abaixo."
          ) : undefined
        }
      >
        <input
          id="cep"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="00000-000"
          value={dados.cep}
          onChange={(e) => aoDigitarCep(e.target.value)}
          className={estiloDoCampo}
          {...ariaDoErro("cep", erros.cep)}
        />
      </Campo>
      <Campo id="numero" rotulo="Número" erro={erros.numero} className="sm:col-span-3">
        <input
          id="numero"
          value={dados.numero}
          onChange={(e) => aoMudar("numero", e.target.value)}
          className={estiloDoCampo}
          {...ariaDoErro("numero", erros.numero)}
        />
      </Campo>
      <Campo id="endereco" rotulo="Endereço" erro={erros.endereco} className="sm:col-span-6">
        <input
          id="endereco"
          autoComplete="address-line1"
          value={dados.endereco}
          onChange={(e) => aoMudar("endereco", e.target.value)}
          className={estiloDoCampo}
          {...ariaDoErro("endereco", erros.endereco)}
        />
      </Campo>
      <Campo id="bairro" rotulo="Bairro" erro={erros.bairro} className="sm:col-span-3">
        <input
          id="bairro"
          value={dados.bairro}
          onChange={(e) => aoMudar("bairro", e.target.value)}
          className={estiloDoCampo}
          {...ariaDoErro("bairro", erros.bairro)}
        />
      </Campo>
      <Campo id="complemento" rotulo="Complemento (opcional)" className="sm:col-span-3">
        <input
          id="complemento"
          autoComplete="address-line2"
          value={dados.complemento}
          onChange={(e) => aoMudar("complemento", e.target.value)}
          className={estiloDoCampo}
        />
      </Campo>
      <Campo id="cidade" rotulo="Cidade" erro={erros.cidade} className="sm:col-span-4">
        <input
          id="cidade"
          autoComplete="address-level2"
          value={dados.cidade}
          onChange={(e) => aoMudar("cidade", e.target.value)}
          className={estiloDoCampo}
          {...ariaDoErro("cidade", erros.cidade)}
        />
      </Campo>
      <Campo id="uf" rotulo="Estado" erro={erros.uf} className="sm:col-span-2">
        <Seletor
          id="uf"
          autoComplete="address-level1"
          value={dados.uf}
          onChange={(e) => aoMudar("uf", e.target.value)}
          {...ariaDoErro("uf", erros.uf)}
        >
          <option value="">Escolha</option>
          {estados.map((uf) => (
            <option key={uf} value={uf}>
              {uf}
            </option>
          ))}
        </Seletor>
      </Campo>
    </>
  );
}

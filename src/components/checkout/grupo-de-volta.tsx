"use client";

import { CheckIcon } from "lucide-react";

import type { Grupo } from "@/lib/checkout/volta";
import { cn } from "@/lib/utils";

// Um grupo de dados no link de volta (desenho autorizado pelo Lucas em 2026-11-29, Tela 2A):
// os dados guardados em parte, com "Está certo" e "Mudou". Em "Mudou", os campos vazios e o
// atalho "Manter o de antes". O grupo sem dado guardado já abre com os campos, sem atalho.

const nomes: Record<Grupo, { titulo: string; novo: string; rotulo: string }> = {
  contato: { titulo: "Contato", novo: "Contato novo", rotulo: "O contato" },
  empresa: { titulo: "Empresa", novo: "Dados novos da empresa", rotulo: "A empresa" },
  endereco: { titulo: "Endereço", novo: "Endereço novo", rotulo: "O endereço" },
};

export function GrupoDeVolta({
  grupo,
  linhas,
  aberto,
  aoMudar,
  primeiroCampo,
  nota,
  children,
}: {
  grupo: Grupo;
  /** Os dados escondidos, [rótulo, valor]. null quando o grupo não está guardado. */
  linhas: [string, string][] | null;
  aberto: boolean;
  aoMudar: (aberto: boolean) => void;
  /** O id do primeiro campo, que recebe o foco ao escolher "Mudou". */
  primeiroCampo: string;
  /** A frase embaixo dos botões. */
  nota?: string;
  /** Os campos, já com a grade. */
  children: React.ReactNode;
}) {
  const n = nomes[grupo];
  const caixa = "space-y-3 rounded-xl border p-4";

  if (!linhas)
    return (
      <div className={caixa} data-grupo={grupo} data-estado="vazio">
        <h3 className="text-sm font-semibold">{n.titulo}</h3>
        {children}
      </div>
    );

  if (aberto)
    return (
      <div className={cn(caixa, "border-brand")} data-grupo={grupo} data-estado="mudou">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold">{n.novo}</h3>
          <button
            type="button"
            onClick={() => {
              aoMudar(false);
              requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-grupo="${grupo}"] [data-esta-certo]`)?.focus());
            }}
            className="text-sm font-medium underline underline-offset-4"
            data-manter
          >
            Manter o de antes
          </button>
        </div>
        {children}
      </div>
    );

  const botao = "inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border text-sm transition-colors hover:border-foreground/30";
  return (
    <div className={caixa} data-grupo={grupo} data-estado="certo">
      <h3 className="text-sm font-semibold">{n.titulo}</h3>
      <dl className="space-y-1 text-sm">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex gap-2">
            <dt className="w-24 shrink-0 text-muted-foreground">{rotulo}</dt>
            <dd className="min-w-0 break-words" data-visto={rotulo}>
              {valor}
            </dd>
          </div>
        ))}
      </dl>
      <div role="group" aria-label={n.rotulo} className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed="true"
          className={cn(botao, "border-brand bg-brand/10 font-semibold hover:border-brand")}
          data-esta-certo
        >
          <CheckIcon className="size-4" aria-hidden="true" />
          Está certo
        </button>
        <button
          type="button"
          aria-pressed="false"
          onClick={() => {
            aoMudar(true);
            requestAnimationFrame(() => document.getElementById(primeiroCampo)?.focus());
          }}
          className={cn(botao, "bg-card")}
          data-mudou
        >
          Mudou
        </button>
      </div>
      {nota && <p className="text-xs leading-5 text-muted-foreground">{nota}</p>}
    </div>
  );
}

// O padrão Adsgator das notificações de cobrança no Asaas, para o checkout deixar cada cadastro
// certo antes da 1ª cobrança (plano da cobrança, Fase 2; decisão 7 do Lucas, 2026-11-30).
//
// Copiado de ADSGATOR-PAINEL/src/lib/asaas-notificacoes.ts (a tabela da Fase 0 do plano, lida
// na conta de produção em 2026-11-30 e conferida com o Lucas). Quem mudar um, muda o outro:
// tests/cadastro.mts compara os dois quando o painel está na pasta ao lado.
//
// Só regras, sem rede. O teste roda direto no Node (tests/cadastro.mts).

/** Os canais, na ordem das colunas da tabela. "Provider" é o aviso ao Lucas. */
export const CANAIS = [
  "emailEnabledForCustomer",
  "smsEnabledForCustomer",
  "whatsappEnabledForCustomer",
  "phoneCallEnabledForCustomer",
  "emailEnabledForProvider",
  "smsEnabledForProvider",
] as const;

export type Canal = (typeof CANAIS)[number];

/** Uma notificação como o GET /v3/customers/{id}/notifications devolve (o que interessa). */
export type Notificacao = { id: string; event: string; scheduleOffset: number; enabled: boolean; deleted?: boolean } & Partial<Record<Canal, boolean>>;

export type LinhaDoPadrao = {
  evento: string;
  /** O scheduleOffset no padrão: dias antes (aviso de vencimento) ou depois (vencida). */
  dias: number;
  canais: Record<Canal, boolean>;
};

const canais = (...ligados: Canal[]) => Object.fromEntries(CANAIS.map((c) => [c, ligados.includes(c)])) as Record<Canal, boolean>;

const EMAIL = "emailEnabledForCustomer";
const SMS = "smsEnabledForCustomer";
const ZAP = "whatsappEnabledForCustomer";
const MEU_EMAIL = "emailEnabledForProvider";
const MEU_SMS = "smsEnabledForProvider";

/** A tabela do painel. Todas ligadas (enabled); o que muda de uma para outra são os canais. */
export const PADRAO: LinhaDoPadrao[] = [
  { evento: "PAYMENT_CREATED", dias: 0, canais: canais(MEU_SMS) },
  { evento: "PAYMENT_DUEDATE_WARNING", dias: 15, canais: canais(EMAIL, SMS, ZAP, MEU_SMS) },
  { evento: "PAYMENT_DUEDATE_WARNING", dias: 0, canais: canais(EMAIL, SMS, ZAP, MEU_SMS) },
  { evento: "SEND_LINHA_DIGITAVEL", dias: 0, canais: canais() },
  { evento: "PAYMENT_OVERDUE", dias: 0, canais: canais(EMAIL, SMS, ZAP, MEU_EMAIL, MEU_SMS) },
  { evento: "PAYMENT_OVERDUE", dias: 1, canais: canais(EMAIL, SMS, ZAP, MEU_SMS) },
  { evento: "PAYMENT_RECEIVED", dias: 0, canais: canais(EMAIL, SMS, MEU_EMAIL, MEU_SMS) },
  { evento: "PAYMENT_UPDATED", dias: 0, canais: canais(EMAIL, SMS, MEU_SMS) },
];

/**
 * O padrão para o checkout. No Pix, a "cobrança criada" vai ligada para o cliente por e-mail, SMS e
 * WhatsApp (decisão 7): a 1ª vence em menos de 15 dias, e o aviso de 15 dias antes não chega para
 * ela. A tarefa "Criar a assinatura" do painel desliga antes de criar a assinatura (Fase 1). No
 * cartão, a tabela como está.
 */
export function padraoDoCheckout(forma: "pix" | "cartao"): LinhaDoPadrao[] {
  if (forma === "cartao") return PADRAO;
  return PADRAO.map((l) => (l.evento === "PAYMENT_CREATED" ? { ...l, canais: canais(EMAIL, SMS, ZAP, MEU_SMS) } : l));
}

export type Par = { atual: Notificacao; padrao: LinhaDoPadrao };

/**
 * Casa cada linha do padrão com uma notificação do cliente (a mesma regra do painel). Os dois
 * eventos que têm duas linhas (aviso de vencimento e vencida) se separam pelo "no dia" (offset 0)
 * e o outro, que vem como o Asaas cria (10 e 7) ou já no padrão (15 e 1). Se não der para casar
 * exatamente uma com uma, devolve o porquê e nada é mudado.
 */
export function casarComOPadrao(notificacoes: Notificacao[], padrao: LinhaDoPadrao[]): { ok: true; pares: Par[] } | { ok: false; motivo: string } {
  const vivas = notificacoes.filter((n) => !n.deleted);
  const pares: Par[] = [];
  for (const linha of padrao) {
    const doEvento = padrao.filter((p) => p.evento === linha.evento).length;
    const achadas = vivas.filter((n) => n.event === linha.evento);
    const dela = doEvento === 1 ? achadas : achadas.filter((n) => (n.scheduleOffset === 0) === (linha.dias === 0));
    if (achadas.length !== doEvento || dela.length !== 1) {
      const dias = achadas.map((n) => n.scheduleOffset).sort((a, b) => a - b).join(" e ");
      return {
        ok: false,
        motivo: `"${linha.evento}" deveria ter ${doEvento}${doEvento === 2 ? ", uma no dia e outra em outro dia" : ""}, e tem ${achadas.length}${
          achadas.length ? ` (dias: ${dias})` : ""
        }`,
      };
    }
    pares.push({ atual: dela[0], padrao: linha });
  }
  return { ok: true, pares };
}

/** true quando a notificação já está como o padrão pede. Canal ausente vale como desligado (a
 * linha digitável vem sem o campo do WhatsApp; sandbox, 2026-11-30). */
export function noPadrao({ atual, padrao }: Par) {
  return atual.enabled && atual.scheduleOffset === padrao.dias && CANAIS.every((c) => (atual[c] ?? false) === padrao.canais[c]);
}

export type ItemDoLote = { id: string; enabled: true; scheduleOffset?: number } & Record<Canal, boolean>;

/** A notificação no PUT /v3/notifications/batch. O offset só vai quando muda: o da vencida no dia
 * é 0, que o Asaas não aceita ao alterar, e já casou como 0. */
export function itemDoLote(par: Par): ItemDoLote {
  return {
    id: par.atual.id,
    enabled: true,
    ...par.padrao.canais,
    ...(par.atual.scheduleOffset === par.padrao.dias ? {} : { scheduleOffset: par.padrao.dias }),
  };
}

/**
 * O contato que o Asaas exige para ligar os canais do padrão e o cadastro não tem. O lote é tudo
 * ou nada: sem o contato, o Asaas recusa as 8 (sandbox, 2026-11-30).
 */
export function contatoQueFalta(padrao: LinhaDoPadrao[], cadastro: { email?: string | null; mobilePhone?: string | null }) {
  const precisa = (...c: Canal[]) => padrao.some((p) => c.some((canal) => p.canais[canal]));
  return [
    ...(precisa(EMAIL) && !cadastro.email ? ["e-mail"] : []),
    ...(precisa(SMS, ZAP, "phoneCallEnabledForCustomer") && !cadastro.mobilePhone ? ["celular"] : []),
  ];
}

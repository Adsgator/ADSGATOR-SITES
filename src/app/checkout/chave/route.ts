import { timingSafeEqual } from "node:crypto";

import { ErroDoAsaas, usarChave } from "@/lib/checkout/asaas";

// Chamada de tempos em tempos pelo painel: faz uma leitura no Asaas para a chave do checkout não
// ser desabilitada por falta de uso, e diz se o Asaas a aceitou. Autoriza com o mesmo segredo da
// conversa com o painel; sem ele, a rota não existe.

export async function GET(request: Request) {
  const segredo = Buffer.from(process.env.CHECKOUT_PAINEL_SEGREDO ?? "");
  const recebido = Buffer.from(request.headers.get("x-checkout-segredo") ?? "");
  if (!segredo.length || segredo.length !== recebido.length || !timingSafeEqual(segredo, recebido)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    await usarChave();
    return Response.json({ ok: true });
  } catch (e) {
    // Só o número da resposta do Asaas: o painel avisa quando a chave é recusada.
    const asaas = e instanceof ErroDoAsaas ? e.status : null;
    console.error("chave do checkout:", e instanceof Error ? e.message : e);
    return Response.json({ ok: false, asaas }, { status: 502 });
  }
}

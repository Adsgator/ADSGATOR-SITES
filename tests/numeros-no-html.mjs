// Números que sobem: o HTML que sai do servidor tem o valor final (é o que
// Google, IAs e leitores de tela leem), e no navegador a contagem continua
// partindo de 0 e chegando no mesmo valor, nos dois modos de animação.
// Uso: node tests/numeros-no-html.mjs [endereço-base]   (padrão: http://localhost:3005)

import { chromium } from "playwright-core";

const BASE = process.argv[2] ?? "http://localhost:3005";
const PAGINAS = ["/", "/google-ads", "/quem-esta-por-tras"];
let falhas = 0;
function check(nome, ok, detalhe = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${detalhe ? ` (${detalhe})` : ""}`);
  if (!ok) falhas++;
}

const lerNumeros = (page) => page.$$eval("span.tabular-nums", (els) => els.map((e) => e.textContent.trim()));

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const caminho of PAGINAS) {
    // 1. Sem JavaScript: é o que um robô que não roda a animação enxerga.
    const semJs = await browser.newContext({ javaScriptEnabled: false });
    const paginaSemJs = await semJs.newPage();
    await paginaSemJs.goto(BASE + caminho, { waitUntil: "load" });
    const finais = await lerNumeros(paginaSemJs);
    await semJs.close();
    check(`${caminho}: HTML tem números`, finais.length > 0, `${finais.length} números`);
    check(`${caminho}: nenhum número zerado no HTML`, !finais.includes("0"), finais.join(" "));

    // 2. Com JavaScript, nos dois modos: parte de baixo e chega no valor final.
    for (const reducedMotion of ["reduce", "no-preference"]) {
      const rotulo = `${caminho}, ${reducedMotion === "reduce" ? "animações reduzidas" : "animações normais"}`;
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion });
      const erros = [];
      await page.addInitScript(() => {
        const hist = new Map();
        window.__historicos = [];
        new MutationObserver((muts) => {
          for (const m of muts) {
            const no = m.target.nodeType === 3 ? m.target.parentElement : m.target;
            const span = no?.closest?.("span.tabular-nums");
            if (!span) continue;
            if (!hist.has(span)) {
              hist.set(span, []);
              window.__historicos.push(hist.get(span));
            }
            hist.get(span).push(span.textContent.trim());
          }
        }).observe(document, { subtree: true, childList: true, characterData: true });
      });
      page.on("pageerror", (e) => erros.push(e.message));
      page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
      await page.goto(BASE + caminho, { waitUntil: "networkidle" });
      // Todo número volta a 0 depois que a página monta (é de onde a contagem
      // parte), mesmo os que sobem logo porque o bloco já está na tela. Dá até
      // 15 s: no dev a montagem de cada bloco demora, e antes dela o que se
      // lê é o HTML do servidor, com o valor final.
      const voltouPara0 = await page
        .waitForFunction(
          (n) => window.__historicos.length === n && window.__historicos.every((h) => h.includes("0")),
          finais.length,
          { timeout: 15000 },
        )
        .then(() => true, () => false);
      const historicos = await page.evaluate(() => window.__historicos);
      check(`${rotulo}: todos partem de 0`, voltouPara0, JSON.stringify(historicos).slice(0, 120));
      // Rola a página inteira, devagar, e espera a contagem acabar.
      const altura = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < altura; y += 300) {
        await page.evaluate((v) => window.scrollTo(0, v), y);
        await page.waitForTimeout(120);
      }
      await page.waitForTimeout(2500);
      const depois = await lerNumeros(page);
      check(`${rotulo}: chegam no valor do HTML`, JSON.stringify(depois) === JSON.stringify(finais), `${depois.join(" ")} x ${finais.join(" ")}`);
      check(`${rotulo}: sem erro no console`, erros.length === 0, erros.join(" | ").slice(0, 160));
      await page.close();
    }
  }
} finally {
  await browser.close();
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);

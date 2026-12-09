# Identidade visual da Adsgator

Atualizado em 2026-12-09. **A fonte da verdade é este site**: as cores, a
tipografia e os componentes daqui (`src/app/globals.css`, `src/app/layout.tsx`)
definem a marca. O painel interno da agência (`../ADSGATOR-PAINEL`) segue o
site, com as diferenças da seção "O painel" abaixo. Quando o site mudar, o
painel acompanha; não o contrário (decisão 18 do
[plano do site](PLANO-SITE.md), Lucas, 2026-10-06; painel na mesma identidade
em 2026-12-09).

## Referência

Limpo, com muito espaço, bordas discretas, tipografia forte e pouca cor. O
amarelo da marca aparece como destaque (botões, faixas, marca-texto sob uma
palavra do título), não como fundo de tudo.

## Cores

Marca (iguais no claro e no escuro):

| Uso | Cor |
|---|---|
| Amarelo Adsgator (destaque, botões, faixas) | `#FFB100` (`--brand`) |
| Verde-escuro (texto sobre o amarelo, tinta do claro) | `#1F271B` (`--brand-foreground`, `--ink`) |

### Claro (o padrão do site)

Papel, tinta verde e neutros quentes, puxados para o verde da marca.

| Uso | Cor |
|---|---|
| Papel (fundo) | `#F1F1F1` |
| Tinta (texto, botão principal) | `#1F271B` |
| Cartão e popover | `#FCFBF8` |
| Neutro (secundário, apagado, destaque suave) | `#E6E5DF` |
| Texto apagado | `#5C6356` |
| Borda e campo | `#D8D7CF` |

### Escuro (do site)

Verde quase preto, com os cartões no verde da marca. Vale também para as
seções escuras do site (classe `.dark`).

| Uso | Cor |
|---|---|
| Fundo | `#10150E` |
| Cartão e popover | `#1F271B` |
| Neutro (secundário, apagado, destaque suave) | `#2A3326` |
| Texto | `#F1F1F1` |
| Texto apagado | `#A9B0A2` |
| Borda | `#F1F1F1` a 12% |

### O painel

O painel interno usa o mesmo conjunto, com estas diferenças:

- **Claro igual ao site** (papel, tinta, cartão e neutros acima), com o menu
  lateral um tom abaixo do papel (`#E9E8E2`).
- **Escuro no preto neutro** (`oklch(0.145 0 0)`, sem o verde do site), com o
  menu um tom acima do fundo (`oklch(0.18 0 0)`). Decisão do Lucas, 2026-12-09.
- **`--brand-texto`**: o amarelo como *texto* no claro não tem contraste
  (`#FFB100` sobre o papel dá 1,6:1). No claro vira ocre `#8A5A00` (5,2:1); no
  escuro continua `#FFB100`. Vale para qualquer texto que seja amarelo da marca.
- Estados (sucesso, aviso) mais escuros no claro, para passar de 4,5:1 também
  nas pílulas. Os valores estão no `globals.css` do painel.

### E-mails

Cores usadas nos e-mails que os clientes recebem
(`../ADSGATOR-PAINEL/src/lib/email/layout.ts`), para o site conversar com eles:

| Uso | Cor |
|---|---|
| Fundo externo | `#eef0f4` |
| Cartão | `#ffffff` |
| Faixa do título | `#FFB100` |
| Título | `#231f20` |
| Texto | `#3a3a3a` |
| Texto forte | `#111111` |
| Link | `#2969b0` |
| Rodapé (fundo / texto) | `#fafafa` / `#8a8a8a` |
| Bordas | `#ededed` |

## Tipografia

- **Títulos: Servus Slab**, a fonte da marca (`font-heading`). Vem pelo projeto
  web da Adobe Fonts do Lucas (`https://use.typekit.net/eaw0vap.css`): a licença
  só permite servir pela Adobe, então não se baixa nem se hospeda o arquivo.
- **Texto e interface: Work Sans** (licença OFL), pelo `next/font/google`
  (`--font-work-sans`, ligada a `--font-sans`). Substituiu a Geist em
  2026-12-09, no site e no painel. É mais larga que a Geist: ao mudar um texto,
  conferir no celular de 360 px.
- **Rótulos e números técnicos: Geist Mono** (`--font-geist-mono`).
- **PDF (propostas):** a Servus não pode ser embutida num arquivo, então os
  títulos usam a **Aleo** (slab livre, OFL) no lugar dela; o texto é Work Sans.
- Os e-mails usam Helvetica/Arial (fonte de sistema, por compatibilidade).

## Componentes e ícones

- shadcn/ui no estilo `base-nova` (Base UI), cor base `neutral`, raio
  `0.625rem` (ver `components.json` e `globals.css`).
- Ícones: lucide.
- Botão principal: tinta sobre papel no claro, papel sobre tinta no escuro. O
  amarelo vai nas chamadas de ação da marca (ex.: "Diagnóstico grátis").

## Logos

Em `public/brand/`:

- `logo-light.svg`: logo completo para fundo claro.
- `logo-dark.svg`: logo completo para fundo escuro.
- `cursor.svg`: símbolo (o cursor do "G"), para onde o logo não cabe.
- Ícone do navegador: `src/app/icon.svg`.

O componente `src/components/brand.tsx` troca o logo claro/escuro pelo tema,
só com CSS. Os arquivos originais (inclusive versões verticais) estão com o
Lucas; pedir quando precisar de outro formato.

No e-mail, o logo do rodapé é um PNG (`/email/logo-rodape.png`, com contorno
branco para continuar legível quando o app escurece o e-mail): o Gmail não
mostra SVG. Esse endereço e o do banner nunca mudam.

## Tom de voz

Português do Brasil, tratando o cliente por "você", direto e cordial, como
nos e-mails do painel (ex.: "Qualquer dúvida, estamos à disposição.").
Sem jargão técnico para o cliente.

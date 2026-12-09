<a href="https://afilimax.net"><img src="https://raw.githubusercontent.com/Afilimax/.github/main/assets/npm-banner.svg" alt="Afilimax — Encontre a oferta. Gere o link. Divulgue sozinho." width="100%" /></a>

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/Afilimax/link-resolver/blob/HEAD/LICENSE)
[![Website](https://img.shields.io/badge/website-afilimax.net-7857FF)](https://afilimax.net)

# @afilimax/link-resolver

Biblioteca TypeScript, sem dependências, que resolve **encurtadores conhecidos** (`bit.ly`, `cutt.ly`, `tidd.ly`, `is.gd`, `tinyurl.com`...) e **domínios próprios de grupos de ofertas** (`ofertou.ai`, `eioferta.com.br`, `compre.vc`, `lmdee.link`...) seguindo os redirecionamentos até chegar à loja. **Ao chegar a um link de loja (Amazon, Mercado Livre, Shopee, Shein, AliExpress, Magalu, KaBuM...) ela para**, sem requisitar nem seguir os redirecionamentos da própria loja, e devolve o URL da loja exatamente como veio, com os parâmetros de afiliado. Links de loja já fornecidos (`amzn.to`, `meli.la`, `s.shopee.com.br`...) voltam intactos, sem nenhuma requisição.

Os links vêm de canais públicos, então a entrada é tratada como **não confiável**: limita redirecionamentos e tempo, requisita só hosts de listas conhecidas e bloqueia destinos internos (SSRF).

## Instalação

```bash
npm install @afilimax/link-resolver
```

Requer Node.js 18 ou superior.

## Como usar

Encurtador ou domínio de grupo: segue os redirecionamentos e para na loja.

```typescript
import { resolveLink, tryResolveLink } from "@afilimax/link-resolver"

const result = await resolveLink("https://cutt.ly/nw2mLlOE")

result.originalUrl // "https://cutt.ly/nw2mLlOE"
result.finalUrl // "https://www.kabum.com.br/produto/520724/...?aw_affid=...&awc=..." (URL da loja, intacto)
result.stoppedAt // "store"  (também: "end" | "unlisted" | "custom")
result.status // null: a loja não foi requisitada
result.redirects // 2
result.chain // cutt.ly (301, "http") → www.awin1.com (302, "http") → loja (status null, "final")
```

Link de loja já fornecido (Amazon, Mercado Livre, Shopee, Shein...): volta intacto, sem nenhuma requisição.

```typescript
const result = await resolveLink("https://amzn.to/3Vq840u")

result.finalUrl // "https://amzn.to/3Vq840u"
result.stoppedAt // "store"
result.status // null
result.redirects // 0
result.chain // [{ url: "https://amzn.to/3Vq840u", status: null, via: "final" }]
```

O que é requisitado: apenas `REDIRECT_HOSTS` (encurtadores e domínios de grupos) e `TRACKER_HOSTS` (redes de afiliados no meio da cadeia, como `awin1.com`). Qualquer outro host termina a resolução sem requisição: `stoppedAt: "store"` para lojas conhecidas (`STORE_HOSTS`) e `"unlisted"` para hosts desconhecidos.

`resolveLink` lança `LinkResolverError` quando falha; o erro traz `code` e a cadeia já percorrida em `chain`. Para não lançar, use `tryResolveLink`, que devolve `{ ok: true, url, result }` ou `{ ok: false, url, error }`:

```typescript
const outcome = await tryResolveLink(link)

if (outcome.ok) console.log(outcome.result.finalUrl)
else console.error(outcome.error.message)
```

Para vários links, `resolveLinks(urls, { concurrency })` devolve uma lista de `ResolveOutcome` na mesma ordem das entradas (nunca lança). Para fixar as opções, `createLinkResolver(options)` (`resolve`, `tryResolve` e `resolveMany(urls, concurrency?)`).

**Exceção opcional: links curtos de loja.** Por padrão lojas nunca são requisitadas. Quando o produto exige o URL final da loja (o provider da Shopee e o da Magalu precisam do URL de produto), passe `expandStoreHosts: [...STORE_SHORT_LINK_HOSTS]` (`s.shopee.com.br`, `shope.ee`, `divulgador.magalu.com`): a biblioteca requisita **apenas esse link curto**, lê o `Location` e devolve o URL da loja de destino (com todos os parâmetros) sem requisitá-lo. Nas amostras: `s.shopee.com.br` → `shopee.com.br/<produto>-i.<loja>.<item>`; `shope.ee` → `shopee.com.br/universal-link/<produto>-i.<loja>.<item>`; `divulgador.magalu.com` → `magazinevoce.com.br/<loja>/<produto>/p/<id>/` ou `magazineluiza.com.br/<produto>/divulgador/oferta/<id>/...`. O destino pode ser página que não é de produto (campanha `/m/...`, carteira de cupons, `error_page` de link expirado): **valide o destino** antes de usar.

Domínio novo de um grupo ou encurtador? Adicione sem esperar uma versão: `resolveLink(link, { extraHosts: ["meugrupo.link"] })` (e `extraTrackerHosts` para redes de afiliados). `isRedirectHost`, `isTrackerHost` e `isStoreHost` expõem as mesmas listas.

## Opções

| Opção                  | Padrão       | Descrição                                                                                                                                               |
| ---------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxRedirects`         | `10`         | Máximo de redirecionamentos seguidos.                                                                                                                   |
| `timeoutMs`            | `8000`       | Tempo máximo de cada requisição.                                                                                                                        |
| `totalTimeoutMs`       | `20000`      | Tempo máximo da resolução inteira.                                                                                                                      |
| `followHtmlRedirects`  | `true`       | Segue `meta refresh` e JavaScript de páginas intersticiais minúsculas.                                                                                  |
| `extraHosts`           | `[]`         | Encurtadores/domínios de grupos adicionais a resolver.                                                                                                  |
| `extraTrackerHosts`    | `[]`         | Rastreadores adicionais atravessados no meio da cadeia.                                                                                                 |
| `expandStoreHosts`     | `[]`         | Links curtos de loja que podem ser requisitados (ex.: `STORE_SHORT_LINK_HOSTS`). Só o link curto é requisitado; a loja de destino volta sem requisição. |
| `maxStoreExpansions`   | `1`          | Máximo de links curtos de loja requisitados por resolução.                                                                                              |
| `stopWhen`             | —            | Para sem requisitar o URL quando retorna `true` (`stoppedAt: "custom"`).                                                                                |
| `allowedPorts`         | `[80, 443]`  | Portas permitidas.                                                                                                                                      |
| `allowPrivateNetworks` | `false`      | Libera loopback/redes privadas. Mantenha `false` em produção.                                                                                           |
| `userAgent`            | identificado | User-Agent enviado.                                                                                                                                     |
| `resolveHost`          | DNS do SO    | Resolução de nomes substituível (testes); a validação segue valendo ao conectar.                                                                        |

## Erros (`LinkResolverError.code`)

`INVALID_URL`, `BLOCKED_PROTOCOL` (só http/https; inclui deep links como `shopee://`), `BLOCKED_PORT`, `BLOCKED_HOST` (destino interno), `TOO_MANY_REDIRECTS`, `REDIRECT_LOOP`, `TIMEOUT`, `NETWORK_ERROR`.

## Segurança

- Só `http:`/`https:`, sem credenciais no URL, portas restritas e URL limitado a 8 KB.
- Bloqueia IPs literais e nomes que resolvem para loopback, redes privadas, link-local (incluindo `169.254.169.254`), CGNAT, multicast, reservados e equivalentes IPv6 (`::1`, `fc00::/7`, `fe80::/10`, IPv4 mapeado, NAT64, 6to4); nomes como `localhost`, `*.local` e `*.internal`.
- A checagem do IP acontece **na conexão** (o IP validado é o usado), o que impede DNS rebinding; vale para cada redirecionamento. Se qualquer endereço resolvido for interno, bloqueia.
- Não envia cookies nem cabeçalhos de autenticação; lê no máximo 64 KB de HTML e só em páginas HTML sem `Location`.

## Limitações

- Só resolve hosts das listas (`REDIRECT_HOSTS`, `TRACKER_HOSTS`, `extraHosts`). Domínio de grupo novo não listado termina com `stoppedAt: "unlisted"` até ser adicionado. As listas vêm das amostras de dois canais e são curadas, não exaustivas.
- Não executa JavaScript: encurtadores que mostram página intermediária com contagem/anúncio (nas amostras, `l1nk.dev` → `encurtador.dev`) e domínios expirados ou estacionados (`ofertou.xyz`, `lmdee.link`, `compre.vc`, `afiliadoflow.com.br` responderam 200/404 sem redirecionar) param na página que responderam.
- Alguns encurtadores levam a páginas que não são de loja (ex.: `bit.ly`/`qrco.de` para a App Store); o resultado é o último host requisitado antes de um host fora das listas.
- Faz `GET` nos encurtadores/rastreadores (a contagem de clique pode ser registrada); nas lojas não faz requisição.
- Links expirados podem levar a páginas genéricas da loja, que não são requisitadas; o `finalUrl` é o que o encurtador entregou.

## Licença

MIT

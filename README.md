<a href="https://afilimax.net"><img src="https://raw.githubusercontent.com/Afilimax/.github/main/assets/npm-banner.svg" alt="Afilimax — Encontre a oferta. Gere o link. Divulgue sozinho." width="100%" /></a>

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/Afilimax/link-resolver/blob/HEAD/LICENSE)
[![Website](https://img.shields.io/badge/website-afilimax.net-7857FF)](https://afilimax.net)

# @afilimax/link-resolver

Biblioteca TypeScript, sem dependências, que resolve links encurtados e domínios próprios de afiliados (`amzn.to`, `meli.la`, `ofertou.ai`, `eioferta.com.br`, `cutt.ly`...) seguindo os redirecionamentos até a página de destino. Foi desenhada para links vindos de canais públicos, então trata o link como **entrada não confiável**: limita redirecionamentos e tempo, e bloqueia destinos internos (SSRF).

## Instalação

```bash
npm install @afilimax/link-resolver
```

Requer Node.js 18 ou superior.

## Como usar

```typescript
import { resolveLink } from "@afilimax/link-resolver"

const result = await resolveLink("https://amzn.to/3Vq840u")

result.finalUrl // "https://www.amazon.com.br/Monitor-.../dp/B088L3TM7X?..."
result.status // 200
result.redirects // 1
result.chain // [{ url, status: 301, via: "http" }, { url, status: 200, via: "final" }]
```

`resolveLink` lança `LinkResolverError` quando falha; o erro traz `code` e a cadeia já percorrida em `chain`. Para não lançar, use `tryResolveLink` (retorna `{ ok, result | error }`). Para vários links, `resolveLinks(urls, { concurrency })`. Para fixar as opções, `createLinkResolver(options)`.

Para resolver só o que precisa, `isRedirectHost(url)` informa se o domínio é um encurtador/domínio de afiliado conhecido (`REDIRECT_HOSTS`):

```typescript
import { isRedirectHost, resolveLink } from "@afilimax/link-resolver"

const url = isRedirectHost(link) ? (await resolveLink(link)).finalUrl : link
```

Use `stopWhen` para não requisitar a página da loja quando o destino já é conhecido:

```typescript
await resolveLink(link, { stopWhen: (url) => url.hostname.endsWith("amazon.com.br") })
```

## Opções

| Opção                  | Padrão       | Descrição                                                                          |
| ---------------------- | ------------ | ---------------------------------------------------------------------------------- |
| `maxRedirects`         | `10`         | Máximo de redirecionamentos seguidos.                                              |
| `timeoutMs`            | `8000`       | Tempo máximo de cada requisição.                                                   |
| `totalTimeoutMs`       | `20000`      | Tempo máximo da resolução inteira.                                                 |
| `followHtmlRedirects`  | `true`       | Segue `meta refresh` e JavaScript de páginas intersticiais minúsculas.             |
| `stopWhen`             | —            | Para sem requisitar o URL quando retorna `true`.                                   |
| `allowedPorts`         | `[80, 443]`  | Portas permitidas.                                                                 |
| `allowPrivateNetworks` | `false`      | Libera loopback/redes privadas. Mantenha `false` em produção.                      |
| `userAgent`            | identificado | User-Agent enviado.                                                                |
| `resolveHost`          | DNS do SO    | Resolução de nomes substituível (testes); a validação segue valendo ao conectar.   |

## Erros (`LinkResolverError.code`)

`INVALID_URL`, `BLOCKED_PROTOCOL` (só http/https; inclui deep links como `shopee://`), `BLOCKED_PORT`, `BLOCKED_HOST` (destino interno), `TOO_MANY_REDIRECTS`, `REDIRECT_LOOP`, `TIMEOUT`, `NETWORK_ERROR`.

## Segurança

- Só `http:`/`https:`, sem credenciais no URL, portas restritas e URL limitado a 8 KB.
- Bloqueia IPs literais e nomes que resolvem para loopback, redes privadas, link-local (incluindo `169.254.169.254`), CGNAT, multicast, reservados e equivalentes IPv6 (`::1`, `fc00::/7`, `fe80::/10`, IPv4 mapeado, NAT64, 6to4); nomes como `localhost`, `*.local` e `*.internal`.
- A checagem do IP acontece **na conexão** (o IP validado é o usado), o que impede DNS rebinding; vale para cada redirecionamento. Se qualquer endereço resolvido for interno, bloqueia.
- Não envia cookies nem cabeçalhos de autenticação; lê no máximo 64 KB de HTML e só em páginas HTML sem `Location`.

## Limitações

- Não executa JavaScript de verdade: páginas que exigem navegador (anti-bot, redirecionamento por script complexo) param na página intermediária. Páginas que ricocheteiam por HTML e voltam a si mesmas (ex.: Mercado Livre, que depende de cookie) retornam a própria página.
- Links expirados podem levar a páginas genéricas da loja ou a erro 404/403; o resultado traz o `status` do destino para você decidir.
- Faz requisições `GET` ao link (a contagem de clique do encurtador/afiliado pode ser registrada).
- Domínios novos de afiliados fora de `REDIRECT_HOSTS` continuam resolvendo com `resolveLink`; a lista só serve para `isRedirectHost`.

## Licença

MIT

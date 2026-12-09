/**
 * Encurtadores genéricos e domínios próprios de grupos/canais de ofertas vistos nas amostras reais dos canais
 * SÓ OFERTA DE PLACA DE VÍDEO e Samuel F3lipe - Promoções. São os únicos hosts que o resolvedor requisita.
 */
export const REDIRECT_HOSTS: readonly string[] = [
    // Encurtadores genéricos
    "bit.ly",
    "bityl.co",
    "cutt.ly",
    "is.gd",
    "tinyurl.com",
    "tidd.ly",
    "qrco.de",
    "l1nk.dev",
    // Domínios próprios dos canais/grupos
    "ofertou.ai",
    "ofertou.xyz",
    "eioferta.com.br",
    "compre.vc",
    "lmdee.link",
    "afiliadoflow.com.br",
]

/** Redes de afiliados e rastreadores que aparecem no meio de uma cadeia (ex.: cutt.ly → awin1.com → loja). */
export const TRACKER_HOSTS: readonly string[] = [
    "awin1.com",
    "viglink.com",
    "redirectingat.com",
    "skimresources.com",
    "linksynergy.com",
    "lomadee.com",
    "adj.st",
    "tinyl.io",
]

/**
 * Lojas e seus links curtos/de afiliado. O resolvedor NUNCA requisita esses hosts: ao chegar neles, devolve o URL
 * como está (com os parâmetros de afiliado) em vez de seguir os redirecionamentos da própria loja.
 */
export const STORE_HOSTS: readonly string[] = [
    // Amazon
    "amazon.com.br",
    "amazon.com",
    "amzn.to",
    "amzn.com",
    "a.co",
    "link.amazon",
    "amzlinks.in",
    // Mercado Livre / Mercado Pago
    "mercadolivre.com.br",
    "mercadolivre.com",
    "mercadolibre.com",
    "meli.la",
    "mpago.li",
    "mercadopago.com.br",
    // AliExpress
    "aliexpress.com",
    "s.click.aliexpress.com",
    "a.aliexpress.com",
    // Shopee
    "shopee.com.br",
    "s.shopee.com.br",
    "shope.ee",
    "shp.ee",
    // Shein / Temu
    "shein.com",
    "shein.com.br",
    "onelink.shein.com",
    "temu.com",
    "temu.to",
    // Magalu
    "magazineluiza.com.br",
    "magazineluiza.onelink.me",
    "magazinevoce.com.br",
    "divulgador.magalu.com",
    "magalu.com",
    "maga.lu",
    // Outras lojas frequentes nas amostras
    "kabum.com.br",
    "terabyteshop.com.br",
    "pichau.com.br",
    "americanas.com.br",
    "casasbahia.com.br",
    "netshoes.com.br",
    "patoloco.com.br",
]

/**
 * Links curtos de afiliados nas lojas que o Afilimax converte, mas cujo provider precisa do URL de produto:
 * Shopee (`s.shopee.com.br`, `shope.ee`) e Magalu (`divulgador.magalu.com`). Passe em `expandStoreHosts` para
 * resolver só esse salto; a página da loja de destino não é requisitada.
 */
export const STORE_SHORT_LINK_HOSTS: readonly string[] = ["s.shopee.com.br", "shope.ee", "divulgador.magalu.com"]

const matchesHost = (hostname: string, host: string) => hostname === host || hostname.endsWith(`.${host}`)

const hostOf = (url: string | URL): string | null => {
    try {
        return (typeof url === "string" ? new URL(url) : url).hostname.toLowerCase()
    } catch {
        return null
    }
}

const inList = (url: string | URL, hosts: readonly string[]) => {
    const hostname = hostOf(url)

    return hostname !== null && hosts.some((host) => matchesHost(hostname, host))
}

/** True quando o URL é de um encurtador ou domínio próprio de grupo conhecido (host exato ou subdomínio). */
export function isRedirectHost(url: string | URL, hosts: readonly string[] = REDIRECT_HOSTS): boolean {
    return inList(url, hosts)
}

/** True quando o URL é de uma rede de afiliados/rastreador conhecido. */
export function isTrackerHost(url: string | URL, hosts: readonly string[] = TRACKER_HOSTS): boolean {
    return inList(url, hosts)
}

/** True quando o URL é de uma loja (ou link curto de loja) conhecida. */
export function isStoreHost(url: string | URL, hosts: readonly string[] = STORE_HOSTS): boolean {
    return inList(url, hosts)
}

/** True quando o URL é um link curto de loja de `STORE_SHORT_LINK_HOSTS`. */
export function isStoreShortLink(url: string | URL, hosts: readonly string[] = STORE_SHORT_LINK_HOSTS): boolean {
    return inList(url, hosts)
}

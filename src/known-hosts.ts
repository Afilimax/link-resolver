/**
 * Encurtadores e domínios próprios de afiliados vistos nos canais de ofertas (amostras reais dos canais
 * SÓ OFERTA DE PLACA DE VÍDEO e Samuel F3lipe - Promoções) que redirecionam para a loja.
 */
export const REDIRECT_HOSTS: readonly string[] = [
    // Encurtadores genéricos
    "bit.ly",
    "cutt.ly",
    "is.gd",
    "tinyurl.com",
    "tidd.ly",
    "l1nk.dev",
    // Lojas: links curtos de afiliado
    "amzn.to",
    "link.amazon",
    "meli.la",
    "mercadolivre.com",
    "mpago.li",
    "s.click.aliexpress.com",
    "a.aliexpress.com",
    "s.shopee.com.br",
    "shope.ee",
    "divulgador.magalu.com",
    "magazineluiza.onelink.me",
    "onelink.shein.com",
    "temu.to",
    // Domínios próprios dos canais/grupos
    "ofertou.ai",
    "ofertou.xyz",
    "eioferta.com.br",
    "compre.vc",
    "lmdee.link",
    "afiliadoflow.com.br",
    "patoloco.com.br",
]

const matchesHost = (hostname: string, host: string) => hostname === host || hostname.endsWith(`.${host}`)

/** True quando o URL pertence a um domínio de redirecionamento conhecido (host exato ou subdomínio). */
export function isRedirectHost(url: string | URL, hosts: readonly string[] = REDIRECT_HOSTS): boolean {
    let hostname: string

    try {
        hostname = (typeof url === "string" ? new URL(url) : url).hostname.toLowerCase()
    } catch {
        return false
    }

    return hosts.some((host) => matchesHost(hostname, host))
}

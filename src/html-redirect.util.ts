// Páginas intersticiais de redirecionamento são pequenas; acima disso o JavaScript é de uma página comum
// (login, carrinho...) e `location = ...` não indica que a página é só uma ponte.
export const MAX_SCRIPT_REDIRECT_BODY = 4096

const META_REFRESH = /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/i
const META_CONTENT_URL = /content\s*=\s*["'][^"']*?url\s*=\s*['"]?([^"'>\s]+)/i
const SCRIPT_REDIRECT =
    /(?:window\.|top\.|self\.|document\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']|location\.(?:replace|assign)\(\s*["']([^"']+)["']\s*\)/i

const decodeEntities = (value: string) => value.replace(/&amp;/gi, "&").replace(/&#38;/g, "&")

/**
 * Procura o próximo destino em uma página de redirecionamento: `<meta http-equiv="refresh">` sempre;
 * redirecionamento JavaScript apenas quando o corpo é minúsculo e foi lido por inteiro.
 */
export function extractHtmlRedirect(html: string, complete: boolean): string | null {
    const meta = html.match(META_REFRESH)?.[0]
    const metaUrl = meta?.match(META_CONTENT_URL)?.[1]

    if (metaUrl) return decodeEntities(metaUrl)

    if (!complete || html.length > MAX_SCRIPT_REDIRECT_BODY) return null

    const script = html.match(SCRIPT_REDIRECT)
    const scriptUrl = script?.[1] ?? script?.[2]

    return scriptUrl ? decodeEntities(scriptUrl) : null
}

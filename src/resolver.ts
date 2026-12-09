import http, { IncomingMessage } from "node:http"
import dns from "node:dns/promises"
import { isIP } from "node:net"
import https from "node:https"

import { REDIRECT_HOSTS, TRACKER_HOSTS, isRedirectHost, isStoreHost, isTrackerHost } from "./known-hosts"
import { ChainHop, LinkResolverOptions, ResolveHost, ResolveOutcome, ResolvedLink } from "./types"
import { extractHtmlRedirect, MAX_SCRIPT_REDIRECT_BODY } from "./html-redirect.util"
import { isPrivateAddress } from "./ip.util"
import { LinkResolverError } from "./errors"

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_URL_LENGTH = 8192
const MAX_HTML_BYTES = 65536
const DEFAULT_USER_AGENT = "Mozilla/5.0 (compatible; AfilimaxLinkResolver/0.1; +https://afilimax.net)"
const BLOCKED_HOSTNAMES = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp)$/i

const defaultResolveHost: ResolveHost = async (hostname) => {
    const addresses = await dns.lookup(hostname, { all: true, verbatim: true })

    return addresses.map((entry) => entry.address)
}

type Settings = Required<Omit<LinkResolverOptions, "stopWhen">> & Pick<LinkResolverOptions, "stopWhen">

const withDefaults = (options: LinkResolverOptions): Settings => ({
    maxRedirects: options.maxRedirects ?? 10,
    timeoutMs: options.timeoutMs ?? 8000,
    totalTimeoutMs: options.totalTimeoutMs ?? 20000,
    followHtmlRedirects: options.followHtmlRedirects ?? true,
    extraHosts: options.extraHosts ?? [],
    extraTrackerHosts: options.extraTrackerHosts ?? [],
    expandStoreHosts: options.expandStoreHosts ?? [],
    maxStoreExpansions: options.maxStoreExpansions ?? 1,
    stopWhen: options.stopWhen,
    allowedPorts: options.allowedPorts ?? [80, 443],
    allowPrivateNetworks: options.allowPrivateNetworks ?? false,
    userAgent: options.userAgent ?? DEFAULT_USER_AGENT,
    resolveHost: options.resolveHost ?? defaultResolveHost,
})

const hostForIp = (hostname: string) => hostname.replace(/^\[|\]$/g, "")

// Checagem antes de conectar: protocolo, credenciais, porta e host evidentemente interno.
function assertAllowed(url: URL, settings: Settings, chain: ChainHop[]) {
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new LinkResolverError("BLOCKED_PROTOCOL", `Protocolo não permitido: ${url.protocol}`, chain)
    }

    if (url.username || url.password) {
        throw new LinkResolverError("INVALID_URL", "URLs com credenciais não são permitidas", chain)
    }

    const port = Number(url.port || (url.protocol === "https:" ? 443 : 80))

    if (!settings.allowedPorts.includes(port)) {
        throw new LinkResolverError("BLOCKED_PORT", `Porta não permitida: ${port}`, chain)
    }

    if (settings.allowPrivateNetworks) return

    const hostname = hostForIp(url.hostname)
    const literalIp = isIP(hostname) !== 0

    if ((literalIp && isPrivateAddress(hostname)) || (!literalIp && BLOCKED_HOSTNAMES.test(hostname))) {
        throw new LinkResolverError("BLOCKED_HOST", `Host interno bloqueado: ${url.hostname}`, chain)
    }
}

// A validação de IP acontece aqui, no momento da conexão: o IP validado é o mesmo que será usado
// (sem janela para DNS rebinding entre "checar" e "conectar").
export const createGuardedLookup = (settings: Settings) =>
    ((hostname: string, lookupOptions: { all?: boolean }, callback: (...args: unknown[]) => void) => {
        settings
            .resolveHost(hostname)
            .then((addresses) => {
                if (addresses.length === 0) throw new Error(`Sem endereços para ${hostname}`)

                if (!settings.allowPrivateNetworks && addresses.some(isPrivateAddress)) {
                    throw new LinkResolverError("BLOCKED_HOST", `Host resolve para rede interna: ${hostname}`)
                }

                if (lookupOptions.all) {
                    callback(
                        null,
                        addresses.map((address) => ({ address, family: isIP(address) })),
                    )
                } else {
                    callback(null, addresses[0], isIP(addresses[0]))
                }
            })
            .catch((error) => callback(error))
    }) as unknown as NonNullable<http.RequestOptions["lookup"]>

type HopResponse = { status: number; location: string | null; body: string | null; complete: boolean }

function requestHop(url: URL, settings: Settings, signal: AbortSignal): Promise<HopResponse> {
    return new Promise((resolve, reject) => {
        const client = url.protocol === "https:" ? https : http

        const request = client.request(
            url,
            {
                method: "GET",
                headers: {
                    "user-agent": settings.userAgent,
                    accept: "text/html,application/xhtml+xml,*/*;q=0.8",
                    "accept-encoding": "identity",
                },
                lookup: createGuardedLookup(settings),
                timeout: settings.timeoutMs,
                signal,
            },
            (response: IncomingMessage) => {
                const status = response.statusCode as number
                const location = REDIRECT_STATUSES.has(status) ? (response.headers.location ?? null) : null
                const isHtml = /html/i.test(String(response.headers["content-type"] ?? ""))

                if (location !== null || status !== 200 || !settings.followHtmlRedirects || !isHtml) {
                    response.destroy()
                    resolve({ status, location, body: null, complete: false })

                    return
                }

                const chunks: Buffer[] = []
                let size = 0

                response.on("data", (chunk: Buffer) => {
                    const room = MAX_HTML_BYTES - size

                    // Nunca guarda além do limite, mesmo que o chunk recebido seja maior.
                    chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk)
                    size += chunk.length

                    if (size > MAX_HTML_BYTES) response.destroy()
                })
                response.on("close", () => {
                    const complete = response.complete && size <= MAX_SCRIPT_REDIRECT_BODY
                    resolve({ status, location: null, body: Buffer.concat(chunks).toString("utf8"), complete })
                })
                response.on("error", reject)
            },
        )

        request.on("timeout", () => request.destroy(new LinkResolverError("TIMEOUT", "Tempo esgotado na requisição")))
        request.on("error", reject)
        request.end()
    })
}

function toLinkError(error: unknown, chain: ChainHop[], signal: AbortSignal): LinkResolverError {
    if (error instanceof LinkResolverError) return new LinkResolverError(error.code, error.message, chain)

    if (signal.aborted) return new LinkResolverError("TIMEOUT", "Tempo total de resolução esgotado", chain)

    return new LinkResolverError("NETWORK_ERROR", error instanceof Error ? error.message : String(error), chain)
}

function parseUrl(raw: string, base?: string): URL {
    try {
        if (raw.length > MAX_URL_LENGTH) throw new Error("URL muito longa")

        return new URL(raw.trim(), base)
    } catch {
        throw new LinkResolverError("INVALID_URL", `URL inválida: ${raw.slice(0, 200)}`)
    }
}

function isExpandableStoreLink(url: URL, settings: Settings, storeExpansions: number) {
    return storeExpansions < settings.maxStoreExpansions && isRedirectHost(url, settings.expandStoreHosts)
}

function stopReason(url: URL, settings: Settings, storeExpansions: number): "store" | "unlisted" | "custom" | null {
    if (settings.stopWhen?.(url)) return "custom"

    if (isExpandableStoreLink(url, settings, storeExpansions)) return null

    if (isStoreHost(url)) return "store"

    const resolvable =
        isRedirectHost(url, [...REDIRECT_HOSTS, ...settings.extraHosts]) ||
        isTrackerHost(url, [...TRACKER_HOSTS, ...settings.extraTrackerHosts])

    return resolvable ? null : "unlisted"
}

/**
 * Segue os redirecionamentos de encurtadores e domínios próprios de grupos conhecidos (parando nas lojas) e devolve o destino final
 * e a cadeia percorrida. Lança `LinkResolverError` (com a cadeia parcial em `chain`) quando falha.
 */
export async function resolveLink(input: string, options: LinkResolverOptions = {}): Promise<ResolvedLink> {
    const settings = withDefaults(options)
    const chain: ChainHop[] = []
    const visited = new Set<string>()
    const deadline = AbortSignal.timeout(settings.totalTimeoutMs)

    let current = parseUrl(input)
    let redirects = 0
    let storeExpansions = 0

    for (;;) {
        try {
            assertAllowed(current, settings, chain)

            const key = current.href

            if (visited.has(key)) {
                // Páginas que exigem cookie "ricocheteiam" via HTML/JS e voltam a si mesmas (ex.: Mercado Livre):
                // o destino útil é a página que originou a ponte HTML, não um erro.
                const bridge = chain.findLast((hop) => hop.via === "html")

                if (bridge)
                    return {
                        originalUrl: input,
                        finalUrl: bridge.url,
                        status: bridge.status,
                        stoppedAt: "end",
                        redirects,
                        chain,
                    }

                throw new LinkResolverError("REDIRECT_LOOP", `Loop de redirecionamento em ${key}`, chain)
            }

            visited.add(key)

            // Só requisita encurtadores/domínios de grupos e rastreadores conhecidos: lojas (e qualquer host
            // desconhecido) terminam a resolução com o URL intacto, sem seguir os redirecionamentos da própria loja.
            const stoppedAt = stopReason(current, settings, storeExpansions)

            if (stoppedAt) {
                chain.push({ url: key, status: null, via: "final" })

                return { originalUrl: input, finalUrl: key, status: null, stoppedAt, redirects, chain }
            }

            if (isExpandableStoreLink(current, settings, storeExpansions)) storeExpansions += 1

            const hop = await requestHop(current, settings, deadline)
            const next = hop.location ?? (hop.body !== null ? extractHtmlRedirect(hop.body, hop.complete) : null)

            if (next === null) {
                chain.push({ url: key, status: hop.status, via: "final" })

                return { originalUrl: input, finalUrl: key, status: hop.status, stoppedAt: "end", redirects, chain }
            }

            chain.push({ url: key, status: hop.status, via: hop.location !== null ? "http" : "html" })

            if (redirects >= settings.maxRedirects) {
                throw new LinkResolverError(
                    "TOO_MANY_REDIRECTS",
                    `Mais de ${settings.maxRedirects} redirecionamentos`,
                    chain,
                )
            }

            redirects += 1
            current = parseUrl(next, key)
        } catch (error) {
            throw toLinkError(error, chain, deadline)
        }
    }
}

/** Igual a `resolveLink`, mas devolve o erro em vez de lançá-lo. */
export async function tryResolveLink(input: string, options: LinkResolverOptions = {}): Promise<ResolveOutcome> {
    try {
        return { ok: true, url: input, result: await resolveLink(input, options) }
    } catch (error) {
        return { ok: false, url: input, error: error as Error }
    }
}

/** Resolve vários links com concorrência limitada; nunca lança, cada item traz `ok` e o resultado ou o erro. */
export async function resolveLinks(
    inputs: string[],
    options: LinkResolverOptions & { concurrency?: number } = {},
): Promise<ResolveOutcome[]> {
    const { concurrency = 5, ...resolverOptions } = options
    const outcomes: ResolveOutcome[] = new Array(inputs.length)
    let cursor = 0

    const worker = async () => {
        while (cursor < inputs.length) {
            const index = cursor++

            outcomes[index] = await tryResolveLink(inputs[index], resolverOptions)
        }
    }

    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, inputs.length)) }, worker))

    return outcomes
}

export type LinkResolver = {
    resolve: (url: string) => Promise<ResolvedLink>
    tryResolve: (url: string) => Promise<ResolveOutcome>
    resolveMany: (urls: string[], concurrency?: number) => Promise<ResolveOutcome[]>
}

/** Cria um resolvedor com opções fixas (limites, portas, `stopWhen`...). */
export function createLinkResolver(options: LinkResolverOptions = {}): LinkResolver {
    return {
        resolve: (url) => resolveLink(url, options),
        tryResolve: (url) => tryResolveLink(url, options),
        resolveMany: (urls, concurrency) => resolveLinks(urls, { ...options, concurrency }),
    }
}

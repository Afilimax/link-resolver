export type LinkResolverErrorCode =
    | "INVALID_URL"
    | "BLOCKED_PROTOCOL"
    | "BLOCKED_PORT"
    | "BLOCKED_HOST"
    | "TOO_MANY_REDIRECTS"
    | "REDIRECT_LOOP"
    | "TIMEOUT"
    | "NETWORK_ERROR"

export type ChainHop = {
    /** URL requisitada neste passo. */
    url: string
    /** Status HTTP recebido; null quando a requisição não chegou a ser feita (ex.: parou antes por `stopWhen`). */
    status: number | null
    /** Como o próximo passo foi descoberto: cabeçalho Location, HTML (meta refresh/JS) ou passo final. */
    via: "http" | "html" | "final"
}

export type ResolvedLink = {
    originalUrl: string
    finalUrl: string
    /** Status HTTP do passo final; null quando parou por `stopWhen` sem requisitar o destino. */
    status: number | null
    /** Quantidade de redirecionamentos seguidos. */
    redirects: number
    chain: ChainHop[]
}

export type ResolveHost = (hostname: string) => Promise<string[]>

export type LinkResolverOptions = {
    /** Máximo de redirecionamentos seguidos (padrão: 10). */
    maxRedirects?: number
    /** Tempo máximo por requisição, em ms (padrão: 8000). */
    timeoutMs?: number
    /** Tempo máximo da resolução inteira, em ms (padrão: 20000). */
    totalTimeoutMs?: number
    /** Segue meta refresh e redirecionamentos JavaScript de páginas intersticiais minúsculas (padrão: true). */
    followHtmlRedirects?: boolean
    /** Interrompe sem requisitar o URL quando o predicado retorna true (ex.: já chegou na loja final). */
    stopWhen?: (url: URL) => boolean
    /** Portas permitidas (padrão: 80 e 443). */
    allowedPorts?: number[]
    /** Permite destinos em redes privadas/loopback. Mantenha false em produção (padrão: false). */
    allowPrivateNetworks?: boolean
    /** User-Agent enviado em cada requisição. */
    userAgent?: string
    /** Resolve nomes via DNS; substituível para testes. A validação continua valendo no momento da conexão. */
    resolveHost?: ResolveHost
}

export type ResolveFailure = { ok: false; url: string; error: Error }
export type ResolveSuccess = { ok: true; url: string; result: ResolvedLink }
export type ResolveOutcome = ResolveSuccess | ResolveFailure

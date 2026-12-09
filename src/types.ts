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
    /** Status HTTP recebido; null quando a requisição não chegou a ser feita (loja, host fora das listas ou `stopWhen`). */
    status: number | null
    /** Como o próximo passo foi descoberto: cabeçalho Location, HTML (meta refresh/JS) ou passo final. */
    via: "http" | "html" | "final"
}

export type ResolvedLink = {
    originalUrl: string
    finalUrl: string
    /** Status HTTP do passo final; null quando o destino não foi requisitado (loja, host fora das listas ou `stopWhen`). */
    status: number | null
    /**
     * Por que a resolução terminou: "end" (host resolvível respondeu sem redirecionar), "store" (chegou a uma loja
     * conhecida, não requisitada), "unlisted" (host que não é encurtador/rastreador conhecido, não requisitado) ou
     * "custom" (`stopWhen`).
     */
    stoppedAt: "end" | "store" | "unlisted" | "custom"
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
    /** Hosts adicionais a resolver (encurtadores/domínios próprios de grupos), além de `REDIRECT_HOSTS`. */
    extraHosts?: string[]
    /** Rastreadores adicionais atravessados no meio da cadeia, além de `TRACKER_HOSTS`. */
    extraTrackerHosts?: string[]
    /**
     * Links curtos de loja que podem ser requisitados (exceção à regra de nunca requisitar lojas), ex.:
     * `STORE_SHORT_LINK_HOSTS`. Só o link curto é requisitado: o destino (uma loja) volta sem ser requisitado.
     */
    expandStoreHosts?: string[]
    /** Máximo de links curtos de loja requisitados por resolução (padrão: 1). */
    maxStoreExpansions?: number
    /** Interrompe sem requisitar o URL quando o predicado retorna true (além de lojas e hosts desconhecidos). */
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

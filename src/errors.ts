import { ChainHop, LinkResolverErrorCode } from "./types"

export class LinkResolverError extends Error {
    readonly code: LinkResolverErrorCode
    /** Passos já percorridos antes da falha. */
    readonly chain: ChainHop[]

    constructor(code: LinkResolverErrorCode, message: string, chain: ChainHop[] = []) {
        super(message)
        this.name = "LinkResolverError"
        this.code = code
        this.chain = chain
    }
}

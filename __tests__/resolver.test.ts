import { AddressInfo } from "node:net"
import dns from "node:dns/promises"
import https from "node:https"
import http from "node:http"

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import {
    LinkResolverError,
    STORE_SHORT_LINK_HOSTS,
    createLinkResolver,
    resolveLink,
    resolveLinks,
    tryResolveLink,
} from "../src"
import { createGuardedLookup } from "../src/resolver"

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void

let server: http.Server
let port: number
let base: string

const routes: Record<string, Handler> = {}

const redirect = (to: string, status = 302): Handler => {
    return (_req, res) => {
        res.writeHead(status, { location: to })
        res.end()
    }
}

const html = (body: string, status = 200): Handler => {
    return (_req, res) => {
        res.writeHead(status, { "content-type": "text/html; charset=utf-8" })
        res.end(body)
    }
}

// Aponta qualquer nome ".test" para o servidor local.
const local = { allowPrivateNetworks: true, allowedPorts: [0], resolveHost: async () => ["127.0.0.1"] }
const opts = () => ({ ...local, allowedPorts: [port], extraHosts: ["test"] })

beforeAll(async () => {
    server = http.createServer((req, res) => {
        const handler = routes[req.url?.split("?")[0] ?? ""]

        if (!handler) {
            res.writeHead(404)
            res.end()

            return
        }

        handler(req, res)
    })

    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    port = (server.address() as AddressInfo).port
    base = `http://short.test:${port}`
})

afterAll(() => {
    server.close()
})

describe("resolveLink — cadeias de redirecionamento", () => {
    it("segue a cadeia 301 → 302 → destino e registra cada passo", async () => {
        routes["/a"] = redirect(`${base}/b`, 301)
        routes["/b"] = redirect("/c") // relativo
        routes["/c"] = html("<html>produto</html>")

        const result = await resolveLink(`${base}/a`, opts())

        expect(result.finalUrl).toBe(`${base}/c`)
        expect(result.status).toBe(200)
        expect(result.redirects).toBe(2)
        expect(result.originalUrl).toBe(`${base}/a`)
        expect(result.chain.map((hop) => [hop.status, hop.via])).toEqual([
            [301, "http"],
            [302, "http"],
            [200, "final"],
        ])
    })

    it("devolve o próprio URL quando não há redirecionamento, mesmo com status de erro", async () => {
        routes["/direto"] = (_req, res) => {
            res.writeHead(200, { "content-type": "application/json" })
            res.end("{}")
        }

        expect(await resolveLink(`${base}/direto`, opts())).toMatchObject({ finalUrl: `${base}/direto`, redirects: 0 })
        expect(await resolveLink(`${base}/inexistente`, opts())).toMatchObject({ status: 404, redirects: 0 })
    })

    it("3xx sem Location é tratado como destino final", async () => {
        routes["/sem-location"] = (_req, res) => {
            res.writeHead(302)
            res.end()
        }

        expect(await resolveLink(`${base}/sem-location`, opts())).toMatchObject({ status: 302, redirects: 0 })
    })

    it("segue meta refresh e JavaScript de páginas intersticiais pequenas", async () => {
        routes["/meta"] = html(`<meta http-equiv="refresh" content="0; url=${base}/fim?a=1&amp;b=2">`)
        routes["/js"] = html(`<script>window.location.href = "${base}/fim"</script>`)
        routes["/fim"] = html("ok")

        const meta = await resolveLink(`${base}/meta`, opts())
        const js = await resolveLink(`${base}/js`, opts())

        expect(meta.finalUrl).toBe(`${base}/fim?a=1&b=2`)
        expect(meta.chain[0]).toMatchObject({ via: "html", status: 200 })
        expect(js.finalUrl).toBe(`${base}/fim`)
    })

    it("não segue JavaScript de páginas grandes nem HTML quando followHtmlRedirects é false", async () => {
        routes["/grande"] = html(`<script>location = "${base}/fim"</script>${"x".repeat(5000)}`)

        expect((await resolveLink(`${base}/grande`, opts())).finalUrl).toBe(`${base}/grande`)
        expect((await resolveLink(`${base}/js`, { ...opts(), followHtmlRedirects: false })).finalUrl).toBe(`${base}/js`)
    })

    it("lê no máximo 64 KB do HTML de páginas enormes, sem guardar além do limite", async () => {
        routes["/enorme"] = html("y".repeat(200_000))
        const spy = vi.spyOn(Buffer, "concat")

        try {
            expect((await resolveLink(`${base}/enorme`, opts())).finalUrl).toBe(`${base}/enorme`)

            const kept = (spy.mock.calls[0][0] as Buffer[]).reduce((total, chunk) => total + chunk.length, 0)

            expect(kept).toBeLessThanOrEqual(65536)
        } finally {
            spy.mockRestore()
        }
    })

    it("stopWhen interrompe sem requisitar o destino", async () => {
        routes["/loja"] = redirect("http://loja.test:" + port + "/produto")

        const result = await resolveLink(`${base}/loja`, {
            ...opts(),
            stopWhen: (url) => url.hostname === "loja.test",
        })

        expect(result).toMatchObject({ finalUrl: `http://loja.test:${port}/produto`, status: null, redirects: 1 })
        expect(result.chain.at(-1)).toEqual({ url: `http://loja.test:${port}/produto`, status: null, via: "final" })
    })

    it("usa HTTPS para URLs https", async () => {
        const spy = vi
            .spyOn(https, "request")
            .mockImplementation(((url: URL, options: object, cb: never) =>
                http.request(new URL(url.href.replace("https:", "http:")), options, cb)) as never)

        try {
            routes["/seguro"] = html("ok")
            const result = await resolveLink(`https://short.test:${port}/seguro`, opts())

            expect(result.status).toBe(200)
            expect(spy).toHaveBeenCalledTimes(1)
        } finally {
            spy.mockRestore()
        }
    })

    it("createLinkResolver e resolveLinks aplicam as opções e a concorrência", async () => {
        routes["/ok"] = html("ok")
        const resolver = createLinkResolver(opts())

        expect((await resolver.resolve(`${base}/ok`)).status).toBe(200)
        expect((await resolver.tryResolve("nao é url")).ok).toBe(false)

        const many = await resolver.resolveMany([`${base}/ok`, "ftp://x", `${base}/ok`], 2)

        expect(many.map((item) => item.ok)).toEqual([true, false, true])
        expect(await resolveLinks([], opts())).toEqual([])
        expect((await resolveLinks([`${base}/ok`], { ...opts(), concurrency: 0 }))[0].ok).toBe(true)
    })
})

describe("resolveLink — limites e erros", () => {
    const expectError = async (promise: Promise<unknown>, code: string) => {
        const error = await promise.then(
            () => null,
            (e) => e as LinkResolverError,
        )

        expect(error).toBeInstanceOf(LinkResolverError)
        expect(error?.code).toBe(code)

        return error as LinkResolverError
    }

    it("limita redirecionamentos e preserva a cadeia parcial", async () => {
        for (let i = 0; i < 5; i++) routes[`/n${i}`] = redirect(`${base}/n${i + 1}`)

        const error = await expectError(resolveLink(`${base}/n0`, { ...opts(), maxRedirects: 3 }), "TOO_MANY_REDIRECTS")

        expect(error.chain).toHaveLength(4)
    })

    it("detecta loops", async () => {
        routes["/l1"] = redirect(`${base}/l2`)
        routes["/l2"] = redirect(`${base}/l1`)

        await expectError(resolveLink(`${base}/l1`, opts()), "REDIRECT_LOOP")
    })

    it("página que ricocheteia via HTML e volta a si mesma (exige cookie) é o destino final", async () => {
        routes["/lista"] = html(`<script>location.href="${base}/ponte?go=1"</script>`)
        routes["/ponte"] = redirect(`${base}/lista`)

        const result = await resolveLink(`${base}/lista`, opts())

        expect(result).toMatchObject({ finalUrl: `${base}/lista`, status: 200, redirects: 2 })
    })

    it("rejeita URL inválida, longa, com credenciais ou protocolo não http", async () => {
        await expectError(resolveLink("isso não é url"), "INVALID_URL")
        await expectError(resolveLink(`http://short.test/${"a".repeat(9000)}`), "INVALID_URL")
        await expectError(resolveLink(`http://user:pass@short.test:${port}/x`, opts()), "INVALID_URL")
        await expectError(resolveLink("ftp://short.test/x"), "BLOCKED_PROTOCOL")
        await expectError(resolveLink("file:///etc/passwd"), "BLOCKED_PROTOCOL")
    })

    it("rejeita redirecionamento para protocolo não http (deep link) ou URL inválida", async () => {
        routes["/app"] = redirect("shopee://product/1")
        routes["/ruim"] = redirect("http://[::")

        const error = await expectError(resolveLink(`${base}/app`, opts()), "BLOCKED_PROTOCOL")

        expect(error.chain).toHaveLength(1)
        await expectError(resolveLink(`${base}/ruim`, opts()), "INVALID_URL")
    })

    it("só permite as portas configuradas (80/443 por padrão)", async () => {
        await expectError(
            resolveLink("http://short.test:8080/x", { resolveHost: async () => ["8.8.8.8"] }),
            "BLOCKED_PORT",
        )
        await expectError(
            resolveLink("https://short.test:22/x", { resolveHost: async () => ["8.8.8.8"] }),
            "BLOCKED_PORT",
        )
        await expectError(resolveLink("https://short.test/x", { allowedPorts: [80] }), "BLOCKED_PORT")
        await expectError(resolveLink("http://short.test/x", { allowedPorts: [443] }), "BLOCKED_PORT")
    })

    it("converte falhas de rede e timeouts", async () => {
        routes["/lento"] = () => undefined // nunca responde

        await expectError(resolveLink(`${base}/lento`, { ...opts(), timeoutMs: 100 }), "TIMEOUT")
        await expectError(resolveLink(`${base}/lento`, { ...opts(), totalTimeoutMs: 100, timeoutMs: 5000 }), "TIMEOUT")
        await expectError(
            resolveLink(`http://short.test:${port}/x`, { ...opts(), resolveHost: async () => [] }),
            "NETWORK_ERROR",
        )
        await expectError(
            resolveLink(`http://short.test:${port}/x`, {
                ...opts(),
                resolveHost: () => Promise.reject("falha de dns"),
            }),
            "NETWORK_ERROR",
        )
        // porta fechada
        const closed = http.createServer().listen(0, "127.0.0.1")
        await new Promise((done) => closed.once("listening", done))
        const closedPort = (closed.address() as AddressInfo).port
        closed.close()
        await expectError(
            resolveLink(`http://short.test:${closedPort}/`, {
                ...local,
                allowedPorts: [closedPort],
                extraHosts: ["test"],
            }),
            "NETWORK_ERROR",
        )
    })

    it("tryResolveLink devolve ok/erro sem lançar", async () => {
        routes["/ok2"] = html("ok")

        expect(await tryResolveLink(`${base}/ok2`, opts())).toMatchObject({ ok: true, url: `${base}/ok2` })
        expect(await tryResolveLink("ftp://x")).toMatchObject({ ok: false })
    })
})

describe("resolveLink — proteção contra SSRF", () => {
    const publicDns = { resolveHost: async () => ["93.184.216.34"] }

    it.each([
        "http://127.0.0.1/x",
        "http://127.1/x",
        "http://2130706433/x",
        "http://0x7f.0.0.1/x",
        "http://0/x",
        "http://10.0.0.5/x",
        "http://172.16.0.1/x",
        "http://192.168.1.1/x",
        "http://169.254.169.254/latest/meta-data/",
        "http://100.64.0.1/x",
        "http://[::1]/x",
        "http://[::]/x",
        "http://[fe80::1]/x",
        "http://[fd00::1]/x",
        "http://[::ffff:127.0.0.1]/x",
        "http://[::ffff:7f00:1]/x",
        "http://[64:ff9b::a00:1]/x",
        "http://[2002:7f00:1::]/x",
        "http://localhost/x",
        "http://app.localhost/x",
        "http://servidor.internal/x",
        "http://impressora.local/x",
    ])("bloqueia destino interno direto: %s", async (url) => {
        const error = await resolveLink(url, publicDns).catch((e) => e)

        expect(error).toBeInstanceOf(LinkResolverError)
        expect(error.code).toBe("BLOCKED_HOST")
    })

    it("bloqueia nomes que resolvem para endereço interno (qualquer um dos endereços)", async () => {
        for (const addresses of [["127.0.0.1"], ["8.8.8.8", "10.0.0.1"], ["::1"], ["169.254.169.254"]]) {
            const error = await resolveLink(`http://evil.test:${port}/x`, {
                allowedPorts: [port],
                extraHosts: ["test"],
                resolveHost: async () => addresses,
            }).catch((e) => e)

            expect(error.code).toBe("BLOCKED_HOST")
        }
    })

    it("bloqueia redirecionamento de host público para destino interno", async () => {
        routes["/ssrf"] = redirect("http://169.254.169.254/latest/meta-data/")
        routes["/ssrf2"] = redirect(`http://interno.test:${port}/segredo`)
        routes["/segredo"] = html("segredo")

        const direct = await resolveLink(`${base}/ssrf`, {
            ...opts(),
            allowedPorts: [port, 80],
            allowPrivateNetworks: false,
        }).catch((e) => e)
        const viaDns = await resolveLink(`http://publico.test:${port}/ssrf2`, {
            allowedPorts: [port],
            extraHosts: ["test"],
            resolveHost: async (host) => (host === "publico.test" ? ["127.0.0.1"] : ["127.0.0.1"]),
        }).catch((e) => e)

        expect(direct.code).toBe("BLOCKED_HOST")
        expect(viaDns.code).toBe("BLOCKED_HOST")
    })
})

describe("DNS e lookup protegido", () => {
    const settings = (resolveHost: () => Promise<string[]>, allowPrivateNetworks = false) =>
        ({ resolveHost, allowPrivateNetworks }) as never

    const run = (lookup: ReturnType<typeof createGuardedLookup>, all: boolean) =>
        new Promise<unknown[]>((resolve) =>
            (lookup as unknown as (...args: unknown[]) => void)("x.test", { all }, (...args: unknown[]) =>
                resolve(args),
            ),
        )

    it("valida o IP a cada conexão (rebinding): a 1ª resposta pública não vale para a 2ª", async () => {
        let calls = 0
        const lookup = createGuardedLookup(settings(async () => (calls++ === 0 ? ["93.184.216.34"] : ["127.0.0.1"])))

        expect(await run(lookup, false)).toEqual([null, "93.184.216.34", 4])
        expect(((await run(lookup, false))[0] as LinkResolverError).code).toBe("BLOCKED_HOST")
    })

    it("devolve um endereço ou a lista conforme a opção `all`", async () => {
        const lookup = createGuardedLookup(settings(async () => ["8.8.8.8", "2606:4700::1111"]))

        expect(await run(lookup, false)).toEqual([null, "8.8.8.8", 4])
        expect(await run(lookup, true)).toEqual([
            null,
            [
                { address: "8.8.8.8", family: 4 },
                { address: "2606:4700::1111", family: 6 },
            ],
        ])
    })

    it("rejeita endereços internos, a menos que redes privadas estejam liberadas", async () => {
        const [blocked] = await run(createGuardedLookup(settings(async () => ["10.0.0.1"])), false)
        const allowed = await run(createGuardedLookup(settings(async () => ["10.0.0.1"], true)), false)

        expect((blocked as LinkResolverError).code).toBe("BLOCKED_HOST")
        expect(allowed).toEqual([null, "10.0.0.1", 4])
    })

    it("usa o DNS do sistema por padrão", async () => {
        const spy = vi.spyOn(dns, "lookup").mockResolvedValue([{ address: "127.0.0.1", family: 4 }] as never)

        try {
            routes["/dns"] = html("ok")
            const result = await resolveLink(`http://dns.test:${port}/dns`, {
                extraHosts: ["test"],
                allowPrivateNetworks: true,
                allowedPorts: [port],
            })

            expect(result.status).toBe(200)
            expect(spy).toHaveBeenCalledWith("dns.test", { all: true, verbatim: true })
        } finally {
            spy.mockRestore()
        }
    })
})

describe("resolveLink — só encurtadores/domínios de grupos; para nas lojas", () => {
    const never = { resolveHost: async () => Promise.reject(new Error("não deveria resolver DNS")) }

    it.each([
        "https://amzn.to/3Vq840u",
        "https://link.amazon/xyz",
        "https://www.amazon.com.br/dp/B0?tag=afiliado-20&linkCode=ll1",
        "https://mercadolivre.com/sec/22zW5HR",
        "https://meli.la/1uVkoSZ",
        "https://www.mercadolivre.com.br/social/cmdias?matt_word=x&matt_tool=1",
        "https://s.click.aliexpress.com/e/_DFW1Mah",
        "https://pt.aliexpress.com/item/1005006529850086.html?aff_fcid=abc",
        "https://s.shopee.com.br/20ZfjIhvHR",
        "https://shope.ee/3pzwq5eCPo",
        "https://br.shp.ee/abc",
        "https://onelink.shein.com/16/abc",
        "https://br.shein.com/p-1.html?src_identifier=x",
        "https://divulgador.magalu.com/TBtfg7pz",
        "https://magazineluiza.onelink.me/589508454/pjy8tub0",
        "https://www.kabum.com.br/produto/1?aw_affid=1&awc=2_3_4",
    ])("não requisita nem altera links de loja: %s", async (url) => {
        const result = await resolveLink(url, never)

        expect(result).toMatchObject({ finalUrl: new URL(url).href, status: null, stoppedAt: "store", redirects: 0 })
        expect(result.chain).toEqual([{ url: new URL(url).href, status: null, via: "final" }])
    })

    it("resolve encurtador e para na loja preservando URL e parâmetros de afiliado", async () => {
        const store = `http://www.kabum.com.br:${port}/produto/520724/placa?aw_affid=1476438&awc=17729_17_c060&utm=x%20y`

        routes["/enc"] = redirect(store, 301)

        const result = await resolveLink(`${base}/enc`, opts())

        expect(result).toMatchObject({ finalUrl: store, status: null, stoppedAt: "store", redirects: 1 })
        expect(result.chain.map((hop) => [hop.status, hop.via])).toEqual([
            [301, "http"],
            [null, "final"],
        ])
    })

    it("atravessa rastreadores de afiliado (cutt.ly → awin1 → loja) e para na loja", async () => {
        const store = `http://www.kabum.com.br:${port}/produto/1?aw=1`

        routes["/cutt"] = redirect(`http://www.awin1.com:${port}/cread.php?awinmid=1&ued=x`)
        routes["/cread.php"] = redirect(store)

        const result = await resolveLink(`${base}/cutt`, opts())

        expect(result).toMatchObject({ finalUrl: store, stoppedAt: "store", redirects: 2 })
        expect(result.chain.map((hop) => new URL(hop.url).hostname)).toEqual([
            "short.test",
            "www.awin1.com",
            "www.kabum.com.br",
        ])
    })

    it("não segue redirecionamentos da própria loja, mesmo que respondam", async () => {
        let storeHits = 0
        routes["/loja-redir"] = () => void storeHits++
        routes["/para-loja"] = redirect(`http://www.amazon.com.br:${port}/loja-redir`)

        const result = await resolveLink(`${base}/para-loja`, opts())

        expect(result.stoppedAt).toBe("store")
        expect(storeHits).toBe(0)
    })

    it("host desconhecido (nem encurtador, nem rastreador, nem loja) termina sem requisição", async () => {
        routes["/desc"] = redirect(`http://desconhecido.example:${port}/p?x=1`)

        const result = await resolveLink(`${base}/desc`, opts())

        expect(result).toMatchObject({
            finalUrl: `http://desconhecido.example:${port}/p?x=1`,
            stoppedAt: "unlisted",
            status: null,
        })
        expect(await resolveLink("https://amzn.to.evil.example/x", never)).toMatchObject({ stoppedAt: "unlisted" })
        expect(await resolveLink("https://evil-amzn.to/x", never)).toMatchObject({ stoppedAt: "unlisted" })
    })

    it("extraHosts e extraTrackerHosts ampliam o que é resolvido", async () => {
        routes["/ponte-x"] = redirect(`http://track.exemplo.net:${port}/t`)
        routes["/t"] = redirect(`http://www.amazon.com.br:${port}/dp/B0`)

        const sem = await resolveLink(`${base}/ponte-x`, { ...local, allowedPorts: [port], extraHosts: ["short.test"] })
        const com = await resolveLink(`${base}/ponte-x`, {
            ...local,
            allowedPorts: [port],
            extraHosts: ["short.test"],
            extraTrackerHosts: ["exemplo.net"],
        })

        expect(sem).toMatchObject({ stoppedAt: "unlisted", redirects: 1 })
        expect(com).toMatchObject({ stoppedAt: "store", redirects: 2 })
    })

    it("stopWhen personalizado tem precedência", async () => {
        const result = await resolveLink(`${base}/ok`, { ...opts(), stopWhen: (url) => url.pathname === "/ok" })

        expect(result).toMatchObject({ stoppedAt: "custom", status: null })
    })
})

describe("resolveLink — expansão opcional de links curtos de loja", () => {
    const expand = () => ({ ...local, allowedPorts: [port], expandStoreHosts: [...STORE_SHORT_LINK_HOSTS] })
    const shopeeProductUrl = () =>
        `http://shopee.com.br:${port}/Cpu-Cooler-i.770802562.22518969679?gads_t_sig=abc&utm_campaign=x`

    it("expande só o link curto e devolve a loja sem requisitá-la, com todos os parâmetros", async () => {
        let storeHits = 0

        routes["/Cpu-Cooler-i.770802562.22518969679"] = () => void storeHits++
        routes["/curta"] = redirect(shopeeProductUrl(), 301)

        const result = await resolveLink(`http://s.shopee.com.br:${port}/curta`, expand())

        expect(result).toMatchObject({ finalUrl: shopeeProductUrl(), status: null, stoppedAt: "store", redirects: 1 })
        expect(result.chain.map((hop) => [new URL(hop.url).hostname, hop.status, hop.via])).toEqual([
            ["s.shopee.com.br", 301, "http"],
            ["shopee.com.br", null, "final"],
        ])
        expect(storeHits).toBe(0)
    })

    it("sem expandStoreHosts, links curtos de loja continuam intactos e sem requisição", async () => {
        const result = await resolveLink(`http://s.shopee.com.br:${port}/curta`, { ...local, allowedPorts: [port] })

        expect(result).toMatchObject({ stoppedAt: "store", status: null, redirects: 0 })
    })

    it("limita as expansões (padrão 1) e não segue a página de erro", async () => {
        let errorHits = 0

        routes["/expirada"] = redirect(`http://shope.ee:${port}/error_page`)
        routes["/error_page"] = () => void errorHits++

        const one = await resolveLink(`http://s.shopee.com.br:${port}/expirada`, expand())

        expect(one).toMatchObject({ finalUrl: `http://shope.ee:${port}/error_page`, stoppedAt: "store", status: null })
        expect(errorHits).toBe(0)

        routes["/error_page"] = html("erro")

        const two = await resolveLink(`http://s.shopee.com.br:${port}/expirada`, { ...expand(), maxStoreExpansions: 2 })

        expect(two).toMatchObject({ status: 200, stoppedAt: "end" })
    })

    it("encurtador de grupo → link curto de loja → produto (uma expansão)", async () => {
        routes["/grupo"] = redirect(`http://s.shopee.com.br:${port}/curta`)

        const result = await resolveLink(`${base}/grupo`, { ...expand(), extraHosts: ["test"] })

        expect(result).toMatchObject({ finalUrl: shopeeProductUrl(), stoppedAt: "store", redirects: 2 })
    })

    it("divulgador.magalu.com vai até a loja de destino e para", async () => {
        const magalu = `http://www.magazinevoce.com.br:${port}/magazinecmdias/impressora/p/23810/`

        routes["/magalu"] = redirect(magalu)

        const result = await resolveLink(`http://divulgador.magalu.com:${port}/magalu`, expand())

        expect(result).toMatchObject({ finalUrl: magalu, stoppedAt: "store", redirects: 1 })
    })

    it("domínios falsos ou parecidos não são expandidos", async () => {
        for (const url of [
            "https://s.shopee.com.br.evil.example/x",
            "https://evil-shope.ee/x",
            "https://divulgador.magalu.com.evil.example/x",
            "https://shopee.com.br.evil.example/x",
        ]) {
            const result = await resolveLink(url, {
                ...expand(),
                allowedPorts: [443],
                resolveHost: () => Promise.reject(new Error("rede")),
            })

            expect(result).toMatchObject({ stoppedAt: "unlisted", status: null })
        }
    })

    it("mantém SSRF, falhas e timeouts nas expansões", async () => {
        const privateDns = { allowedPorts: [port], expandStoreHosts: [...STORE_SHORT_LINK_HOSTS] }

        routes["/interno"] = redirect("http://169.254.169.254/latest/meta-data/")
        routes["/travada"] = () => undefined

        const viaDns = await resolveLink(`http://s.shopee.com.br:${port}/curta`, {
            ...privateDns,
            resolveHost: async () => ["127.0.0.1"],
        }).catch((error) => error)
        const internal = await resolveLink(`http://s.shopee.com.br:${port}/interno`, {
            ...expand(),
            allowedPorts: [port, 80],
            allowPrivateNetworks: false,
        }).catch((error) => error)
        const timeout = await resolveLink(`http://shope.ee:${port}/travada`, { ...expand(), timeoutMs: 100 }).catch(
            (error) => error,
        )

        expect(viaDns.code).toBe("BLOCKED_HOST")
        expect(internal.code).toBe("BLOCKED_HOST")
        expect(timeout.code).toBe("TIMEOUT")
    })
})

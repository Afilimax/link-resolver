import { describe, expect, it } from "vitest"

import {
    REDIRECT_HOSTS,
    STORE_HOSTS,
    TRACKER_HOSTS,
    isPrivateAddress,
    isRedirectHost,
    isStoreHost,
    isStoreShortLink,
    STORE_SHORT_LINK_HOSTS,
    isTrackerHost,
} from "../src"
import { extractHtmlRedirect } from "../src/html-redirect.util"

describe("isPrivateAddress", () => {
    it.each([
        "0.0.0.0",
        "10.1.2.3",
        "127.0.0.1",
        "100.64.0.1",
        "169.254.169.254",
        "172.16.5.5",
        "172.31.255.255",
        "192.0.0.1",
        "192.0.2.1",
        "192.168.0.1",
        "198.18.0.1",
        "198.51.100.1",
        "203.0.113.1",
        "224.0.0.1",
        "255.255.255.255",
        "::",
        "::1",
        "::ffff:10.0.0.1",
        "::ffff:7f00:1",
        "::127.0.0.1",
        "64:ff9b::7f00:1",
        "2002:a00:1::",
        "fc00::1",
        "fd12:3456::1",
        "fe80::1%eth0",
        "ff02::1",
        "2001:db8::1",
        "não é ip",
        "2001:db8:0:0:0:0:0:1",
    ])("%s é privado/bloqueado", (address) => {
        expect(isPrivateAddress(address)).toBe(true)
    })

    it.each([
        "8.8.8.8",
        "93.184.216.34",
        "172.15.0.1",
        "172.32.0.1",
        "100.63.255.255",
        "100.128.0.1",
        "198.17.0.1",
        "::ffff:8.8.8.8",
        "64:ff9b::808:808",
        "2002:808:808::",
        "2606:4700:4700::1111",
        "2001:4860:4860::8888",
        "2606:4700:0:0:0:0:0:1",
    ])("%s é público", (address) => {
        expect(isPrivateAddress(address)).toBe(false)
    })
})

describe("isRedirectHost", () => {
    it("reconhece encurtadores e domínios próprios (host exato ou subdomínio)", () => {
        expect(isRedirectHost("https://cutt.ly/nw2mLlOE")).toBe(true)
        expect(isRedirectHost("https://ofertou.ai/jIiwP")).toBe(true)
        expect(isRedirectHost(new URL("https://www.cutt.ly/abc"))).toBe(true)
        expect(isRedirectHost("https://eioferta.com.br/b94788-jer-Terabyte")).toBe(true)
    })

    it("não confunde lojas finais, domínios parecidos ou entradas inválidas", () => {
        expect(isRedirectHost("https://amzn.to/3Vq840u")).toBe(false) // link de loja não é encurtador de grupo
        expect(isRedirectHost("https://www.amazon.com.br/dp/B0")).toBe(false)
        expect(isRedirectHost("https://www.mercadolivre.com.br/produto")).toBe(false)
        expect(isRedirectHost("https://evil-amzn.to/x")).toBe(false)
        expect(isRedirectHost("https://amzn.to.evil.example/x")).toBe(false)
        expect(isRedirectHost("não é url")).toBe(false)
        expect(isRedirectHost("https://exemplo.com/x", ["exemplo.com"])).toBe(true)
    })

    it("isStoreHost e isTrackerHost", () => {
        expect(isStoreHost("https://s.shopee.com.br/x")).toBe(true)
        expect(isStoreHost("https://br.shein.com/p")).toBe(true)
        expect(isStoreHost("https://amzn.to.evil.example/x")).toBe(false)
        expect(isStoreHost("não é url")).toBe(false)
        expect(isTrackerHost("https://www.awin1.com/cread.php")).toBe(true)
        expect(isTrackerHost("https://redirect.viglink.com/?u=x")).toBe(true)
        expect(isTrackerHost("https://www.kabum.com.br/")).toBe(false)
    })

    it("isStoreShortLink reconhece só os links curtos de loja autorizados", () => {
        expect(isStoreShortLink("https://s.shopee.com.br/20ZfjIhvHR")).toBe(true)
        expect(isStoreShortLink("https://shope.ee/3pzwq5eCPo")).toBe(true)
        expect(isStoreShortLink("https://divulgador.magalu.com/TBtfg7pz")).toBe(true)
        expect(isStoreShortLink("https://shopee.com.br/produto-i.1.2")).toBe(false)
        expect(isStoreShortLink("https://amzn.to/x")).toBe(false)
        expect(isStoreShortLink("https://evil-shope.ee/x")).toBe(false)
        expect(isStoreShortLink("https://s.shopee.com.br.evil.example/x")).toBe(false)
        expect(isStoreShortLink("não é url")).toBe(false)
    })

    it("lista só hostnames em minúsculas, sem esquema nem caminho", () => {
        for (const host of [...REDIRECT_HOSTS, ...TRACKER_HOSTS, ...STORE_HOSTS, ...STORE_SHORT_LINK_HOSTS])
            expect(host).toMatch(/^[a-z0-9.-]+$/)
    })
})

describe("extractHtmlRedirect", () => {
    it("lê meta refresh (aspas variadas, entidades) independentemente do tamanho", () => {
        const big = "x".repeat(10000)

        expect(
            extractHtmlRedirect(
                `<meta http-equiv="refresh" content="0;URL='https://a.com/?x=1&amp;y=2'">${big}`,
                false,
            ),
        ).toBe("https://a.com/?x=1&y=2")
        expect(extractHtmlRedirect(`<meta http-equiv=refresh content="5; url=https://a.com/p">`, true)).toBe(
            "https://a.com/p",
        )
    })

    it("lê JavaScript só de corpo pequeno e completo", () => {
        expect(extractHtmlRedirect(`<script>window.location.href="https://a.com/1"</script>`, true)).toBe(
            "https://a.com/1",
        )
        expect(extractHtmlRedirect(`<script>location.replace('https://a.com/2')</script>`, true)).toBe(
            "https://a.com/2",
        )
        expect(extractHtmlRedirect(`<script>location.assign("https://a.com/3")</script>`, true)).toBe("https://a.com/3")
        expect(extractHtmlRedirect(`<script>location="https://a.com/4"</script>`, false)).toBeNull()
        expect(extractHtmlRedirect(`<script>location="https://a.com/4"</script>${"x".repeat(5000)}`, true)).toBeNull()
    })

    it("retorna null quando não há redirecionamento", () => {
        expect(extractHtmlRedirect("<html>olá</html>", true)).toBeNull()
        expect(extractHtmlRedirect(`<meta http-equiv="refresh" content="30">`, true)).toBeNull()
    })
})

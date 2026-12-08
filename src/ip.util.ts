import { isIP } from "node:net"

const parseIpv4 = (address: string) => address.split(".").map(Number)

const isPrivateIpv4 = (address: string) => {
    const [a, b, c] = parseIpv4(address)

    return (
        a === 0 || // "esta rede"
        a === 10 ||
        a === 127 || // loopback
        (a === 100 && b >= 64 && b <= 127) || // CGNAT
        (a === 169 && b === 254) || // link-local e metadados de nuvem
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 0 && c === 0) || // IETF
        (a === 192 && b === 168) ||
        (a === 198 && (b === 18 || b === 19)) || // benchmark
        (a === 192 && b === 0 && c === 2) || // TEST-NET-1
        (a === 198 && b === 51 && c === 100) || // TEST-NET-2
        (a === 203 && b === 0 && c === 113) || // TEST-NET-3
        a >= 224 // multicast, reservado e broadcast
    )
}

// Expande um IPv6 para 8 grupos de 16 bits (aceita "::" e sufixo IPv4).
const expandIpv6 = (address: string) => {
    let value = address.toLowerCase().split("%")[0]
    const lastColon = value.lastIndexOf(":")
    const tail = value.slice(lastColon + 1)

    if (tail.includes(".")) {
        const [a, b, c, d] = parseIpv4(tail)
        value = `${value.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
    }

    const [head, rest] = value.split("::")
    const headGroups = head ? head.split(":") : []
    const restGroups = rest === undefined ? [] : rest ? rest.split(":") : []
    const missing = 8 - headGroups.length - restGroups.length
    const groups = rest === undefined ? headGroups : [...headGroups, ...Array(missing).fill("0"), ...restGroups]

    return groups.map((group) => parseInt(group, 16))
}

const isPrivateIpv6 = (address: string) => {
    const groups = expandIpv6(address)
    const embeddedV4 = `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`
    const firstFiveZero = groups.slice(0, 5).every((group) => group === 0)

    if (firstFiveZero && groups[5] === 0xffff) return isPrivateIpv4(embeddedV4) // ::ffff:a.b.c.d
    if (groups.slice(0, 6).every((group) => group === 0)) return true // ::, ::1 e IPv4-compatível
    if (groups[0] === 0x64 && groups[1] === 0xff9b) return isPrivateIpv4(embeddedV4) // NAT64
    if (groups[0] === 0x2002)
        return isPrivateIpv4(`${groups[1] >> 8}.${groups[1] & 255}.${groups[2] >> 8}.${groups[2] & 255}`) // 6to4
    if ((groups[0] & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
    if ((groups[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
    if ((groups[0] & 0xff00) === 0xff00) return true // multicast
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true // documentação

    return false
}

/** True para endereços que não devem ser alcançados a partir de um link público (loopback, rede privada, metadados...). */
export function isPrivateAddress(address: string): boolean {
    const version = isIP(address)

    if (version === 4) return isPrivateIpv4(address)
    if (version === 6) return isPrivateIpv6(address)

    // Não é um IP válido: trata como bloqueado por precaução.
    return true
}

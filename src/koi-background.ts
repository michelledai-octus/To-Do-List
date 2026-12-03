/* eslint-disable */
// Koi Stream (Originkit), adapted from its Framer component to a plain function so it can sit behind the to-do list.
// three.js (MIT) is bundled into ../koi-background.js by `npm run build`.
//
// Looking down through a clear, sunlit stream onto ribbons of lime kelp, with three koi gliding between them.
// Drawn in code with three.js (WebGPU, WebGL2 fallback).

import * as THREE from "three/webgpu"
import * as TSL from "three/tsl"
import { bloom } from "three/addons/tsl/display/BloomNode.js"
import { fxaa } from "three/addons/tsl/display/FXAANode.js"

type Variety = "random" | "kohaku" | "tancho" | "sanke" | "showa" | "kinsanke" | "yamabuki" | "orenji" | "porcelain" | "asagi" | "utsuri" | "kujaku" | "benigoi"
type Click = "boat" | "food" | "none"
interface Placement { x: number; y: number }
interface Colors { kelp: string; kelpShade: string; kelpTips: string; water: string; sky: string }

const KOIN = 3 // the shaders carry three koi; fewer park the rest out of the stream
const DEFAULT_COLORS: Colors = { kelp: "#CEF327", kelpShade: "#6FAA19", kelpTips: "#BC9027", water: "#55A77C", sky: "#7C99ED" }
const EXACT_COLORS: Record<keyof Colors, [number, number, number]> = {
    kelp: [0.62, 0.9, 0.02], kelpShade: [0.16, 0.4, 0.01], kelpTips: [0.5, 0.28, 0.02],
    water: [Math.exp(-2.4), Math.exp(-0.95), Math.exp(-1.6)],
    sky: [0.2, 0.32, 0.85],
}
const DEFAULT_ADVANCED = { lens: 42, exposure: 0.9, saturation: 1.35, vignette: 0.22, maxPixelRatio: 2 }
const ELEVATION = 58.4
const REF_W = 1440, REF_H = 900
const REF_ASPECT = REF_W / REF_H

// ── shader building blocks (three.js TSL) ───────────────────────────────────
type V = N | number
interface Ops {
    add(...a: V[]): N
    sub(a: V): N
    mul(...a: V[]): N
    div(a: V): N
    negate(): N
    oneMinus(): N
    sqrt(): N
    sign(): N
    max(a: V): N
    min(a: V): N
    clamp(a?: V, b?: V): N
    toVar(): N
    assign(a: V): void
    addAssign(a: V): void
    subAssign(a: V): void
    mulAssign(a: V): void
    divAssign(a: V): void
    sample(uv: N): N
    toInt(): N
    mod(a: V): N
    lessThan(a: V): N
    greaterThan(a: V): N
    and(a: N): N
}
type Swz = "x" | "y" | "z" | "w" | "r" | "xy" | "xz" | "zw" | "xyz" | "yzw" | "rgb" | "zyx"
type N = Ops & { readonly [K in Swz]: N }
type F = (...a: V[]) => N
type UniN<T> = N & { value: T }
interface Lib {
    Fn(f: (a: N[]) => N): F & { setLayout(o: object): F }
    uniform<T>(v: T): UniN<T>
    [k: string]: unknown
}
const TL = TSL as unknown as Lib
const fn = (k: string) => TL[k] as F
const nd = (k: string) => TL[k] as N
const asNode = (x: N) => x as unknown as THREE.Node

interface Noise { hash13: F; vn: F; vnd: F; fbm3: F; caustic: F }
let noiseLib: Noise | null = null
function noise(): Noise {
    if (noiseLib) return noiseLib
    const { Fn } = TL
    const [float, vec2, vec3, vec4, dot, fract, floor, mix, cos, sin, length, pow, abs] = ["float", "vec2", "vec3", "vec4", "dot", "fract", "floor", "mix", "cos", "sin", "length", "pow", "abs"].map(fn)
    const hash13 = Fn(([q]) => {
        const p3 = fract(q.mul(0.1031)).toVar()
        p3.addAssign(dot(p3, p3.zyx.add(31.32)))
        return fract(p3.x.add(p3.y).mul(p3.z))
    }).setLayout({ name: "h13", type: "float", inputs: [{ name: "q", type: "vec3" }] })
    const vn = Fn(([x]) => {
        const i = floor(x)
        const f = fract(x)
        const u = f.mul(f).mul(f.mul(-2.0).add(3.0))
        const a = hash13(i)
        const b = hash13(i.add(vec3(1, 0, 0)))
        const c = hash13(i.add(vec3(0, 1, 0)))
        const d = hash13(i.add(vec3(1, 1, 0)))
        const e = hash13(i.add(vec3(0, 0, 1)))
        const g = hash13(i.add(vec3(1, 0, 1)))
        const h = hash13(i.add(vec3(0, 1, 1)))
        const k = hash13(i.add(vec3(1, 1, 1)))
        const z0 = mix(mix(a, b, u.x), mix(c, d, u.x), u.y)
        const z1 = mix(mix(e, g, u.x), mix(h, k, u.x), u.y)
        return mix(z0, z1, u.z).mul(2.0).sub(1.0)
    }).setLayout({ name: "vn", type: "float", inputs: [{ name: "x", type: "vec3" }] })
    const vnd = Fn(([x]) => {
        const i = floor(x)
        const f = fract(x)
        const u = f.mul(f).mul(f.mul(-2.0).add(3.0))
        const du = f.mul(f.oneMinus()).mul(6.0)
        const a = hash13(i)
        const b = hash13(i.add(vec3(1, 0, 0)))
        const c = hash13(i.add(vec3(0, 1, 0)))
        const d = hash13(i.add(vec3(1, 1, 0)))
        const e = hash13(i.add(vec3(0, 0, 1)))
        const g = hash13(i.add(vec3(1, 0, 1)))
        const h = hash13(i.add(vec3(0, 1, 1)))
        const k = hash13(i.add(vec3(1, 1, 1)))
        const k1 = b.sub(a), k2 = c.sub(a), k3 = e.sub(a)
        const k4 = a.sub(b).sub(c).add(d), k5 = a.sub(c).sub(e).add(h), k6 = a.sub(b).sub(e).add(g)
        const k7 = a.negate().add(b).add(c).sub(d).add(e).sub(g).sub(h).add(k)
        const v = a.add(k1.mul(u.x)).add(k2.mul(u.y)).add(k3.mul(u.z)).add(k4.mul(u.x).mul(u.y)).add(k5.mul(u.y).mul(u.z)).add(k6.mul(u.z).mul(u.x)).add(k7.mul(u.x).mul(u.y).mul(u.z))
        const gx = k1.add(k4.mul(u.y)).add(k6.mul(u.z)).add(k7.mul(u.y).mul(u.z))
        const gy = k2.add(k5.mul(u.z)).add(k4.mul(u.x)).add(k7.mul(u.z).mul(u.x))
        const gz = k3.add(k6.mul(u.x)).add(k5.mul(u.y)).add(k7.mul(u.x).mul(u.y))
        return vec4(v.mul(2.0).sub(1.0), vec3(gx, gy, gz).mul(du).mul(2.0))
    }).setLayout({ name: "vnd", type: "vec4", inputs: [{ name: "x", type: "vec3" }] })
    const fbm3 = Fn(([p]) => {
        const v = vn(p).mul(0.55).toVar()
        v.addAssign(vn(p.mul(2.11).add(vec3(5.3, 1.2, 8.8))).mul(0.3))
        v.addAssign(vn(p.mul(4.37).add(vec3(2.6, 6.1, 3.3))).mul(0.15))
        return v
    }).setLayout({ name: "fbm3", type: "float", inputs: [{ name: "p", type: "vec3" }] })
    const caustic = Fn(([pin, sp]) => {
        const p = fract(pin).mul(6.28318).sub(250.0).toVar()
        const i = vec2(p).toVar()
        const c = float(1.0).toVar()
        for (let n = 0; n < 4; n++) {
            const t = sp.mul(1.0 - 3.5 / (n + 1)).add(23.0)
            i.assign(p.add(vec2(cos(t.sub(i.x)).add(sin(t.add(i.y))), sin(t.sub(i.y)).add(cos(t.add(i.x))))))
            c.addAssign(float(1.0).div(length(vec2(p.x.div(sin(i.x.add(t)).div(0.005)), p.y.div(cos(i.y.add(t)).div(0.005))))))
        }
        c.divAssign(4.0)
        c.assign(float(1.17).sub(pow(c, 1.4)))
        return pow(abs(c), 7.0)
    }).setLayout({ name: "caus", type: "float", inputs: [{ name: "pin", type: "vec2" }, { name: "sp", type: "float" }] })
    noiseLib = { hash13, vn, vnd, fbm3, caustic }
    return noiseLib
}

// ── the stream's constants ──────────────────────────────────────────────────
const FLOW_X = -0.24 / Math.hypot(-0.24, 1), FLOW_Y = 1 / Math.hypot(-0.24, 1)
const SUN_V = [-0.3, 1, -0.6].map((v) => v / Math.hypot(-0.3, 1, -0.6))
const KL = 0.62, KS = 1.5
const KLEN = KL * KS
const LOOK_AT = [0, -0.3, -0.4]
const CAM_R = 5.3
const TAU = 6.28318
const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
const bedAt = (x: number, z: number) => -0.5 - 0.6 * smooth(0.6, 2.4, z - 0.4 * x)
const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

const KP = [
    [0.0, 0.006, -0.006, 0.006], [0.025, 0.015, -0.012, 0.018], [0.06, 0.026, -0.019, 0.031],
    [0.12, 0.038, -0.027, 0.044], [0.2, 0.048, -0.034, 0.053], [0.32, 0.055, -0.038, 0.058],
    [0.45, 0.053, -0.038, 0.055], [0.6, 0.042, -0.032, 0.043], [0.75, 0.027, -0.022, 0.027],
    [0.88, 0.016, -0.014, 0.014], [0.96, 0.014, -0.012, 0.0095], [1.0, 0.016, -0.013, 0.007],
]
const kp = (u: number) => {
    let i = 0
    while (i < KP.length - 2 && u > KP[i + 1][0]) i++
    const a = KP[Math.max(0, i - 1)], b = KP[i], c = KP[i + 1], d = KP[Math.min(KP.length - 1, i + 2)]
    const t = (u - b[0]) / (c[0] - b[0]), t2 = t * t, t3 = t2 * t
    return [1, 2, 3].map((j) => 0.5 * (2 * b[j] + (-a[j] + c[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * t3))
}
const koiSurf = (u: number, a: number): [number, number, number] => {
    const [top, bot, w] = kp(u)
    const c = Math.cos(a), s = Math.sin(a), mid = bot + (top - bot) * 0.44
    const x = w * Math.sign(c) * Math.pow(Math.abs(c), 0.82)
    const y = s > 0 ? mid + (top - mid) * Math.pow(s, 0.85) : mid - (mid - bot) * Math.pow(-s, 0.65)
    return [x, y - (u < 0.05 ? (0.05 - u) * 0.08 : 0), KL * (0.5 - u)]
}

function merge(parts: THREE.BufferGeometry[]) {
    const names = Object.keys(parts[0].attributes)
    const out = new THREE.BufferGeometry()
    for (const n of names) {
        const size = parts[0].attributes[n].itemSize
        const arr: number[] = []
        for (const g of parts) { const a = g.attributes[n]; for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) arr.push(a.getComponent(i, k)) }
        out.setAttribute(n, new THREE.Float32BufferAttribute(arr, size))
    }
    const idx: number[] = []
    let base = 0
    for (const g of parts) {
        const ix = g.index
        if (ix) for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base)
        else for (let i = 0; i < g.attributes.position.count; i++) idx.push(i + base)
        base += g.attributes.position.count
    }
    out.setIndex(idx)
    return out
}
const withPart = (g: THREE.BufferGeometry, part: number) => { g.setAttribute("aPart", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1)); return g }

interface KoiGeo { body: THREE.BufferGeometry; eyes: THREE.BufferGeometry; fins: THREE.BufferGeometry }
function koiGeometry(): KoiGeo {
    const body = (() => {
        const NU = 90, NV = 36, pos: number[] = [], uvs: number[] = [], idx: number[] = []
        for (let i = 0; i <= NU; i++) {
            const u = Math.pow(i / NU, 1.15)
            for (let j = 0; j <= NV; j++) { pos.push(...koiSurf(u, (j / NV) * Math.PI * 2)); uvs.push(u, j / NV) }
        }
        for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
            const a = i * (NV + 1) + j, b = a + NV + 1
            idx.push(a, b, a + 1, b, b + 1, a + 1)
        }
        const g = new THREE.BufferGeometry()
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
        g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
        g.setIndex(idx)
        g.computeVertexNormals()
        const parts = [withPart(g, 0)]
        for (const sg of [-1, 1]) {
            for (const [u0, len, r] of [[0.018, 0.03, 0.0014], [0.035, 0.014, 0.0011]]) {
                const [x0, y0, z0] = koiSurf(u0, sg > 0 ? -0.35 : Math.PI + 0.35)
                const p0 = new THREE.Vector3(x0, y0, z0)
                const curve = new THREE.CatmullRomCurve3([p0, p0.clone().add(new THREE.Vector3(sg * len * 0.35, -len * 0.25, -len * 0.1)), p0.clone().add(new THREE.Vector3(sg * len * 0.7, -len * 0.45, -len * 0.55))])
                const tg = new THREE.TubeGeometry(curve, 8, r, 5, false)
                const tp = tg.attributes.position, tu = tg.attributes.uv
                for (let k = 0; k < tp.count; k++) {
                    const c = curve.getPoint(tu.getX(k)), f = 1 - 0.75 * tu.getX(k)
                    tp.setXYZ(k, c.x + (tp.getX(k) - c.x) * f, c.y + (tp.getY(k) - c.y) * f, c.z + (tp.getZ(k) - c.z) * f)
                }
                tg.computeVertexNormals()
                parts.push(withPart(tg, 1))
            }
        }
        return merge(parts)
    })()
    const eyes = (() => {
        const parts: THREE.BufferGeometry[] = []
        for (const sg of [-1, 1]) {
            const [x, y, z] = koiSurf(0.085, sg > 0 ? 0.22 : Math.PI - 0.22)
            const g = new THREE.SphereGeometry(0.0078, 18, 14)
            g.translate(x * 0.9, y, z)
            const n = g.attributes.position.count
            g.setAttribute("aEyeC", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [x * 0.9, y, z]).flat(), 3))
            g.setAttribute("aSide", new THREE.Float32BufferAttribute(new Float32Array(n).fill(sg), 1))
            parts.push(g)
        }
        return merge(parts)
    })()
    const fins = (() => {
        const pos: number[] = [], uvs: number[] = [], ids: number[] = [], idx: number[] = []
        const fin = (id: number, root: (t: number) => THREE.Vector3, edge: (t: number, a: THREE.Vector3) => THREE.Vector3, n = 14, m = 7) => {
            const base = pos.length / 3
            for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
                const t = i / n, s = j / m, a = root(t), b = edge(t, a)
                pos.push(a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s, a.z + (b.z - a.z) * s)
                uvs.push(t, s); ids.push(id)
            }
            for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
                const a = base + i * (m + 1) + j, b = a + m + 1
                idx.push(a, a + 1, b, b, a + 1, b + 1)
            }
        }
        const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
        const S = (u: number, a: number) => V3(...koiSurf(u, a))
        for (const sg of [-1, 1]) {
            const ang0 = sg > 0 ? -0.55 : Math.PI + 0.55
            fin(sg > 0 ? 2 : 1, (t) => S(0.2 + t * 0.045, ang0).multiplyScalar(1).add(V3(-sg * 0.002, 0, 0)), (t, a) => {
                const L = 0.125 * (0.3 + 0.7 * Math.sin(Math.PI * (0.06 + 0.86 * t))), ang = 0.32 + 0.75 * t
                return V3(a.x + sg * Math.cos(ang) * L, a.y - (0.016 * L) / 0.125, a.z - Math.sin(ang) * L)
            }, 18, 9)
            const ang1 = sg > 0 ? -0.95 : Math.PI + 0.95
            fin(sg > 0 ? 4 : 3, (t) => S(0.5 + t * 0.035, ang1), (t, a) => {
                const L = 0.062 * (0.3 + 0.7 * Math.sin(Math.PI * (0.06 + 0.86 * t))), ang = 0.6 + 0.5 * t
                return V3(a.x + sg * Math.cos(ang) * L * 0.8, a.y - L * 0.35, a.z - Math.sin(ang) * L)
            }, 10, 5)
        }
        fin(5, (t) => S(0.3 + 0.42 * t, Math.PI / 2).add(V3(0, -0.002, 0)), (t, a) => {
            const H = 0.052 * Math.pow(1 - t, 0.55) * Math.min(1, t * 6 + 0.15)
            return V3(0, a.y + H, a.z - 0.022 - H * 0.35)
        }, 22, 6)
        fin(7, (t) => S(0.74 + 0.05 * t, -Math.PI / 2).add(V3(0, 0.002, 0)), (t, a) => {
            const H = 0.038 * Math.pow(1 - t, 0.4) * Math.min(1, t * 5 + 0.2)
            return V3(0, a.y - H, a.z - 0.015 - H * 0.4)
        }, 8, 5)
        const [tT, tB] = kp(0.985)
        fin(6, (t) => V3(0, tB + (tT - tB) * t, -KL * 0.485), (t, a) => {
            const th = -1.12 + 2.24 * t, at = Math.abs(th)
            const len = 0.2 * (0.5 + 0.5 * Math.pow(at / 1.12, 0.8)) * (1 - 0.2 * Math.exp(-th * th * 10))
            return V3(Math.sin(th) * len * 0.12, a.y + Math.sin(th) * len * 0.82, a.z - Math.cos(th) * len * 0.72 - 0.004)
        }, 26, 9)
        const g = new THREE.BufferGeometry()
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
        g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
        g.setAttribute("aFin", new THREE.Float32BufferAttribute(ids, 1))
        g.setIndex(idx)
        g.computeVertexNormals()
        return g
    })()
    return { body, eyes, fins }
}

function boatGeometry() {
    const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    const B0 = V3(0, 0, -0.085), B1 = V3(0, 0, 0.085), P0 = V3(0, 0.06, -0.165), P1 = V3(0, 0.06, 0.165), A = V3(0, 0.15, 0)
    const tri: THREE.Vector3[][] = []
    for (const s of [-1, 1]) {
        const M = V3(s * 0.055, 0.06, 0), Bm = V3(s * 0.018, 0.004, 0)
        tri.push([B0, Bm, M], [Bm, B1, M], [B1, P1, M], [B0, M, P0])
        const S0 = V3(s * 0.011, 0.058, -0.088), S1 = V3(s * 0.011, 0.058, 0.088)
        tri.push([S0, S1, A])
        tri.push([P0, M, S0], [M, S1, S0], [M, P1, S1])
    }
    tri.push([B0, V3(0.018, 0.004, 0), V3(-0.018, 0.004, 0)], [B1, V3(-0.018, 0.004, 0), V3(0.018, 0.004, 0)])
    const pos: number[] = [], ids: number[] = []
    tri.forEach((t, i) => t.forEach((p) => { pos.push(p.x, p.y, p.z); ids.push(i % 8) }))
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute("aFace", new THREE.Float32BufferAttribute(ids, 1))
    g.computeVertexNormals()
    g.scale(1.25, 1.25, 1.25)
    return g
}

// ── koi varieties ───────────────────────────────────────────────────────────
type RGB = [number, number, number]
interface KoiLook {
    name: string; base: RGB; red: RGB; th: number; sumi: number; sumiCol: RGB; sumiTh: number; wrap: number; mode: number; head: number
    net: number; netCol: RGB; metal: number; fin: RGB; ray: RGB; rayAmt: number; root: number; moto: number; flower: number; belly: number; seed: number
}
const W_: RGB = [0.96, 0.95, 0.91], CRIM: RGB = [0.66, 0.06, 0.02], INK: RGB = [0.02, 0.02, 0.025]
type R01 = (a: number, b: number) => number
const VARIETIES: Record<Exclude<Variety, "random">, (r: R01) => Partial<KoiLook>> = {
    kohaku: (r) => ({ base: W_, red: CRIM, th: r(0.0, 0.18), head: r(0, 1) < 0.25 ? 1 : 0 }),
    tancho: () => ({ base: W_, red: CRIM, th: 9, head: 1 }),
    sanke: (r) => ({ base: W_, red: CRIM, th: r(0.08, 0.22), sumi: 1, sumiTh: r(0.28, 0.33), moto: 0.85 }),
    showa: (r) => ({ base: W_, red: CRIM, th: r(0.02, 0.1), sumi: 1, sumiTh: r(0.12, 0.2), wrap: 1, moto: 1 }),
    kinsanke: (r) => ({ base: [0.99, 0.74, 0.14], red: [0.96, 0.4, 0.04], th: r(0.05, 0.15), sumi: 1, sumiTh: r(0.27, 0.32), metal: 0.7, root: 0.6, belly: 0.3 }),
    yamabuki: () => ({ base: [1.0, 0.8, 0.22], red: [1.0, 0.8, 0.22], th: 9, metal: 1, fin: [1.0, 0.92, 0.6], root: 0.5, belly: 0.4 }),
    orenji: () => ({ base: [1.0, 0.46, 0.06], red: [1.0, 0.46, 0.06], th: 9, metal: 1, fin: [1.0, 0.82, 0.6], root: 0.7, belly: 0.4 }),
    porcelain: (r) => ({ base: [0.96, 0.96, 0.97], red: [0.07, 0.16, 0.6], th: r(0.24, 0.32), flower: 1, sumi: 0.9, sumiCol: [0.92, 0.46, 0.15], sumiTh: r(0.32, 0.36), net: 0.75, netCol: [0.1, 0.2, 0.62], ray: [0.08, 0.18, 0.62], rayAmt: 1 }),
    asagi: () => ({ base: [0.24, 0.36, 0.55], red: [0.9, 0.3, 0.08], th: -0.25, mode: 1, net: 0.85, netCol: [0.84, 0.9, 0.95], root: 0.6, belly: 0 }),
    utsuri: (r) => ({ base: W_, red: [0.13, 0.14, 0.17], th: r(0.2, 0.3), moto: 0.5 }),
    kujaku: (r) => ({ base: [0.95, 0.9, 0.82], red: [0.98, 0.5, 0.1], th: r(-0.05, 0.08), net: 0.8, netCol: [0.22, 0.17, 0.15], metal: 0.8, root: 0.4 }),
    benigoi: () => ({ base: [0.72, 0.09, 0.03], red: [0.72, 0.09, 0.03], th: 9, fin: [1.0, 0.7, 0.62], root: 0.6, belly: 0.25 }),
}
const NAMES = Object.keys(VARIETIES) as Exclude<Variety, "random">[]
function pickLooks(slots: Variety[], r: R01, avoid: string[] = []): KoiLook[] {
    const out: KoiLook[] = []
    const fixed = slots.filter((s) => s !== "random")
    for (let i = 0; i < KOIN; i++) {
        let n = slots[i] && slots[i] !== "random" ? (slots[i] as Exclude<Variety, "random">) : null
        for (let k = 0; !n && k < 60; k++) {
            const c = NAMES[Math.floor(r(0, 1) * NAMES.length)]
            if (out.some((o) => o.name === c) || fixed.includes(c) || (k < 40 && avoid.includes(c))) continue
            n = c
        }
        n ??= NAMES[i]
        const j = (c: RGB) => c.map((x) => Math.min(1, Math.max(0, x * r(0.94, 1.06)))) as RGB
        const v: KoiLook = { name: n, base: W_, red: CRIM, th: 0, sumi: 0, sumiCol: INK, sumiTh: 0.3, wrap: 0, mode: 0, head: 0, net: 0, netCol: INK, metal: 0, fin: [0.95, 0.93, 0.9], ray: [0.6, 0.6, 0.6], rayAmt: 0, root: 0.35, moto: 0, flower: 0, belly: 0.7, seed: 0, ...VARIETIES[n](r) }
        v.base = j(v.base); v.red = j(v.red); v.seed = r(0, 100)
        out.push(v)
    }
    return out
}

// ── frame pacing and the quality ladder ─────────────────────────────────────
function pacer(rate: number) {
    let period = 1000 / rate, cad = Infinity, last = -1, drawn = -1, every = 1
    const gaps: number[] = []
    const learn = (g: number) => { if (g > 2 && g < 100) { gaps.push(g); if (gaps.length > 40) gaps.shift(); if (gaps.length >= 9) cad = Math.min(cad, [...gaps.slice(-9)].sort((a, b) => a - b)[4]) } }
    return {
        offer(t: number) {
            if (last >= 0) learn(t - last)
            last = t
            const c = Number.isFinite(cad) ? cad : 1000 / 60
            const x = period / c
            if (x < every - 0.1 || x >= every + 1.1) every = Math.max(1, Math.round(x))
            if (drawn >= 0 && t - drawn < (every - 0.5) * c) return false
            drawn = t
            return true
        },
        idle() { last = -1; drawn = -1 },
        learn,
        setRate(r: number) { period = 1000 / r },
        get period() { return period },
        get cadence() { return Number.isFinite(cad) ? cad : 1000 / 60 },
    }
}
interface Quality { ratio: number; fps: number }
const LEVELS: Quality[] = [
    { ratio: 1, fps: 60 }, { ratio: 0.85, fps: 60 }, { ratio: 0.75, fps: 60 }, { ratio: 0.68, fps: 60 }, { ratio: 0.6, fps: 60 }, { ratio: 0.6, fps: 30 },
]
interface Tier { level: number; mobile: boolean }
let tierCache: Promise<Tier> | null = null
function deviceTier(): Promise<Tier> {
    tierCache ??= (async () => {
        const ua = navigator.userAgent
        const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && matchMedia("(pointer: coarse)").matches)
        let name = "", soft = false
        try {
            const a = await (navigator as any).gpu?.requestAdapter({ powerPreference: "low-power" })
            const i = a?.info
            if (i) name = `${i.vendor} ${i.architecture} ${i.description}`
            soft = !!(a && (a.isFallbackAdapter || i?.isFallbackAdapter))
        } catch { /* no WebGPU: read the WebGL renderer below */ }
        if (!name.trim()) {
            try {
                const gl = document.createElement("canvas").getContext("webgl2")
                const x = gl?.getExtension("WEBGL_debug_renderer_info")
                if (gl && x) name = String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL))
                gl?.getExtension("WEBGL_lose_context")?.loseContext()
            } catch { /* unknown GPU: treated as integrated */ }
        }
        const n = name.toLowerCase()
        const cores = navigator.hardwareConcurrency || 4
        if (soft || /swiftshader|llvmpipe|software|basic render/.test(n)) return { level: 4, mobile }
        if (mobile) return { level: cores >= 8 ? 1 : 2, mobile }
        if (/nvidia|geforce|rtx|gtx|quadro/.test(n) || (/amd|radeon/.test(n) && !/radeon\(tm\) graphics|radeon graphics|vega \d graphics/.test(n))) return { level: 0, mobile }
        if (/apple/.test(n)) return { level: cores >= 10 ? 0 : 1, mobile }
        return { level: 2, mobile }
    })()
    return tierCache
}
function ladder(start: number) {
    let level = start, gapE = 0, gpuE = 0, ng = 0, nb = 0, slow = 0, fine = 0, cool = 0
    let probeAt = -1e9, banUntil = 0, ban = 6000, floorUntil = 0, floorAt = LEVELS.length
    let down: { from: number; gap: number; frames: number } | null = null
    const reset = () => { ng = nb = slow = fine = 0; cool = 24 }
    return {
        get level() { return level },
        gap(ms: number, period: number, measured: boolean) {
            if (cool > 0) { cool--; return null }
            gapE = ng++ ? gapE + (ms - gapE) * 0.12 : ms
            if (ng < 12) return null
            const now = performance.now()
            if (down && ++down.frames >= 30) {
                const helped = gapE < down.gap * 0.88
                const from = down.from
                down = null
                if (!helped) { floorAt = level; floorUntil = now + 30000; level = from; reset(); return level }
            }
            slow = gapE > period * 1.35 ? slow + 1 : Math.max(0, slow - 2)
            fine = gapE < period * 1.1 ? fine + 1 : 0
            if (slow >= 18 && level < LEVELS.length - 1 && !(level + 1 >= floorAt && now < floorUntil)) {
                if (now - probeAt < 4000) { ban = Math.min(ban * 2, 120000); banUntil = now + ban }
                down = { from: level, gap: gapE, frames: 0 }
                level++; reset(); return level
            }
            if (!measured && fine >= 360 && level > 0 && now > banUntil) { level--; probeAt = now; reset(); return level }
            return null
        },
        gpu(ms: number, period: number) {
            gpuE = nb++ ? gpuE + (ms - gpuE) * 0.12 : ms
            const now = performance.now()
            if (nb >= 40 && !down && gpuE < period * 0.45 && level > 0 && now > banUntil && cool <= 0) { level--; probeAt = now; reset(); return level }
            return null
        },
    }
}
type Backend = { device?: any }

// ── the stream ──────────────────────────────────────────────────────────────
interface Live {
    koi: Variety[]; background: string; clumps: number; length: number; caustics: number; bloom: number
    scale: number; placement: Placement; click: Click; drag: boolean; speed: number
    lens: number; exposure: number; saturation: number; vignette: number; maxRatio: number
    colors: Colors
}
interface Stream { dispose(): void; refresh(): void }
type KoiU = { ph: UniN<number>; amp: UniN<number>; turn: UniN<number>; fin: UniN<number>; flare: UniN<number>; fold: UniN<number>; gulp: UniN<number> }
interface Food { live: boolean; x: number; z: number; y: number; age: number; fly: number; ft: number; a: THREE.Vector3; b: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; sc: THREE.Vector3; loud: boolean; ph: number; sink: number }
interface Boat { m: THREE.Mesh; st: "off" | "fly" | "float"; t: number; p: THREE.Vector3; a: THREE.Vector3; b: THREE.Vector3; h: number; wh: number; roll: number; pitch: number; vr: number; vp: number; age: number; tRing: number; ph: number; spd: number }
interface Curious { boat: Boat; t: number; delay: number; side: number; back: number }
interface Koi {
    g: THREE.Group; U: KoiU; pos: N; finPos: N; bodyMesh: THREE.Mesh; finMesh: THREE.Mesh; look: KoiLook; slot: number
    x: number; z: number; y: number; h: number; spd: number; w: number; tx: number; tz: number; ty: number; tw: number
    food: Food | null; gulp: number; beat: number; gliding: boolean; ampS: number; lead: boolean; wait: Koi | null; curious: Curious | null; slurp: number
}
interface Clump { cx: number; cz: number; per: number; keep: number; A: number[]; B: number[]; C: number[] }

async function mountStream(canvas: HTMLCanvasElement, root: HTMLElement, o: { reduced: boolean; webgl: boolean; live: () => Live; onLost: () => void; onReady: () => void }): Promise<Stream | null> {
    let P = o.live()
    const freeTicks: number[] = []
    { let last = -1, left = 14; const tick = (t: number) => { if (last >= 0) freeTicks.push(t - last); last = t; if (--left > 0) requestAnimationFrame(tick) }; requestAnimationFrame(tick) }
    const tier = await deviceTier()
    const LOWQ = tier.mobile
    const steps = ladder(tier.level)
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: o.webgl, powerPreference: "low-power" } as any)
    const ok = await renderer.init().then(() => true, () => false)
    if (!ok) { renderer.dispose(); return null }
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = P.exposure

    const { Fn, uniform } = TL
    const attribute = TL.attribute as (name: string, type: string) => N
    const varyingProperty = TL.varyingProperty as (type: string, name: string) => N
    const [float, vec2, vec3, vec4, uv, step, dot, cross, normalize, mix, smoothstep, max, clamp, sin, cos, atan, exp, fract, floor, length, pow, abs, reflect, convertToTexture] =
        ["float", "vec2", "vec3", "vec4", "uv", "step", "dot", "cross", "normalize", "mix", "smoothstep", "max", "clamp", "sin", "cos", "atan", "exp", "fract", "floor", "length", "pow", "abs", "reflect", "convertToTexture"].map(fn)
    const [positionWorld, positionGeometry, normalWorld, cameraPosition, screenUV] = ["positionWorld", "positionGeometry", "normalWorld", "cameraPosition", "screenUV"].map(nd)
    const { hash13, vn, vnd, fbm3, caustic } = noise()
    const If = TL.If as (c: N, f: () => void) => unknown
    const texture = TL.texture as (t: THREE.Texture, uv: N) => N
    const select = TL.select as (c: N, a: N, b: N) => N

    const uTime = uniform(0)
    const uSun = vec3(SUN_V[0], SUN_V[1], SUN_V[2])
    const SUNC = vec3(1.0, 0.92, 0.7).mul(1.75)
    const uKoi = [0, 1, 2].map(() => uniform(new THREE.Vector4(1000, 1000, 0, 1)))
    const uKoiY = [0, 1, 2].map(() => uniform(-0.16))
    const uInvProj = uniform(new THREE.Matrix4())
    const uCamWorld = uniform(new THREE.Matrix4())
    const uCamPos = uniform(new THREE.Vector3())
    const uCamFwd = uniform(new THREE.Vector3())
    const uCaus = uniform(1)
    const uLen = uniform(1)
    const uSat = uniform(P.saturation)
    const uVig = uniform(P.vignette)
    const uLime = uniform(new THREE.Vector3(0.62, 0.9, 0.02)), uOlive = uniform(new THREE.Vector3(0.16, 0.4, 0.01)), uRust = uniform(new THREE.Vector3(0.5, 0.28, 0.02))
    const uKTint = uniform(new THREE.Vector3(1, 1, 1))
    const uAbs = uniform(new THREE.Vector3(2.4, 0.95, 1.6)), uScat = uniform(new THREE.Vector3(0.004, 0.022, 0.01)), uHaze = uniform(new THREE.Vector3(0.006, 0.028, 0.008))
    const uSkyZ = uniform(new THREE.Vector3(0.2, 0.32, 0.85)), uSkyH = uniform(new THREE.Vector3(0.55, 0.66, 0.95))

    let seed = 13
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
    const rr = (a: number, b: number) => a + (b - a) * rnd()
    const R01: R01 = (a, b) => a + (b - a) * Math.random()

    const koiShade = (Pw: N) => {
        let s = float(1.0)
        uKoi.forEach((k, i) => {
            const q = Pw.xz.add(uSun.xz.div(uSun.y).mul(uKoiY[i].sub(Pw.y)))
            const a = k.xy.sub(k.zw.mul(KL * KS * 0.45)), ba = k.zw.mul(KL * KS * 0.9)
            const pa = q.sub(a)
            const hh = clamp(dot(pa, ba).div(dot(ba, ba)), 0.0, 1.0)
            const d = length(pa.sub(ba.mul(hh)))
            const w = float(0.075 * KS).mul(hh.oneMinus().mul(0.6).add(0.4))
            s = s.mul(smoothstep(w.mul(0.3), w.add(0.06), d).mul(0.6).add(0.4))
        })
        return s
    }
    const flowXZ = (p: N) => vec2(p.x.mul(FLOW_Y).sub(p.y.mul(FLOW_X)), p.x.mul(FLOW_X).add(p.y.mul(FLOW_Y)))
    const sunXZ = (Pw: N) => Pw.xz.add(uSun.xz.div(uSun.y).mul(Pw.y.negate()))
    const rtOpts = (wrap: THREE.Wrapping, format: THREE.PixelFormat) => ({ type: THREE.HalfFloatType, format, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap, wrapT: wrap })
    const SH_RES = 512, CAUS_RES = 1024
    const shRT = new THREE.RenderTarget(SH_RES, SH_RES, rtOpts(THREE.ClampToEdgeWrapping, THREE.RedFormat))
    const causRT = new THREE.RenderTarget(CAUS_RES, CAUS_RES, rtOpts(THREE.RepeatWrapping, THREE.RedFormat))
    const uShBox = uniform(new THREE.Vector4(-20, -20, 40, 40))
    const bakeMat = (f: N) => { const m = new THREE.NodeMaterial(); m.fragmentNode = asNode(f); return m }
    const shQuad = new THREE.QuadMesh(bakeMat(Fn(() => {
        const f = uShBox.xy.add(uv().mul(uShBox.zw))
        return vec4(fbm3(vec3(f.x.mul(0.9), f.y.mul(0.45).sub(uTime.mul(0.5)), uTime.mul(0.07))).mul(0.5).add(0.5), 0.0, 0.0, 1.0)
    })()))
    const causQuad = new THREE.QuadMesh(bakeMat(Fn(() => vec4(caustic(uv(), uTime.mul(0.55)).min(60000.0), 0.0, 0.0, 1.0))()))
    const lightAt = (Pw: N) => {
        const q = sunXZ(Pw)
        const f = flowXZ(q)
        const shade = texture(shRT.texture, f.sub(uShBox.xy).div(uShBox.zw)).r
        const sh = smoothstep(0.28, 0.7, shade)
        const c = texture(causRT.texture, q.mul(0.23).sub(vec2(FLOW_X, FLOW_Y).mul(uTime.mul(0.012)))).r.mul(uCaus)
        return { sh, c }
    }
    const absorb = (col: N, depth: N) => col.mul(exp(uAbs.mul(depth).negate())).add(uScat.mul(exp(depth.mul(-1.6)).oneMinus()))

    const scene = new THREE.Scene()
    const bgColor = new THREE.Color(P.background)
    scene.background = bgColor
    const camera = new THREE.PerspectiveCamera(P.lens, REF_ASPECT, 0.05, 60)
    const disposables: { dispose(): void }[] = []

    // ── bed
    {
        const inner = Array.from({ length: 121 }, (_, i) => -13 + (26 * i) / 120)
        const outer = [-40, -32, -25, -19, -15.5]
        const xs = [...outer, ...inner, ...outer.map((v) => -v).reverse()]
        const n = xs.length
        const pos: number[] = [], uvs: number[] = [], idx: number[] = []
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = xs[i], z = xs[j]; pos.push(x, bedAt(x, z), z); uvs.push(i / (n - 1), 1 - j / (n - 1)) }
        for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
            const a = j * n + i, b = a + n
            idx.push(a, b, a + 1, b, b + 1, a + 1)
        }
        const g = new THREE.BufferGeometry()
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
        g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
        g.setIndex(idx)
        const m = new THREE.MeshBasicNodeMaterial()
        m.colorNode = asNode(Fn(() => {
            const Pw = positionWorld
            const grit = fbm3(vec3(Pw.xz.mul(5.0), 1.3)).mul(0.5).add(0.5)
            const pebble = smoothstep(0.1, 0.5, vn(vec3(Pw.xz.mul(14.0), 4.0)))
            const alb = mix(vec3(0.025, 0.022, 0.014), vec3(0.09, 0.075, 0.04), grit).mul(mix(0.7, 1.15, pebble))
            const L = lightAt(Pw)
            const lit = SUNC.mul(L.sh.mul(0.35).add(0.05).mul(L.c.mul(2.2).add(0.4))).mul(koiShade(Pw)).add(vec3(0.02, 0.05, 0.035))
            return absorb(alb.mul(lit), Pw.y.negate())
        })())
        const bed = new THREE.Mesh(g, m)
        bed.renderOrder = 2
        scene.add(bed)
        disposables.push(g, m)
    }

    // ── strands
    const NC_REF = LOWQ ? 260 : 420
    const SEG = LOWQ ? 26 : 40
    const REF_RECT = [-4.2, 4.2, -8.5, 1.6]
    const clumps: Clump[] = []
    let refTries = 0
    const makeClump = (cx: number, cz: number, r: () => number, rx: (a: number, b: number) => number): Clump => {
        const gs = () => { let s = 0; for (let k = 0; k < 4; k++) s += r(); return (s - 2) / 0.58 }
        const ang = Math.atan2(FLOW_X, FLOW_Y) + rx(-0.22, 0.22)
        const dir = [Math.sin(ang), Math.cos(ang)]
        const len = rx(1.1, 2.6)
        const bed = bedAt(cx, cz)
        const layer = rx(-0.34, -0.04) + (bed + 0.5) * 0.65
        const tone = Math.pow(r(), 1.4)
        const per = Math.round(rx(26, 46) * (LOWQ ? 0.7 : 1))
        const cl: Clump = { cx, cz, per, keep: 0, A: [], B: [], C: [] }
        for (let j = 0; j < per; j++) {
            const sx = cx + gs() * 0.09, sz = cz + gs() * 0.11
            cl.A.push(sx, sz, len * rx(0.55, 1.15), rx(0.018, 0.042))
            cl.B.push(r(), layer + rx(-0.06, 0.04), clampN(tone + rx(-0.15, 0.15), 0, 1), bedAt(sx, sz))
            cl.C.push(dir[0] + rx(-0.16, 0.16), dir[1], r(), rx(0.01, 0.05))
        }
        return cl
    }
    const rooted = (cx: number, cz: number, r: () => number) => {
        const lane = Math.sin(cx * 1.7 - cz * 0.4) * 0.5 + Math.sin(cx * 3.1 + cz * 0.9 + 1.3) * 0.35
        if (lane < -0.15 && r() < 0.9) return false
        if (bedAt(cx, cz + 1.2) < -0.75 && r() < 0.75) return false
        return true
    }
    const growClumps = (nc: number, r: () => number) => {
        const rx = (a: number, b: number) => a + (b - a) * r()
        let n = 0, k = 0
        for (; k < nc * 3 && n < nc; k++) {
            const cx = rx(REF_RECT[0], REF_RECT[1]), cz = rx(REF_RECT[2], REF_RECT[3])
            if (!rooted(cx, cz, r)) continue
            n++
            clumps.push(makeClump(cx, cz, r, rx))
        }
        return k
    }
    refTries = growClumps(NC_REF, rnd)
    let extraSeed = 977
    const extraRnd = () => { extraSeed = (extraSeed * 16807) % 2147483647; return (extraSeed - 1) / 2147483646 }
    const TILE = 4
    const tiles = new Map<string, Clump[]>()
    const tileAt = (ix: number, iz: number) => {
        const key = `${ix},${iz}`
        let t = tiles.get(key)
        if (t) return t
        t = []
        let sd = ((ix * 73856093) ^ (iz * 19349663) ^ 0x5bd1e995) >>> 0
        sd = (sd % 2147483646) + 1
        const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646 }
        const rx = (a: number, b: number) => a + (b - a) * r()
        const tries = Math.round((refTries * TILE * TILE) / ((REF_RECT[1] - REF_RECT[0]) * (REF_RECT[3] - REF_RECT[2])))
        for (let k = 0; k < tries; k++) {
            const cx = (ix + r()) * TILE, cz = (iz + r()) * TILE
            if (cx >= REF_RECT[0] && cx <= REF_RECT[1] && cz >= REF_RECT[2] && cz <= REF_RECT[3]) { r(); continue }
            if (!rooted(cx, cz, r)) continue
            const c = makeClump(cx, cz, r, rx)
            c.keep = r()
            t.push(c)
        }
        tiles.set(key, t)
        return t
    }
    const BATCH = 32, TEXW = 1024
    const MAX_STRANDS = 64000
    const strandData = new Float32Array(TEXW * Math.ceil((MAX_STRANDS * 3) / TEXW) * 4)
    const strandTex = new THREE.DataTexture(strandData, TEXW, Math.ceil((MAX_STRANDS * 3) / TEXW), THREE.RGBAFormat, THREE.FloatType)
    strandTex.minFilter = THREE.NearestFilter; strandTex.magFilter = THREE.NearestFilter; strandTex.generateMipmaps = false
    const uStrands = uniform(0)
    const strandBase = new THREE.PlaneGeometry(1, 1, 1, SEG)
    const strandGeo = new THREE.InstancedBufferGeometry()
    {
        const nv = strandBase.attributes.position.count, bi = strandBase.index as THREE.BufferAttribute
        const pos = new Float32Array(nv * BATCH * 3), uvs = new Float32Array(nv * BATCH * 2), loc = new Float32Array(nv * BATCH), idx: number[] = []
        for (let b = 0; b < BATCH; b++) {
            pos.set(strandBase.attributes.position.array as Float32Array, b * nv * 3)
            uvs.set(strandBase.attributes.uv.array as Float32Array, b * nv * 2)
            loc.fill(b, b * nv, (b + 1) * nv)
            for (let i = 0; i < bi.count; i++) idx.push(bi.getX(i) + b * nv)
        }
        strandGeo.setIndex(idx)
        strandGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
        strandGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
        strandGeo.setAttribute("aLocal", new THREE.Float32BufferAttribute(loc, 1))
    }
    disposables.push(strandBase, strandGeo, strandTex)
    const camRest = new THREE.Vector3(LOOK_AT[0], LOOK_AT[1] + Math.sin(1.02) * CAM_R, LOOK_AT[2] + Math.cos(1.02) * CAM_R)
    let shownStrands = ""
    let extraBox: number[] | null = null
    const layStrands = (nc: number) => {
        const want = LOWQ ? Math.round((nc * 260) / 420) : nc
        const key = `${want}|${extraBox ? extraBox.map((v) => v.toFixed(1)).join(",") : ""}`
        if (key === shownStrands) return
        shownStrands = key
        while (clumps.length < want) growClumps(Math.min(want - clumps.length, 200), extraRnd)
        const use = clumps.slice(0, want)
        if (extraBox) {
            const [x0, x1, z0, z1] = extraBox
            const share = want / NC_REF
            for (let ix = Math.floor(x0 / TILE); ix <= Math.floor(x1 / TILE); ix++) for (let iz = Math.floor(z0 / TILE); iz <= Math.floor(z1 / TILE); iz++)
                for (const c of tileAt(ix, iz)) if (c.keep < share && c.cx >= x0 && c.cx <= x1 && c.cz >= z0 && c.cz <= z1) use.push(c)
        }
        let count = 0
        for (const c of use) count += c.per
        const order: [number, number, number][] = []
        use.forEach((c, ci) => { for (let j = 0; j < c.per; j++) { const x = c.A[j * 4] - camRest.x, y = c.B[j * 4 + 1] - camRest.y, z = c.A[j * 4 + 1] - camRest.z; order.push([x * x + y * y + z * z, ci, j]) } })
        order.sort((a, b) => a[0] - b[0])
        count = Math.min(count, MAX_STRANDS)
        order.length = count
        order.forEach(([, ci, j], i) => { const c = use[ci]; for (let k = 0; k < 4; k++) { strandData[i * 12 + k] = c.A[j * 4 + k]; strandData[i * 12 + 4 + k] = c.B[j * 4 + k]; strandData[i * 12 + 8 + k] = c.C[j * 4 + k] } })
        strandTex.needsUpdate = true
        uStrands.value = count
        strandGeo.instanceCount = Math.ceil(count / BATCH)
    }
    {
        const textureLoad = TL.textureLoad as (t: THREE.Texture, uv: N) => N
        const ivec2 = fn("ivec2")
        const sid = nd("instanceIndex").toInt().mul(BATCH).add(attribute("aLocal", "float").toInt())
        const strandAt = (k: number) => { const t = sid.mul(3).add(k); return textureLoad(strandTex, ivec2(t.mod(TEXW), t.div(TEXW))) }
        const iA = strandAt(0), iB = strandAt(1), iC = strandAt(2)
        const vS = varyingProperty("vec2", "vS")
        const centre = (s: N) => {
            const along = s.mul(iA.z).mul(uLen)
            const dir = normalize(iC.xy)
            const px = iA.x.add(dir.x.mul(along)), pz = iA.y.add(dir.y.mul(along))
            const e = smoothstep(0.0, 0.32, s)
            const f = flowXZ(vec2(px, pz))
            const fp = vec3(f.x.mul(0.62).add(iB.x.mul(0.12)), f.y.mul(0.5).sub(uTime.mul(0.95)), uTime.mul(0.12))
            const big = vn(fp).mul(0.6).add(vn(fp.mul(2.3).add(7.3)).mul(0.28))
            const wave = sin(f.y.mul(3.4).sub(uTime.mul(3.6)).add(iC.z.mul(2.0))).mul(0.06)
            const flut = sin(along.mul(8.0).sub(uTime.mul(6.0)).add(iB.x.mul(6.28))).mul(iC.w)
            const lat = big.mul(0.42).add(wave).add(flut).mul(pow(s, 1.1))
            const sd = vec2(dir.y, dir.x.negate())
            const qx = px.add(sd.x.mul(lat)), qz = pz.add(sd.y.mul(lat))
            let push = vec2(0.0, 0.0)
            uKoi.forEach((k, i) => {
                const a = k.xy.sub(k.zw.mul(KL * KS * 0.5)), ba = k.zw.mul(KL * KS)
                const pa = vec2(qx, qz).sub(a)
                const hh = clamp(dot(pa, ba).div(dot(ba, ba)), 0.0, 1.0)
                const dv = pa.sub(ba.mul(hh))
                const dy = iB.y.sub(uKoiY[i])
                const fall = exp(dot(dv, dv).mul(-30.0)).mul(exp(dy.mul(dy).mul(-40.0))).mul(e)
                push = push.add(normalize(dv.add(vec2(0.0001, 0.0))).mul(fall).mul(0.13))
            })
            const y = mix(iB.w, iB.y, e).add(sin(f.y.mul(2.2).sub(uTime.mul(2.4)).add(iB.x.mul(3.0))).mul(0.035).mul(e))
            return vec3(qx.add(push.x), y, qz.add(push.y))
        }
        const vT = varyingProperty("vec3", "vT")
        const vN = varyingProperty("vec3", "vN")
        const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })
        m.positionNode = asNode(Fn(() => {
            const s = uv().y
            const c0 = centre(s), c1 = centre(s.add(0.015))
            const T = normalize(c1.sub(c0))
            const S0 = normalize(cross(vec3(0, 1, 0), T))
            const tw = sin(s.mul(7.0).add(iB.x.mul(9.0)).sub(uTime.mul(1.7))).mul(1.1)
            const U = cross(T, S0)
            const side = normalize(S0.mul(cos(tw)).add(U.mul(sin(tw))))
            const w = iA.w.mul(pow(s.oneMinus(), 0.55)).mul(smoothstep(0.0, 0.06, s).mul(0.5).add(0.5))
            vT.assign(T)
            vN.assign(normalize(cross(side, T)))
            vS.assign(vec2(iB.x, iB.z))
            return select(sid.lessThan(uStrands.toInt()), c0.add(side.mul(uv().x.sub(0.5).mul(w))), vec3(0.0, -100.0, 0.0))
        })())
        m.colorNode = asNode(Fn(() => {
            const Pw = positionWorld
            const s = uv().y
            const Vv = normalize(cameraPosition.sub(Pw))
            const T = normalize(vT)
            const Nn = normalize(vN).mul(dot(vN, Vv).sign())
            const tone = vS.y
            const lime = uLime, olive = uOlive, rust = uRust
            const alb = mix(mix(lime, olive, tone), rust, smoothstep(0.55, 1.0, s).mul(smoothstep(0.55, 0.95, tone)).mul(0.8)).mul(0.6).mul(mix(0.35, 1.15, fract(vS.x.mul(7.13)))).toVar()
            const L = lightAt(Pw)
            const top = pow(smoothstep(-0.36, -0.02, Pw.y), 1.6)
            const vis = L.sh.mul(top.mul(0.9).add(0.1))
            const ndl = dot(Nn, uSun)
            const diff = max(ndl, 0.0).mul(0.6).add(0.4)
            const trans = max(ndl.negate(), 0.0).mul(0.55).add(0.25).mul(vec3(0.75, 1.0, 0.35).mul(uKTint))
            const H = normalize(uSun.add(Vv))
            const th = dot(T, H)
            const kk = pow(max(float(1.0).sub(th.mul(th)), 0.0).sqrt(), 90.0)
            const kb = pow(max(float(1.0).sub(th.mul(th)), 0.0).sqrt(), 12.0)
            const light = SUNC.mul(vis).mul(L.c.mul(1.4).add(0.55))
            const amb = vec3(0.02, 0.06, 0.02).mul(uKTint).mul(top.mul(0.7).add(0.3))
            const col = alb.mul(light.mul(diff.add(trans)).add(amb)).toVar()
            col.addAssign(SUNC.mul(vis).mul(kk.mul(0.16).add(kb.mul(0.025))).mul(vec3(0.85, 1.0, 0.35).mul(uKTint)))
            return absorb(col, Pw.y.negate().max(0.0))
        })())
        layStrands(P.clumps)
        const mesh = new THREE.Mesh(strandGeo, m)
        mesh.frustumCulled = false
        mesh.renderOrder = 1
        scene.add(mesh)
        disposables.push(m)
    }

    // ── koi
    const kg = koiGeometry()
    disposables.push(kg.body, kg.eyes, kg.fins)
    const isId = (id: N, k: number) => step(k - 0.5, id).mul(step(id, k + 0.5))
    const swim = (U: KoiU, fins = false) => Fn(() => {
        const p = vec3(positionGeometry).toVar()
        const u = clamp(float(KL * 0.5).sub(p.z).div(KL), 0.0, 1.45)
        if (fins) {
            const id = attribute("aFin", "float"), t = uv().x, s = uv().y
            const pect = isId(id, 1).add(isId(id, 2)), pelv = isId(id, 3).add(isId(id, 4))
            const flap = sin(U.fin.add(t.mul(1.2))).mul(U.flare)
            p.y.addAssign(s.mul(pect.mul(0.03).add(pelv.mul(0.012))).mul(flap))
            p.x.mulAssign(float(1.0).sub(s.mul(pect.add(pelv.mul(0.6))).mul(U.fold).mul(0.42)))
            p.z.subAssign(s.mul(pect).mul(U.fold).mul(0.02))
            const dors = isId(id, 5).add(isId(id, 7))
            p.x.addAssign(s.mul(dors).mul(0.005).mul(sin(U.ph.mul(1.3).add(t.mul(9.0)))))
            const tail = isId(id, 6)
            p.x.addAssign(s.mul(s).mul(tail).mul(sin(U.ph.sub(1.6))).mul(0.02).mul(U.amp))
            p.z.addAssign(s.mul(tail).mul(0.003).mul(sin(t.mul(23.0).add(uTime.mul(5.0)))))
        }
        const mouth = smoothstep(0.045, 0.0, u)
        p.z.addAssign(mouth.mul(U.gulp).mul(0.008))
        p.y.subAssign(mouth.mul(U.gulp).mul(0.003))
        const env = u.sub(0.18).max(0.0)
        const lat = env.mul(env).mul(0.11).add(0.004).mul(sin(U.ph.sub(u.mul(5.4)))).mul(U.amp)
        const ub = u.sub(0.28)
        const bend = U.turn.mul(ub.mul(ub)).mul(0.6)
        return vec3(p.x.add(lat).add(bend), p.y, p.z)
    })()
    const V3 = (c: RGB) => vec3(c[0], c[1], c[2])
    const koiLight = (Pw: N, Nn: N, gloss: N) => {
        const L = lightAt(Pw)
        const Vv = normalize(cameraPosition.sub(Pw))
        const diff = max(dot(Nn, uSun), 0.0).mul(0.7).add(0.3)
        const H = normalize(uSun.add(Vv))
        const spec = pow(max(dot(Nn, H), 0.0), 70.0).mul(gloss)
        const vis = L.sh.mul(0.75).add(0.25)
        return { lit: SUNC.mul(vis).mul(L.c.mul(1.1).add(0.6)).mul(diff).add(vec3(0.05, 0.08, 0.06)), spec: SUNC.mul(vis).mul(spec), vis, c: L.c, V: Vv }
    }
    const patF = (u: N, v: N, sd: number) => fbm3(vec3(u.mul(3.4), cos(v.mul(TAU)).mul(1.1), sin(v.mul(TAU)).mul(0.9)).add(sd)).add(sin(v.mul(TAU)).mul(0.3))
    const koiSkin = (look: KoiLook, U: KoiU, pos: N, finPos: N) => {
        const body = new THREE.MeshBasicNodeMaterial()
        body.positionNode = asNode(pos)
        body.colorNode = asNode(Fn(() => {
            const Pw = positionWorld
            const u = uv().x, v = uv().y, sv = sin(v.mul(TAU))
            const part = attribute("aPart", "float")
            const NR = 30.0, NA = 44.0
            const row = floor(v.mul(NR))
            const sx = u.mul(NA).add(row.mul(0.5))
            const cell = vec2(fract(sx), fract(v.mul(NR)))
            const cid = vec2(floor(sx), row)
            const d = length(vec2(cell.x, cell.y.sub(0.5).mul(1.25)))
            const scaled = smoothstep(0.15, 0.21, u).mul(smoothstep(0.995, 0.95, u))
            const rim = smoothstep(0.8, 0.96, d).mul(smoothstep(1.08, 0.97, d)).mul(scaled)
            const pat = patF(u, v, look.seed).add(d.sub(0.65).mul(0.07).mul(scaled))
            const headPatch = smoothstep(0.035, 0.02, length(vec2(u.sub(0.075).mul(1.0), v.sub(0.25).mul(0.55)))).mul(look.head)
            const side = mix(smoothstep(-0.25, 0.1, sv), smoothstep(0.15, -0.35, sv), look.mode)
            const fc = vec2(u.mul(7.0), v.mul(5.0))
            const fid2 = floor(fc)
            const fh = hash13(vec3(fid2, look.seed))
            const fq = fract(fc).sub(0.5).sub(vec2(fh, fract(fh.mul(7.3))).sub(0.5).mul(0.25)).mul(vec2(1.0, 1.3))
            const fr = length(fq), fa = atan(fq.y, fq.x)
            const petal = smoothstep(0.02, 0.0, fr.sub(float(0.42).mul(abs(cos(fa.mul(2.5).add(fh.mul(6.0)))).mul(0.4).add(0.6)))).mul(sin(fr.mul(55.0)).mul(0.25).add(0.75))
            const flower = petal.mul(look.flower).mul(smoothstep(0.03, 0.08, u)).mul(smoothstep(0.95, 0.88, u)).mul(smoothstep(-0.6, -0.1, sv).mul(0.6).add(0.4))
            const redM = smoothstep(look.th - 0.012, look.th + 0.012, pat).mul(side).mul(smoothstep(0.035, 0.07, u)).mul(smoothstep(0.93, 0.85, u)).max(headPatch).max(flower)
            const sumiN = vn(vec3(u.mul(9.0), cos(v.mul(TAU)).mul(2.6), sin(v.mul(TAU)).mul(2.0)).add(look.seed * 3.0)).add(d.sub(0.65).mul(0.08).mul(scaled))
            const sumi = smoothstep(look.sumiTh, look.sumiTh + 0.04, sumiN).mul(mix(smoothstep(0.15, 0.55, sv), smoothstep(-0.55, -0.05, sv), look.wrap)).mul(smoothstep(0.2, 0.26, u).max(float(look.wrap).mul(smoothstep(0.06, 0.12, u)))).mul(smoothstep(0.85, 0.75, u)).mul(look.sumi)
            const alb = mix(V3(look.base), V3(look.red), redM).toVar()
            alb.assign(mix(alb, vec3(0.98, 0.9, 0.84), smoothstep(-0.2, -0.75, sv).mul(look.belly)))
            alb.assign(mix(alb, vec3(0.92, 0.72, 0.66), smoothstep(0.05, 0.0, u).mul(0.7)))
            alb.assign(mix(alb, V3(look.sumiCol), sumi))
            const sh = hash13(vec3(cid, look.seed))
            alb.mulAssign(sh.sub(0.5).mul(0.04).mul(scaled).add(1.0))
            alb.mulAssign(float(1.0).sub(rim.mul(mix(0.12, 0.3, redM))))
            alb.assign(mix(alb, V3(look.netCol), smoothstep(0.7, 0.92, d).mul(smoothstep(1.1, 0.95, d)).mul(scaled).mul(look.net).mul(smoothstep(-0.3, 0.3, sv).mul(0.7).add(0.3))))
            alb.mulAssign(float(1.0).sub(smoothstep(0.004, 0.0, abs(u.sub(sv.mul(0.012).add(0.168)))).mul(smoothstep(0.85, 0.3, abs(sv))).mul(0.25)))
            alb.mulAssign(float(1.0).sub(smoothstep(0.035, 0.01, abs(sv.sub(0.06))).mul(smoothstep(0.35, 0.5, cell.y).mul(smoothstep(0.65, 0.5, cell.y))).mul(scaled).mul(0.12)))
            const mouth = smoothstep(0.022, 0.012, u).mul(smoothstep(-0.05, -0.3, sv)).mul(smoothstep(0.85, 0.4, abs(cos(v.mul(TAU))))).mul(U.gulp.mul(0.7).add(0.3))
            alb.assign(mix(alb, vec3(0.12, 0.03, 0.03), mouth))
            const nos = smoothstep(0.006, 0.003, length(vec2(u.sub(0.042).mul(1.6), abs(v.sub(0.25)).sub(0.07).mul(0.35))))
            alb.assign(mix(alb, vec3(0.08, 0.06, 0.06), nos.mul(0.8)))
            alb.assign(mix(alb, vec3(0.9, 0.82, 0.76), part))
            const tilt = vec3(hash13(vec3(cid, 1.7)), hash13(vec3(cid, 2.9)), hash13(vec3(cid, 4.3))).sub(0.5).mul(0.1).mul(scaled.mul(smoothstep(1.0, 0.5, d)))
            const Nn = normalize(normalize(normalWorld).add(tilt))
            const l = koiLight(Pw, Nn, float(0.22 + look.metal * 0.45).add(scaled.mul(0.18)))
            const fres = pow(float(1.0).sub(max(dot(Nn, l.V), 0.0)), 3.0)
            const sss = vec3(0.35, 0.08, 0.04).mul(l.vis).mul(0.25)
            const col = alb.mul(0.82).mul(l.lit).add(l.spec.mul(mix(vec3(0.7), V3(look.base).mul(1.6), look.metal))).add(vec3(0.3, 0.42, 0.5).mul(fres).mul(0.35)).add(sss.mul(alb))
            return absorb(col, Pw.y.negate().max(0.0))
        })())

        const fins = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false })
        fins.positionNode = asNode(finPos)
        const fid = attribute("aFin", "float")
        const nRays = isId(fid, 6).mul(26.0).add(isId(fid, 5).mul(18.0)).add(float(14.0))
        const rays = pow(abs(sin(uv().x.mul(nRays).mul(3.14159))), 6.0)
        const fork = abs(sin(uv().x.mul(nRays).mul(3.14159 * 0.5)))
        fins.colorNode = asNode(Fn(() => {
            const Pw = positionWorld
            const s = uv().y
            const Vv = normalize(cameraPosition.sub(Pw))
            const Nn = normalize(normalWorld).mul(dot(normalWorld, Vv).sign())
            const l = koiLight(Pw, Nn, float(0.2))
            const pect = isId(fid, 1).add(isId(fid, 2))
            const motoguro = smoothstep(0.45, 0.15, s).mul(pect).mul(look.moto)
            const rootTint = mix(vec3(1.0), V3(look.red).mul(1.1).add(0.1), smoothstep(0.35, 0.0, s).mul(look.root))
            const alb = mix(V3(look.fin).mul(rootTint), vec3(0.03), motoguro).mul(rays.mul(0.18).add(0.82)).toVar()
            alb.assign(mix(alb, V3(look.ray), rays.mul(look.rayAmt).mul(0.85)))
            const trans = SUNC.mul(l.vis).mul(max(dot(Nn, uSun).negate(), 0.0).mul(0.5).add(0.25)).mul(vec3(1.0, 0.92, 0.75))
            return absorb(alb.mul(l.lit.mul(0.65).add(trans.mul(0.35))).add(l.spec.mul(0.5)), Pw.y.negate().max(0.0))
        })())
        fins.opacityNode = asNode(Fn(() => {
            const s = uv().y
            const ragged = smoothstep(1.0, 0.9, s.add(fork.mul(0.06)).add(vn(vec3(uv().x.mul(40.0), 3.0, look.seed)).mul(0.03)))
            const pect = isId(fid, 1).add(isId(fid, 2))
            const motoguro = smoothstep(0.45, 0.15, s).mul(pect).mul(look.moto)
            return mix(float(0.62), float(0.22), s).add(rays.mul(0.22 + look.rayAmt * 0.35)).add(motoguro.mul(0.35)).mul(ragged).clamp(0.0, 0.95)
        })())
        return { body, fins }
    }
    let shownKoi = P.koi.slice(0, KOIN).join(",")
    const looks0 = pickLooks(P.koi, R01)
    const koiAll: Koi[] = looks0.map((look, i) => {
        const U: KoiU = { ph: uniform(rr(0, 6)), amp: uniform(1), turn: uniform(0), fin: uniform(0), flare: uniform(0.5), fold: uniform(0), gulp: uniform(0) }
        const pos = swim(U), finPos = swim(U, true)
        const { body, fins } = koiSkin(look, U, pos, finPos)
        const eyes = new THREE.MeshBasicNodeMaterial()
        eyes.positionNode = asNode(pos)
        eyes.colorNode = asNode(Fn(() => {
            const Pw = positionWorld
            const dl = normalize(positionGeometry.sub(attribute("aEyeC", "vec3")))
            const ax = normalize(vec3(attribute("aSide", "float"), 0.25, 0.22))
            const ca = dot(dl, ax)
            const ang = atan(dl.y, dl.z)
            const iris = mix(vec3(0.55, 0.38, 0.12), vec3(0.95, 0.75, 0.3), vn(vec3(ang.mul(9.0), ca.mul(20.0), 1.0)).mul(0.5).add(0.5))
            const alb = mix(vec3(0.05, 0.05, 0.06), iris, smoothstep(0.62, 0.7, ca)).toVar()
            alb.assign(mix(alb, vec3(0.005), smoothstep(0.86, 0.9, ca)))
            const Nn = normalize(normalWorld)
            const L = lightAt(Pw)
            const H = normalize(uSun.add(normalize(cameraPosition.sub(Pw))))
            const spec = pow(max(dot(Nn, H), 0.0), 300.0).mul(4.0).add(pow(max(dot(Nn, H), 0.0), 30.0).mul(0.15))
            return absorb(alb.mul(SUNC.mul(L.sh.mul(0.7).add(0.3)).mul(0.6).add(0.08)).add(SUNC.mul(spec).mul(L.sh.mul(0.7).add(0.3))), Pw.y.negate().max(0.0))
        })())
        disposables.push(eyes)
        const g = new THREE.Group()
        const bodyMesh = new THREE.Mesh(kg.body, body), finMesh = new THREE.Mesh(kg.fins, fins)
        g.add(bodyMesh, new THREE.Mesh(kg.eyes, eyes), finMesh)
        g.scale.setScalar(KS)
        g.children.forEach((c) => { c.frustumCulled = false })
        scene.add(g)
        return {
            g, U, pos, finPos, bodyMesh, finMesh, look, slot: i, x: [-0.7, 0.7, 0.1][i], z: [-1.1, 0.5, -2.1][i], y: -0.16, h: rr(0, 6.28), spd: 0.3, w: 0, tx: 0, tz: 0, ty: -0.16, tw: 0,
            food: null, gulp: 0, beat: rr(0, 2), gliding: false, ampS: 1, lead: false, wait: null, curious: null, slurp: 0,
        }
    })
    let koi: Koi[] = koiAll.slice(0, Math.min(KOIN, P.koi.length))
    const koiBox = () => ({ x: 1.7, z0: -2.4, z1: 1.6 })
    const newTarget = (k: Koi) => {
        const b = koiBox(), os = koi.filter((q) => q !== k)
        for (let n = 0; n < 10; n++) {
            k.tx = rr(-b.x, b.x); k.tz = rr(b.z0, b.z1)
            if (os.every((q) => Math.hypot(k.tx - q.tx, k.tz - q.tz) > 1.2)) break
        }
        k.ty = rr(-0.24, -0.1)
    }
    { const all = koi; koi = koiAll; koiAll.forEach(newTarget); koi = all }
    const showKoi = () => { koiAll.forEach((k, i) => { k.g.visible = koi.includes(k); if (!k.g.visible) { uKoi[i].value.set(1000, 1000, 0, 1); uKoiY[i].value = -0.16 } }) }
    showKoi()

    // ── food
    const FOODN = 30
    const food: Food[] = Array.from({ length: FOODN }, () => ({ live: false, x: 0, z: 0, y: 0, age: 0, fly: 0, ft: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), spin: new THREE.Vector3(), sc: new THREE.Vector3(1, 1, 1), loud: false, ph: 0, sink: 0 }))
    const foodMesh = (() => {
        const g = new THREE.IcosahedronGeometry(0.022, 1)
        const p = g.attributes.position
        for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * rr(0.75, 1.3), p.getY(i) * rr(0.7, 1.2), p.getZ(i) * rr(0.75, 1.3))
        g.computeVertexNormals()
        const m = new THREE.MeshBasicNodeMaterial()
        m.colorNode = asNode(Fn(() => {
            const Pw = positionWorld, pg = positionGeometry
            const crust = smoothstep(0.2, 0.55, vn(pg.mul(160.0).add(attribute("aSeed", "float").mul(31.0))))
            const soak = smoothstep(0.0, -0.06, Pw.y)
            const alb = mix(vec3(0.93, 0.86, 0.68), vec3(0.72, 0.45, 0.16), crust).mul(soak.mul(0.25).oneMinus())
            const l = koiLight(Pw, normalize(normalWorld), float(0.15))
            return absorb(alb.mul(l.lit.mul(0.85).add(vec3(0.35, 0.36, 0.32))).add(l.spec.mul(0.2)), Pw.y.negate().max(0.0))
        })())
        const im = new THREE.InstancedMesh(g, m, FOODN)
        im.geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(Float32Array.from({ length: FOODN }, () => rnd()), 1))
        im.frustumCulled = false
        const zero = new THREE.Matrix4().makeScale(0, 0, 0)
        for (let i = 0; i < FOODN; i++) im.setMatrixAt(i, zero)
        scene.add(im)
        disposables.push(g, m)
        return im
    })()
    const fM = new THREE.Matrix4(), fS = new THREE.Vector3(), fQ = new THREE.Quaternion(), fP = new THREE.Vector3(), fE = new THREE.Euler()
    const dropFood = (x: number, z: number) => {
        const from = camera.position.clone().lerp(new THREE.Vector3(x, 0, z), 0.4).add(new THREE.Vector3(rr(-0.3, 0.3), -0.7, 0))
        const n = Math.floor(rr(5, 8))
        for (let k = 0; k < n; k++) {
            const f = food.find((q) => !q.live) || food.reduce((a, b) => (a.age > b.age ? a : b))
            const r = Math.sqrt(rnd()) * 0.2, an = rr(0, 6.28)
            f.live = true; f.age = 0; f.fly = 1; f.ft = -k * 0.03; f.loud = k === 0
            f.a.copy(from).add(new THREE.Vector3(rr(-0.02, 0.02), 0, rr(-0.02, 0.02)))
            f.b.set(x + Math.cos(an) * r, -0.004, z + Math.sin(an) * r)
            f.ph = rr(0, 6); f.sink = rr(14, 24)
            f.sc.set(rr(0.6, 1.5), rr(0.6, 1.2), rr(0.6, 1.5))
            f.spin.set(rr(-9, 9), rr(-9, 9), rr(-9, 9))
            f.q.setFromEuler(fE.set(rr(0, 6), rr(0, 6), rr(0, 6)))
            f.x = f.a.x; f.y = f.a.y; f.z = f.a.z
        }
    }
    const RINGS = [0, 1, 2, 3, 4, 5, 6, 7].map(() => uniform(new THREE.Vector4(0, 0, 0, 9)))
    let ringI = 0
    const ring = (x: number, z: number, s: number) => { RINGS[ringI].value.set(x, z, s, 0); ringI = (ringI + 1) % RINGS.length }
    const later: { at: number; x: number; z: number; s: number }[] = []

    // ── boats
    const boatGeo = boatGeometry()
    const boatMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })
    boatMat.colorNode = asNode(Fn(() => {
        const Pw = positionWorld, pg = positionGeometry
        const face = attribute("aFace", "float")
        const fiber = vn(vec3(pg.mul(260.0))).mul(0.03).add(vn(vec3(pg.xz.mul(40.0), 3.0)).mul(0.04))
        const wet = smoothstep(0.02, -0.004, Pw.y.sub(fbm3(vec3(pg.xz.mul(30.0), 1.0)).mul(0.012)))
        const alb = vec3(0.92, 0.9, 0.84).mul(fiber.add(1.0)).mul(fract(face.mul(0.37)).mul(0.1).add(0.92)).mul(wet.mul(0.35).oneMinus()).toVar()
        alb.assign(mix(alb, vec3(0.7, 0.78, 0.74), wet.mul(0.3)))
        const Vv = normalize(cameraPosition.sub(Pw))
        const Nn = normalize(normalWorld).mul(dot(normalWorld, Vv).sign())
        const l = koiLight(Pw, Nn, float(0.06))
        const back = SUNC.mul(l.vis).mul(max(dot(Nn, uSun).negate(), 0.0)).mul(0.22).mul(vec3(1.0, 0.95, 0.85))
        return absorb(alb.mul(l.lit.mul(0.78).add(back)).add(l.spec.mul(0.15)), Pw.y.negate().max(0.0))
    })())
    disposables.push(boatGeo, boatMat)
    const BOATN = 4
    const boats: Boat[] = Array.from({ length: BOATN }, () => {
        const m = new THREE.Mesh(boatGeo, boatMat)
        m.visible = false
        m.frustumCulled = false
        scene.add(m)
        return { m, st: "off", t: 0, p: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), h: 0, wh: 0, roll: 0, pitch: 0, vr: 0, vp: 0, age: 0, tRing: 0, ph: 0, spd: 0 }
    })
    const dotGeo = new THREE.SphereGeometry(1, 8, 6)
    const sprayMat = new THREE.MeshBasicNodeMaterial()
    sprayMat.colorNode = asNode(Fn(() => {
        const Vv = normalize(cameraPosition.sub(positionWorld))
        const fr = pow(float(1.0).sub(max(dot(normalize(normalWorld), Vv), 0.0)), 2.0)
        return mix(vec3(0.5, 0.62, 0.7), vec3(1.6, 1.7, 1.75), fr)
    })())
    disposables.push(dotGeo, sprayMat)
    const spray = (() => {
        const n = 120
        const im = new THREE.InstancedMesh(dotGeo, sprayMat, n)
        im.frustumCulled = false
        const zero = new THREE.Matrix4().makeScale(0, 0, 0)
        for (let i = 0; i < n; i++) im.setMatrixAt(i, zero)
        scene.add(im)
        return { im, items: Array.from({ length: n }, () => ({ live: false, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, t: 0, ph: 0 })), i: 0 }
    })()
    const spawn = (p: THREE.Vector3, v: THREE.Vector3, s: number) => { const it = spray.items[spray.i]; spray.i = (spray.i + 1) % spray.items.length; it.live = true; it.p.copy(p); it.v.copy(v); it.s = s; it.t = 0; it.ph = rr(0, 6); return it }
    let sprayLive = false

    const launchBoat = (x: number, z: number) => {
        const s = boats.find((q) => q.st === "off") || boats.reduce((a, b) => (a.age > b.age ? a : b))
        s.st = "fly"; s.t = 0; s.age = 0; s.ph = rr(0, 6)
        s.b.set(x, 0, z)
        s.a.copy(camera.position).lerp(s.b, 0.35).add(new THREE.Vector3(rr(-0.3, 0.3), -0.6, 0))
        s.h = rr(-Math.PI, Math.PI); s.wh = rr(-1.2, 1.2)
        s.roll = rr(-0.5, 0.5); s.pitch = rr(-0.4, 0.4); s.vr = 0; s.vp = 0; s.spd = 0
        s.m.visible = true
    }
    const landBoat = (s: Boat) => {
        const { x, z } = s.b
        ring(x, z, 1.25)
        const v = new THREE.Vector3(), p = new THREE.Vector3()
        for (let k = 0; k < 22; k++) {
            const a = rr(0, Math.PI * 2), sp = rr(0.2, 0.55)
            p.set(x + Math.cos(a) * 0.08, 0.01, z + Math.sin(a) * 0.08)
            v.set(Math.cos(a) * sp * 0.5, rr(0.35, 0.8), Math.sin(a) * sp * 0.5)
            spawn(p, v, rr(0.005, 0.012))
        }
        s.vr = rr(-1.5, 1.5); s.vp = rr(-1, 1)
        if (food.some((f) => f.live)) return
        koi.forEach((k, i) => {
            const d = Math.hypot(k.x - x, k.z - z)
            if (d < 3.2 && !(k.curious && k.curious.boat.st === "float" && k.curious.t > 0)) {
                k.curious = { boat: s, t: rr(3.5, 6), delay: rr(0.2, 0.9) + i * rr(0.3, 1.0), side: [-1, 1, 0][i], back: [0.35, 0.35, 0.85][i] }
            }
        })
    }

    // ── koi behaviour
    let tt = 0
    const seg = (k: Koi, ahead = 0) => {
        const fx = Math.sin(k.h), fz = Math.cos(k.h), cx = k.x + fx * k.spd * ahead, cz = k.z + fz * k.spd * ahead
        return [cx + fx * KLEN * 0.48, cz + fz * KLEN * 0.48, cx - fx * KLEN * 0.5, cz - fz * KLEN * 0.5]
    }
    const closestPt = (px: number, pz: number, s: number[]) => {
        const bx = s[2] - s[0], bz = s[3] - s[1]
        const t = clampN(((px - s[0]) * bx + (pz - s[1]) * bz) / (bx * bx + bz * bz), 0, 1)
        return [s[0] + bx * t, s[1] + bz * t]
    }
    const segGap = (a: number[], b: number[]) => {
        let best = [1e9, 0, 0, 0, 0]
        const test = (px: number, pz: number, s: number[], flip: boolean) => {
            const [qx, qz] = closestPt(px, pz, s), d = Math.hypot(px - qx, pz - qz)
            if (d < best[0]) best = flip ? [d, qx, qz, px, pz] : [d, px, pz, qx, qz]
        }
        for (let k = 0; k <= 4; k++) {
            const t = k / 4
            test(a[0] + (a[2] - a[0]) * t, a[1] + (a[3] - a[1]) * t, b, false)
            test(b[0] + (b[2] - b[0]) * t, b[1] + (b[3] - b[1]) * t, a, true)
        }
        return best
    }
    const updateKoi = (dt: number) => {
        const b = koiBox()
        const heads = koi.map((k) => [k.x + Math.sin(k.h) * KLEN * 0.48, k.z + Math.cos(k.h) * KLEN * 0.48])
        const live = food.filter((f) => f.live && !f.fly)
        const hd = (k: Koi, f: Food | null) => (f ? Math.hypot(f.x - heads[koi.indexOf(k)][0], f.z - heads[koi.indexOf(k)][1]) : 1e9)
        const near = (k: Koi, list: Food[]) => list.reduce<Food | null>((m, f) => (!m || hd(k, f) < hd(k, m) ? f : m), null)
        koi.forEach((k) => { if (k.food && !(k.food.live && !k.food.fly)) k.food = null; k.wait = null })
        if (!live.length) koi.forEach((k) => { k.lead = false; k.food = null })
        else if (koi.length) {
            let Pk = koi.find((k) => k.lead)
            if (!Pk) {
                Pk = koi.reduce((m, k) => (hd(k, near(k, live)) < hd(m, near(m, live)) ? k : m))
                Pk.lead = true
            }
            if (!Pk.food) Pk.food = near(Pk, live)
            koi.forEach((k) => { k.curious = null })
            const lead = Pk
            const claimed: Koi[] = [lead]
            koi.filter((k) => k !== lead).sort((a, c) => hd(a, near(a, live)) - hd(c, near(c, live))).forEach((S) => {
                S.lead = false
                const ok = (f: Food) => claimed.every((C) => !!C.food && Math.hypot(f.x - C.food.x, f.z - C.food.z) > 0.85 && Math.hypot(f.x - C.x, f.z - C.z) > 0.95)
                if (!(S.food && ok(S.food))) S.food = near(S, live.filter(ok))
                if (S.food) claimed.push(S); else S.wait = lead
            })
        }
        const segs = koi.map((k) => seg(k)), fut = koi.map((k) => seg(k, 0.7))
        koi.forEach((k, i) => {
            const best = k.food, hx = heads[i][0], hz = heads[i][1]
            const bd = best ? Math.hypot(best.x - hx, best.z - hz) : 1e9
            let tx = k.tx, tz = k.tz, ty = k.ty, vmax = 0.3, turnMax = 1.2, chase = false
            if (best) {
                tx = best.x - Math.sin(k.h) * KLEN * 0.48 * Math.min(1, bd * 2); tz = best.z - Math.cos(k.h) * KLEN * 0.48 * Math.min(1, bd * 2)
                ty = bd < 0.6 ? Math.min(-0.04, best.y - 0.01) : -0.1; vmax = bd < 0.3 ? 0.3 : 0.58; turnMax = 2.4; chase = true
            } else if (k.curious && k.curious.boat.st === "float" && k.curious.t > 0 && (k.curious.delay -= dt) < 0) {
                const c = k.curious, bp = c.boat.p
                c.t -= dt
                const bx = bp.x - FLOW_X * c.back + FLOW_Y * c.side * 0.32, bz = bp.z - FLOW_Y * c.back - FLOW_X * c.side * 0.32
                const nr = Math.hypot(bx - k.x, bz - k.z)
                tx = bx; tz = bz; ty = nr < 0.5 ? -0.07 : -0.13; vmax = nr > 0.4 ? 0.5 : 0.22; turnMax = 2.0
                if (c.t <= 0) { k.curious = null; newTarget(k) }
            } else if (k.wait && k.wait.food) {
                const Pk = k.wait, fx0 = Pk.food!.x, fz0 = Pk.food!.z
                let px = fx0 - Pk.x, pz = fz0 - Pk.z; const pl = Math.hypot(px, pz) + 1e-4; px /= pl; pz /= pl
                const side = Math.sign((k.x - Pk.x) * pz - (k.z - Pk.z) * px) || 1
                tx = fx0 + pz * side * 1.3 - px * 0.3; tz = fz0 - px * side * 1.3 - pz * 0.3; ty = -0.15
                const dGo = Math.hypot(tx - k.x, tz - k.z)
                vmax = dGo > 0.25 ? 0.4 : 0.07
            } else if (Math.hypot(tx - k.x, tz - k.z) < 0.4 || Math.abs(k.x) > b.x + 0.6 || k.z < b.z0 - 0.6 || k.z > b.z1 + 0.6) newTarget(k)
            let dx = tx - k.x, dz = tz - k.z
            const dl = Math.hypot(dx, dz) + 1e-4; dx /= dl; dz /= dl
            let brake = 1
            koi.forEach((q, j) => {
                if (j === i) return
                const gNow = segGap(segs[i], segs[j]), gFut = segGap(fut[i], fut[j])
                const gp = gNow[0] < gFut[0] ? gNow : gFut, R = 0.95
                if (gp[0] >= R) return
                const ax = gp[1] - gp[3], az = gp[2] - gp[4], al = Math.hypot(ax, az) + 1e-4
                const wgt = Math.pow((R - gp[0]) / R, 1.3) * 5
                dx += (ax / al) * wgt; dz += (az / al) * wgt
                const fwd = Math.sin(k.h) * (q.x - k.x) + Math.cos(k.h) * (q.z - k.z)
                if (fwd > 0) brake = Math.min(brake, clampN(gp[0] / R, 0.15, 1))
            })
            const want = Math.atan2(dx, dz)
            k.tw = clampN(wrapA(want - k.h) * 2.2, -turnMax, turnMax)
            k.w += (k.tw - k.w) * Math.min(1, dt * 3)
            k.h += k.w * dt
            k.beat -= dt
            if (k.beat < 0) { k.gliding = !k.gliding && !chase; k.beat = k.gliding ? rr(0.8, 1.8) : rr(1.2, 2.8) }
            if (chase) k.gliding = false
            const slow = 1 - Math.min(0.6, Math.abs(k.w) * 0.25)
            const vt = k.gliding ? k.spd * 0.985 : vmax * slow * brake
            k.spd += (vt - k.spd) * Math.min(1, dt * (k.gliding ? 0.6 : 1.3))
            k.x += Math.sin(k.h) * k.spd * dt + FLOW_X * 0.03 * dt
            k.z += Math.cos(k.h) * k.spd * dt + FLOW_Y * 0.03 * dt
            k.y += (ty - k.y) * Math.min(1, dt * 1.4)
            k.ampS += ((k.gliding ? 0.18 : 1) - k.ampS) * Math.min(1, dt * 2.5)
            k.U.ph.value += dt * (5.0 + k.spd * 11 + Math.abs(k.w) * 2) * (k.gliding ? 0.6 : 1)
            k.U.amp.value = (0.5 + k.spd * 1.1 + Math.abs(k.w) * 0.2) * k.ampS
            k.U.turn.value = -k.w * 0.22
            const flare = clampN(1 - k.spd * 1.4 + Math.abs(k.w) * 0.5 + (bd < 0.4 ? 0.6 : 0), 0.15, 1.2)
            k.U.flare.value += (flare - k.U.flare.value) * Math.min(1, dt * 3)
            k.U.fold.value += (clampN((k.spd - 0.35) * 1.6, 0, 1) - k.U.fold.value) * Math.min(1, dt * 4)
            k.U.fin.value += dt * (3.0 + k.U.flare.value * 3)
            k.gulp = Math.max(0, k.gulp - dt * 2.5)
            k.U.gulp.value = Math.max(Math.sin(k.gulp * Math.PI), 0.12 + 0.12 * Math.sin(tt * 2.6 + k.slot * 2))
            k.g.position.set(k.x, k.y, k.z)
            k.g.rotation.set(-(ty - k.y) * 0.8, k.h, -k.w * 0.12, "YXZ")
            k.slurp -= dt
            if (best && bd < 0.3 && k.y > -0.09 && k.slurp < 0) { ring(hx, hz, 0.35); k.slurp = rr(0.25, 0.45) }
            if (best && bd < 0.08 && Math.abs(k.y - best.y) < 0.07) {
                best.live = false; k.gulp = 1
                const rx = best.x, rz = best.z
                ring(rx, rz, 0.9)
                later.push({ at: tt + 0.22, x: rx + rr(-0.02, 0.02), z: rz + rr(-0.02, 0.02), s: 0.6 }, { at: tt + 0.48, x: rx + rr(-0.03, 0.03), z: rz + rr(-0.03, 0.03), s: 0.4 })
            }
        })
        const minG = 0.3
        for (let a = 0; a < koi.length; a++) for (let c = a + 1; c < koi.length; c++) {
            const gp = segGap(seg(koi[a]), seg(koi[c]))
            if (gp[0] >= minG) continue
            const ax = gp[1] - gp[3], az = gp[2] - gp[4], al = Math.hypot(ax, az) + 1e-4, push = (minG - gp[0]) * 0.5 * Math.min(1, dt * 6)
            koi[a].x += (ax / al) * push; koi[a].z += (az / al) * push
            koi[c].x -= (ax / al) * push; koi[c].z -= (az / al) * push
        }
        koi.forEach((k) => {
            k.g.position.set(k.x, k.y, k.z)
            uKoi[k.slot].value.set(k.x, k.z, Math.sin(k.h), Math.cos(k.h))
            uKoiY[k.slot].value = k.y
        })
        let anyFood = false
        food.forEach((f, i) => {
            if (f.live) {
                f.age += dt
                if (f.fly) {
                    f.ft += dt / 0.6
                    const t = Math.max(0, Math.min(1, f.ft))
                    f.x = f.a.x + (f.b.x - f.a.x) * t; f.z = f.a.z + (f.b.z - f.a.z) * t
                    f.y = f.a.y + (f.b.y - f.a.y) * t + Math.sin(t * Math.PI) * 0.45
                    fQ.setFromEuler(fE.set(f.spin.x * dt, f.spin.y * dt, f.spin.z * dt)); f.q.multiply(fQ)
                    if (f.ft >= 1) { f.fly = 0; f.age = 0; ring(f.x, f.z, 0.3) }
                } else {
                    f.x += FLOW_X * 0.12 * dt; f.z += FLOW_Y * 0.12 * dt
                    if (f.age < f.sink) f.y = -0.004 + Math.sin(f.age * 3 + f.ph) * 0.002
                    else { f.y -= dt * 0.03; f.x += Math.sin(f.age * 2 + f.ph) * 0.02 * dt }
                    fQ.setFromEuler(fE.set(0, Math.sin(f.age * 0.7 + f.ph) * 0.3 * dt, 0)); f.q.multiply(fQ)
                }
                if (f.age > 40 || f.z > 3 || f.y < bedAt(f.x, f.z)) f.live = false
            }
            anyFood ||= f.live
            fP.set(f.x, f.y, f.z); fS.copy(f.sc).multiplyScalar(f.live ? 1 : 0)
            foodMesh.setMatrixAt(i, fM.compose(fP, f.q, fS))
        })
        if (anyFood || foodShown) foodMesh.instanceMatrix.needsUpdate = true
        foodShown = anyFood
        RINGS.forEach((r) => { r.value.w += dt })
        for (let i = later.length - 1; i >= 0; i--) if (later[i].at <= tt) { const e = later[i]; later.splice(i, 1); ring(e.x, e.z, e.s) }
    }
    let foodShown = false
    const sM = new THREE.Matrix4(), sQ = new THREE.Quaternion(), sS = new THREE.Vector3()
    const updateBoats = (dt: number) => {
        boats.forEach((s) => {
            if (s.st === "off") return
            s.age += dt
            if (s.st === "fly") {
                s.t = Math.min(1, s.t + dt / 0.75)
                s.p.copy(s.a).lerp(s.b, s.t)
                s.p.y += Math.sin(s.t * Math.PI) * 0.55 + (1 - s.t) * 0.05
                s.h += s.wh * dt
                s.roll += Math.sin(s.age * 7) * 0.6 * dt
                if (s.t >= 1) { s.st = "float"; s.tRing = 0.8; landBoat(s) }
            } else {
                const flowSpd = 0.17 + 0.05 * Math.sin(s.age * 0.4 + s.ph)
                s.spd += (flowSpd - s.spd) * Math.min(1, dt * 0.8)
                s.p.x += FLOW_X * s.spd * dt + Math.sin(s.age * 0.31 + s.ph) * 0.03 * dt
                s.p.z += FLOW_Y * s.spd * dt
                s.wh += (Math.sin(s.age * 0.23 + s.ph) * 0.25 - s.wh) * Math.min(1, dt * 0.5)
                s.h += s.wh * dt
                koi.forEach((k) => {
                    const d = Math.hypot(k.x - s.p.x, k.z - s.p.z)
                    if (d < 0.35 && k.y > -0.2) { s.vr += (k.x - s.p.x) * dt * 6; s.vp += dt * 2 }
                })
                s.vr += (-s.roll * 9 + Math.sin(s.age * 2.1 + s.ph) * 0.35) * dt; s.vr *= 1 - Math.min(1, dt * 1.6); s.roll += s.vr * dt
                s.vp += (-s.pitch * 11 + Math.sin(s.age * 1.7 + s.ph * 2) * 0.3) * dt; s.vp *= 1 - Math.min(1, dt * 1.8); s.pitch += s.vp * dt
                s.p.y += (-0.025 + Math.sin(s.age * 1.9 + s.ph) * 0.005 - s.p.y) * Math.min(1, dt * 4)
                s.tRing -= dt
                if (s.tRing < 0) { ring(s.p.x, s.p.z, 0.22); s.tRing = rr(1.4, 2.6) }
                if (s.p.z > 3.4 || Math.abs(s.p.x) > 4.5 || s.age > 70) { s.st = "off"; s.m.visible = false }
            }
            s.m.position.copy(s.p)
            s.m.rotation.set(s.pitch, s.h, s.roll, "YXZ")
        })
        let any = false
        spray.items.forEach((it, i) => {
            if (it.live) {
                it.t += dt
                it.v.y -= 4.2 * dt
                it.p.addScaledVector(it.v, dt)
                if (it.p.y < 0 && it.v.y < 0) it.live = false
            }
            any ||= it.live
            sS.setScalar(it.live ? it.s : 0)
            spray.im.setMatrixAt(i, sM.compose(it.p, sQ, sS))
        })
        if (any || sprayLive) spray.im.instanceMatrix.needsUpdate = true
        sprayLive = any
    }

    // ── post: the water surface over the scene, glow, grade, FXAA
    const Pipeline = ((THREE as any).RenderPipeline ?? (THREE as any).PostProcessing) as new (r: THREE.WebGPURenderer) => { render(): void; dispose(): void; outputNode: unknown }
    const pipe = new Pipeline(renderer)
    const sp = (TL.pass as (s: THREE.Scene, c: THREE.Camera, o?: object) => { getTextureNode(n: string): N; getViewZNode(): N; dispose(): void })(scene, camera, { samples: 0 })
    const sCol = sp.getTextureNode("output")
    const sZ = sp.getViewZNode()
    const RING_LIFE = 6.5
    const dsm = (e0: N, e1: N, x: N) => { const w = e1.sub(e0); const t = clamp(x.sub(e0).div(w), 0.0, 1.0); return t.mul(t.oneMinus()).mul(6.0).div(w) }
    const rippleGrad = (p: N) => {
        const f = flowXZ(p)
        const n1 = vec3(f.x.mul(4.5), f.y.mul(2.2).sub(uTime.mul(2.2)), uTime.mul(0.4))
        const g1 = vnd(n1).yzw.mul(0.55).add(vnd(n1.mul(2.11).add(vec3(5.3, 1.2, 8.8))).yzw.mul(0.3 * 2.11)).add(vnd(n1.mul(4.37).add(vec3(2.6, 6.1, 3.3))).yzw.mul(0.15 * 4.37))
        const g2 = vnd(vec3(f.x.mul(16.0), f.y.mul(9.0).sub(uTime.mul(3.0)), uTime.mul(0.9))).yzw
        const dfx = g1.x.mul(4.5 * 0.018).add(g2.x.mul(16.0 * 0.007))
        const dfy = g1.y.mul(2.2 * 0.018).add(g2.y.mul(9.0 * 0.007))
        const gr = vec2(dfx.mul(FLOW_Y).add(dfy.mul(FLOW_X)), dfy.mul(FLOW_Y).sub(dfx.mul(FLOW_X))).toVar()
        RINGS.forEach((R) => {
            If(R.w.lessThan(RING_LIFE), () => {
                const d = p.sub(R.xy)
                const r = length(d)
                const front = R.w.mul(0.45)
                const ph = r.mul(48.0).sub(R.w.mul(20.0))
                const s1 = smoothstep(front.add(0.03), front.sub(0.12), r)
                const m2 = smoothstep(front.sub(0.35), front.sub(0.05), r).mul(0.7).add(0.3)
                const ds1 = dsm(front.add(0.03), front.sub(0.12), r)
                const ds2 = dsm(front.sub(0.35), front.sub(0.05), r)
                const dr = cos(ph).mul(48.0).mul(s1).mul(m2).add(sin(ph).mul(ds1.mul(m2).add(s1.mul(ds2).mul(0.7)))).mul(exp(R.w.mul(-1.4))).mul(R.z).mul(0.02)
                gr.addAssign(d.div(max(r, 1e-5)).mul(dr))
            })
        })
        return gr
    }
    const sky = (R: N) => {
        const el = R.y
        const az = atan(R.x, R.z.negate())
        const blue = mix(uSkyH, uSkyZ, smoothstep(0.6, 0.98, el)).mul(2.2)
        const line = float(0.94).add(fbm3(vec3(az.mul(1.6), 0.0, 3.0)).mul(0.08))
        const open = smoothstep(line.sub(0.06), line.add(0.05), el).mul(fbm3(vec3(R.xz.mul(1.8), 2.0)).mul(0.6).add(0.75).clamp(0.0, 1.0))
        return mix(vec3(0.01, 0.016, 0.01), blue, open)
    }
    const SKY_DARK = vec3(0.01, 0.016, 0.01)
    const skyRT = new THREE.RenderTarget(512, 512, rtOpts(THREE.ClampToEdgeWrapping, THREE.RGBAFormat))
    const skyQuad = new THREE.QuadMesh(bakeMat(Fn(() => {
        const xz = uv().mul(2.0).sub(1.0)
        return vec4(sky(vec3(xz.x, max(float(1.0).sub(dot(xz, xz)), 0.0).sqrt(), xz.y)), 1.0)
    })()))
    const water = Fn(() => {
        const q = screenUV
        const ndc = vec2(q.x.mul(2.0).sub(1.0), float(1.0).sub(q.y).mul(2.0).sub(1.0))
        const rv = uInvProj.mul(vec4(ndc, 1.0, 1.0))
        const D = normalize(uCamWorld.mul(vec4(rv.xyz.div(rv.w), 0.0)).xyz)
        const tS = uCamPos.y.negate().div(D.y)
        const S = uCamPos.add(D.mul(tS))
        const e = 0.015
        const g = rippleGrad(S.xz.add(vec2(e * 0.5, e * 0.5)))
        const n = normalize(vec3(g.x.negate(), 1.0, g.y.negate()))
        const under = clamp(sZ.negate().sub(tS.mul(dot(D, uCamFwd))), 0.0, 1.4)
        const ruv = q.add(vec2(n.x, n.z).mul(0.09).mul(under))
        const refr = sCol.sample(ruv).rgb.add(uHaze.mul(exp(under.mul(-1.8)).oneMinus()))
        const cs = max(dot(D.negate(), n), 0.0)
        const Fr = float(0.02).add(pow(cs.oneMinus(), 5.0).mul(0.98))
        const R = reflect(D, n)
        const envC = select(R.y.greaterThan(0.0), texture(skyRT.texture, R.xz.mul(0.5).add(0.5)).rgb, SKY_DARK)
        const glint = pow(max(dot(R, uSun), 0.0), 6000.0).mul(12.0)
        const foam = float(0.0).toVar()
        RINGS.forEach((Rg) => {
            If(Rg.z.greaterThan(1.0).and(Rg.w.lessThan(9.0)), () => {
                const rr0 = length(S.xz.sub(Rg.xy))
                foam.addAssign(smoothstep(Rg.w.mul(0.12).add(0.14), 0.0, rr0).mul(exp(Rg.w.mul(-1.3))).mul(Rg.z.sub(1.0)))
            })
        })
        If(foam.greaterThan(0.0), () => { foam.assign(foam.mul(smoothstep(-0.1, 0.5, fbm3(vec3(S.xz.mul(28.0), uTime.mul(1.5)))))) })
        const foamC = foam.clamp(0.0, 1.0)
        const col = refr.mul(Fr.oneMinus()).add(envC.mul(Fr.mul(5.0))).add(vec3(1.0, 0.95, 0.85).mul(glint).mul(Fr.mul(4.0)))
        const above = smoothstep(0.0, 0.006, tS.mul(dot(D, uCamFwd)).sub(sZ.negate()))
        return vec4(mix(mix(col, vec3(0.62, 0.7, 0.68), foamC.mul(0.75)), sCol.sample(q).rgb, above), 1.0)
    })()
    const wTex = convertToTexture(water)
    const bl = bloom(wTex as unknown as THREE.Node, 0.38, 0.8, 0.35) as unknown as N & { strength: UniN<number>; dispose(): void }
    const graded = convertToTexture(Fn(() => {
        const q = screenUV
        const col = wTex.rgb.add(bl.rgb).toVar()
        const lum = dot(col, vec3(0.2126, 0.7152, 0.0722))
        col.assign(mix(vec3(lum), col, uSat))
        col.mulAssign(pow(q.x.mul(q.y).mul(q.x.oneMinus()).mul(q.y.oneMinus()).mul(16.0), uVig))
        return vec4(max(col, 0.0), 1.0)
    })())
    pipe.outputNode = fxaa(graded as unknown as THREE.Node)

    // ── camera
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]
    const view = { yaw: 0, pitch: 0, vy: 0, vp: 0, drag: false, moved: 0, x: 0, y: 0, id: -1 }
    const L = { width: Math.max(1, root.clientWidth), height: Math.max(1, root.clientHeight) }
    let shown = 1
    const R: Quality = { ...LEVELS[steps.level] }
    let still = false
    const pixelRatio = () => Math.min(window.devicePixelRatio * shown, LOWQ ? Math.min(1.25, P.maxRatio) : P.maxRatio) * (still ? 1 : R.ratio)
    const applySize = () => { renderer.setPixelRatio(pixelRatio()); renderer.setSize(L.width, L.height, false) }
    interface Pose { aspect: number; scale: number; tilt: number; elevation: number; lens: number; x: number; y: number; angle: number; W: number; H: number }
    const pose = (cam: THREE.PerspectiveCamera, q: Pose, t: number, yaw: number, pitch: number) => {
        const camK = Math.max(1, REF_ASPECT / q.aspect) / (q.scale / 100)
        const el = clampN((q.elevation * Math.PI) / 180 + pitch - (q.tilt * Math.PI) / 180, 0.5, 1.5) + Math.sin(t * 0.31) * 0.012
        const az = yaw + Math.sin(t * 0.23) * 0.02, r = CAM_R * camK
        cam.fov = q.lens
        cam.aspect = q.aspect
        cam.position.set(LOOK_AT[0] + Math.sin(az) * Math.cos(el) * r, LOOK_AT[1] + Math.sin(el) * r, LOOK_AT[2] + Math.cos(az) * Math.cos(el) * r)
        cam.lookAt(LOOK_AT[0] + Math.sin(t * 0.4) * 0.02, LOOK_AT[1], LOOK_AT[2] + Math.cos(t * 0.27) * 0.03)
        cam.rotateZ((q.angle * Math.PI) / 180)
        cam.far = Math.max(60, r + 40)
        cam.setViewOffset(q.W, q.H, (-q.x / 100) * q.W, (-q.y / 100) * q.H, q.W, q.H)
        cam.updateProjectionMatrix()
        cam.updateMatrixWorld()
    }
    const livePose = (): Pose => ({ aspect: L.width / L.height, scale: P.scale, tilt: 0, elevation: ELEVATION, lens: P.lens, x: P.placement.x, y: P.placement.y, angle: 0, W: L.width, H: L.height })
    const placeCam = (t: number) => {
        view.yaw = clampN(view.yaw, -0.7, 0.7)
        view.pitch = clampN(view.pitch, -0.35, 0.3)
        pose(camera, livePose(), t, view.yaw, view.pitch)
    }
    const probe = new THREE.PerspectiveCamera(42, 1, 0.05, 60), fRay = new THREE.Raycaster(), fNdc = new THREE.Vector2(), fHit = new THREE.Vector3()
    const kelpPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.3)
    const footprint = (q: Pose) => {
        pose(probe, q, 0, 0, 0)
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
        for (const [cx, cy] of corners) {
            fRay.setFromCamera(fNdc.set(cx, cy), probe)
            if (!fRay.ray.intersectPlane(kelpPlane, fHit)) fHit.copy(fRay.ray.direction).multiplyScalar(probe.far).add(fRay.ray.origin)
            x0 = Math.min(x0, fHit.x); x1 = Math.max(x1, fHit.x); z0 = Math.min(z0, fHit.z); z1 = Math.max(z1, fHit.z)
        }
        return [clampN(x0 - 1.5, -40, 40), clampN(x1 + 1.5, -40, 40), clampN(z0 - 3.4, -40, 40), clampN(z1 + 0.5, -40, 40)]
    }
    const REF_POSE: Pose = { aspect: REF_ASPECT, scale: 100, tilt: 0, elevation: ELEVATION, lens: DEFAULT_ADVANCED.lens, x: 0, y: 0, angle: 0, W: REF_W, H: REF_H }
    let refBox: number[] | null = null, poseKey = "", layAt = 0, layPending = false
    const fitKelp = (now: number) => {
        const q = livePose()
        const k = [q.aspect.toFixed(3), q.scale, q.tilt, q.elevation, q.lens, q.x, q.y, q.angle].join(",")
        if (k !== poseKey) { poseKey = k; layPending = true }
        if (!layPending || now - layAt < 150) return
        layPending = false; layAt = now
        refBox ??= footprint(REF_POSE)
        const b = footprint(q), r = refBox
        const inside = b[0] >= r[0] - 0.05 && b[1] <= r[1] + 0.05 && b[2] >= r[2] - 0.05 && b[3] <= r[3] + 0.05
        extraBox = inside ? null : b.map((v) => Math.round(v * 2) / 2)
        layStrands(Math.round(P.clumps))
    }
    const fwd = new THREE.Vector3()
    const syncCam = () => {
        uInvProj.value.copy(camera.projectionMatrixInverse)
        uCamWorld.value.copy(camera.matrixWorld)
        uCamPos.value.copy(camera.position)
        camera.getWorldDirection(fwd); uCamFwd.value.copy(fwd)
    }

    // ── colours
    const linear = (k: keyof Colors, v: string): [number, number, number] => {
        const c = new THREE.Color()
        try { c.setStyle(v) } catch { return EXACT_COLORS[k] }
        return c.getHex() === new THREE.Color(DEFAULT_COLORS[k]).getHex() ? EXACT_COLORS[k] : [c.r, c.g, c.b]
    }
    const hue = (c: number[]) => { const m = Math.max(c[0], c[1], c[2], 1e-4); return c.map((v) => 0.3 + (0.7 * v) / m) }
    let skyBaked = ""
    const applyColors = (cs: Colors) => {
        const lime = linear("kelp", cs.kelp)
        uLime.value.set(...lime)
        uOlive.value.set(...linear("kelpShade", cs.kelpShade))
        uRust.value.set(...linear("kelpTips", cs.kelpTips))
        const h0 = hue(EXACT_COLORS.kelp), h = hue(lime)
        uKTint.value.set(h[0] / h0[0], h[1] / h0[1], h[2] / h0[2])
        const w = linear("water", cs.water), w0 = EXACT_COLORS.water
        const k = w.map((v) => -Math.log(clampN(v, 0.002, 0.999)))
        uAbs.value.set(k[0], k[1], k[2])
        const r = w.map((v, i) => clampN(v / w0[i], 0, 8))
        uScat.value.set(0.004 * r[0], 0.022 * r[1], 0.01 * r[2])
        uHaze.value.set(0.006 * r[0], 0.028 * r[1], 0.008 * r[2])
        const z = linear("sky", cs.sky)
        uSkyZ.value.set(...z)
        uSkyH.value.set(z[0] + 0.35, z[1] + 0.34, z[2] + 0.1)
        const key = z.join(",")
        if (key !== skyBaked && skyBaked) skyDirty = true
        skyBaked = key
    }
    let skyDirty = false

    // ── live props
    let seen = ""
    const apply = (p: Live, first: boolean) => {
        const was = P
        P = p
        renderer.toneMappingExposure = p.exposure
        bgColor.set(p.background)
        uCaus.value = p.caustics / 5
        bl.strength.value = 0.38 * (p.bloom / 5)
        uSat.value = p.saturation
        uVig.value = p.vignette
        applyColors(p.colors)
        uLen.value = p.length / 100
        layStrands(Math.round(p.clumps))
        if (!first && p.maxRatio !== was.maxRatio) applySize()
        const key = p.koi.slice(0, KOIN).join(",")
        if (key !== shownKoi) {
            shownKoi = key
            const n = Math.min(KOIN, p.koi.length)
            const before = koi
            koi = koiAll.slice(0, n)
            koi.forEach((k) => { if (!before.includes(k)) { k.x = [-0.7, 0.7, 0.1][k.slot]; k.z = [-1.1, 0.5, -2.1][k.slot]; k.food = null; k.curious = null; newTarget(k) } })
            const looks = pickLooks(p.koi, R01, koiAll.map((k) => k.look.name))
            koiAll.forEach((k, i) => {
                const old = [k.bodyMesh.material, k.finMesh.material] as THREE.Material[]
                const { body, fins } = koiSkin(looks[i], k.U, k.pos, k.finPos)
                k.bodyMesh.material = body; k.finMesh.material = fins; k.look = looks[i]
                old.forEach((m) => m.dispose())
                if (koi.includes(k)) ring(k.x, k.z, 0.6)
            })
            showKoi()
            void compileQueued()
        }
    }
    let compiling: Promise<unknown> | null = null
    const compileQueued = async () => {
        while (compiling) await compiling
        compiling = Promise.race([renderer.compileAsync(scene, camera).catch(() => undefined), new Promise((r) => setTimeout(r, 8000))])
        await compiling
        compiling = null
    }

    // ── pointer: drag to look, tap the water
    const ray = new THREE.Raycaster(), ndcV = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3()
    const onDown = (e: PointerEvent) => {
        if (e.button !== 0) return
        view.drag = true; view.moved = 0; view.x = e.clientX; view.y = e.clientY; view.id = e.pointerId
        view.vy = 0; view.vp = 0
        if (e.pointerType !== "touch") { try { root.setPointerCapture(e.pointerId) } catch { /* released already */ } }
        wake()
    }
    const onMove = (e: PointerEvent) => {
        if (!view.drag || e.pointerId !== view.id) return
        const dx = e.clientX - view.x, dy = e.clientY - view.y
        view.moved += Math.abs(dx) + Math.abs(dy)
        view.x = e.clientX; view.y = e.clientY
        if (!P.drag) return
        view.vy = -dx * 0.003; view.vp = dy * 0.0025
        view.yaw += view.vy; view.pitch += view.vp
        dirty = true
        wake()
    }
    const onUp = (e: PointerEvent) => {
        if (!view.drag || e.pointerId !== view.id) return
        view.drag = false
        if (e.type !== "pointerup" || view.moved > 6 || P.click === "none" || o.reduced) return
        const r = root.getBoundingClientRect()
        ndcV.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
        ray.setFromCamera(ndcV, camera)
        if (ray.ray.intersectPlane(plane, hit)) {
            if (P.click === "food") dropFood(hit.x, hit.z)
            else launchBoat(hit.x, hit.z)
        }
        wake()
    }
    const onCancel = (e: PointerEvent) => { if (e.pointerId === view.id) view.drag = false }
    const bind = (on: boolean) => {
        const f = on ? root.addEventListener.bind(root) : root.removeEventListener.bind(root)
        f("pointerdown", onDown as EventListener); f("pointermove", onMove as EventListener); f("pointerup", onUp as EventListener); f("pointercancel", onCancel as EventListener)
    }
    bind(true)

    // ── loop
    const backend = (renderer as unknown as { backend: Backend }).backend
    const anim = (renderer as unknown as { _animation: { start(): void; stop(): void } })._animation
    const pace = pacer(R.fps)
    for (const g of freeTicks) pace.learn(g)
    let raf = 0, dead = false, onScreen = true, lit = false, dirty = true, inFlight = 0, lastT = -1, drawnAt = -1, pending = -1, loopOn = true
    const setLoop = (on: boolean) => { if (on !== loopOn) { loopOn = on; if (on) anim.start(); else anim.stop() } }
    function wake() { if (raf || !onScreen || document.hidden || dead) return; setLoop(true); raf = requestAnimationFrame(frame) }
    const setQuality = (q: Quality) => {
        const was = { ...R }
        Object.assign(R, q)
        if (R.ratio !== was.ratio) applySize()
        if (R.fps !== was.fps) pace.setRate(R.fps)
        dirty = true
    }
    const bRay = new THREE.Raycaster(), bNdc = new THREE.Vector2(), bHit = new THREE.Vector3()
    const bPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.7), new THREE.Plane(new THREE.Vector3(0, 1, 0), 1.25)]
    const fitShade = () => {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
        for (const [cx, cy] of corners) {
            bRay.setFromCamera(bNdc.set(cx, cy), camera)
            for (const pl of bPlanes) {
                if (!bRay.ray.intersectPlane(pl, bHit)) bHit.copy(bRay.ray.direction).multiplyScalar(camera.far).add(bRay.ray.origin)
                const qx = bHit.x + 0.3 * bHit.y, qz = bHit.z + 0.6 * bHit.y
                const fx = qx * FLOW_Y - qz * FLOW_X, fy = qx * FLOW_X + qz * FLOW_Y
                x0 = Math.min(x0, fx); x1 = Math.max(x1, fx); y0 = Math.min(y0, fy); y1 = Math.max(y1, fy)
            }
        }
        const fit = (a: number, b: number) => {
            a = clampN(a - 0.5, -60, 60); b = clampN(b + 0.5, -60, 60)
            const size = Math.pow(1.25, Math.ceil(Math.log(Math.max(1, b - a)) / Math.log(1.25)))
            const tx = size / SH_RES
            return [Math.floor(a / tx) * tx, size]
        }
        const [ox, sx] = fit(x0, x1), [oy, sy] = fit(y0, y1)
        uShBox.value.set(ox, oy, sx, sy)
    }
    const draw = () => {
        fitKelp(performance.now())
        placeCam(tt)
        syncCam()
        fitShade()
        renderer.setRenderTarget(shRT); shQuad.render(renderer)
        renderer.setRenderTarget(causRT); causQuad.render(renderer)
        if (skyDirty) { skyDirty = false; renderer.setRenderTarget(skyRT); skyQuad.render(renderer) }
        renderer.setRenderTarget(null)
        pipe.render()
    }
    function frame(t: number) {
        raf = 0
        if (dead) return
        if (inFlight >= 2) { wake(); return }
        if (!pace.offer(t)) { wake(); return }
        const real = lastT < 0 ? 0 : Math.min((t - lastT) / 1000, 0.05)
        lastT = t
        const running = !o.reduced && P.speed > 0
        if (still === running) { still = !running; applySize(); dirty = true }
        const dt = running ? real * (P.speed / 5) : 0
        tt += dt
        uTime.value = tt
        if (!view.drag && (Math.abs(view.vy) > 1e-5 || Math.abs(view.vp) > 1e-5)) {
            const steps60 = real * 60
            view.yaw += view.vy * steps60; view.pitch += view.vp * steps60
            const d = Math.pow(0.92, steps60)
            view.vy *= d; view.vp *= d
            dirty = true
        } else if (!view.drag) { view.vy = 0; view.vp = 0 }
        if (running || dirty) { updateKoi(dt); updateBoats(dt) }

        if (pending >= 0) { setQuality(LEVELS[pending]); pending = -1 }
        if (running || dirty) {
            draw()
            const at = performance.now()
            const done = backend.device?.queue.onSubmittedWorkDone()
            const alone = inFlight === 0
            if (done) { inFlight++; const f = () => { inFlight-- }; done.then(f, f) }
            if (running) {
                const period = Math.max(pace.period, Math.min(pace.cadence, 33.4))
                const next = drawnAt >= 0 ? steps.gap(t - drawnAt, period, !!done) : null
                if (next !== null) pending = next
                if (done && alone) done.then(() => { const n = steps.gpu(performance.now() - at, period); if (n !== null && !dead) { pending = n; wake() } })
                drawnAt = t
            }
            dirty = false
            if (!lit) {
                lit = true
                const show = () => { o.onReady() }
                if (backend.device) backend.device.queue.onSubmittedWorkDone().then(() => requestAnimationFrame(show))
                else requestAnimationFrame(show)
            }
        }
        if (running || view.drag || Math.abs(view.vy) > 1e-5 || Math.abs(view.vp) > 1e-5) { wake(); return }
        pace.idle(); lastT = -1; drawnAt = -1
        setLoop(false)
    }
    const io = new IntersectionObserver(([e]) => {
        onScreen = e.isIntersecting
        if (!onScreen) { setLoop(false); lastT = -1; drawnAt = -1 }
        wake()
    })
    const resize = () => {
        const w = Math.max(1, root.clientWidth), h = Math.max(1, root.clientHeight)
        const r = root.getBoundingClientRect()
        const s = Math.min(2, Math.max(1, r.width / w))
        if (w === L.width && h === L.height && Math.abs(s - shown) < 0.05) return
        L.width = w; L.height = h; shown = s
        applySize()
        dirty = true
        if (lit) draw()
        wake()
    }
    const ro = new ResizeObserver(resize)
    const onVis = () => { lastT = -1; wake() }
    document.addEventListener("visibilitychange", onVis)
    const dispose = () => {
        if (dead) return
        dead = true
        cancelAnimationFrame(raf)
        io.disconnect(); ro.disconnect()
        document.removeEventListener("visibilitychange", onVis)
        bind(false)
        koiAll.forEach((k) => { (k.bodyMesh.material as THREE.Material).dispose(); (k.finMesh.material as THREE.Material).dispose() })
        for (const d of disposables) d.dispose()
        foodMesh.dispose(); spray.im.dispose()
        bl.dispose(); sp.dispose(); pipe.dispose()
        for (const q of [shQuad, causQuad, skyQuad]) (q.material as THREE.Material).dispose()
        shRT.dispose(); causRT.dispose(); skyRT.dispose()
        renderer.dispose()
    }
    ;(renderer as unknown as { onDeviceLost: () => void }).onDeviceLost = () => { dispose(); o.onLost() }

    apply(P, true)
    seen = JSON.stringify(P)
    applySize()
    placeCam(tt)
    syncCam()
    await compileQueued()
    if (dead) return null
    renderer.setRenderTarget(skyRT); skyQuad.render(renderer); renderer.setRenderTarget(null)
    io.observe(root); ro.observe(root)
    wake()
    const refresh = () => {
        const p = o.live()
        const k = JSON.stringify(p)
        if (k === seen || dead) return
        seen = k
        apply(p, false)
        dirty = true
        wake()
    }
    return { dispose, refresh }
}

// ── entry point: draw the stream behind the page ────────────────────────────
export interface KoiOptions { koi?: Variety[]; click?: Click; speed?: number; background?: string; animated?: boolean }
export interface KoiHandle extends Stream { setAnimated(on: boolean): void }
export function startKoiBackground(host: HTMLElement, opts: KoiOptions = {}): Promise<KoiHandle | null> {
    const speed = opts.speed ?? 5, click = opts.click ?? "boat"
    let animated = opts.animated !== false
    const live: Live = {
        koi: opts.koi ?? ["random", "random", "random"], background: opts.background ?? "#020403", clumps: 420, length: 100, caustics: 5, bloom: 5,
        scale: 100, placement: { x: 0, y: 0 }, click: animated ? click : "none", drag: animated, speed: animated ? speed : 0,
        lens: DEFAULT_ADVANCED.lens, exposure: DEFAULT_ADVANCED.exposure, saturation: DEFAULT_ADVANCED.saturation, vignette: DEFAULT_ADVANCED.vignette, maxRatio: Math.min(2, DEFAULT_ADVANCED.maxPixelRatio),
        colors: { ...DEFAULT_COLORS },
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let webgl = false
    let canvas: HTMLCanvasElement | null = null
    const start = (): Promise<Stream | null> => {
        canvas?.remove()
        const c = document.createElement("canvas")
        canvas = c
        Object.assign(c.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block", opacity: "0", transition: reduced ? "none" : "opacity 800ms" })
        host.insertBefore(c, host.firstChild)
        return mountStream(c, host, {
            reduced, webgl, live: () => live,
            onReady: () => { c.style.opacity = "1" },
            onLost: () => { if (!webgl) { webgl = true; void start() } },
        }).catch((e) => { console.warn("KoiStream:", e); c.remove(); return null })
    }
    return start().then((st) => st && {
        ...st,
        // off: the stream draws one still frame and then stops, so it costs no GPU
        setAnimated(on: boolean) { animated = on; live.speed = on ? speed : 0; live.click = on ? click : "none"; live.drag = on; st.refresh() },
    })
}

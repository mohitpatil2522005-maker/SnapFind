// Ambient declarations for the external modules the vendored altersend code
// imports. Adapted from altersend `packages/core/src/types.d.ts` (commit
// 8ce6743a609c3230df577c8a004e830a2634313e); the `hyperdb`, `bare-rpc`,
// `bare-process`, `Bare` and `Pear` declarations were dropped because those
// modules are not vendored in this port.

// The upstream worklet stores timer handles as `unknown` and calls
// `clearTimeout(timer)` on them; upstream restores that by declaring these
// globals with `unknown` handles. Keep the same accommodation.
declare function setTimeout(callback: () => void, ms: number): unknown
declare function clearTimeout(handle: unknown): void

declare module 'hypercore-crypto' {
  export function randomBytes(n: number): Buffer
  export function discoveryKey(topic: Uint8Array): Uint8Array
  export function keyPair(seed?: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array }
  export function hash(data: Uint8Array | Uint8Array[], out?: Uint8Array): Uint8Array
  export function sign(message: Uint8Array, secretKey: Uint8Array): Uint8Array
  export function verify(message: Uint8Array, signature: Uint8Array, publicKey: Uint8Array): boolean

  const _default: {
    randomBytes: typeof randomBytes
    discoveryKey: typeof discoveryKey
    keyPair: typeof keyPair
    hash: typeof hash
    sign: typeof sign
    verify: typeof verify
  }
  export default _default
}

declare module 'hyperswarm' {
  import { EventEmitter } from 'events'

  export interface NoiseKeyPair {
    publicKey: Uint8Array
    secretKey: Uint8Array
  }
  export interface PeerInfo {
    publicKey: Uint8Array
  }
  export interface PeerSocket {
    handshakeHash: Uint8Array | null
    on(event: 'close', cb: () => void): this
    on(event: 'drain', cb: () => void): this
    off(event: 'drain', cb: () => void): this
    on(event: 'error', cb: (err: Error) => void): this
    destroy(err?: Error): void
  }
  export interface SwarmDiscoverySession {
    flushed(): Promise<void>
  }

  export default class Hyperswarm extends EventEmitter {
    constructor(opts?: {
      keyPair?: NoiseKeyPair
      firewall?: (remotePublicKey: Uint8Array) => boolean
      relayThrough?: ((force: boolean, swarm: unknown) => Uint8Array[] | null) | Uint8Array[] | null
    })
    readonly dht: {
      connect(publicKey: Uint8Array, opts?: unknown): unknown
    }
    readonly connecting: number
    join(
      discoveryKey: Uint8Array,
      opts?: { server?: boolean; client?: boolean }
    ): SwarmDiscoverySession
    leave(discoveryKey: Uint8Array): unknown
    destroy(): Promise<void>
    on(event: 'connection', cb: (socket: PeerSocket, info: PeerInfo) => void): this
    on(event: 'update', cb: () => void): this
  }
}

declare module 'hyperdht' {
  export interface MutableRecord {
    seq: number
    value: Uint8Array
    signature: Uint8Array
  }
  export default class HyperDHT {
    mutableGet(
      publicKey: Uint8Array,
      opts?: { latest?: boolean; seq?: number }
    ): Promise<MutableRecord | null>
    destroy(): Promise<void>
  }
}

declare module 'protomux' {
  export interface ProtomuxMessage<T = unknown> {
    send(message: T): void
  }
  export interface ProtomuxChannel {
    addMessage<T = unknown>(opts: {
      encoding: unknown
      onmessage?: (message: T) => void
    }): ProtomuxMessage<T>
    open(): void
    close(): void
    fullyOpened(): Promise<boolean>
    readonly drained: boolean
  }
  export default class Protomux {
    static from(socket: unknown): Protomux
    createChannel(opts: {
      protocol: string
      onopen?: () => void
      onclose?: (isRemote: boolean) => void
    }): ProtomuxChannel | null
  }
}

declare module 'compact-encoding' {
  export interface EncodingState {
    start: number
    end: number
    buffer: Uint8Array | null
  }
  export interface Encoding<T> {
    preencode(state: EncodingState, value: T): void
    encode(state: EncodingState, value: T): void
    decode(state: EncodingState): T
  }
  export const json: unknown
  export const string: Encoding<string>
  export const uint: Encoding<number>
  export const raw: Encoding<Uint8Array>
  const _default: {
    json: typeof json
    string: typeof string
    uint: typeof uint
    raw: typeof raw
  }
  export default _default
}

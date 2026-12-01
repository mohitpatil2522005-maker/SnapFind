import b4a from 'b4a';
import { API, API_BY_VALUE } from './commands.js';
export { API, API_BY_VALUE };
export class BadRequestError extends Error {
    transferErrorCode;
    constructor(message, transferErrorCode) {
        super(message);
        this.name = 'BadRequestError';
        this.transferErrorCode = transferErrorCode;
    }
}
export function encodeRPCPayload(value) {
    return JSON.stringify(value ?? null);
}
export function decodeRPCPayload(data) {
    if (!data)
        return null;
    let source;
    if (typeof data === 'string') {
        source = data;
    }
    else {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        if (bytes.byteLength === 0)
            return null;
        source = b4a.toString(bytes, 'utf8');
    }
    if (source.length === 0)
        return null;
    try {
        return JSON.parse(source);
    }
    catch (err) {
        console.warn('decodeRPCPayload: malformed JSON payload', err);
        return null;
    }
}
export function encodeRPCSuccess(value) {
    return encodeRPCPayload({
        ok: true,
        data: value
    });
}
export function encodeRPCError(message, code = 'INTERNAL_ERROR', transferErrorCode) {
    return encodeRPCPayload({
        ok: false,
        error: {
            code,
            message,
            ...(transferErrorCode ? { transferErrorCode } : {})
        }
    });
}

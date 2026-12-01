import { isBoundedString, isSafeFileName, isValidHexKey, MAX_DISPLAY_NAME_LEN } from './utils.js';
import { PROTOCOL_VERSION } from './protocol.js';
import { isDeviceType } from '../identity/device-type.js';
const MAX_ID_LEN = 128;
const MAX_PATH_LEN = 4096;
const MAX_CONTENT_LEN = 65_536;
const MAX_MESSAGE_LEN = 1024;
export const MAX_FILES_PER_TRANSFER = 10_000;
const SIGNATURE_HEX_RE = /^[0-9a-f]{128}$/i;
function isValidSignatureHex(x) {
    return typeof x === 'string' && SIGNATURE_HEX_RE.test(x);
}
const HEX_RE = /^[0-9a-f]+$/i;
function isBoundedHex(x, maxLen) {
    return typeof x === 'string' && x.length > 0 && x.length <= maxLen && HEX_RE.test(x);
}
function _isOptionalBoundedString(x, maxLen) {
    return x === undefined || (typeof x === 'string' && x.length <= maxLen);
}
function isNonNegativeInteger(x, max = Number.MAX_SAFE_INTEGER) {
    return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
}
function isOptionalAuthVersion(x) {
    return x === undefined || isNonNegativeInteger(x, 255);
}
function isValidFileOffer(x) {
    if (!x || typeof x !== 'object')
        return false;
    const o = x;
    return (isBoundedString(o.id, MAX_ID_LEN) &&
        isBoundedString(o.transferId, MAX_ID_LEN) &&
        isSafeFileName(o.name) &&
        isBoundedString(o.path, MAX_PATH_LEN) &&
        isNonNegativeInteger(o.size) &&
        o.kind === 'file');
}
function isValidTextOffer(x) {
    if (!x || typeof x !== 'object')
        return false;
    const o = x;
    return (isBoundedString(o.id, MAX_ID_LEN) &&
        isBoundedString(o.transferId, MAX_ID_LEN) &&
        o.kind === 'text' &&
        isBoundedString(o.content, MAX_CONTENT_LEN));
}
function isValidTransferOffer(x) {
    if (!x || typeof x !== 'object')
        return false;
    const kind = x.kind;
    if (kind === 'file')
        return isValidFileOffer(x);
    if (kind === 'text')
        return isValidTextOffer(x);
    return false;
}
export function isValidControlMessage(x) {
    if (!x || typeof x !== 'object')
        return false;
    const m = x;
    if (m.protocolVersion !== PROTOCOL_VERSION)
        return false;
    switch (m.type) {
        case 'transfer-start': {
            const v = x;
            return (isBoundedString(v.transferId, MAX_ID_LEN) &&
                isNonNegativeInteger(v.totalFiles, MAX_FILES_PER_TRANSFER) &&
                isNonNegativeInteger(v.totalBytes));
        }
        case 'transfer-ready': {
            const v = x;
            return (isBoundedString(v.transferId, MAX_ID_LEN) &&
                Array.isArray(v.files) &&
                v.files.length <= MAX_FILES_PER_TRANSFER &&
                v.files.every(isValidTransferOffer));
        }
        case 'download-request': {
            const v = x;
            return (isBoundedString(v.transferId, MAX_ID_LEN) &&
                isBoundedString(v.fileId, MAX_ID_LEN) &&
                isSafeFileName(v.fileName) &&
                isBoundedString(v.path, MAX_PATH_LEN) &&
                isNonNegativeInteger(v.totalBytes));
        }
        case 'download-progress': {
            const v = x;
            return (isBoundedString(v.transferId, MAX_ID_LEN) &&
                isBoundedString(v.fileId, MAX_ID_LEN) &&
                isSafeFileName(v.fileName) &&
                isNonNegativeInteger(v.bytesTransferred) &&
                isNonNegativeInteger(v.totalBytes));
        }
        case 'download-complete': {
            const v = x;
            return (isBoundedString(v.transferId, MAX_ID_LEN) &&
                isBoundedString(v.fileId, MAX_ID_LEN) &&
                isSafeFileName(v.fileName) &&
                isBoundedString(v.savedTo, MAX_PATH_LEN));
        }
        case 'download-failed': {
            const v = x;
            return (isBoundedString(v.transferId, MAX_ID_LEN) &&
                isBoundedString(v.fileId, MAX_ID_LEN) &&
                isSafeFileName(v.fileName) &&
                isBoundedString(v.message, MAX_MESSAGE_LEN));
        }
        case 'pairing-info': {
            const v = x;
            return (isValidHexKey(v.devicePubkey) &&
                isValidSignatureHex(v.signature) &&
                isBoundedString(v.displayName, MAX_DISPLAY_NAME_LEN) &&
                isDeviceType(v.deviceType) &&
                !!v.capabilities &&
                typeof v.capabilities === 'object' &&
                typeof v.capabilities.canBackground === 'boolean');
        }
        case 'remember-vote': {
            const v = x;
            return (isBoundedString(v.transferId, MAX_ID_LEN) &&
                (v.vote === 'remember' || v.vote === 'no') &&
                typeof v.isMine === 'boolean');
        }
        case 'recognition': {
            const v = x;
            return isValidSignatureHex(v.signature);
        }
        case 'invite': {
            const v = x;
            return (isBoundedString(v.displayName, MAX_DISPLAY_NAME_LEN) &&
                isDeviceType(v.deviceType) &&
                isBoundedString(v.topic, MAX_ID_LEN) &&
                (v.fileCount === undefined || isNonNegativeInteger(v.fileCount, MAX_FILES_PER_TRANSFER)) &&
                (v.textCount === undefined || isNonNegativeInteger(v.textCount, MAX_FILES_PER_TRANSFER)) &&
                (v.totalSize === undefined || isNonNegativeInteger(v.totalSize)));
        }
        case 'invite-response': {
            const v = x;
            return isBoundedString(v.topic, MAX_ID_LEN) && v.response === 'declined';
        }
        case 'hello':
            return x.client === 'web';
        case 'challenge': {
            const v = x;
            return isBoundedHex(v.nonce, MAX_ID_LEN) && isOptionalAuthVersion(v.authVersion);
        }
        case 'auth': {
            const v = x;
            return isBoundedHex(v.proof, MAX_ID_LEN) && isOptionalAuthVersion(v.authVersion);
        }
        case 'web-relay': {
            const v = x;
            return isBoundedString(v.cid, MAX_ID_LEN) && isBoundedString(v.host, MAX_ID_LEN);
        }
        case 'session-end':
            return true;
        case 'pro-status':
            return typeof x.pro === 'boolean';
        default:
            return false;
    }
}

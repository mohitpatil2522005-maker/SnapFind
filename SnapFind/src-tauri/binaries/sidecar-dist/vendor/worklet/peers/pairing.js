import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import { deriveRendezvousTopic, DEVICE_PUBKEY_LEN } from './rendezvous.js';
const DEVICE_AUTH_CONTEXT = b4a.from('altersend-device-auth-v1');
const SIGNATURE_LEN = 64;
function deviceAuthChallenge(handshakeHash) {
    return crypto.hash([DEVICE_AUTH_CONTEXT, handshakeHash]);
}
export function buildPairingInfo(identity, handshakeHash, capabilities) {
    return {
        type: 'pairing-info',
        devicePubkey: b4a.toString(identity.publicKey, 'hex'),
        displayName: identity.displayName,
        deviceType: identity.deviceType,
        capabilities,
        signature: b4a.toString(crypto.sign(deviceAuthChallenge(handshakeHash), identity.secretKey), 'hex')
    };
}
export function verifyPairingInfo(message, handshakeHash) {
    try {
        const devicePubkey = b4a.from(message.devicePubkey, 'hex');
        const signature = b4a.from(message.signature, 'hex');
        if (devicePubkey.byteLength !== DEVICE_PUBKEY_LEN || signature.byteLength !== SIGNATURE_LEN) {
            return false;
        }
        return crypto.verify(deviceAuthChallenge(handshakeHash), signature, devicePubkey);
    }
    catch {
        return false;
    }
}
export function buildRecognition(identity, handshakeHash) {
    return {
        type: 'recognition',
        signature: b4a.toString(crypto.sign(deviceAuthChallenge(handshakeHash), identity.secretKey), 'hex')
    };
}
export function verifyRecognition(message, handshakeHash, devicePubkey) {
    try {
        const signature = b4a.from(message.signature, 'hex');
        if (signature.byteLength !== SIGNATURE_LEN)
            return false;
        return crypto.verify(deviceAuthChallenge(handshakeHash), signature, devicePubkey);
    }
    catch {
        return false;
    }
}
export function computePendingPairing(localPublicKey, remote, sessionHandshakeHash) {
    const remoteDevicePubkey = b4a.from(remote.devicePubkey, 'hex');
    const rendezvousTopic = deriveRendezvousTopic(localPublicKey, remoteDevicePubkey, sessionHandshakeHash);
    return {
        remoteDevicePubkey,
        remoteDisplayName: remote.displayName,
        remoteDeviceType: remote.deviceType,
        remoteCanBackground: remote.capabilities.canBackground,
        rendezvousTopic
    };
}

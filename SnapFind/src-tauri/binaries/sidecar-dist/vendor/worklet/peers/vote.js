import b4a from 'b4a';
export function resolveVote(local, remote) {
    if (local?.decision === 'no' || remote === 'no')
        return 'declined';
    if (!local || remote === null)
        return 'pending';
    return 'confirmed';
}
export function buildRememberedPeer(pending, local, now) {
    return {
        remoteDevicePubkey: b4a.toString(pending.remoteDevicePubkey, 'hex'),
        rendezvousTopic: b4a.toString(pending.rendezvousTopic, 'hex'),
        displayName: pending.remoteDisplayName,
        deviceType: pending.remoteDeviceType,
        isMine: local.isMine,
        autoAccept: local.isMine,
        blocked: false,
        pairedAt: now,
        lastSeenAt: now
    };
}

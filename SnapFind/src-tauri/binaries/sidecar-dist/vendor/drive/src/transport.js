import c from 'compact-encoding';
export const DRIVE_PROTOCOL = 'altersend/drive';
export const chunkEncoding = {
    preencode(state, frame) {
        c.string.preencode(state, frame.transferId);
        c.uint.preencode(state, frame.index);
        c.raw.preencode(state, frame.data);
    },
    encode(state, frame) {
        c.string.encode(state, frame.transferId);
        c.uint.encode(state, frame.index);
        c.raw.encode(state, frame.data);
    },
    decode(state) {
        return {
            transferId: c.string.decode(state),
            index: c.uint.decode(state),
            data: c.raw.decode(state)
        };
    }
};

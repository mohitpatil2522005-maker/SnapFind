export class Bitmap {
    size;
    bits;
    setBits = 0;
    constructor(size, bits) {
        this.size = size;
        const byteLength = Math.ceil(size / 8);
        if (bits) {
            if (bits.length !== byteLength) {
                throw new Error(`Bitmap is ${bits.length} bytes, expected ${byteLength}`);
            }
            this.bits = bits.slice();
            for (let i = 0; i < size; i++) {
                if (this.get(i))
                    this.setBits++;
            }
        }
        else {
            this.bits = new Uint8Array(byteLength);
        }
    }
    get(index) {
        if (index < 0 || index >= this.size)
            return false;
        return (this.bits[Math.floor(index / 8)] & (1 << (index & 7))) !== 0;
    }
    set(index) {
        if (index < 0 || index >= this.size)
            throw new Error('Bitmap index out of range');
        const byte = Math.floor(index / 8);
        const mask = 1 << (index & 7);
        if ((this.bits[byte] & mask) === 0) {
            this.bits[byte] |= mask;
            this.setBits++;
        }
    }
    count() {
        return this.setBits;
    }
    allSet() {
        return this.setBits === this.size;
    }
    missing() {
        const out = [];
        for (let i = 0; i < this.size; i++) {
            if (!this.get(i))
                out.push(i);
        }
        return out;
    }
    serialize() {
        return this.bits.slice();
    }
    static deserialize(size, bits) {
        return new Bitmap(size, bits);
    }
}

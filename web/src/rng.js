// Godot's RandomNumberGenerator (PCG32), so a round leaves in the same order as on the desktop.
const MASK = (1n << 64n) - 1n;
const INC = ((1442695040888963407n << 1n) | 1n) & MASK;

export class Rng {
	constructor(seed = 0) {
		this.seed(seed);
	}

	seed(value) {
		this.state = 0n;
		this.next();
		this.state = (this.state + BigInt.asUintN(64, BigInt(value))) & MASK;
		this.next();
	}

	next() {
		const old = this.state;
		this.state = (old * 6364136223846793005n + INC) & MASK;
		const shifted = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn);
		const turn = Number(old >> 59n);
		return ((shifted >>> turn) | (shifted << (-turn & 31))) >>> 0;
	}

	randf() {
		const exponent = this.next();
		if (exponent === 0) return 0;
		return Math.fround(Math.fround((this.next() | 0x80000001) >>> 0) * 2 ** (-32 - Math.clz32(exponent)));
	}

	range(from, to) {
		const a = Math.fround(from);
		const b = Math.fround(to);
		return Math.fround(Math.fround(this.randf() * Math.fround(b - a)) + a);
	}
}

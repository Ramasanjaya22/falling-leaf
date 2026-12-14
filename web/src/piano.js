// Port of piano.gd on Web Audio: one looping background voice, seven note voices, and a limiter with
// a -9 dB ceiling on the sum. Sound starts with the first click, touch or key.
const NOTES = { C3: 48, Ds3: 51, Fs3: 54, A3: 57, C4: 60, Ds4: 63, Fs4: 66, A4: 69, C5: 72, Ds5: 75, Fs5: 78, A5: 81 };
// C major pentatonic; a run of catches walks up these phrases
const PHRASES = [[60, 62, 64, 67], [64, 67, 69, 72], [67, 69, 72, 74], [72, 69, 67, 64]];
const BGM_DB = 2.5;
const CATCH_DB = -10.5;
const LOOP = 32;

const linear = (db) => 10 ** (db / 20);

// Look-ahead peak limiter: 2 ms to get there, 0.1 s to let go.
const LIMITER = `
registerProcessor('limiter', class extends AudioWorkletProcessor {
	constructor() {
		super();
		this.size = Math.round(sampleRate * 0.002);
		this.delay = [new Float32Array(this.size), new Float32Array(this.size)];
		this.wanted = new Float32Array(this.size).fill(1);
		this.held = new Float32Array(this.size).fill(1);
		this.sum = this.size;
		this.gain = 1;
		this.at = 0;
		this.ceiling = 10 ** (-9 / 20);
	}
	process([input], [output]) {
		const left = input[0];
		const right = input[1] || left;
		for (let i = 0; i < output[0].length; i++) {
			const l = left ? left[i] : 0;
			const r = right ? right[i] : 0;
			const peak = Math.max(Math.abs(l), Math.abs(r));
			const at = this.at;
			this.wanted[at] = peak > this.ceiling ? this.ceiling / peak : 1;
			let low = 1;
			for (let k = 0; k < this.size; k++) if (this.wanted[k] < low) low = this.wanted[k];
			this.gain = Math.min(low, this.gain + 1 / (0.1 * sampleRate));
			this.sum += this.gain - this.held[at];
			this.held[at] = this.gain;
			const g = this.sum / this.size;
			const next = (at + 1) % this.size;
			const dl = this.delay[0][next];
			const dr = this.delay[1][next];
			this.delay[0][at] = l;
			this.delay[1][at] = r;
			output[0][i] = dl * g;
			if (output[1]) output[1][i] = dr * g;
			this.at = next;
		}
		return true;
	}
});`;

export class Piano {
	constructor(base) {
		this.base = base;
		this.files = {};
		this.samples = {};
		this.voices = new Array(7).fill(null);
		this.nextVoice = 0;
		this.streak = 0;
		this.lastCatch = -10;
		this.lastLost = -10;
		this.lastReturn = -10;
		this.now = 0;
		this.later = []; // [time, midi, dB]
		this.muted = false;
		this.ctx = null;
	}

	// after the first paint: the page is already playable while these arrive
	load() {
		for (const name of ['bgm', ...Object.keys(NOTES)]) {
			this.files[name] = fetch(`${this.base}audio/${name}.m4a`).then((r) => {
				if (!r.ok) throw new Error(`audio ${name}: ${r.status}`);
				return r.arrayBuffer();
			});
			this.files[name].catch((error) => console.error(error));
		}
	}

	// call from inside a user gesture
	wake() {
		if (this.ctx) {
			if (this.ctx.state !== 'running') this.ctx.resume();
			return;
		}
		if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone silent switch
		const Context = window.AudioContext || window.webkitAudioContext;
		if (!Context) return;
		this.ctx = new Context();
		this.ctx.resume();
		this.start().catch((error) => console.error(error));
	}

	async start() {
		const ctx = this.ctx;
		this.bus = ctx.createGain();
		this.out = ctx.createGain();
		this.out.gain.value = this.muted ? 0 : 1;
		this.out.connect(ctx.destination);
		try {
			const url = URL.createObjectURL(new Blob([LIMITER], { type: 'text/javascript' }));
			await ctx.audioWorklet.addModule(url);
			const limiter = new AudioWorkletNode(ctx, 'limiter', { outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
			this.bus.connect(limiter).connect(this.out);
		} catch (error) {
			console.warn('limiter unavailable', error);
			this.bus.connect(this.out);
		}
		const decode = async (name) => ctx.decodeAudioData(await this.files[name]);
		decode('bgm').then((buffer) => {
			const bgm = ctx.createBufferSource();
			const gain = ctx.createGain();
			gain.gain.value = linear(BGM_DB);
			bgm.buffer = buffer;
			bgm.loop = true;
			bgm.loopStart = 1;
			bgm.loopEnd = 1 + LOOP;
			bgm.connect(gain).connect(this.bus);
			bgm.start(0, 1);
		}).catch((error) => console.error(error));
		for (const [name, midi] of Object.entries(NOTES)) {
			decode(name).then((buffer) => { this.samples[midi] = buffer; }).catch((error) => console.error(error));
		}
	}

	process(delta) {
		this.now += delta;
		while (this.later.length && this.later[0][0] <= this.now) {
			const [, midi, db] = this.later.shift();
			this.note(midi, db);
		}
	}

	note(midi, db) {
		if (!this.ctx || this.ctx.state !== 'running') return;
		let base = null;
		for (const m of Object.values(NOTES)) if (this.samples[m] && (base === null || Math.abs(m - midi) < Math.abs(base - midi))) base = m;
		if (base === null) return;
		const slot = this.nextVoice;
		this.nextVoice = (slot + 1) % this.voices.length;
		const old = this.voices[slot];
		const time = this.ctx.currentTime;
		if (old) {
			old.gain.gain.setTargetAtTime(0, time, 0.003);
			old.source.stop(time + 0.02);
		}
		const source = this.ctx.createBufferSource();
		const gain = this.ctx.createGain();
		source.buffer = this.samples[base];
		source.playbackRate.value = 2 ** ((midi - base) / 12);
		gain.gain.value = linear(db);
		source.connect(gain).connect(this.bus);
		source.start();
		this.voices[slot] = { source, gain };
	}

	caught() {
		this.streak = this.now - this.lastCatch < 2 ? this.streak + 1 : 0;
		// many cubes in one sweep sound as one note
		if (this.now - this.lastCatch < 0.09) return;
		this.lastCatch = this.now;
		const phrase = PHRASES[Math.floor(this.streak / 4) % PHRASES.length];
		this.note(phrase[this.streak % 4], CATCH_DB);
	}

	returned() {
		if (this.now - this.lastReturn > 0.5) {
			this.lastReturn = this.now;
			this.note([48, 52, 55, 57][Math.floor(this.streak / 4) % 4], CATCH_DB - 7);
		}
	}

	lost() {
		if (this.now - this.lastLost > 3) {
			this.lastLost = this.now;
			this.note(48, CATCH_DB - 18);
		}
	}

	cadence() {
		const at = this.now + 0.4;
		for (const [t, midi] of [[0, 55], [0, 62], [0.7, 67], [1.6, 48], [1.6, 60], [1.95, 64], [2.3, 67], [2.8, 72]])
			this.later.push([at + t, midi, CATCH_DB - 1]);
	}

	// Playing again: a soft phrase falls while the leaf comes apart and climbs while it is rebuilt.
	apartAndBack(lead, back) {
		this.later = [];
		for (const [t, midi] of [[0, 72], [0.3, 69], [0.6, 67], [0.95, 64], [1.3, 62], [1.65, 60]])
			this.later.push([this.now + lead + t, midi, CATCH_DB - 4]);
		for (const [t, midi] of [[0, 48], [0, 60], [0.35, 64], [0.7, 67], [1.05, 69], [1.4, 72], [1.75, 76]])
			this.later.push([this.now + lead + back + t, midi, CATCH_DB - 4]);
	}

	hush() {
		this.later = [];
	}

	toggleMute() {
		this.muted = !this.muted;
		if (this.out) this.out.gain.value = this.muted ? 0 : 1;
	}
}

// Drives the web build in a headless Chromium over the DevTools protocol (Node, no packages).
//   node tools/web_replay.mjs replay   the scripted round of tools/run.sh, frames saved to out/web
//   node tools/web_replay.mjs input    real clicks and keys: audio start, pause, mute, window sizes
//   node tools/web_replay.mjs touch    a phone: taps and a finger sweep
// Needs a build (tools/build_web.sh). CHROMIUM=<binary> picks the browser; URL=<address> tests a
// hosted copy (input and touch only). Replay settings are the DAUN_* variables of tools/run.sh;
// REALTIME=1 runs on the browser's own clock, for frame rate.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(process.argv[1]), '..');
const mode = process.argv[2] || 'replay';
const out = process.env.DAUN_OUT || path.join(root, 'out', mode === 'replay' ? 'web' : 'web-input');
fs.mkdirSync(out, { recursive: true });
const port = 8000 + (process.pid % 1000);
const children = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = [];
const errors = [];
const note = (line) => { log.push(line); console.log(line); };

function browserPath() {
	if (process.env.CHROMIUM) return process.env.CHROMIUM;
	const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
	const found = fs.existsSync(cache) ? fs.readdirSync(cache).filter((n) => /^chromium-\d+$/.test(n)).sort() : [];
	if (!found.length) throw new Error('set CHROMIUM to a Chromium or Chrome binary');
	return path.join(cache, found.at(-1), 'chrome-linux64', 'chrome');
}

async function serve() {
	const server = spawn(path.join(root, 'tools', 'serve.sh'), [String(port), path.join(root, 'build', 'web')], { stdio: 'ignore' });
	children.push(server);
	for (let i = 0; i < 100; i++) {
		try { await fetch(`http://127.0.0.1:${port}/`); return `http://127.0.0.1:${port}/`; } catch { await sleep(200); }
	}
	throw new Error('server did not start');
}

async function browser() {
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'falling-leaf-'));
	const child = spawn(browserPath(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
		'--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=document-user-activation-required',
		'--no-first-run', '--enable-precise-memory-info', '--window-size=1600,960', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
	children.push(child);
	const address = await new Promise((resolve, reject) => {
		let text = '';
		child.stderr.on('data', (data) => {
			text += data;
			const match = text.match(/DevTools listening on (ws:\S+)/);
			if (match) resolve(match[1]);
		});
		child.on('exit', () => reject(new Error('browser exited:\n' + text)));
	});
	const socket = new WebSocket(address);
	await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
	const waiting = new Map();
	const listeners = [];
	let id = 0;
	socket.onmessage = (event) => {
		const message = JSON.parse(event.data);
		if (message.id) {
			const call = waiting.get(message.id);
			waiting.delete(message.id);
			if (message.error) call.reject(new Error(message.error.message));
			else call.resolve(message.result);
		} else listeners.forEach((listen) => listen(message));
	};
	const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
		waiting.set(++id, { resolve, reject });
		socket.send(JSON.stringify({ id, method, params, sessionId }));
	});
	const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
	const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
	return { send: (method, params) => send(method, params, sessionId), on: (listen) => listeners.push(listen), profile };
}

// Listens to whatever the game sends to the speakers.
const AUDIO_TAP = `
window.__audio = { contexts: [], peak: 0, sum: 0, count: 0 };
const connect = AudioNode.prototype.connect;
AudioNode.prototype.connect = function (to, ...rest) {
	if (to instanceof AudioDestinationNode) {
		const context = this.context;
		if (!context.__tap) {
			context.__tap = context.createAnalyser();
			context.__tap.fftSize = 32768;
			window.__audio.contexts.push(context);
			const samples = new Float32Array(32768);
			setInterval(() => {
				context.__tap.getFloatTimeDomainData(samples);
				for (const s of samples) {
					window.__audio.peak = Math.max(window.__audio.peak, Math.abs(s));
					window.__audio.sum += s * s;
					window.__audio.count++;
				}
			}, 600);
		}
		connect.call(this, context.__tap);
	}
	return connect.call(this, to, ...rest);
};`;

async function main() {
	const url = process.env.URL || await serve();
	const page = await browser();
	let done = false;
	page.on(({ method, params }) => {
		if (method === 'Runtime.consoleAPICalled') {
			const text = params.args.map((a) => a.value ?? a.description ?? '').join(' ').trimEnd();
			note(`[${params.type}] ${text}`);
			if (params.type === 'error' || params.type === 'warning') errors.push(text);
			if (text.startsWith('perf:')) done = true;
		} else if (method === 'Runtime.exceptionThrown') {
			errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
		} else if (method === 'Log.entryAdded' && ['error', 'warning'].includes(params.entry.level)) {
			errors.push(`${params.entry.text} ${params.entry.url || ''}`);
		}
	});
	await page.send('Runtime.enable');
	await page.send('Log.enable');
	await page.send('Page.enable');
	await page.send('Page.addScriptToEvaluateOnNewDocument', { source: AUDIO_TAP });
	const size = (width, height) => page.send('Emulation.setDeviceMetricsOverride',
		{ width, height, deviceScaleFactor: 1, mobile: false });
	await size(1600, 960);

	const value = async (expression) =>
		(await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
	const loaded = async () => {
		for (let i = 0; i < 600; i++) {
			if (await value("!!document.getElementById('canvas') && !document.getElementById('status') && !!document.getElementById('ui').firstChild")) return;
			await sleep(200);
		}
		throw new Error('the game did not start');
	};
	const gpu = () => value(`(() => { const g = document.createElement('canvas').getContext('webgl2');
		const i = g.getExtension('WEBGL_debug_renderer_info');
		return i ? g.getParameter(i.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); })()`);

	const shot = async (name) => {
		const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
		fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64'));
	};
	if (mode === 'replay') {
		const settings = {
			DAUN_SEED: '1', DAUN_POINTER: 'bot', DAUN_QUIT: '6200', DAUN_EVENTS: '90:play', DAUN_SHOTS: '60,150,2700,end',
		};
		for (const key of [...Object.keys(settings), 'DAUN_BOT']) if (process.env[key] !== undefined) settings[key] = process.env[key];
		const realtime = process.env.REALTIME === '1';
		const query = new URLSearchParams(settings);
		if (!realtime) query.set('manual', '1');
		await page.send('Page.navigate', { url: url + '?' + query });
		await loaded();
		note('webgl: ' + await gpu());
		if (realtime) {
			// the browser's own frame interval, to read the game's against
			note('browser rAF median ms: ' + await value('new Promise((done) => { const t = []; const f = (n) => { t.push(n); if (t.length < 61) requestAnimationFrame(f); else done(t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b)[30].toFixed(2)); }; requestAnimationFrame(f); })'));
			for (let i = 0; i < 1800 && !done; i++) await sleep(500);
			note('js heap MB: ' + Math.round((await value('performance.memory.usedJSHeapSize')) / 1e6));
		} else {
			const wanted = settings.DAUN_SHOTS.split(',').filter(Boolean);
			const numbers = wanted.filter((s) => s !== 'end').map(Number).sort((a, b) => a - b);
			let end = wanted.includes('end');
			let state = { frame: 0, mode: 'menu', end: -1, done: false };
			while (!state.done && state.frame < 60000) {
				// stop at each wanted frame, and often enough to catch the end screen 4 s in
				const next = Math.min(numbers[0] ?? Infinity, end && state.end >= 0 ? state.frame + Math.max(1, Math.ceil((4 - state.end) * 60 - 1e-6)) : state.frame + 30);
				state = await value(`window.__leaf.run(${next})`);
				if (numbers[0] === state.frame) await shot(`frame_${String(numbers.shift()).padStart(5, '0')}`);
				if (end && state.mode === 'end' && state.end >= 4) {
					await shot('frame_end');
					end = false;
				}
			}
		}
		if (!done) errors.push('replay did not reach its report');
	} else if (mode === 'touch') {
		await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
		await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
		const touch = (type, x, y) => page.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
		const tap = async (x, y) => { await touch('touchStart', x, y); await touch('touchEnd'); };
		const centre = (label) => value(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('${label}') && b.getClientRects().length);
			if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height].map(Math.round); })()`);
		const press = async (label) => {
			const at = await centre(label);
			if (!at) throw new Error('no button ' + label);
			await tap(at[0], at[1]);
			note(`tapped ${label}: ${at[2]}x${at[3]} px`);
			await sleep(600);
		};
		await page.send('Page.navigate', { url });
		await loaded();
		await sleep(1500);
		await tap(195, 700);   // empty paper: the page learns it is a touch screen
		await sleep(1500);
		await shot('phone_menu');
		await press('Begin');
		await sleep(7000);
		const box = await value(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
		// sweep a finger back and forth over the right half of the leaf, where cubes let go
		const sweep = async (seconds) => {
			const [x, y, w, h] = box;
			await touch('touchStart', x + w * 0.5, y + h * 0.2);
			const start = Date.now();
			for (let i = 0; Date.now() - start < seconds * 1000; i++) {
				const row = Math.floor(i / 12) % 8;
				const along = (i % 12) / 11;
				await touch('touchMove', x + w * (0.45 + 0.5 * (row % 2 ? 1 - along : along)), y + h * (0.15 + 0.1 * row));
				await sleep(16);
			}
		};
		await sweep(9);
		await shot('phone_play');
		await touch('touchEnd');
		const saved = await value("document.querySelector('.percent').textContent");
		note('saved after sweeping with a finger: ' + saved);
		if (saved === '0%') errors.push('the finger sweep caught nothing');
		await press('Pause');
		await shot('phone_pause');
		await press('Sound');
		await press('Calm');
		await press('Resume');
		await page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 3, mobile: true });
		await sleep(1500);
		await shot('phone_landscape');
		await press('Pause');
		await shot('phone_landscape_pause');
		await press('Menu');
		await shot('phone_landscape_menu');
	} else {
		const click = async (x, y) => {
			for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
				await page.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
		};
		const key = async (name, code) => {
			for (const type of ['keyDown', 'keyUp'])
				await page.send('Input.dispatchKeyEvent', { type, key: name, code: name.length === 1 ? 'Key' + name.toUpperCase() : name, windowsVirtualKeyCode: code });
		};
		const audio = async (label) => {
			await value('window.__audio.peak = 0, window.__audio.sum = 0, window.__audio.count = 0');
			await sleep(3000);
			const a = await value(`({ state: window.__audio.contexts.map((c) => c.state), peak: window.__audio.peak,
				rms: Math.sqrt(window.__audio.sum / Math.max(window.__audio.count, 1)) })`);
			const db = (x) => (x > 0 ? (20 * Math.log10(x)).toFixed(1) : '-inf');
			note(`audio ${label}: context=${a.state.join()} peak=${db(a.peak)} dBFS rms=${db(a.rms)} dBFS`);
		};
		const canvas = () => value(`(() => { const c = document.getElementById('canvas');
			const r = c.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, c.width, c.height].map(Math.round); })()`);
		await page.send('Page.navigate', { url });
		await loaded();
		note('webgl: ' + await gpu());
		await sleep(2000);
		note('title: ' + await value('document.title'));
		await audio('before any click');
		await shot('menu');
		await click(1000, 700);   // empty paper: only wakes the sound
		await audio('after first click');
		await click(150, 345);    // Begin
		await sleep(8000);
		await audio('in the round');
		await shot('play');
		await key('Escape', 27);
		await sleep(1500);
		await shot('pause');
		for (const [width, height] of [[800, 900], [1920, 800], [1600, 960]]) {
			await size(width, height);
			await sleep(1500);
			note(`window ${width}x${height}: canvas x,y,w,h,pixels = ${await canvas()}`);
			await shot(`size_${width}x${height}`);
		}
		await key('Escape', 27);
		await key('m', 77);
		await sleep(1000);
		await audio('muted');
		await key('m', 77);
		await key('c', 67);
		await key('r', 82);
		await sleep(2000);
		await shot('rebuild');
	}
	note(`console errors and warnings: ${errors.length}`);
	errors.forEach((e) => note('  ' + e));
	fs.writeFileSync(path.join(out, 'run.log'), log.join('\n') + '\n');
	return errors.length ? 1 : 0;
}

let code = 1;
try {
	code = await main();
} catch (error) {
	console.error(error);
} finally {
	children.forEach((child) => child.kill());
}
process.exit(code);

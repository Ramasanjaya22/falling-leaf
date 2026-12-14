// Falling Leaf, the web version: a port of main.gd. The leaf lets go of small cubes, tip first.
// Sweep the ring over a cube to send it home.
import * as THREE from 'three';
import { Rng } from './rng.js';
import { Ui, RADIUS } from './ui.js';
import { Piano } from './piano.js';
import * as glsl from './shaders.js';

// pacing: tuned for calm (values as in main.gd)
const FIRST_LEAVE = 3.5;
const LAST_LEAVE = 85;
const ACCEL = 1.6;
const LIFE_EARLY = 5;
const LIFE_LATE = 3.5;
const WARN = 1.2;
const RETURN_TIME = 0.7;
const REBUILD_TIME = 4.2;
const BREAK_FLIGHT = 0.9;
const BUILD_FROM = 2.1;
const BUILD_FLIGHT = 0.85;
const MENU_LEAD = 1;
const LENS = 18;
const SPRING = 1.6;
const MENU_WIDTH = 6;
const LEAF_YAW = [[14, 45, 0], [6, 29, 2.1]];
const LEAF_REST = -3;
const LEAF_PITCH = [[3, 23, 1]];
const LEAF_ROLL = [[2, 31, 4], [0.8, 17, 0.5]];
const LEAF_FLOAT = [[0.07, 11, 0], [0.035, 7.3, 1.7]];
const CALM = 0.25;
const CUBE_Z = 2;
const CUBE_FIT = 0.945;
const FRAME_W = 12.38;
const RIB_FROM = [-3.19, -2.28];
const RIB_TO = [3.06, 0.61];
const PX = 200;
const W = 1600;
const H = 960;

const ON_LEAF = 0, FLYING = 1, RETURNING = 2, SAVED = 3, LOST = 4, LOOSE = 5;
const MENU = 0, PLAY = 1, PAUSE = 2, END = 3, REBUILD = 4;
const MODE_NAMES = ['menu', 'play', 'pause', 'end', 'rebuild'];

// cubes already drawn in the source artwork: u, v, width, colour, opacity
const CLUSTER = [
	[2115, 292, 122, 'e9e1d9', 1], [2299, 347, 54, '94b483', 1], [2210, 431, 72, 'e6ded6', 1], [2232, 608, 72, 'bdc68d', 1],
	[2140, 660, 40, 'c2c894', 1], [1981, 862, 49, 'cdd1bb', 1], [1940, 348, 127, 'e8e6df', 0.45], [1855, 385, 108, 'cfdccb', 0.45],
	[1985, 385, 127, 'd8cfae', 0.9], [1915, 405, 147, 'a8c888', 1], [1845, 420, 114, 'bcd0b8', 0.7], [2040, 412, 121, 'e9e4da', 0.45],
	[1780, 475, 114, 'c2d4bf', 0.55], [1858, 515, 145, '93bf68', 1], [1968, 500, 142, 'bfc7ae', 1], [2050, 528, 152, 'd2ccc2', 1],
	[1795, 620, 147, '7fab45', 1], [1905, 612, 140, '95b869', 1], [1998, 640, 137, 'cfd2bd', 1], [1728, 655, 117, '8fb85a', 0.65],
	[1975, 728, 104, 'd8d3c6', 0.75], [1895, 742, 107, 'c6bb86', 1], [1812, 765, 132, 'b9bf74', 0.95], [1812, 840, 117, 'b6b87c', 0.9],
	[1868, 852, 97, 'd9d5cc', 0.75], [1762, 948, 117, 'a9ad6e', 0.8],
];
const srgbToLinear = (c) => (c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
for (const c of CLUSTER) c[3] = [0, 2, 4].map((i) => srgbToLinear(parseInt(c[3].slice(i, i + 2), 16) / 255));

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
	const t = clamp((x - a) / (b - a), 0, 1);
	return t * t * (3 - 2 * t);
};
const rad = (d) => (d * Math.PI) / 180;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const eulerTmp = new THREE.Euler();
const fromEuler = (x, y, z, q = new THREE.Quaternion()) => q.setFromEuler(eulerTmp.set(x, y, z, 'YXZ'));

// ---- replay harness: the DAUN_* names of the desktop, from the address, on localhost only
const params = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? new URLSearchParams(location.search) : new URLSearchParams();
const env = (name) => params.get(name) || '';
const seedValue = env('DAUN_SEED') ? parseInt(env('DAUN_SEED'), 10) : 1;
const pointerMode = env('DAUN_POINTER'); // "" mouse or finger, "bot", "none" or "frame:x,y;..."
const events = env('DAUN_EVENTS').split(',').filter(Boolean);
const quitFrame = parseInt(env('DAUN_QUIT'), 10) || 0;
const bot = (env('DAUN_BOT') || '450,0.6').split(',').map(Number);
const manual = params.has('manual'); // the driver advances the frames itself
const pathPoints = pointerMode.split(';').filter((p) => p.includes(':')).map((p) => {
	const [f, xy] = p.split(':');
	return [parseInt(f, 10), xy.split(',').map(Number)];
});

// ---- state
const blocks = [];
let totalArea = 0;
let savedArea = 0;
let mode = MENU;
let time = 0; // everything that moves; stands still on pause
let clock = 0; // seconds into the round
let modeTime = 0;
let clusterTime = 0;
let played = false;
let lead = 0;
const rng = new Rng();
const pointer = new THREE.Vector2(1200, 700);
const lastPointer = new THREE.Vector2(1200, 700);
const cam = {};
let calm = false;
const motion = [1, 0];
const leafMotion = [1, 0];
const front = [V3(), V3()];
const pivot = V3();
const leafQ = new THREE.Quaternion();
const leafPos = V3();
let marginLeaf = Infinity;
let marginCube = Infinity;
let peakTurn = 0;
const turnQ = new THREE.Quaternion();
let turnTime = -1;
let frame = 0;
let peakFlying = 0;
let done = false;
const frameMs = [];

let renderer, scene, camera, target, screenScene, screenCamera;
let leaf, stateData, stateTexture, shadowUniforms, cubes, tints, outline;
let ui, piano;

// touch: cubes are caught only while a finger is down
const touch = { used: false, down: false, fresh: false };
const mouse = new THREE.Vector2(1200, 700);
let canvas, canvasScale = 1, radius = RADIUS;

const leafPoint = (v, out = V3()) => out.copy(v).applyQuaternion(leafQ).add(leafPos);

const tmp = V3();
function unproject(p, out = new THREE.Vector2()) {
	tmp.copy(p).project(camera);
	return out.set(((tmp.x + 1) / 2) * W, ((1 - tmp.y) / 2) * H);
}

// ---- building the scene
function buildScene(meshBytes, image) {
	renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'default' });
	renderer.setPixelRatio(1);
	renderer.setClearColor(0xffffff, 1);
	scene = new THREE.Scene();
	camera = new THREE.PerspectiveCamera((2 * Math.atan(Math.tan(rad(LENS) / 2) * (H / W)) * 180) / Math.PI, W / H, 0.05, 4000);
	// linear light with 2x MSAA, converted to sRGB by one full-screen pass
	target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 2 });
	screenScene = new THREE.Scene();
	screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
	const triangle = new THREE.BufferGeometry();
	triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
	const shader = (vertexShader, fragmentShader, extra = {}) =>
		new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, ...extra });
	const screen = new THREE.Mesh(triangle, shader(glsl.screenVertex, glsl.screenFragment,
		{ uniforms: { linear: { value: target.texture } }, depthTest: false, depthWrite: false }));
	screen.frustumCulled = false;
	screenScene.add(screen);

	shadowUniforms = { amount: { value: 1 }, follow: { value: [V3(), V3(), V3()] } };
	const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), shader(glsl.backdropVertex, glsl.backdropFragment, { uniforms: shadowUniforms }));
	backdrop.position.z = -6;
	scene.add(backdrop);

	const box = new THREE.BoxGeometry(1, 1, 1);
	tints = new THREE.InstancedBufferAttribute(new Float32Array(512 * 4), 4);
	tints.setUsage(THREE.DynamicDrawUsage);
	box.setAttribute('tint', tints);
	cubes = new THREE.InstancedMesh(box, shader(glsl.cubeVertex, glsl.cubeFragment, { transparent: true, depthWrite: true }), 512);
	cubes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	cubes.frustumCulled = false;
	cubes.count = 0;
	scene.add(cubes);

	buildLeaf(meshBytes, image, shader);
}

// The cut leaf comes ready from the desktop game (tools/bake_web.gd).
function buildLeaf(bytes, image, shader) {
	const head = new DataView(bytes);
	const [patches, vertexCount, indexCount] = [0, 4, 8].map((at) => head.getUint32(at, true));
	totalArea = head.getFloat64(16, true);
	pivot.set(head.getFloat64(24, true), head.getFloat64(32, true), head.getFloat64(40, true));
	let at = 48;
	for (let i = 0; i < patches; i++) {
		const n = [];
		for (let k = 0; k < 8; k++, at += 8) n.push(head.getFloat64(at, true));
		blocks.push({ home: V3(n[0], n[1], n[2]), along: n[3], area: n[4], colour: [n[5], n[6], n[7]], flash: 0, state: ON_LEAF, pos: V3() });
	}
	const positions = new Float32Array(vertexCount * 3);
	const normals = new Float32Array(vertexCount * 3);
	const uvs = new Float32Array(vertexCount * 2);
	const ids = new Float32Array(vertexCount);
	for (let i = 0; i < vertexCount; i++, at += 16) {
		for (let k = 0; k < 3; k++) {
			positions[i * 3 + k] = head.getInt16(at + k * 2, true) / 4000;
			normals[i * 3 + k] = head.getInt8(at + 8 + k) / 127;
		}
		ids[i] = head.getUint16(at + 6, true);
		uvs[i * 2] = head.getUint16(at + 12, true) / 65535;
		uvs[i * 2 + 1] = head.getUint16(at + 14, true) / 65535;
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
	geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
	geometry.setAttribute('block', new THREE.BufferAttribute(ids, 1));
	geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes.slice(at, at + indexCount * 2)), 1));
	outline = positions;

	stateData = new Uint8Array(patches * 2);
	stateTexture = new THREE.DataTexture(stateData, patches, 1, THREE.RGFormat, THREE.UnsignedByteType);
	stateTexture.unpackAlignment = 1;
	const skin = new THREE.Texture(image);
	skin.flipY = false;
	skin.colorSpace = THREE.SRGBColorSpace;
	skin.generateMipmaps = false;
	skin.minFilter = THREE.LinearFilter;
	skin.needsUpdate = true;
	leaf = new THREE.Mesh(geometry, shader(glsl.leafVertex, glsl.leafFragment,
		{ uniforms: { skin: { value: skin }, state: { value: stateTexture } }, side: THREE.DoubleSide }));
	leaf.frustumCulled = false;
	scene.add(leaf);
}

// A whole leaf again, with a fresh plan of what leaves when (the same every time: fixed seed).
function resetRound() {
	rng.seed(seedValue);
	clock = 0;
	savedArea = 0;
	for (const block of blocks) block.order = 1 - block.along + rng.range(-0.05, 0.05);
	const order = blocks.map((_, i) => i).sort((a, b) => blocks[a].order - blocks[b].order);
	for (let i = 0; i < order.length; i++) {
		const block = blocks[order[i]];
		const rank = (i + 0.5) / order.length;
		// patches that were away come back softly
		block.flash = block.state !== ON_LEAF && block.state !== SAVED ? 1 : block.flash;
		block.leave = FIRST_LEAVE + (LAST_LEAVE - FIRST_LEAVE) * rank ** (1 / ACCEL);
		block.life = lerp(LIFE_EARLY, LIFE_LATE, smoothstep(0.6, 1, rank));
		block.state = ON_LEAF;
		block.age = 0;
		block.pos.copy(block.home);
		// where it drifts to: away from the midrib (above goes up, below goes down), never off screen
		const x = block.home.x, y = block.home.y;
		const above = (RIB_TO[0] - RIB_FROM[0]) * (y - RIB_FROM[1]) - (RIB_TO[1] - RIB_FROM[1]) * (x - RIB_FROM[0]) > 0;
		const angle = rad(above ? rng.range(35, 150) : rng.range(-85, 5));
		const distance = rng.range(1.2, 2.8);
		const tx = clamp(x + Math.cos(angle) * distance, -5.2, 5.5) * CUBE_FIT;
		const ty = clamp(y + Math.sin(angle) * distance, -3.1, 2.9) * CUBE_FIT;
		block.target = V3(tx, ty, CUBE_Z + i * 0.001);
		block.spin = V3(rng.range(-0.4, 0.4), rng.range(-0.6, 0.6), rng.range(-0.4, 0.4));
	}
}

function setMode(next) {
	console.log(`mode=${MODE_NAMES[next]} frame=${frame} clock=${clock.toFixed(2)} saved=${percent().toFixed(1)}%`);
	if (next !== PAUSE && mode !== PAUSE) modeTime = 0;
	mode = next;
	document.body.classList.toggle('playing', (mode === PLAY || mode === REBUILD) && pointerMode === '');
}

function act(action) {
	switch (action) {
		case 'play':
		case 'restart':
			// a second press while the leaf is rebuilding skips to the whole leaf
			if (mode === REBUILD) {
				piano.hush();
				roundStart();
				return;
			}
			if (mode === PAUSE) mode = PLAY;
			clusterTime = mode === MENU ? 0 : -1;
			if (played) rebuildStart();
			else roundStart();
			break;
		case 'pause':
			if (mode === PLAY) {
				setMode(PAUSE);
				ui.show(ui.pause);
			}
			break;
		case 'resume':
			if (mode === PAUSE) {
				setMode(PLAY);
				ui.show(null);
			}
			break;
		case 'menu':
			if (mode === PAUSE) mode = PLAY;
			resetRound();
			setMode(MENU);
			ui.show(ui.menu);
			break;
		case 'mute':
			piano.toggleMute();
			ui.sound.textContent = `Sound: ${piano.muted ? 'off' : 'on'}`;
			console.log(`mute=${piano.muted}`);
			break;
		case 'calm':
			calm = !calm;
			ui.calm.textContent = `Calm motion: ${calm ? 'on' : 'off'}`;
			console.log(`calm=${calm}`);
			break;
	}
}

function roundStart() {
	// cubes still in the air when the player skips ahead settle with a soft glow
	for (const block of blocks) {
		if (block.state === LOOSE) {
			block.state = ON_LEAF;
			block.flash = 0.35;
		}
	}
	resetRound();
	played = true;
	setMode(PLAY);
	ui.show(null);
	console.log(`round start: patches=${blocks.length} seed=${seedValue}`);
}

// Plan the break-up from the leaf as it is now: what is still on it, in the air, or already lost.
function rebuildStart() {
	lead = mode === MENU ? MENU_LEAD : 0;
	rng.seed(seedValue + 1);
	for (const block of blocks) {
		block.was = block.state;
		block.from = block.pos.clone();
		block.go = (1 - block.along) * 1.1 + rng.range(0, 0.08);
		block.back = BUILD_FROM + block.along * 1.1 + rng.range(0, 0.08);
		const spread = rng.range(1.3, 1.9);
		let x = pivot.x + (block.home.x - pivot.x) * spread;
		let y = pivot.y + (block.home.y - pivot.y) * spread;
		x += rng.range(-1.6, 1.6);
		y += rng.range(-1.2, 1.2);
		const spareX = rng.randf() * 0.8; // so the far ones do not line up on the clamp
		const spareY = rng.randf() * 0.8;
		x = clamp(x, -5.4 + spareX, 5.6 - spareX);
		y = clamp(y, -3.1 + spareY, 3.0 - spareY);
		const depth = rng.range(0.2, 2.5);
		const fit = 1 - depth / 39; // 39 = camera distance: nearer cubes would look pushed outwards
		block.scatter = V3(x * fit, y * fit, depth);
	}
	setMode(REBUILD);
	ui.show(null);
	piano.apartAndBack(lead, BUILD_FROM);
}

function rebuild() {
	const t = modeTime - lead;
	const home = V3(), scatter = V3(), angles = new THREE.Quaternion();
	for (let id = 0; id < blocks.length; id++) {
		const block = blocks[id];
		leafPoint(block.home, home);
		home.z += 0.05;
		const attached = block.was === ON_LEAF || block.was === SAVED;
		scatter.copy(block.scatter);
		scatter.y += 0.05 * Math.sin(time * 1.7 + id);
		let loose = 1; // 0 = part of the leaf, 1 = drifting free
		let alpha = 1;
		if (t >= block.back) {
			const k = smoothstep(0, 1, (t - block.back) / BUILD_FLIGHT);
			if (k >= 1) {
				if (block.state !== ON_LEAF) {
					block.state = ON_LEAF;
					block.flash = 0.35;
				}
				continue;
			}
			block.pos.lerpVectors(scatter, home, k);
			loose = 1 - k;
		} else if (attached) {
			if (t < block.go) continue;
			loose = 1 - (1 - Math.min((t - block.go) / BREAK_FLIGHT, 1)) ** 2;
			block.pos.lerpVectors(home, scatter, loose);
		} else if (block.was === LOST) {
			block.pos.copy(scatter);
			alpha = smoothstep(0, BREAK_FLIGHT, t - block.go);
		} else {
			// in the air when the player asked again
			block.pos.lerpVectors(block.from, scatter, smoothstep(0, 1.2, t));
		}
		block.state = LOOSE;
		const wobble = Math.sin(time * 0.9 + id);
		fromEuler(0.3 + block.spin.x * wobble, 0.74 + block.spin.y * wobble, block.spin.z * wobble, angles);
		block.basis = (block.basis || new THREE.Quaternion()).copy(leafQ).slerp(angles, loose);
		block.size = clamp(Math.sqrt(block.area) * 1.3, 0.2, 0.34) * lerp(0.75, 0.9, loose);
		block.alpha = alpha;
	}
	if (t >= REBUILD_TIME) roundStart();
}

// One step of a critically damped spring on [value, velocity]: never overshoots, never snaps.
function spring(s, goal, w, delta) {
	const off = s[0] - goal;
	const push = s[1] + off * w;
	const fade = Math.exp(-w * delta);
	s[0] = goal + (off + push * delta) * fade;
	s[1] = (s[1] - push * (w * delta)) * fade;
}

function springVector(s, goal, w, delta) {
	for (const k of ['x', 'y', 'z']) {
		const axis = [s[0][k], s[1][k]];
		spring(axis, goal[k], w, delta);
		s[0][k] = axis[0];
		s[1][k] = axis[1];
	}
}

const sines = (waves) => waves.reduce((sum, w) => sum + w[0] * Math.sin((2 * Math.PI * time) / w[1] + w[2]), 0);

// The leaf turns, nods and floats about its own centre. It rests more on the end screen.
function moveLeaf(delta) {
	const still = calm ? CALM : 1;
	spring(motion, still, 0.5, delta);
	spring(leafMotion, still * (mode === END ? 0.35 : 1), 0.2, delta);
	const k = leafMotion[0];
	fromEuler(rad(sines(LEAF_PITCH)) * k, rad(LEAF_REST + sines(LEAF_YAW)) * k, rad(sines(LEAF_ROLL)) * k, leafQ);
	// turn speed for the report, over one-second steps
	if (time - turnTime >= 1) {
		if (turnTime >= 0) peakTurn = Math.max(peakTurn, (turnQ.angleTo(leafQ) * 180) / Math.PI / (time - turnTime));
		turnQ.copy(leafQ);
		turnTime = time;
	}
	leafPos.copy(pivot).applyQuaternion(leafQ).negate().add(pivot);
	leafPos.y += sines(LEAF_FLOAT) * k;
	leaf.quaternion.copy(leafQ);
	leaf.position.copy(leafPos);
}

// Where the camera wants to be. Menu: close, drifting along the midrib. Round: wide, then a dolly toward
// the place that is letting go, then wider again. End: a slow reveal and orbit.
function cameraGoal() {
	const k = motion[0];
	const goal = { focus: V3(), width: FRAME_W, yaw: 0, pitch: 0 };
	if (mode === MENU) {
		const rib = V3(RIB_TO[0] - RIB_FROM[0], RIB_TO[1] - RIB_FROM[1], 0).normalize();
		leafPoint(V3(0.55, 0.3, 0).addScaledVector(rib, 1.1 * k * Math.sin(time * 0.11)), goal.focus);
		goal.width = MENU_WIDTH + 0.3 * k * Math.sin(time * 0.083);
		goal.yaw = rad(5) * k * Math.sin(time * 0.13);
	} else if (mode === REBUILD) {
		// pull back a little while the leaf is apart, settle again as it closes
		const t = modeTime - lead;
		goal.width = FRAME_W * (1 + (t < BUILD_FROM + 0.6 ? 0.08 : 0) * k);
		goal.yaw = rad(4) * k * Math.sin(Math.PI * clamp(t / REBUILD_TIME, 0, 1));
	} else if (mode === PLAY || mode === PAUSE) {
		const middle = smoothstep(16, 34, clock) * (1 - smoothstep(58, 74, clock));
		const late = smoothstep(58, 74, clock);
		goal.focus.copy(front[0]).multiply(V3(0.4, 0.25, 0)).multiplyScalar(middle * k);
		goal.width = FRAME_W * (1 + (-0.055 * middle + 0.03 * late) * k);
		goal.yaw = rad(3) * k * Math.sin(modeTime * 0.11);
	} else {
		goal.width = FRAME_W * (1 + k * (-0.1 + 0.13 * smoothstep(0, 14, modeTime)));
		goal.yaw = rad(16) * k * Math.sin(modeTime * 0.12);
		goal.pitch = -0.04 * k * (1 - Math.cos(modeTime * 0.12));
	}
	return goal;
}

// The smoothed centre of everything that lets go around now: it glides, it never chases one cube.
function moveFront(delta) {
	const sum = V3();
	let weight = 0;
	for (const block of blocks) {
		const near = Math.max(1 - Math.abs(block.leave - clock) / 7, 0) * block.area;
		sum.addScaledVector(block.home, near);
		weight += near;
	}
	if (weight > 0) springVector(front, leafPoint(sum.divideScalar(weight)), 0.4, delta);
}

function moveCamera(delta) {
	moveFront(delta);
	const goal = cameraGoal();
	springVector(cam.focus, goal.focus, SPRING, delta);
	for (const key of ['width', 'yaw', 'pitch']) spring(cam[key], goal[key], SPRING, delta);
	applyCamera();
}

// `width` is what fits across the screen at the leaf's depth: zooming is a dolly, the lens stays.
function applyCamera() {
	fromEuler(cam.pitch[0], cam.yaw[0], 0, camera.quaternion);
	const distance = cam.width[0] / 2 / Math.tan(rad(LENS) / 2);
	camera.position.set(0, 0, distance).applyQuaternion(camera.quaternion).add(cam.focus[0]);
	camera.updateMatrixWorld();
}

// Pointer positions are pixels of the 1600x960 sheet; hits are tested on screen.
function movePointer(delta) {
	lastPointer.copy(pointer);
	if (pointerMode === '') {
		pointer.copy(mouse);
		// a new finger must not sweep the whole way from where the last one left
		if (touch.fresh) lastPointer.copy(pointer);
		touch.fresh = false;
	} else if (pointerMode === 'bot') {
		if (mode === PLAY) moveBot(delta);
	} else if (pathPoints.length) {
		let [x, y] = pathPoints[0][1];
		for (let i = 0; i + 1 < pathPoints.length; i++) {
			const a = pathPoints[i], b = pathPoints[i + 1];
			if (frame >= a[0]) {
				const t = clamp((frame - a[0]) / Math.max(b[0] - a[0], 1), 0, 1);
				x = lerp(a[1][0], b[1][0], t);
				y = lerp(a[1][1], b[1][1], t);
			}
		}
		pointer.set(x * W, y * H);
	}
}

// A stand-in for a player: notices a cube after `reaction` seconds, moves at most `speed` px a second.
function moveBot(delta) {
	const [speed, reaction] = bot;
	const at = new THREE.Vector2(), best = new THREE.Vector2();
	let bestD = Infinity;
	for (const block of blocks) {
		if (block.state !== FLYING || block.age < reaction) continue;
		unproject(block.pos, at);
		const d = pointer.distanceTo(at);
		if (d < bestD && (d - RADIUS) / speed < block.life * 0.9 - block.age) {
			bestD = d;
			best.copy(at);
		}
	}
	if (bestD === Infinity) return;
	const step = Math.min(speed, bestD * 4 + 40) * delta;
	const distance = pointer.distanceTo(best);
	if (distance <= step) pointer.copy(best);
	else pointer.lerp(best, step / distance);
}

function step(delta) {
	let busy = false;
	let flying = 0;
	const home = V3(), at = new THREE.Vector2();
	const catching = !touch.used || touch.down || pointerMode !== '';
	const segment = new THREE.Vector2().subVectors(pointer, lastPointer);
	const length = segment.lengthSq();
	for (const block of blocks) {
		if (block.state === ON_LEAF) {
			busy = true;
			block.flash = Math.max(block.flash - delta, clamp(1 - (block.leave - clock) / WARN, 0, 1));
			if (clock >= block.leave) {
				block.state = FLYING;
				block.age = 0;
				leafPoint(block.home, block.pos);
			}
		} else if (block.state === FLYING) {
			busy = true;
			flying++;
			block.age += delta;
			const out = 1 - (1 - Math.min(block.age / 3, 1)) ** 2;
			// it starts on the moving leaf and lets go of it as it drifts out
			leafPoint(block.home, home);
			block.pos.lerpVectors(home, block.target, out);
			block.pos.y += 0.05 * block.age + 0.04 * Math.sin(block.age * 2.2 + block.spin.x * 8);
			block.pos.z = lerp(home.z + 0.2, block.target.z, smoothstep(0, 0.8, block.age));
			unproject(block.pos, at);
			const k = length > 0 ? clamp(((at.x - lastPointer.x) * segment.x + (at.y - lastPointer.y) * segment.y) / length, 0, 1) : 0;
			const near = Math.hypot(at.x - (lastPointer.x + segment.x * k), at.y - (lastPointer.y + segment.y * k));
			if (catching && block.age > 0.25 && block.age < block.life * 0.93 && near <= radius) {
				block.state = RETURNING;
				block.from = block.pos.clone();
				block.age = 0;
				savedArea += block.area;
				piano.caught();
			} else if (block.age >= block.life) {
				block.state = LOST;
				piano.lost();
			}
		} else if (block.state === RETURNING) {
			busy = true;
			block.age += delta;
			const k = smoothstep(0, 1, block.age / RETURN_TIME);
			leafPoint(block.home, home);
			block.pos.lerpVectors(block.from, home, k);
			block.pos.y += 0.35 * Math.sin(k * Math.PI);
			block.pos.z = lerp(block.from.z, home.z + 0.1, k);
			if (block.age >= RETURN_TIME) {
				block.state = SAVED;
				block.flash = 1;
				piano.returned();
			}
		} else if (block.state === SAVED) {
			block.flash = Math.max(block.flash - delta * 1.2, 0);
		}
	}
	peakFlying = Math.max(peakFlying, flying);
	if (!busy) {
		setMode(END);
		ui.showEnd(percent());
		piano.cadence();
		console.log(`round over: t=${clock.toFixed(2)} saved=${percent().toFixed(1)}% peak_flying=${peakFlying}`);
	}
}

const percent = () => (100 * savedArea) / totalArea;

const matrix = new THREE.Matrix4();
const scale = V3();
function cube(i, at, quaternion, size, colour, alpha) {
	cubes.setMatrixAt(i, matrix.compose(at, quaternion, scale.setScalar(size)));
	tints.setXYZW(i, colour[0], colour[1], colour[2], alpha);
	return i + 1;
}

function drawWorld(delta) {
	let count = 0;
	let present = 0;
	const q = new THREE.Quaternion(), angles = new THREE.Quaternion();
	for (let id = 0; id < blocks.length; id++) {
		const block = blocks[id];
		const here = block.state === ON_LEAF || block.state === SAVED;
		if (mode !== PLAY && mode !== PAUSE && here) block.flash = Math.max(block.flash - delta * 0.7, 0);
		stateData[id * 2] = here ? 255 : 0;
		stateData[id * 2 + 1] = clamp(block.flash * 255, 0, 255);
		if (here) present += block.area;
		if (block.state === LOOSE) count = cube(count, block.pos, block.basis, block.size, block.colour, block.alpha);
		if (block.state !== FLYING && block.state !== RETURNING) continue;
		let size = clamp(Math.sqrt(block.area) * 1.3, 0.2, 0.34);
		let alpha = 1;
		let turn = 1;
		if (block.state === FLYING) {
			const t = block.age / block.life;
			size *= 1 - 0.3 * t * t;
			alpha = 1 - smoothstep(0.65, 1, t);
			turn = Math.min(block.age, 1);
		} else {
			turn = 1 - block.age / RETURN_TIME;
		}
		const wobble = Math.sin(block.age * 0.9);
		fromEuler((0.3 + block.spin.x * wobble) * turn, (0.74 + block.spin.y * wobble) * turn, block.spin.z * wobble * turn, angles);
		q.copy(leafQ).slerp(angles, clamp(turn, 0, 1));
		count = cube(count, block.pos, q, size, block.colour, alpha);
	}
	count = drawCluster(count, delta);
	cubes.count = count;
	cubes.instanceMatrix.needsUpdate = true;
	tints.needsUpdate = true;
	stateTexture.needsUpdate = true;
	shadowUniforms.amount.value = 0.05 + (0.95 * present) / totalArea;
	moveShadows();
	ui.cursor.setAttribute('transform', `translate(${pointer.x} ${pointer.y})`);
	// the ring shows the real catching radius, with a line that survives a small screen
	ui.cursor.firstElementChild.setAttribute('r', radius);
	ui.cursor.firstElementChild.setAttribute('stroke-width', Math.max(2, 1.2 / canvasScale));
	ui.cursor.style.display = mode === PLAY && (!touch.used || touch.down) ? '' : 'none';
	ui.percent.style.display = mode === PLAY ? '' : 'none';
	ui.pauseButton.hidden = !(mode === PLAY && touch.used);
	const text = `${Math.round(percent())}%`;
	if (ui.percent.textContent !== text) ui.percent.textContent = text;
}

// Each ground shadow stays under its own part of the leaf: it follows the turn and fades as it rises.
function moveShadows() {
	const across = V3(1, 0, 0).applyQuaternion(leafQ);
	const width = Math.hypot(across.x, across.y);
	[[2.21, -1.82], [0.06, -2.27], [-3.07, -2.36]].forEach(([x, y], i) => {
		const now = leafPoint(V3(x, y, 0));
		shadowUniforms.follow.value[i].set(now.x - x, clamp(1 - (now.y - y) * 0.9, 0.7, 1.15), width);
	});
}

// The cubes painted into the artwork: they breathe off the tip on the menu and melt away once the round begins.
function drawCluster(count, delta) {
	let melt = 1;
	if (mode !== MENU) {
		if (clusterTime < 0) return count;
		if (mode !== PAUSE) clusterTime += delta;
		melt = 1 - smoothstep(0.8, 4.5, clusterTime);
		if (melt <= 0) return count;
	}
	const at = V3(), q = new THREE.Quaternion(), own = new THREE.Quaternion();
	for (let i = 0; i < CLUSTER.length; i++) {
		const [u, v, width, colour, opacity] = CLUSTER[i];
		const breath = 0.5 - 0.5 * Math.cos(time * (0.45 + 0.04 * (i % 7)) + i * 2.4);
		const angle = Math.atan2(0.55, 1) + Math.sin(i * 1.7) * 0.6;
		const away = Math.hypot(1, 0.55) * (0.05 + (0.3 * (i % 5)) / 4) * breath;
		at.set((u - 1238) / PX + Math.cos(angle) * away, (742 - v) / PX + Math.sin(angle) * away, 0.45 + i * 0.002);
		q.copy(leafQ).multiply(fromEuler(0.3, 0.74 + 0.15 * breath * Math.sin(i), 0, own));
		count = cube(count, leafPoint(at, at), q, (width / 1.414 / PX) * melt, colour, opacity * melt * (1 - 0.35 * breath));
	}
	return count;
}

// How close, in pixels, the leaf and the free cubes ever come to the edge (negative = cut off).
function checkOnScreen() {
	const at = new THREE.Vector2(), side = new THREE.Vector2(), p = V3();
	const edge = () => Math.min(at.x, W - at.x, at.y, H - at.y);
	if (frame % 10 === 0) {
		for (let i = 0; i < outline.length; i += 3) {
			unproject(leafPoint(p.fromArray(outline, i), p), at);
			marginLeaf = Math.min(marginLeaf, edge());
		}
	}
	for (const block of blocks) {
		if (block.state !== FLYING && block.state !== RETURNING && block.state !== LOOSE) continue;
		unproject(block.pos, at);
		unproject(p.set(0.2, 0, 0).applyQuaternion(camera.quaternion).add(block.pos), side);
		marginCube = Math.min(marginCube, edge() - side.distanceTo(at));
	}
}

// one frame of the game
function process(delta) {
	frame++;
	for (const event of events) {
		const colon = event.indexOf(':');
		if (parseInt(event, 10) !== frame) continue;
		const action = event.slice(colon + 1);
		if (action.startsWith('click@')) {
			const [x, y] = action.slice(6).split('/').map(Number);
			const box = ui.text.getBoundingClientRect();
			document.elementFromPoint(box.left + x * canvasScale, box.top + y * canvasScale)?.click();
		} else if (action.startsWith('key@')) press(action.slice(4));
		else act(action);
	}
	if (mode !== PAUSE) {
		time += delta;
		modeTime += delta;
		moveLeaf(delta);
		moveCamera(delta);
	}
	movePointer(delta);
	if (mode === PLAY) {
		clock += delta;
		step(delta);
	} else if (mode === REBUILD) rebuild();
	drawWorld(delta);
	piano.process(delta);
	ui.process(delta);
	if (quitFrame > 0) {
		if (mode === END || (mode === PLAY && modeTime > 3) || (mode === REBUILD && modeTime > lead)) checkOnScreen();
		if (frame === quitFrame) report();
	}
}

function render() {
	renderer.setRenderTarget(target);
	renderer.render(scene, camera);
	renderer.setRenderTarget(null);
	renderer.render(screenScene, screenCamera);
}

function report() {
	done = true;
	console.log(`motion: margin_px leaf=${marginLeaf.toFixed(0)} cubes=${marginCube.toFixed(0)} | leaf peak turn=${peakTurn.toFixed(2)} deg/s`);
	const wall = frameMs.slice(60).sort((a, b) => a - b);
	const median = wall.length ? wall[wall.length >> 1].toFixed(2) : '-';
	const p99 = wall.length ? wall[Math.floor(wall.length * 0.99)].toFixed(2) : '-';
	console.log(`perf: frames=${frame} wall_ms median=${median} p99=${p99} saved=${percent().toFixed(1)}%`);
}

// ---- input
function press(key) {
	switch (key.toLowerCase()) {
		case 'r':
			if (mode !== MENU) act('restart');
			break;
		case 'escape':
			act(mode === PAUSE ? 'resume' : 'pause');
			break;
		case 'm':
			act('mute');
			break;
		case 'c':
			act('calm');
			break;
	}
}

function point(event) {
	const box = canvas.getBoundingClientRect();
	mouse.set((event.clientX - box.left) / canvasScale, (event.clientY - box.top) / canvasScale);
}

function listen() {
	window.addEventListener('keydown', (event) => {
		piano.wake();
		if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) press(event.key);
	});
	window.addEventListener('pointerdown', (event) => {
		if (event.pointerType === 'mouse') {
			piano.wake();
			touch.used = false;
		} else {
			if (!touch.used) ui.useTouch();
			touch.used = touch.down = touch.fresh = true;
			// a finger is small on a small screen: never less than 28 screen pixels around it
		}
		radius = touch.used ? Math.max(RADIUS, 28 / canvasScale) : RADIUS;
		point(event);
		// a click also skips the rebuild (the menu buttons are gone by then)
		if (mode === REBUILD && event.button === 0 && !event.target.closest('button, a')) act('restart');
	});
	window.addEventListener('pointermove', point);
	for (const type of ['pointerup', 'pointercancel']) {
		window.addEventListener(type, (event) => {
			if (event.pointerType !== 'mouse') touch.down = false;
		});
	}
	// browsers only let sound start from these
	for (const type of ['pointerup', 'touchend', 'click']) window.addEventListener(type, () => piano.wake(), true);
	window.addEventListener('contextmenu', (event) => event.preventDefault());
	window.addEventListener('resize', layout);
}

// The largest 5:3 box that fits the window: the desktop framing, with white paper around it.
function layout() {
	const width = window.innerWidth, height = window.innerHeight;
	const cssW = Math.floor(Math.min(width, (height * 5) / 3));
	const cssH = Math.floor((cssW * 3) / 5);
	const dpr = Math.min(window.devicePixelRatio || 1, 2);
	canvas.style.width = `${cssW}px`;
	canvas.style.height = `${cssH}px`;
	canvas.style.left = `${Math.floor((width - cssW) / 2)}px`;
	canvas.style.top = `${Math.floor((height - cssH) / 2)}px`;
	canvasScale = cssW / W;
	radius = touch.used ? Math.max(RADIUS, 28 / canvasScale) : RADIUS;
	const pixels = [Math.round(cssW * dpr), Math.round(cssH * dpr)];
	renderer.setSize(...pixels, false);
	target.setSize(...pixels);
	const left = Math.floor((width - cssW) / 2), top = Math.floor((height - cssH) / 2);
	ui.ring.style.transform = `translate(${left}px, ${top}px) scale(${canvasScale})`;
	// words stay readable on a phone: they never shrink with the picture below this
	const words = Math.max(canvasScale, Math.min(0.55, width / 840, height / 500));
	const portrait = height > width;
	const wordsLeft = portrait ? 0 : left;
	const wordsTop = portrait ? Math.max(0, top - 390 * words) : top;
	ui.text.style.transform = `translate(${wordsLeft}px, ${wordsTop}px) scale(${words})`;
	document.body.classList.toggle('portrait', portrait);
}

// ---- start
async function bytes(name, progress) {
	const response = await fetch(name);
	if (!response.ok) throw new Error(`${name}: ${response.status}`);
	const reader = response.body.getReader();
	const parts = [];
	for (;;) {
		const { done: end, value } = await reader.read();
		if (end) break;
		parts.push(value);
		progress(value.length);
	}
	return new Blob(parts);
}

async function main() {
	const bar = document.getElementById('progress');
	const message = document.getElementById('message');
	// sizes are filled in by tools/build_web.sh
	const total = SIZES.mesh + SIZES.leaf + SIZES.font;
	let got = 0;
	const progress = (n) => {
		got += n;
		bar.value = Math.min(1, got / total);
		message.textContent = `Loading ${Math.min(100, Math.round((100 * got) / total))}%`;
	};
	const [mesh, skin, font] = await Promise.all([
		bytes('assets/mesh.dat', progress), bytes('assets/leaf.webp', progress), bytes('assets/font.woff2', progress),
	]);
	const meshBytes = await new Response(mesh.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
	const image = new Image();
	image.src = URL.createObjectURL(new Blob([skin], { type: 'image/webp' }));
	await image.decode();
	const face = new FontFace('Leaf Sans', await font.arrayBuffer());
	document.fonts.add(await face.load());

	canvas = document.getElementById('canvas');
	buildScene(meshBytes, image);
	ui = new Ui(act);
	piano = new Piano('assets/');
	resetRound();
	moveLeaf(0);
	const goal = cameraGoal();
	cam.focus = [goal.focus, V3()];
	for (const key of ['width', 'yaw', 'pitch']) cam[key] = [goal[key], 0];
	applyCamera();
	layout();
	listen();
	drawWorld(0);
	render();
	document.getElementById('status').remove();
	requestAnimationFrame(() => requestAnimationFrame(() => piano.load()));

	if (manual) {
		window.__leaf = {
			// advance to a frame at exactly 60 a second and draw it
			run(to) {
				while (frame < to && !done) process(1 / 60);
				render();
				return { frame, mode: MODE_NAMES[mode], end: mode === END ? modeTime : -1, done };
			},
		};
		return;
	}
	let last = 0;
	const tick = (now) => {
		requestAnimationFrame(tick);
		if (!last) {
			last = now;
			return;
		}
		// 60 a second at most, as on the desktop
		if (now - last < 1000 / 60 - 2) return;
		const delta = Math.min((now - last) / 1000, 0.1);
		if (quitFrame > 0) frameMs.push(now - last);
		last = now;
		process(delta);
		render();
	};
	requestAnimationFrame(tick);
}

main().catch((error) => {
	console.error(error);
	const message = document.getElementById('message');
	if (message) message.textContent = `The game could not start: ${error.message}`;
});

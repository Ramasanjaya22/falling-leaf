// Ports of leaf.gdshader, cube.gdshader and backdrop.gdshader. Everything is computed in linear light
// into a float target and converted to sRGB once at the end, as the desktop renderer does.

export const leafVertex = `
in float block;
flat out float id;
out vec3 n;
out vec2 st;
void main() {
	id = block;
	st = uv;
	n = (modelMatrix * vec4(normal, 0.0)).xyz; // the light stays put while the leaf turns
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const leafFragment = `
uniform sampler2D skin;
// one texel per block: r = present, g = paleness (about to leave / just restored)
uniform sampler2D state;
flat in float id;
in vec3 n;
in vec2 st;
out vec4 colour;
void main() {
	vec4 s = texelFetch(state, ivec2(int(id + 0.5), 0), 0);
	vec3 tex = texture(skin, st).rgb;
	if (s.r < 0.5) discard;
	vec3 nn = normalize(gl_FrontFacing ? n : -n);
	float sun = max(dot(nn, normalize(vec3(0.23, 0.73, 0.64))), 0.0);
	vec3 lit = tex * (0.82 + 0.45 * (0.35 + 0.83 * sun));
	colour = vec4(mix(lit, vec3(0.72, 0.82, 0.55), s.g * 0.75), 1.0);
}`;

export const cubeVertex = `
in vec4 tint;
out vec3 p;
out vec3 n;
out vec4 c;
void main() {
	p = position;
	n = normal;
	c = tint;
	gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

export const cubeFragment = `
in vec3 p;
in vec3 n;
in vec4 c;
out vec4 colour;
void main() {
	float face = n.y > 0.5 ? 1.08 : (n.z > 0.5 ? 0.88 : 0.74);
	vec3 a = abs(p);
	// distance to the two edges and to the middle line of the face we are on
	vec3 q = mix(a, vec3(0.0), step(vec3(0.5), abs(n)));
	float edge = max(q.x, max(q.y, q.z));
	vec3 m = mix(a, vec3(1.0), step(vec3(0.5), abs(n)));
	float mid = min(m.x, min(m.y, m.z));
	vec3 col = c.rgb * face;
	if (mid < 0.018) col = mix(col, vec3(1.0), 0.25);
	if (edge > 0.465) col *= 0.72;
	colour = vec4(col, c.a);
}`;

export const backdropVertex = `
out vec3 world;
void main() {
	world = (modelMatrix * vec4(position, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const backdropFragment = `
uniform float amount;
// per shadow: sideways shift, strength, width
uniform vec3 follow[3];
in vec3 world;
out vec4 colour;
void main() {
	// where this view ray crosses the shadow plane, just behind the leaf
	vec3 ray = world - cameraPosition;
	vec2 at = world.xy + ray.xy * ((-0.4 - world.z) / ray.z);
	vec2 centre[3] = vec2[3](vec2(1680.0, 1105.0), vec2(1250.0, 1195.0), vec2(625.0, 1213.0));
	vec2 radius[3] = vec2[3](vec2(800.0, 190.0), vec2(520.0, 48.0), vec2(120.0, 20.0));
	float strength[3] = float[3](0.62, 0.6, 0.6);
	float s = 0.0;
	for (int i = 0; i < 3; i++) {
		vec2 c = vec2(centre[i].x - 1238.0, 742.0 - centre[i].y) / 200.0 + vec2(follow[i].x, 0.0);
		vec2 r = radius[i] / 200.0 * vec2(follow[i].z, 1.0);
		s += max(1.0 - length((at - c) / r), 0.0) * strength[i] * follow[i].y;
	}
	colour = vec4(vec3(min(1.06 - s * amount, 1.0)), 1.0);
}`;

export const screenVertex = `
void main() {
	gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const screenFragment = `
uniform sampler2D linear;
out vec4 colour;
void main() {
	vec3 c = clamp(texelFetch(linear, ivec2(gl_FragCoord.xy), 0).rgb, 0.0, 1.0);
	colour = vec4(mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, vec3(lessThan(c, vec3(0.0031308)))), 1.0);
}`;

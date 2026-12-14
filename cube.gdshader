shader_type spatial;
// One cube mesh for every instance; colour and fade come from the instance colour.
#include "res://srgb.gdshaderinc"
render_mode unshaded, blend_mix, depth_draw_always, cull_back;
varying vec3 p;
varying vec3 n;
void vertex() {
	p = VERTEX;
	n = NORMAL;
}
void fragment() {
	float face = n.y > 0.5 ? 1.08 : (n.z > 0.5 ? 0.88 : 0.74);
	vec3 a = abs(p);
	// distance to the two edges and to the middle line of the face we are on
	vec3 q = mix(a, vec3(0.0), step(vec3(0.5), abs(n)));
	float edge = max(q.x, max(q.y, q.z));
	vec3 m = mix(a, vec3(1.0), step(vec3(0.5), abs(n)));
	float mid = min(m.x, min(m.y, m.z));
	vec3 col = COLOR.rgb * face;
	if (mid < 0.018) col = mix(col, vec3(1.0), 0.25);
	if (edge > 0.465) col *= 0.72;
	ALBEDO = col;
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	// it also blends in sRGB: take the colour that, over the white paper, gives the linear blend
	float see = max(COLOR.a, 0.004);
	vec3 want = to_srgb(mix(vec3(1.0), min(col, vec3(1.0)), see));
	ALBEDO = clamp((want - (1.0 - see)) / see, 0.0, 1.0);
#endif
	ALPHA = COLOR.a;
}

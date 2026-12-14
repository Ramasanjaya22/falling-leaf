shader_type spatial;
// White paper with the three soft shadows of the Blender still; they follow the leaf and fade with it.
#include "res://srgb.gdshaderinc"
render_mode unshaded;
uniform float amount = 1.0;
// per shadow: sideways shift, strength, width
uniform vec3 follow[3];
void fragment() {
	// where this view ray crosses the shadow plane, just behind the leaf
	vec3 world = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 ray = world - INV_VIEW_MATRIX[3].xyz;
	vec2 at = world.xy + ray.xy * ((-0.4 - world.z) / ray.z);
	vec2 centre[3] = {vec2(1680.0, 1105.0), vec2(1250.0, 1195.0), vec2(625.0, 1213.0)};
	vec2 radius[3] = {vec2(800.0, 190.0), vec2(520.0, 48.0), vec2(120.0, 20.0)};
	float strength[3] = {0.62, 0.6, 0.6};
	float s = 0.0;
	for (int i = 0; i < 3; i++) {
		vec2 c = vec2(centre[i].x - 1238.0, 742.0 - centre[i].y) / 200.0 + vec2(follow[i].x, 0.0);
		vec2 r = radius[i] / 200.0 * vec2(follow[i].z, 1.0);
		s += max(1.0 - length((at - c) / r), 0.0) * strength[i] * follow[i].y;
	}
	ALBEDO = vec3(min(1.06 - s * amount, 1.0));
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	ALBEDO = to_srgb(ALBEDO);
#endif
}

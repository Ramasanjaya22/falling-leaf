shader_type spatial;
// Stands in for the Blender nodes: emission texture + dimmed diffuse, per-block dissolve.
#include "res://srgb.gdshaderinc"
render_mode unshaded, cull_disabled;
uniform sampler2D skin : source_color, filter_linear_mipmap_anisotropic;
// one texel per block: r = present, g = paleness (about to leave / just restored)
uniform sampler2D state : filter_nearest, repeat_disable;
varying flat float block;
varying vec3 n;
void vertex() {
	block = CUSTOM0.r;
	n = (MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz;   // the light stays put while the leaf turns
}
void fragment() {
	vec4 s = texelFetch(state, ivec2(int(block + 0.5), 0), 0);
	if (s.r < 0.5) discard;
	vec3 tex = texture(skin, UV).rgb;
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	tex = to_linear(tex);
#endif
	vec3 nn = normalize(FRONT_FACING ? n : -n);
	float sun = max(dot(nn, normalize(vec3(0.23, 0.73, 0.64))), 0.0);
	vec3 lit = tex * (0.82 + 0.45 * (0.35 + 0.83 * sun));
	ALBEDO = mix(lit, vec3(0.72, 0.82, 0.55), s.g * 0.75);
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	ALBEDO = to_srgb(min(ALBEDO, vec3(1.0)));
#endif
}

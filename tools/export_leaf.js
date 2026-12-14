// Run with: ba --session daun script - < tools/export_leaf.js
// Exports only the leaf mesh (no materials) from the read-only source .blend.
// Set the two paths to where the model and this project are on your machine.
const BLEND = 'leaf.blend';
const OUT = 'assets/leaf.glb';
await ba.session.open({path: BLEND});
for (const o of D.objects) o.select_set(o.name === 'Leaf');
bpy.ops.export_scene.gltf({filepath: OUT,
  export_format: 'GLB', use_selection: true, export_materials: 'NONE', export_apply: true});
const me = D.objects.get('Leaf').data;
return {verts: me.vertices.length, faces: me.polygons.length};

# Writes what the web version needs from the running Godot scene: the cut leaf, one record per patch,
# the UI font and the leaf texture. Run through tools/bake_web.sh.
extends SceneTree


func _initialize() -> void:
	var main: Node = load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	var out := "res://web/assets/"
	var arrays: Array = main.leaf.mesh.surface_get_arrays(0)
	var v: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var n: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var uv: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
	var id: PackedFloat32Array = arrays[Mesh.ARRAY_CUSTOM0]

	# 16 bytes a vertex: position (1/4000 unit), patch, normal, uv
	var seen := {}
	var vertices := StreamPeerBuffer.new()
	var indices := PackedInt32Array()
	for i in v.size():
		var record := StreamPeerBuffer.new()
		for k in 3:
			record.put_16(roundi(v[i][k] * 4000.0))
		record.put_u16(int(id[i]))
		for k in 3:
			record.put_8(roundi(n[i][k] * 127.0))
		record.put_8(0)
		record.put_u16(roundi(clampf(uv[i].x, 0, 1) * 65535.0))
		record.put_u16(roundi(clampf(uv[i].y, 0, 1) * 65535.0))
		var key := record.data_array.hex_encode()
		if not seen.has(key):
			seen[key] = seen.size()
			vertices.put_data(record.data_array)
		indices.append(seen[key])
	assert(seen.size() < 65536)

	var file := FileAccess.open(out + "mesh.bin", FileAccess.WRITE)
	file.store_32(main.blocks.size())
	file.store_32(seen.size())
	file.store_32(indices.size())
	file.store_32(0)
	file.store_double(main.total_area)
	for k in 3:
		file.store_double(main.pivot[k])
	for block in main.blocks:
		for value in [block.home.x, block.home.y, block.home.z, block.along, block.area,
				block.colour.r, block.colour.g, block.colour.b]:
			file.store_double(value)
	file.store_buffer(vertices.data_array)
	for i in range(0, indices.size(), 3):   # Godot's front faces are clockwise, WebGL's are not
		file.store_16(indices[i])
		file.store_16(indices[i + 2])
		file.store_16(indices[i + 1])
	file.close()

	var font: FontFile = ThemeDB.fallback_font
	FileAccess.open(out + "font.woff2", FileAccess.WRITE).store_buffer(font.data)

	var image := Image.load_from_file(ProjectSettings.globalize_path("res://assets/leaf.png"))
	image.fix_alpha_edges()
	image.convert(Image.FORMAT_RGB8)
	image.save_webp(out + "leaf.webp", true, 0.86)

	# reference numbers for the web's copy of Godot's random generator
	var rng := RandomNumberGenerator.new()
	rng.seed = 1
	var numbers := []
	for i in 4:
		numbers.append(rng.randf())
		numbers.append(rng.randf_range(-1.2, 2.8))
	print("rng seed 1: ", numbers)
	print("patches=%d vertices=%d triangles=%d font=%s" % [main.blocks.size(), seen.size(), indices.size() / 3, font.data.slice(0, 4).get_string_from_ascii()])
	main.piano.stop_all()
	OS.delay_msec(200)
	quit()

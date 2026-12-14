extends Node3D
# Falling Leaf: the leaf lets go of small cubes, tip first. Sweep the ring over a cube to send it home.
# One scene: the menu is a close view of the same leaf that the round is played on.

const Piano := preload("res://piano.gd")
const UI := preload("res://ui.gd")

# leaf image space, as in the Blender build script
const IMG_W := 2476.0
const IMG_H := 1484.0
const PX := 200.0

# pacing: tuned for calm
const PATCHES := 336
const GRID_PX := 32.0       # cut size before the smallest pieces are joined up to PATCHES
const FIRST_LEAVE := 3.5    # seconds after Play (the camera needs 2.5 of them)
const LAST_LEAVE := 85.0
const ACCEL := 1.6          # patches gone by time t grows like t^ACCEL
const LIFE_EARLY := 5.0
const LIFE_LATE := 3.5
const WARN := 1.2           # a patch turns pale this long before leaving
const RETURN_TIME := 0.7
# playing again: the leaf comes apart into cubes tip first, then snaps back together stem first
const REBUILD_TIME := 4.2
const BREAK_FLIGHT := 0.9   # one cube on its way out
const BUILD_FROM := 2.1     # the stem starts back once everything is out
const BUILD_FLIGHT := 0.85
const MENU_LEAD := 1.0      # from the close-up the camera first pulls back
# camera: a long lens, everything driven through critically damped springs
const LENS := 18.0          # horizontal field of view, degrees
const SPRING := 1.6         # menu to round takes about 2.5 s
const MENU_WIDTH := 6.0
# the leaf itself: slow sines whose periods do not line up, as [degrees or units, seconds, phase]
const LEAF_YAW := [[14.0, 45.0, 0.0], [6.0, 29.0, 2.1]]
const LEAF_REST := -3.0      # centre of the yaw: the stem turns jagged sooner on the positive side
const LEAF_PITCH := [[3.0, 23.0, 1.0]]
const LEAF_ROLL := [[2.0, 31.0, 4.0], [0.8, 17.0, 0.5]]
const LEAF_FLOAT := [[0.07, 11.0, 0.0], [0.035, 7.3, 1.7]]
const CALM := 0.25          # key C: what is left of the motion
const CUBE_Z := 2.0         # free cubes fly in front of the turning leaf
const CUBE_FIT := 0.945     # = 1 - CUBE_Z / camera distance at FRAME_W: nearer cubes would look pushed outwards
const FRAME_W := 12.38      # world width of the reference render
const RIB_FROM := Vector2(-3.19, -2.28)
const RIB_TO := Vector2(3.06, 0.61)

enum {ON_LEAF, FLYING, RETURNING, SAVED, LOST, LOOSE}
enum {MENU, PLAY, PAUSE, END, REBUILD}

# cubes already drawn in the source artwork: u, v, width, colour, opacity
const CLUSTER := [
	[2115, 292, 122, "e9e1d9", 1.0], [2299, 347, 54, "94b483", 1.0], [2210, 431, 72, "e6ded6", 1.0], [2232, 608, 72, "bdc68d", 1.0],
	[2140, 660, 40, "c2c894", 1.0], [1981, 862, 49, "cdd1bb", 1.0], [1940, 348, 127, "e8e6df", 0.45], [1855, 385, 108, "cfdccb", 0.45],
	[1985, 385, 127, "d8cfae", 0.9], [1915, 405, 147, "a8c888", 1.0], [1845, 420, 114, "bcd0b8", 0.7], [2040, 412, 121, "e9e4da", 0.45],
	[1780, 475, 114, "c2d4bf", 0.55], [1858, 515, 145, "93bf68", 1.0], [1968, 500, 142, "bfc7ae", 1.0], [2050, 528, 152, "d2ccc2", 1.0],
	[1795, 620, 147, "7fab45", 1.0], [1905, 612, 140, "95b869", 1.0], [1998, 640, 137, "cfd2bd", 1.0], [1728, 655, 117, "8fb85a", 0.65],
	[1975, 728, 104, "d8d3c6", 0.75], [1895, 742, 107, "c6bb86", 1.0], [1812, 765, 132, "b9bf74", 0.95], [1812, 840, 117, "b6b87c", 0.9],
	[1868, 852, 97, "d9d5cc", 0.75], [1762, 948, 117, "a9ad6e", 0.8]]

var blocks: Array[Dictionary] = []
var total_area := 0.0
var saved_area := 0.0
var mode := MENU
var time := 0.0        # everything that moves; stands still on pause
var clock := 0.0       # seconds into the round
var mode_time := 0.0
var cluster_time := 0.0
var played := false   # a round has been started before: the next one rebuilds the leaf first
var lead := 0.0       # wait before the break-up starts
var rng := RandomNumberGenerator.new()
var pointer := Vector2(1200, 700)
var last_pointer := Vector2(1200, 700)
# camera springs: name -> [value, velocity]
var cam := {}
var calm := false
var motion := [1.0, 0.0]        # spring: how much the camera moves
var leaf_motion := [1.0, 0.0]   # spring: how much the leaf moves
var front := [Vector3.ZERO, Vector3.ZERO]   # spring: where cubes are letting go
var leaf: MeshInstance3D
var pivot := Vector3.ZERO
var outline := PackedVector3Array()   # leaf vertices, for the on-screen check
var margin_leaf := INF
var margin_cube := INF
var peak_turn := 0.0
var turn_basis := Basis.IDENTITY
var turn_time := -1.0

var camera: Camera3D
var state_image: Image
var state_texture: ImageTexture
var shadow_material: ShaderMaterial
var cubes: MultiMesh
var ui: UI
var piano: Piano

# replay harness
var seed_value := OS.get_environment("DAUN_SEED").to_int() if OS.has_environment("DAUN_SEED") else 1
var pointer_mode := OS.get_environment("DAUN_POINTER")   # "" mouse, "bot", "none" or "frame:x,y;..." (0..1 of the window)
var events := OS.get_environment("DAUN_EVENTS")          # "90:play,400:pause,460:resume,500:mute,3000:restart,5000:menu,5100:click@180/345,5200:key@Escape"
var shot_frames := OS.get_environment("DAUN_SHOTS")      # "60,900,end" (end = a few seconds into the end screen)
var out_dir := OS.get_environment("DAUN_OUT")
var quit_frame := OS.get_environment("DAUN_QUIT").to_int()
var bot := (OS.get_environment("DAUN_BOT") if OS.has_environment("DAUN_BOT") else "450,0.6").split(",")
var frame := 0
var path_points: Array = []
var frame_ms: Array[float] = []
var gpu_ms: Array[float] = []
var cpu_start := 0.0
var usec_start := 0
var last_usec := 0
var peak_flying := 0


func _ready() -> void:
	for point in pointer_mode.split(";", false):
		if ":" in point:
			var parts := point.split(":")
			var xy := parts[1].split(",")
			path_points.append([parts[0].to_int(), Vector2(xy[0].to_float(), xy[1].to_float())])
	if quit_frame > 0:
		RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	_build_scene()
	_build_leaf()
	ui = UI.new()
	add_child(ui)
	ui.pressed.connect(_act)
	piano = Piano.new()
	add_child(piano)
	_reset_round()
	_move_leaf(0.0)
	var goal := _camera_goal()
	for key in goal:
		cam[key] = [goal[key], goal[key] * 0.0]
	_apply_camera()


func _build_scene() -> void:
	camera = Camera3D.new()
	camera.keep_aspect = Camera3D.KEEP_WIDTH
	camera.fov = LENS
	add_child(camera)

	var backdrop := MeshInstance3D.new()
	var quad := QuadMesh.new()
	quad.size = Vector2(60, 40)
	backdrop.mesh = quad
	backdrop.position.z = -6.0   # behind the turning leaf; the shader puts the shadows back on their old plane
	shadow_material = ShaderMaterial.new()
	shadow_material.shader = preload("res://backdrop.gdshader")
	backdrop.material_override = shadow_material
	add_child(backdrop)

	cubes = MultiMesh.new()
	cubes.transform_format = MultiMesh.TRANSFORM_3D
	cubes.use_colors = true
	var box := BoxMesh.new()
	var material := ShaderMaterial.new()
	material.shader = preload("res://cube.gdshader")
	box.material = material
	cubes.mesh = box
	cubes.instance_count = 512
	cubes.visible_instance_count = 0
	var holder := MultiMeshInstance3D.new()
	holder.multimesh = cubes
	holder.custom_aabb = AABB(Vector3(-10, -6, -3), Vector3(20, 12, 8))
	add_child(holder)


# Cut the exported leaf mesh into PATCHES pieces: CUSTOM0 of each vertex holds its patch number.
func _build_leaf() -> void:
	var source: Node = preload("res://assets/leaf.glb").instantiate()
	var mesh: Mesh = (source.find_children("*", "MeshInstance3D", true, false)[0] as MeshInstance3D).mesh
	var arrays := mesh.surface_get_arrays(0)
	source.free()
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]

	var cells := {}
	for t in range(0, indices.size(), 3):
		var a := indices[t]
		var b := indices[t + 1]
		var c := indices[t + 2]
		var uv := (uvs[a] + uvs[b] + uvs[c]) / 3.0 * Vector2(IMG_W, IMG_H)
		var key := Vector2i((uv / GRID_PX).floor())
		var area := (vertices[b] - vertices[a]).cross(vertices[c] - vertices[a]).length() / 2.0
		if not cells.has(key):
			cells[key] = {tris = [], area = 0.0, sum = Vector3.ZERO, uv = Vector2.ZERO}
		var cell: Dictionary = cells[key]
		cell.tris.append(t)
		cell.area += area
		cell.sum += (vertices[a] + vertices[b] + vertices[c]) / 3.0 * area
		cell.uv += uv * area

	# join the smallest piece (outline slivers, the thin stem) to its nearest neighbour
	var pieces: Array = cells.values()
	while pieces.size() > PATCHES:
		var small := 0
		for i in pieces.size():
			if pieces[i].area < pieces[small].area:
				small = i
		var piece: Dictionary = pieces.pop_at(small)
		var centre: Vector3 = piece.sum / piece.area
		var best: Dictionary = pieces[0]
		var best_d := INF
		for other in pieces:
			var d: float = centre.distance_squared_to(other.sum / other.area)
			if d < best_d:
				best_d = d
				best = other
		best.tris.append_array(piece.tris)
		best.area += piece.area
		best.sum += piece.sum
		best.uv += piece.uv

	var image: Image = preload("res://assets/leaf.png").get_image()
	if image.is_compressed():
		image.decompress()
	var out_v := PackedVector3Array()
	var out_n := PackedVector3Array()
	var out_uv := PackedVector2Array()
	var out_id := PackedFloat32Array()
	for id in pieces.size():
		var cell: Dictionary = pieces[id]
		for t in cell.tris:
			for k in 3:
				var i := indices[t + k]
				out_v.append(vertices[i])
				out_n.append(normals[i])
				out_uv.append(uvs[i])
				out_id.append(id)
		var uv: Vector2 = cell.uv / cell.area
		var colour := Color(0, 0, 0)
		for dx in [-10, 0, 10]:
			for dy in [-10, 0, 10]:
				var pixel := (uv + Vector2(dx, dy)) / Vector2(IMG_W, IMG_H) * Vector2(image.get_size())
				colour += image.get_pixelv(Vector2i(pixel).clamp(Vector2i.ZERO, image.get_size() - Vector2i.ONE)) / 9.0
		blocks.append({home = cell.sum / cell.area, along = clampf((uv.x - 590.0) / 1290.0, 0, 1),
			area = cell.area, colour = colour.srgb_to_linear(), flash = 0.0, state = ON_LEAF})
		total_area += cell.area

	var new_arrays := []
	new_arrays.resize(Mesh.ARRAY_MAX)
	new_arrays[Mesh.ARRAY_VERTEX] = out_v
	new_arrays[Mesh.ARRAY_NORMAL] = out_n
	new_arrays[Mesh.ARRAY_TEX_UV] = out_uv
	new_arrays[Mesh.ARRAY_CUSTOM0] = out_id
	var leaf_mesh := ArrayMesh.new()
	leaf_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, new_arrays, [], {},
		Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	state_image = Image.create_empty(blocks.size(), 1, false, Image.FORMAT_RG8)
	state_texture = ImageTexture.create_from_image(state_image)
	var material := ShaderMaterial.new()
	material.shader = preload("res://leaf.gdshader")
	material.set_shader_parameter("skin", preload("res://assets/leaf.png"))
	material.set_shader_parameter("state", state_texture)
	leaf = MeshInstance3D.new()
	leaf.mesh = leaf_mesh
	leaf.material_override = material
	add_child(leaf)
	for block in blocks:
		pivot += (block.home as Vector3) * block.area / total_area
	for i in range(0, out_v.size(), 3):
		outline.append(out_v[i])


# A whole leaf again, with a fresh plan of what leaves when (the same every time: fixed seed).
func _reset_round() -> void:
	rng.seed = seed_value
	clock = 0.0
	saved_area = 0.0
	var order := range(blocks.size())
	for block in blocks:
		block.order = 1.0 - block.along + rng.randf_range(-0.05, 0.05)
	order.sort_custom(func(a, b): return blocks[a].order < blocks[b].order)
	for i in order.size():
		var block: Dictionary = blocks[order[i]]
		var rank: float = (i + 0.5) / order.size()
		# patches that were away come back softly
		block.flash = 1.0 if block.state != ON_LEAF and block.state != SAVED else block.flash
		block.leave = FIRST_LEAVE + (LAST_LEAVE - FIRST_LEAVE) * pow(rank, 1.0 / ACCEL)
		block.life = lerpf(LIFE_EARLY, LIFE_LATE, smoothstep(0.6, 1.0, rank))
		block.state = ON_LEAF
		block.age = 0.0
		block.pos = block.home
		# where it drifts to: away from the midrib (above goes up, below goes down), never off screen
		var home := Vector2(block.home.x, block.home.y)
		var above := (RIB_TO - RIB_FROM).cross(home - RIB_FROM) > 0.0
		var angle := deg_to_rad(rng.randf_range(35, 150) if above else rng.randf_range(-85, 5))
		var target := home + Vector2.from_angle(angle) * rng.randf_range(1.2, 2.8)
		target = target.clamp(Vector2(-5.2, -3.1), Vector2(5.5, 2.9)) * CUBE_FIT
		block.target = Vector3(target.x, target.y, CUBE_Z + i * 0.001)
		block.spin = Vector3(rng.randf_range(-0.4, 0.4), rng.randf_range(-0.6, 0.6), rng.randf_range(-0.4, 0.4))


func _set_mode(next: int) -> void:
	print("mode=%s frame=%d clock=%.2f saved=%.1f%%" % [["menu", "play", "pause", "end", "rebuild"][next], frame, clock, _percent()])
	if next != PAUSE and mode != PAUSE:
		mode_time = 0.0
	mode = next
	Input.mouse_mode = Input.MOUSE_MODE_HIDDEN if (mode == PLAY or mode == REBUILD) and pointer_mode == "" else Input.MOUSE_MODE_VISIBLE


func _act(action: String) -> void:
	match action:
		"play", "restart":
			# a second press while the leaf is rebuilding skips to the whole leaf
			if mode == REBUILD:
				piano.hush()
				_round_start()
				return
			if mode == PAUSE:
				mode = PLAY
			cluster_time = 0.0 if mode == MENU else -1.0
			if played:
				_rebuild_start()
			else:
				_round_start()
		"pause":
			if mode == PLAY:
				_set_mode(PAUSE)
				ui.show_screen(ui.pause)
		"resume":
			if mode == PAUSE:
				_set_mode(PLAY)
				ui.show_screen(null)
		"menu":
			if mode == PAUSE:
				mode = PLAY
			_reset_round()
			_set_mode(MENU)
			ui.show_screen(ui.menu)
		"mute":
			piano.toggle_mute()
			print("mute=%s" % AudioServer.is_bus_mute(0))
		"quit":
			get_tree().quit()


func _round_start() -> void:
	# cubes still in the air when the player skips ahead settle with a soft glow
	for block in blocks:
		if block.state == LOOSE:
			block.state = ON_LEAF
			block.flash = 0.35
	_reset_round()
	played = true
	_set_mode(PLAY)
	ui.show_screen(null)
	print("round start: patches=%d seed=%d" % [blocks.size(), seed_value])


# Plan the break-up from the leaf as it is now: what is still on it, in the air, or already lost.
func _rebuild_start() -> void:
	lead = MENU_LEAD if mode == MENU else 0.0
	rng.seed = seed_value + 1
	var centre := Vector2(pivot.x, pivot.y)
	for block in blocks:
		block.was = block.state
		block.from = block.pos
		block.go = (1.0 - block.along) * 1.1 + rng.randf_range(0.0, 0.08)
		block.back = BUILD_FROM + block.along * 1.1 + rng.randf_range(0.0, 0.08)
		var home := Vector2(block.home.x, block.home.y)
		var out := centre + (home - centre) * rng.randf_range(1.3, 1.9)
		out += Vector2(rng.randf_range(-1.6, 1.6), rng.randf_range(-1.2, 1.2))
		var spare := Vector2(rng.randf(), rng.randf()) * 0.8   # so the far ones do not line up on the clamp
		out = out.clamp(Vector2(-5.4, -3.1) + spare, Vector2(5.6, 3.0) - spare)
		var depth := rng.randf_range(0.2, 2.5)
		out *= 1.0 - depth / 39.0   # 39 = camera distance: nearer cubes would look pushed outwards
		block.scatter = Vector3(out.x, out.y, depth)
	_set_mode(REBUILD)
	ui.show_screen(null)
	piano.apart_and_back(lead, BUILD_FROM)


func _rebuild() -> void:
	var t := mode_time - lead
	for id in blocks.size():
		var block: Dictionary = blocks[id]
		var home: Vector3 = leaf.transform * (block.home as Vector3)
		var attached: bool = block.was == ON_LEAF or block.was == SAVED
		var scatter: Vector3 = block.scatter + Vector3(0, 0.05 * sin(time * 1.7 + id), 0)
		var loose := 1.0   # 0 = part of the leaf, 1 = drifting free
		var alpha := 1.0
		if t >= block.back:
			var k := smoothstep(0.0, 1.0, (t - block.back) / BUILD_FLIGHT)
			if k >= 1.0:
				if block.state != ON_LEAF:
					block.state = ON_LEAF
					block.flash = 0.35
				continue
			block.pos = scatter.lerp(home + Vector3(0, 0, 0.05), k)
			loose = 1.0 - k
		elif attached:
			if t < block.go:
				continue
			loose = 1.0 - pow(1.0 - minf((t - block.go) / BREAK_FLIGHT, 1.0), 2.0)
			block.pos = (home + Vector3(0, 0, 0.05)).lerp(scatter, loose)
		elif block.was == LOST:
			block.pos = scatter
			alpha = smoothstep(0.0, BREAK_FLIGHT, t - block.go)
		else:   # in the air when the player asked again
			block.pos = (block.from as Vector3).lerp(scatter, smoothstep(0.0, 1.2, t))
		block.state = LOOSE
		var angles := Vector3(0.3, 0.74, 0.0) + (block.spin as Vector3) * sin(time * 0.9 + id)
		block.basis = leaf.basis.slerp(Basis.from_euler(angles), loose)
		block.size = clampf(sqrt(block.area) * 1.3, 0.2, 0.34) * lerpf(0.75, 0.9, loose)
		block.alpha = alpha
	if t >= REBUILD_TIME:
		_round_start()


# a click also skips the rebuild (the menu buttons are gone by then)
func _unhandled_input(event: InputEvent) -> void:
	if mode == REBUILD and event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		_act("restart")


func _unhandled_key_input(event: InputEvent) -> void:
	if not event.is_pressed() or event.is_echo():
		return
	match (event as InputEventKey).keycode:
		KEY_R:
			if mode != MENU:
				_act("restart")
		KEY_ESCAPE:
			_act("resume" if mode == PAUSE else "pause")
		KEY_M:
			_act("mute")
		KEY_C:
			calm = not calm
			print("calm=%s" % calm)


func _process(delta: float) -> void:
	var usec := Time.get_ticks_usec()
	if last_usec > 0 and quit_frame > 0:   # measurements, harness only: they would grow without end
		frame_ms.append((usec - last_usec) / 1000.0)
		gpu_ms.append(RenderingServer.viewport_get_measured_render_time_gpu(get_viewport().get_viewport_rid()))
	last_usec = usec
	frame += 1
	# load is measured from the second second on, after loading and shader warm-up
	if frame == 60:
		cpu_start = _cpu_seconds()
		usec_start = usec
	for event in events.split(",", false):
		if event.get_slice(":", 0).to_int() == frame:
			var action: String = event.get_slice(":", 1)
			if action.begins_with("click@"):
				_click(Vector2(action.substr(6).get_slice("/", 0).to_float(), action.get_slice("/", 1).to_float()))
			elif action.begins_with("key@"):
				var key := InputEventKey.new()
				key.keycode = OS.find_keycode_from_string(action.substr(4))
				key.pressed = true
				get_viewport().push_input(key)
			else:
				_act(action)
	if mode != PAUSE:
		time += delta
		mode_time += delta
		_move_leaf(delta)
		_move_camera(delta)
	_move_pointer(delta)
	if mode == PLAY:
		clock += delta
		_step(delta)
	elif mode == REBUILD:
		_rebuild()
	_draw_world()
	_harness()


# a real left click through the engine input path, so the harness also exercises the buttons
func _click(at: Vector2) -> void:
	var move := InputEventMouseMotion.new()
	move.position = at
	get_viewport().push_input(move)
	for down in [true, false]:
		var press := InputEventMouseButton.new()
		press.button_index = MOUSE_BUTTON_LEFT
		press.pressed = down
		press.position = at
		get_viewport().push_input(press)


# One step of a critically damped spring on [value, velocity]: never overshoots, never snaps.
func _spring(s: Array, goal: Variant, w: float, delta: float) -> void:
	var off: Variant = s[0] - goal
	var push: Variant = s[1] + off * w
	var fade := exp(-w * delta)
	s[0] = goal + (off + push * delta) * fade
	s[1] = (s[1] - push * (w * delta)) * fade


func _sines(waves: Array) -> float:
	var sum := 0.0
	for wave in waves:
		sum += wave[0] * sin(TAU * time / wave[1] + wave[2])
	return sum


# The leaf turns, nods and floats about its own centre. It rests more on the end screen, where the camera orbits.
func _move_leaf(delta: float) -> void:
	var still := CALM if calm else 1.0
	_spring(motion, still, 0.5, delta)
	_spring(leaf_motion, still * (0.35 if mode == END else 1.0), 0.2, delta)
	var k: float = leaf_motion[0]
	var basis := Basis.from_euler(Vector3(deg_to_rad(_sines(LEAF_PITCH)), deg_to_rad(LEAF_REST + _sines(LEAF_YAW)),
		deg_to_rad(_sines(LEAF_ROLL))) * k)
	# turn speed for the report, over one-second steps (single frames are too small to measure)
	if time - turn_time >= 1.0:
		if turn_time >= 0.0:
			var turned := Quaternion(turn_basis).angle_to(Quaternion(basis))
			peak_turn = maxf(peak_turn, rad_to_deg(turned) / (time - turn_time))
		turn_basis = basis
		turn_time = time
	leaf.transform = Transform3D(basis, pivot - basis * pivot + Vector3.UP * _sines(LEAF_FLOAT) * k)


# Where the camera wants to be. Menu: close, drifting along the midrib. Round: wide, then a dolly toward
# the place that is letting go, then wider again. End: a slow reveal and orbit.
func _camera_goal() -> Dictionary:
	var k: float = motion[0]
	var goal := {focus = Vector3.ZERO, width = FRAME_W, yaw = 0.0, pitch = 0.0}
	match mode:
		MENU:
			var rib := Vector3(RIB_TO.x - RIB_FROM.x, RIB_TO.y - RIB_FROM.y, 0).normalized()
			goal.focus = leaf.transform * (Vector3(0.55, 0.3, 0.0) + rib * 1.1 * k * sin(time * 0.11))
			goal.width = MENU_WIDTH + 0.3 * k * sin(time * 0.083)
			goal.yaw = deg_to_rad(5) * k * sin(time * 0.13)
		REBUILD:
			# pull back a little while the leaf is apart, settle again as it closes
			var t := mode_time - lead
			goal.width = FRAME_W * (1.0 + (0.08 if t < BUILD_FROM + 0.6 else 0.0) * k)
			goal.yaw = deg_to_rad(4) * k * sin(PI * clampf(t / REBUILD_TIME, 0.0, 1.0))
		PLAY, PAUSE:
			var middle := smoothstep(16.0, 34.0, clock) * (1.0 - smoothstep(58.0, 74.0, clock))
			var late := smoothstep(58.0, 74.0, clock)
			goal.focus = (front[0] as Vector3) * Vector3(0.4, 0.25, 0.0) * middle * k
			goal.width = FRAME_W * (1.0 + (-0.055 * middle + 0.03 * late) * k)
			goal.yaw = deg_to_rad(3) * k * sin(mode_time * 0.11)
		END:
			goal.width = FRAME_W * (1.0 + k * (-0.1 + 0.13 * smoothstep(0.0, 14.0, mode_time)))
			goal.yaw = deg_to_rad(16) * k * sin(mode_time * 0.12)
			goal.pitch = -0.04 * k * (1.0 - cos(mode_time * 0.12))
	return goal


# The smoothed centre of everything that lets go around now: it glides, it never chases one cube.
func _move_front(delta: float) -> void:
	var sum := Vector3.ZERO
	var weight := 0.0
	for block in blocks:
		var near: float = maxf(1.0 - absf(block.leave - clock) / 7.0, 0.0) * block.area
		sum += (block.home as Vector3) * near
		weight += near
	if weight > 0.0:
		_spring(front, leaf.transform * (sum / weight), 0.4, delta)


func _move_camera(delta: float) -> void:
	_move_front(delta)
	var goal := _camera_goal()
	for key in goal:
		_spring(cam[key], goal[key], SPRING, delta)
	_apply_camera()


# `width` is what fits across the screen at the leaf's depth: zooming is a dolly, the lens stays.
func _apply_camera() -> void:
	var basis := Basis.from_euler(Vector3(cam.pitch[0], cam.yaw[0], 0))
	var distance: float = cam.width[0] / 2.0 / tan(deg_to_rad(LENS) / 2.0)
	camera.transform = Transform3D(basis, (cam.focus[0] as Vector3) + basis.z * distance)


# Pointer positions are pixels of the 1600x960 canvas; hits are tested on screen, so any camera angle works.
func _move_pointer(delta: float) -> void:
	var view := get_viewport().get_visible_rect().size
	last_pointer = pointer
	if pointer_mode == "":
		pointer = get_viewport().get_mouse_position()
	elif pointer_mode == "bot":
		if mode == PLAY:
			_bot(delta)
	elif not path_points.is_empty():
		var point: Vector2 = path_points[0][1]
		for i in path_points.size() - 1:
			var a: Array = path_points[i]
			var b: Array = path_points[i + 1]
			if frame >= a[0]:
				point = (a[1] as Vector2).lerp(b[1], clampf(float(frame - a[0]) / maxi(b[0] - a[0], 1), 0, 1))
		pointer = point * view


# A stand-in for a player: notices a cube after `reaction` seconds, moves at most `speed` px a second,
# goes for the nearest one it can still reach. DAUN_BOT="speed,reaction" changes it.
func _bot(delta: float) -> void:
	var speed := bot[0].to_float()
	var reaction := bot[1].to_float()
	var best := Vector2.INF
	var best_d := INF
	for block in blocks:
		if block.state != FLYING or block.age < reaction:
			continue
		var at := camera.unproject_position(block.pos)
		var d := pointer.distance_to(at)
		if d < best_d and (d - UI.RADIUS) / speed < block.life * 0.9 - block.age:
			best_d = d
			best = at
	if best != Vector2.INF:
		pointer = pointer.move_toward(best, minf(speed, best_d * 4.0 + 40.0) * delta)


func _step(delta: float) -> void:
	var busy := false
	var flying := 0
	for block in blocks:
		match block.state:
			ON_LEAF:
				busy = true
				block.flash = maxf(block.flash - delta, clampf(1.0 - (block.leave - clock) / WARN, 0, 1))
				if clock >= block.leave:
					block.state = FLYING
					block.age = 0.0
					block.pos = leaf.transform * (block.home as Vector3)
			FLYING:
				busy = true
				flying += 1
				block.age += delta
				var out := 1.0 - pow(1.0 - minf(block.age / 3.0, 1.0), 2.0)
				# it starts on the moving leaf and lets go of it as it drifts out
				var home: Vector3 = leaf.transform * (block.home as Vector3)
				block.pos = home.lerp(block.target, out)
				block.pos.y += 0.05 * block.age + 0.04 * sin(block.age * 2.2 + block.spin.x * 8.0)
				block.pos.z = lerpf(home.z + 0.2, block.target.z, smoothstep(0.0, 0.8, block.age))
				var at := camera.unproject_position(block.pos)
				var near := Geometry2D.get_closest_point_to_segment(at, last_pointer, pointer)
				if block.age > 0.25 and block.age < block.life * 0.93 and at.distance_to(near) <= UI.RADIUS:
					block.state = RETURNING
					block.from = block.pos
					block.age = 0.0
					saved_area += block.area
					piano.caught()
				elif block.age >= block.life:
					block.state = LOST
					piano.lost()
			RETURNING:
				busy = true
				block.age += delta
				var k := smoothstep(0.0, 1.0, block.age / RETURN_TIME)
				var home: Vector3 = leaf.transform * (block.home as Vector3)
				block.pos = (block.from as Vector3).lerp(home, k)
				block.pos.y += 0.35 * sin(k * PI)
				block.pos.z = lerpf(block.from.z, home.z + 0.1, k)
				if block.age >= RETURN_TIME:
					block.state = SAVED
					block.flash = 1.0
					piano.returned()
			SAVED:
				block.flash = maxf(block.flash - delta * 1.2, 0.0)
	peak_flying = maxi(peak_flying, flying)
	if not busy:
		_set_mode(END)
		ui.show_end(_percent())
		piano.cadence()
		print("round over: t=%.2f saved=%.1f%% peak_flying=%d" % [clock, _percent(), peak_flying])


func _percent() -> float:
	return 100.0 * saved_area / total_area


func _draw_world() -> void:
	var delta := get_process_delta_time()
	var count := 0
	var present := 0.0
	for id in blocks.size():
		var block: Dictionary = blocks[id]
		var here: bool = block.state == ON_LEAF or block.state == SAVED
		if mode != PLAY and mode != PAUSE and here:
			block.flash = maxf(block.flash - delta * 0.7, 0.0)
		state_image.set_pixel(id, 0, Color(1.0 if here else 0.0, block.flash, 0))
		if here:
			present += block.area
		if block.state == LOOSE:
			count = _cube(count, block.pos, block.basis, block.size, block.colour, block.alpha)
		if block.state != FLYING and block.state != RETURNING:
			continue
		var size := clampf(sqrt(block.area) * 1.3, 0.2, 0.34)
		var alpha := 1.0
		var turn := 1.0
		if block.state == FLYING:
			var t: float = block.age / block.life
			size *= 1.0 - 0.3 * t * t
			alpha = 1.0 - smoothstep(0.65, 1.0, t)
			turn = minf(block.age, 1.0)
		else:
			turn = 1.0 - block.age / RETURN_TIME
		var angles := (Vector3(0.3, 0.74, 0.0) + (block.spin as Vector3) * sin(block.age * 0.9)) * turn
		var basis := leaf.basis.slerp(Basis.from_euler(angles), clampf(turn, 0.0, 1.0))
		count = _cube(count, block.pos, basis, size, block.colour, alpha)
	count = _draw_cluster(count, delta)
	cubes.visible_instance_count = count
	state_texture.update(state_image)
	shadow_material.set_shader_parameter("amount", 0.05 + 0.95 * present / total_area)
	_move_shadows()
	ui.cursor.position = pointer
	ui.cursor.visible = mode == PLAY
	ui.percent.visible = mode == PLAY
	ui.percent.text = "%d%%" % roundi(_percent())


# Each ground shadow stays under its own part of the leaf: it follows the turn and fades as the part rises.
func _move_shadows() -> void:
	var shifts := PackedVector3Array()
	for at in [Vector3(2.21, -1.82, 0), Vector3(0.06, -2.27, 0), Vector3(-3.07, -2.36, 0)]:
		var now: Vector3 = leaf.transform * (at as Vector3)
		shifts.append(Vector3(now.x - at.x, clampf(1.0 - (now.y - at.y) * 0.9, 0.7, 1.15),
			Vector2(leaf.basis.x.x, leaf.basis.x.y).length()))
	shadow_material.set_shader_parameter("follow", shifts)


# The cubes painted into the artwork: they breathe off the tip on the menu and melt away once the round begins.
func _draw_cluster(count: int, delta: float) -> int:
	var melt := 1.0
	if mode != MENU:
		if cluster_time < 0.0:
			return count
		if mode != PAUSE:
			cluster_time += delta
		melt = 1.0 - smoothstep(0.8, 4.5, cluster_time)
		if melt <= 0.0:
			return count
	for i in CLUSTER.size():
		var c: Array = CLUSTER[i]
		var breath := 0.5 - 0.5 * cos(time * (0.45 + 0.04 * (i % 7)) + i * 2.4)
		var away := Vector2(1.0, 0.55).rotated(sin(i * 1.7) * 0.6) * (0.05 + 0.3 * (i % 5) / 4.0) * breath
		var at := Vector3((c[0] - 1238) / PX + away.x, (742 - c[1]) / PX + away.y, 0.45 + i * 0.002)
		var basis := leaf.basis * Basis.from_euler(Vector3(0.3, 0.74 + 0.15 * breath * sin(i), 0))
		count = _cube(count, leaf.transform * at, basis, c[2] / 1.414 / PX * melt, Color(c[3]).srgb_to_linear(), c[4] * melt * (1.0 - 0.35 * breath))
	return count


func _cube(i: int, at: Vector3, basis: Basis, size: float, colour: Color, alpha: float) -> int:
	cubes.set_instance_transform(i, Transform3D(basis.scaled_local(Vector3.ONE * size), at))
	cubes.set_instance_color(i, Color(colour.r, colour.g, colour.b, alpha))
	return i + 1


# How close, in pixels, the leaf and the free cubes ever come to the window edge (negative = cut off).
func _check_on_screen() -> void:
	var view := get_viewport().get_visible_rect().size
	if frame % 10 == 0:
		for vertex in outline:
			var at := camera.unproject_position(leaf.transform * vertex)
			margin_leaf = minf(margin_leaf, minf(minf(at.x, view.x - at.x), minf(at.y, view.y - at.y)))
	for block in blocks:
		if block.state == FLYING or block.state == RETURNING or block.state == LOOSE:
			var at := camera.unproject_position(block.pos)
			var half := camera.unproject_position(block.pos + camera.basis.x * 0.2).distance_to(at)
			margin_cube = minf(margin_cube, minf(minf(at.x, view.x - at.x), minf(at.y, view.y - at.y)) - half)


func _harness() -> void:
	if (mode == END or (mode == PLAY and mode_time > 3.0) or (mode == REBUILD and mode_time > lead)) and quit_frame > 0:
		_check_on_screen()
	var wanted := shot_frames.split(",", false)
	var tag := ""
	if str(frame) in wanted:
		tag = "%05d" % frame
	if mode == END and mode_time >= 4.0 and "end" in wanted:
		tag = "end"
	if tag != "":
		var taken := str(frame) if tag != "end" else "end"
		shot_frames = ",".join(Array(wanted).filter(func(s): return s != taken))
		_dump(tag)
	if quit_frame > 0 and frame == quit_frame:
		_report()
		piano.stop_all()
		# let the audio thread drop its playbacks before the engine shuts down
		OS.delay_msec(200)
		get_tree().quit()


func _dump(tag: String) -> void:
	await RenderingServer.frame_post_draw
	var path := out_dir.path_join("frame_%s.png" % tag)
	var error := get_viewport().get_texture().get_image().save_png(path)
	print("dump %s clock=%.2f saved=%.1f%% yaw=%.1f width=%.2f error=%d" % [path, clock, _percent(),
		rad_to_deg(leaf.basis.get_euler().y - cam.yaw[0]), cam.width[0], error])


# user + system time of this process, all threads (Linux, 100 ticks a second)
func _cpu_seconds() -> float:
	var file := FileAccess.open("/proc/self/stat", FileAccess.READ)
	if file == null:
		return 0.0
	var fields := file.get_line().get_slice(") ", 1).split(" ")
	return (fields[11].to_float() + fields[12].to_float()) / 100.0


func _report() -> void:
	print("motion: margin_px leaf=%.0f cubes=%.0f | leaf peak turn=%.2f deg/s" % [margin_leaf, margin_cube, peak_turn])
	if frame_ms.size() <= 60:
		return
	var wall := frame_ms.slice(60)
	var gpu := gpu_ms.slice(60)
	wall.sort()
	gpu.sort()
	var seconds := (Time.get_ticks_usec() - usec_start) / 1e6
	print("perf: frames=%d wall_ms median=%.2f p99=%.2f | gpu_ms median=%.2f p99=%.2f | cpu=%.0f%% of one core | %s" % [
		wall.size(), wall[wall.size() / 2], wall[int(wall.size() * 0.99)], gpu[gpu.size() / 2], gpu[int(gpu.size() * 0.99)],
		100.0 * (_cpu_seconds() - cpu_start) / seconds, RenderingServer.get_video_adapter_name()])

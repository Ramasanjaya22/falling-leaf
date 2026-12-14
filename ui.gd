extends CanvasLayer
# Title, pause and end screens, the small progress figure and the ring that follows the pointer.

signal pressed(action: String)

const INK := Color(0.16, 0.24, 0.1)
const RADIUS := 60.0   # catching radius in pixels of the 1600x960 canvas

var menu: Control
var pause: Control
var end: Control
var percent: Label
var end_title: Label
var end_text: Label
var cursor := Control.new()


func _ready() -> void:
	percent = _label(self, "", 26, Vector2(48, 36))
	percent.modulate.a = 0.55
	menu = _screen()
	_label(menu, "Falling Leaf", 96, Vector2(110, 110))
	_label(menu, "Sweep the cursor to bring the little cubes back to their leaf.", 24, Vector2(116, 240))
	_button(menu, "Begin", "play", Vector2(104, 310), 44)
	_button(menu, "Quit", "quit", Vector2(108, 388), 28)
	pause = _screen()
	_label(pause, "Paused", 64, Vector2(110, 110))
	_button(pause, "Resume", "resume", Vector2(104, 230), 36)
	_button(pause, "Menu", "menu", Vector2(106, 300), 30)
	end = _screen()
	end_title = _label(end, "", 64, Vector2(110, 90))
	end_text = _label(end, "", 28, Vector2(114, 180))
	_button(end, "Play again (R)", "restart", Vector2(104, 250), 32)
	_button(end, "Menu", "menu", Vector2(106, 310), 28)
	cursor.draw.connect(func():
		cursor.draw_arc(Vector2.ZERO, RADIUS, 0, TAU, 72, Color(INK, 0.28), 2.0, true)
		cursor.draw_circle(Vector2.ZERO, 3.0, Color(INK, 0.45), true, -1.0, true))
	add_child(cursor)
	show_screen(menu)


func _screen() -> Control:
	var screen := Control.new()
	screen.set_anchors_preset(Control.PRESET_FULL_RECT)
	screen.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(screen)
	return screen


func _label(parent: Node, text: String, size: int, at: Vector2) -> Label:
	var label := Label.new()
	label.text = text
	label.position = at
	label.add_theme_font_size_override("font_size", size)
	label.add_theme_color_override("font_color", INK)
	# a soft paper halo keeps words readable over the leaf
	label.add_theme_color_override("font_outline_color", Color(1, 1, 1, 0.75))
	label.add_theme_constant_override("outline_size", 8)
	parent.add_child(label)
	return label


func _button(parent: Node, text: String, action: String, at: Vector2, size: int) -> void:
	var button := Button.new()
	button.text = text
	button.flat = true
	button.position = at
	button.focus_mode = Control.FOCUS_NONE
	button.add_theme_font_size_override("font_size", size)
	for state in ["font_color", "font_focus_color"]:
		button.add_theme_color_override(state, INK)
	for state in ["font_hover_color", "font_pressed_color"]:
		button.add_theme_color_override(state, Color(0.45, 0.6, 0.2))
	button.add_theme_color_override("font_outline_color", Color(1, 1, 1, 0.75))
	button.add_theme_constant_override("outline_size", 8)
	button.pressed.connect(func(): pressed.emit(action))
	parent.add_child(button)


func show_screen(which: Control) -> void:
	for screen in [menu, pause, end]:
		screen.visible = screen == which
	if which != null:
		which.modulate.a = 0.0
		which.create_tween().tween_property(which, "modulate:a", 1.0, 0.8)


func show_end(saved: float) -> void:
	end_title.text = "%d%% of the leaf saved" % roundi(saved)
	if saved >= 85.0:
		end_text.text = "The leaf is almost whole. Thank you for looking after it."
	elif saved >= 55.0:
		end_text.text = "So much has come home. Take a slow breath."
	else:
		end_text.text = "Some of it drifted away, and that is all right."
	show_screen(end)

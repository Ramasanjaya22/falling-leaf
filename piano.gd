extends Node
# Real piano samples (see README). One voice for the background loop plus seven note voices.

const NOTES := {"C3": 48, "Ds3": 51, "Fs3": 54, "A3": 57, "C4": 60, "Ds4": 63, "Fs4": 66, "A4": 69, "C5": 72, "Ds5": 75, "Fs5": 78, "A5": 81}
# C major pentatonic; a run of catches walks up these phrases
const PHRASES := [[60, 62, 64, 67], [64, 67, 69, 72], [67, 69, 72, 74], [72, 69, 67, 64]]
const BGM_DB := 2.5
const CATCH_DB := -10.5

var samples := {}
var voices: Array[AudioStreamPlayer] = []
var bgm := AudioStreamPlayer.new()
var next_voice := 0
var streak := 0
var last_catch := -10.0
var last_lost := -10.0
var last_return := -10.0
var now := 0.0
var later: Array = []   # [time, midi, dB]


func _ready() -> void:
	var limiter := AudioEffectHardLimiter.new()
	limiter.ceiling_db = -9.0
	AudioServer.add_bus_effect(0, limiter)
	for n in NOTES:
		samples[NOTES[n]] = load("res://assets/audio/%s.ogg" % n)
	var loop: AudioStreamOggVorbis = load("res://assets/audio/bgm.ogg")
	loop.loop = true
	bgm.stream = loop
	bgm.volume_db = BGM_DB
	add_child(bgm)
	bgm.play()
	for i in 7:
		var voice := AudioStreamPlayer.new()
		add_child(voice)
		voices.append(voice)


func _process(delta: float) -> void:
	now += delta
	while not later.is_empty() and later[0][0] <= now:
		var n: Array = later.pop_front()
		_note(n[1], n[2])


func _note(midi: int, db: float) -> void:
	var base := 60
	for m in samples:
		if absi(m - midi) < absi(base - midi):
			base = m
	var voice := voices[next_voice]
	next_voice = (next_voice + 1) % voices.size()
	voice.stream = samples[base]
	voice.pitch_scale = pow(2.0, (midi - base) / 12.0)
	voice.volume_db = db
	voice.play()


func caught() -> void:
	streak = streak + 1 if now - last_catch < 2.0 else 0
	# many cubes in one sweep sound as one note
	if now - last_catch < 0.09:
		return
	last_catch = now
	var phrase: Array = PHRASES[(streak / 4) % PHRASES.size()]
	_note(phrase[streak % 4], CATCH_DB)


func returned() -> void:
	if now - last_return > 0.5:
		last_return = now
		_note([48, 52, 55, 57][(streak / 4) % 4], CATCH_DB - 7.0)


func lost() -> void:
	if now - last_lost > 3.0:
		last_lost = now
		_note(48, CATCH_DB - 18.0)


func cadence() -> void:
	var at := now + 0.4
	for n in [[0.0, 55], [0.0, 62], [0.7, 67], [1.6, 48], [1.6, 60], [1.95, 64], [2.3, 67], [2.8, 72]]:
		later.append([at + n[0], n[1], CATCH_DB - 1.0])


# Playing again: a soft phrase falls while the leaf comes apart and climbs while it is rebuilt.
func apart_and_back(lead: float, back: float) -> void:
	later.clear()
	for n in [[0.0, 72], [0.3, 69], [0.6, 67], [0.95, 64], [1.3, 62], [1.65, 60]]:
		later.append([now + lead + n[0], n[1], CATCH_DB - 4.0])
	for n in [[0.0, 48], [0.0, 60], [0.35, 64], [0.7, 67], [1.05, 69], [1.4, 72], [1.75, 76]]:
		later.append([now + lead + back + n[0], n[1], CATCH_DB - 4.0])


func hush() -> void:
	later.clear()


func toggle_mute() -> void:
	AudioServer.set_bus_mute(0, not AudioServer.is_bus_mute(0))


func stop_all() -> void:
	bgm.stop()
	bgm.stream = null
	for voice in voices:
		voice.stop()
		voice.stream = null

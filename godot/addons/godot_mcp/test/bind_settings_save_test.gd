extends SceneTree

## Headless test: the plugin's startup settings check writes project.godot only
## when it adds a missing default.
##
## Before the fix, _ensure_bind_settings() called ProjectSettings.save() on every
## editor start (and every headless --import that loads the plugin), rewriting
## project.godot with unchanged content and re-stamping config/features with the
## running Godot version.
##
## Calls the static _ensure_bind_settings() directly: an EditorPlugin can only
## be instantiated by the editor, and the check needs no instance.
## It writes the host project's project.godot and restores the original bytes at
## the end, so run it against a minimal project. Fails before the fix (check 1),
## passes after. Not wired into CI (CI has no Godot). Run on demand:
##   godot --headless --path <project-with-addon> \
##     --script res://addons/godot_mcp/test/bind_settings_save_test.gd

const Plugin := preload("res://addons/godot_mcp/plugin.gd")
const PROJECT_FILE := "res://project.godot"
# FileAccess.get_modified_time() has one-second resolution.
const MTIME_GAP_MSEC := 1100

var _count := 0
var _failures := 0


func _initialize() -> void:
	var original := FileAccess.get_file_as_bytes(PROJECT_FILE)

	# Start from a project that has every default.
	Plugin._ensure_bind_settings()

	# --- every default present: no write ------------------------------------
	var before := FileAccess.get_modified_time(PROJECT_FILE)
	OS.delay_msec(MTIME_GAP_MSEC)
	Plugin._ensure_bind_settings()
	_check("project.godot untouched when every default is present",
		FileAccess.get_modified_time(PROJECT_FILE), before)

	# --- one default missing: added and written -----------------------------
	ProjectSettings.set_setting(Plugin.SETTING_PORT_OVERRIDE, null)
	OS.delay_msec(MTIME_GAP_MSEC)
	Plugin._ensure_bind_settings()
	_check("missing default is added",
		ProjectSettings.get_setting(Plugin.SETTING_PORT_OVERRIDE, -1),
		Plugin.WebSocketServer.DEFAULT_PORT)
	_check("project.godot written when a default was added",
		FileAccess.get_modified_time(PROJECT_FILE) > before, true)

	var file := FileAccess.open(PROJECT_FILE, FileAccess.WRITE)
	file.store_buffer(original)
	file.close()

	print("1..%d" % _count)
	if _failures == 0:
		print("ALL PASS — %d checks" % _count)
	else:
		printerr("FAILED — %d/%d checks failed" % [_failures, _count])
	quit(1 if _failures > 0 else 0)


func _check(label: String, got: Variant, expected: Variant) -> void:
	_count += 1
	if got == expected:
		print("ok %d - %s (= %s)" % [_count, label, str(got)])
	else:
		_failures += 1
		printerr("not ok %d - %s: expected %s, got %s" % [_count, label, str(expected), str(got)])

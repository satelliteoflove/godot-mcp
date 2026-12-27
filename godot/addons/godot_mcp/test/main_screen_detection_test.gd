extends SceneTree

## Editor test: get_editor_state reports the current main screen on Godot 4.8.
##
## 4.8 turned the main screens into docks: get_editor_main_screen() returns an
## empty LegacyMainScreenContainer, so the old scan of its children found
## nothing and every screen was reported as "unknown". Switches to each screen
## and checks what _get_current_main_screen() reports. Fails before the fix,
## passes after. Skips on versions without EditorInterface.get_dock_by_name()
## (before 4.8), where the legacy scan still applies.
##
## Needs the editor, so run it with --editor (the editor starts headless and
## the script drives it). Not wired into CI (CI has no Godot). Run on demand:
##   godot --headless --editor --path <project-with-addon> \
##     --script res://addons/godot_mcp/test/main_screen_detection_test.gd

const SelectionCmd := preload("res://addons/godot_mcp/commands/selection_commands.gd")
# The editor needs a few frames to build its docks, and one to apply a switch.
const STARTUP_FRAMES := 10
const SWITCH_FRAMES := 3

# Name passed to set_main_screen_editor() -> name get_editor_state reports.
const SCREENS := {
	"Script": "Script",
	"3D": "3D",
	"2D": "2D",
	"Asset Store": "AssetLib",
	"Game": "Game",
}

var _count := 0
var _failures := 0


func _initialize() -> void:
	if not Engine.is_editor_hint():
		printerr("Run with --editor: this test drives the editor's main screens.")
		quit(1)
		return
	if not EditorInterface.has_method("get_dock_by_name"):
		print("1..0 # SKIP needs Godot 4.8 or later (main screens as docks)")
		quit(0)
		return

	for i in STARTUP_FRAMES:
		await process_frame

	var selection = SelectionCmd.new()
	for screen: String in SCREENS:
		EditorInterface.set_main_screen_editor(screen)
		for i in SWITCH_FRAMES:
			await process_frame
		_check("%s screen detected" % screen, selection._get_current_main_screen(), SCREENS[screen])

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

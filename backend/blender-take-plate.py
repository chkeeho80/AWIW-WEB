"""Render the empty set of a filmed take: the same camera, the same eight seconds, no actor.

Usage: blender -b take.blend --disable-autoexec -P blender-take-plate.py -- <camera name> <out dir> <width> <height>

The plate is the "where" reference for a full video-model generation: the model keeps the room
and the camera from it while drawing the character fresh. A still camera renders one frame
(the caller loops it to eight seconds); a moving camera renders every frame with EEVEE.
Frames are written as numbered PNGs in <out dir>; plate.json says which case it was.
"""
import bpy
import json
import sys
from pathlib import Path

camera_name, out_dir, width, height = sys.argv[sys.argv.index('--') + 1:][:4]
out = Path(out_dir).resolve()
scene = bpy.context.scene
camera = bpy.data.objects.get(camera_name)
if camera is None or camera.type != 'CAMERA':
    raise SystemExit('Unknown take camera: ' + camera_name)
scene.camera = camera

# Hide the stand-in and everything parented to it.
actor = bpy.data.collections.get('AWIW.Actor')
hidden = set()
if actor:
    actor.hide_render = True
    hidden.update(o.name for o in actor.all_objects)
for o in scene.objects:
    if o.type == 'ARMATURE' or (o.parent and o.parent.type == 'ARMATURE'):
        o.hide_render = True
        hidden.add(o.name)

def animated(obj):
    data = obj.animation_data
    return bool(data and data.action and data.action.fcurves) or bool(obj.data.animation_data and obj.data.animation_data.action)
moving = animated(camera) or bool(camera.parent and animated(camera.parent))

r = scene.render
r.resolution_x, r.resolution_y, r.resolution_percentage = int(width), int(height), 100
# A saved take keeps Cycles on the CPU (the take script leaves it so for editing), so a moving
# camera's 192 frames rendered on the CPU took about nine minutes. Use the GPU when there is one.
if r.engine == 'CYCLES':
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA'):
            try:
                prefs.compute_device_type = kind
                prefs.refresh_devices()
            except TypeError:
                continue
            for device in prefs.devices:
                device.use = device.type == kind
            if any(device.use for device in prefs.devices):
                scene.cycles.device = 'GPU'
                break
    except (KeyError, RuntimeError):
        pass
    print('PLATE_DEVICE', scene.cycles.device)
r.image_settings.file_format = 'PNG'
out.mkdir(parents=True, exist_ok=True)
if moving:
    # Every frame is needed. EEVEE loses this set's path-traced look (sun, garden, warm bounce), so
    # keep Cycles but with few samples and the denoiser: the plate only has to show the room.
    if r.engine == 'CYCLES':
        cycles = scene.cycles
        cycles.samples = min(cycles.samples, 24)
        cycles.use_denoising = True
        cycles.use_adaptive_sampling = True
        if hasattr(cycles, 'max_bounces'):
            cycles.max_bounces = min(cycles.max_bounces, 6)
    r.filepath = str(out / 'frame_')
    bpy.ops.render.render(animation=True)
else:
    scene.frame_set(scene.frame_start)
    r.filepath = str(out / 'still.png')
    bpy.ops.render.render(write_still=True)
(out / 'plate.json').write_text(json.dumps({'moving': moving, 'frames': scene.frame_end - scene.frame_start + 1, 'fps': r.fps, 'hidden': len(hidden)}), encoding='utf8')
print('PLATE', 'moving' if moving else 'still', len(hidden))

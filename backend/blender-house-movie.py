"""Render the saved Blender camera path with the original scene and materials."""
import bpy
import sys
from pathlib import Path

mode, output = sys.argv[sys.argv.index('--') + 1:]
scene = bpy.context.scene
scene.camera = bpy.data.objects['Walkthrough']
if mode == 'night':
    sys.dont_write_bytecode = True
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    from blender_house_preview import night_lighting
    night_lighting(scene)
prefs = bpy.context.preferences.addons['cycles'].preferences
for backend in ('OPTIX','CUDA','HIP','METAL','ONEAPI'):
    try:
        prefs.compute_device_type=backend
        prefs.refresh_devices()
        if any(d.type==backend for d in prefs.devices):
            for d in prefs.devices:d.use = d.type==backend
            scene.cycles.device='GPU'
            break
    except (TypeError, RuntimeError):
        pass
scene.cycles.samples=5
scene.render.use_persistent_data=True
scene.render.resolution_x=960
scene.render.resolution_y=540
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='FFMPEG'
scene.render.ffmpeg.format='MPEG4'
scene.render.ffmpeg.codec='H264'
scene.render.ffmpeg.constant_rate_factor='MEDIUM'
scene.render.filepath=str(Path(output))
bpy.ops.render.render(animation=True)

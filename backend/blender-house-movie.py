"""Render the saved Blender camera path with the original scene and materials."""
import bpy
import sys
from pathlib import Path

mode, output = sys.argv[sys.argv.index('--') + 1:]
scene = bpy.context.scene
scene.camera = bpy.data.objects['Walkthrough']
if mode == 'night':
    bg = scene.world.node_tree.nodes['Background']
    for link in list(bg.inputs['Color'].links):
        scene.world.node_tree.links.remove(link)
    bg.inputs['Color'].default_value = (.12,.22,.46,1)
    bg.inputs['Strength'].default_value = .32
    sun = bpy.data.lights['Late afternoon sun']
    sun.energy=.30
    sun.color=(.47,.63,1)
    bpy.data.materials['Opal glass'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=3.2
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

"""The user program runs entirely inside the isolated Blender process."""
import bpy
import contextlib
import json
import os
import traceback
from pathlib import Path

work = Path(__file__).resolve().parent
os.chdir(work)
source = work / 'source.blend'
scene_file = work / 'result.blend'
preview = work / 'preview.jpg'
log = work / 'console.txt'

try:
    if source.is_file():
        bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False, load_ui=False)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    options = json.loads((work / 'options.json').read_text(encoding='utf-8')) if (work / 'options.json').exists() else {}
    with log.open('w', encoding='utf-8') as stream, contextlib.redirect_stdout(stream), contextlib.redirect_stderr(stream):
        scope = {'__name__': '__main__', '__file__': str(work / 'edit.py'), 'bpy': bpy, 'workdir': work}
        exec(compile((work / 'edit.py').read_bytes(), 'edit.py', 'exec'), scope)
    scene = bpy.context.scene
    bpy.context.preferences.filepaths.save_version = 0
    if not options.get('inspect'):
        bpy.ops.file.pack_all()
        # Relative caches and export references must survive the per-run profile.
        if not bpy.data.filepath or Path(bpy.data.filepath).resolve().parent != work:
            bpy.ops.wm.save_as_mainfile(filepath=str(scene_file), compress=True)
        bpy.ops.file.make_paths_relative()
        bpy.ops.wm.save_as_mainfile(filepath=str(scene_file), compress=True, relative_remap=False)
    if options.get('preview', True) and scene.camera and not preview.exists():
        scene.render.filepath = str(preview)
        scene.render.image_settings.file_format = 'JPEG'
        scene.render.image_settings.color_mode = 'RGB'
        scene.render.use_file_extension = True
        scene.render.resolution_percentage = max(1,min(100,round(100*960/max(1,scene.render.resolution_x,scene.render.resolution_y))))
        if scene.render.engine == 'CYCLES':
            scene.cycles.samples = min(16,scene.cycles.samples)
        bpy.ops.render.render(write_still=True)
    (work / 'report.json').write_text(json.dumps({'objects':len(scene.objects),'materials':len(bpy.data.materials),
        'camera':scene.camera.name if scene.camera else None,'frame':scene.frame_current}),encoding='utf-8')
except BaseException:
    (work / 'error.txt').write_text(traceback.format_exc()[-9000:],encoding='utf-8')
    raise

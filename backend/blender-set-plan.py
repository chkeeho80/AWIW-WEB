"""Render a top-down plan of a saved set and sample the walkable surface heights.

Usage: blender -b house.blend --disable-autoexec -P blender-set-plan.py -- plan.png plan.json

The plan is an orthographic view from just under the ceiling, so ceilings, pendants and
roofs do not hide the floor. plan.json maps image pixels to Blender metres and stores a
coarse height grid (the first surface a ray meets from 1.1 m down), which the Set studio
uses to give a clicked seat its real cushion height.
"""
import bpy
import json
import math
import sys
from mathutils import Vector

out_png, out_json = sys.argv[sys.argv.index('--') + 1:][:2]
scene = bpy.context.scene
EYE = 1.95          # camera height in metres; anything above is clipped away
LIMIT = 30.0        # ignore very large helper meshes (ground planes, sky domes)
STEP = 0.1          # height grid spacing in metres
PROBE = 1.1         # height rays start here: tables, sofas and counters register, hanging lights do not
SIZE = 1400         # longest plan edge in pixels

def box(o):
    return [o.matrix_world @ Vector(c) for c in o.bound_box]

meshes = [o for o in scene.objects if o.type == 'MESH' and o.visible_get() and max(o.dimensions) < LIMIT]
if not meshes:
    raise SystemExit('The set has no visible geometry to plan.')
# The plan covers the interior: floor meshes when the set names them, otherwise anything that
# stands on the ground and is no taller than a room (trees and scenery outside are left out).
named = [o for o in meshes if 'floor' in o.name.lower() or any(s.material and 'floor' in s.material.name.lower() for s in o.material_slots)]
named = [o for o in named if max(p.z for p in box(o)) < 0.4]
indoor = [o for o in meshes if min(p.z for p in box(o)) > -0.5 and max(p.z for p in box(o)) < 3.6]
chosen = named or indoor or meshes
corners = [p for o in chosen for p in box(o)]
xs = [p.x for p in corners]
ys = [p.y for p in corners]
min_x, max_x, min_y, max_y = min(xs), max(xs), min(ys), max(ys)
pad = 0.25
min_x, max_x, min_y, max_y = min_x - pad, max_x + pad, min_y - pad, max_y + pad
width, depth = max_x - min_x, max_y - min_y
cx, cy = (min_x + max_x) / 2, (min_y + max_y) / 2

# Orthographic camera looking straight down, clipped just below the ceiling.
cam_data = bpy.data.cameras.new('AWIW plan camera')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = max(width, depth)
cam_data.clip_start = 0.01
cam_data.clip_end = EYE + 5
cam = bpy.data.objects.new('AWIW plan camera', cam_data)
cam.location = (cx, cy, EYE)
cam.rotation_euler = (0, 0, 0)
scene.collection.objects.link(cam)
scene.camera = cam

if width >= depth:
    res_x, res_y = SIZE, max(64, round(SIZE * depth / width))
else:
    res_x, res_y = max(64, round(SIZE * width / depth)), SIZE
r = scene.render
r.engine = 'BLENDER_WORKBENCH'
r.resolution_x, r.resolution_y, r.resolution_percentage = res_x, res_y, 100
r.image_settings.file_format = 'PNG'
r.film_transparent = False
shading = scene.display.shading
shading.light = 'STUDIO'
shading.color_type = 'TEXTURE'
shading.show_shadows = False
shading.show_cavity = True
shading.cavity_type = 'WORLD'
r.filepath = out_png
bpy.ops.render.render(write_still=True)

# Height grid: first surface under the camera height at each sample.
depsgraph = bpy.context.evaluated_depsgraph_get()
cols = max(1, math.ceil(width / STEP))
rows = max(1, math.ceil(depth / STEP))
heights = []
for j in range(rows):
    y = min_y + (j + 0.5) * STEP
    for i in range(cols):
        x = min_x + (i + 0.5) * STEP
        hit, location, *_ = scene.ray_cast(depsgraph, Vector((x, y, PROBE)), Vector((0, 0, -1)))
        heights.append(round(location.z, 2) if hit else None)

# The set's own cameras (a shoot can film its wide shot from one): where each stands and which way it
# looks on the plan (degrees from +X towards +Y).
import math
views = []
for o in scene.objects:
    if o.type != 'CAMERA' or o is cam or o.name.startswith('Performance |') or o.name == 'Plan':
        continue
    look = o.matrix_world.to_3x3() @ Vector((0, 0, -1))
    views.append({'name': o.name, 'at': [round(o.matrix_world.translation.x, 2), round(o.matrix_world.translation.y, 2), round(o.matrix_world.translation.z, 2)],
                  'heading': round(math.degrees(math.atan2(look.y, look.x)), 1), 'lens': round(o.data.lens, 1)})
with open(out_json, 'w', encoding='utf8') as handle:
    json.dump({
        'version': 1,
        'bounds': [round(min_x, 3), round(min_y, 3), round(max_x, 3), round(max_y, 3)],
        'image': [res_x, res_y],
        'grid': {'step': STEP, 'cols': cols, 'rows': rows, 'heights': heights},
        'cameras': views,
    }, handle)
print('PLAN', res_x, res_y, cols, rows)

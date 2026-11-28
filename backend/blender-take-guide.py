"""Render the blocking marker of a filmed take: a limbless gray pillar where the stand-in is.

Usage: blender -b take.blend --disable-autoexec -P blender-take-guide.py -- <camera name> <out dir> <width> <height> [partner json]

A video model follows whatever body motion its reference shows, so a mannequin take makes the
realized actor move like a mannequin. The pillar carries only where and when: it follows the
stand-in's hips, spans feet to head (so it shortens when he sits) and has no limbs. Only the pillar
is rendered, on a transparent film; the set is a holdout so furniture still hides it. The caller
composites pillar.mov over the take's empty-set plate.

A second person who is there the whole time (partner: {at:[x,y], pose: sit|stand, height}) gets a
still pillar of the same gray: seated or standing size scaled from the stand-in by height. guide.json
also gives where each person is on every take camera's frame (x, y from the left/bottom, visible), so
the realization can name them by side ("the man seated on the left").
"""
import bpy
import bmesh
import json
import sys
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

args = sys.argv[sys.argv.index('--') + 1:]
camera_name, out_dir, width, height = args[:4]
partner = json.loads(args[4]) if len(args) > 4 and args[4] not in ('', 'null') else None
out = Path(out_dir).resolve()
scene = bpy.context.scene
camera = bpy.data.objects.get(camera_name)
if camera is None or camera.type != 'CAMERA':
    raise SystemExit('Unknown take camera: ' + camera_name)
scene.camera = camera
rig = next((o for o in scene.objects if o.type == 'ARMATURE' and o.get('heightM')), None)
if rig is None:
    raise SystemExit('This take has no stand-in to mark.')

material = bpy.data.materials.new('AWIW.Guide gray')
material.use_nodes = True
shader = material.node_tree.nodes.get('Principled BSDF')
# Sets are lit brightly; a dark base keeps the pillar a calm mid gray instead of a glaring white.
shader.inputs['Base Color'].default_value = (.05, .05, .05, 1)
shader.inputs['Roughness'].default_value = 1.0


def make_pillar(name):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1.0)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(material)
    return obj


pillar = make_pillar('AWIW.Guide pillar')
second = make_pillar('AWIW.Guide pillar · partner') if partner else None

actor = bpy.data.collections.get('AWIW.Actor')
stand_in = {o.name for o in actor.all_objects} if actor else set()
for o in scene.objects:
    if o in (pillar, second) or o.type in ('CAMERA', 'LIGHT'):
        continue
    if o.type == 'ARMATURE' or o.name in stand_in or (o.parent and o.parent.type == 'ARMATURE'):
        o.hide_render = True
    elif hasattr(o, 'is_holdout'):
        o.is_holdout = True

bones = rig.pose.bones
sizes = {}
heads = {}
for frame in range(scene.frame_start, scene.frame_end + 1):
    scene.frame_set(frame)
    m = rig.matrix_world
    hips = (m @ bones['upperleg01.L'].head + m @ bones['upperleg01.R'].head) / 2
    top = (m @ bones['head'].tail).z + .06
    feet = min((m @ bones['foot.L'].head).z, (m @ bones['foot.R'].head).z) - .08
    half = max(.3, (top - feet) / 2)
    pillar.location = Vector((hips.x, hips.y, feet + half))
    pillar.scale = Vector((.21, .21, half))
    pillar.keyframe_insert('location', frame=frame)
    pillar.keyframe_insert('scale', frame=frame)
    sizes[frame] = (feet, half)
    heads[frame] = (m @ bones['head'].tail) - Vector((0, 0, .1))

# The partner: standing size from the stand-in's first frame, seated size from its last (it sits by
# then), scaled by the two heights; still the whole time.
partner_head = None
if second:
    ratio = float(partner.get('height', 1.8)) / max(1.2, float(rig.get('heightM', 1.8)))
    feet, half = sizes[scene.frame_start] if partner.get('pose') == 'stand' else sizes[scene.frame_end]
    half = max(.3, half * ratio)
    second.location = Vector((partner['at'][0], partner['at'][1], feet + half))
    second.scale = Vector((.21, .21, half))
    partner_head = Vector((partner['at'][0], partner['at'][1], feet + 2 * half - .16))

# Where each person is on each take camera, first and last frame.
def place(cam, point):
    v = world_to_camera_view(scene, cam, point)
    return {'x': round(v.x, 3), 'y': round(v.y, 3), 'visible': bool(v.z > 0 and -.02 <= v.x <= 1.02 and -.02 <= v.y <= 1.02)}


screens = {}
for cam in [o for o in scene.objects if o.type == 'CAMERA' and o.name.startswith('Performance |')]:
    key = cam.name.split('|')[-1].strip()
    row = {}
    for label, frame in (('start', scene.frame_start), ('end', scene.frame_end)):
        scene.frame_set(frame)
        row['walker_' + label] = place(cam, heads[frame])
        if partner_head is not None:
            row['partner_' + label] = place(cam, partner_head)
    screens[key] = row
scene.frame_set(scene.frame_start)

r = scene.render
engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
r.engine = next((e for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE') if e in engines), 'CYCLES')
if r.engine == 'CYCLES':
    scene.cycles.samples = 8
    scene.cycles.use_denoising = True
r.film_transparent = True
r.resolution_x, r.resolution_y, r.resolution_percentage = int(width), int(height), 100
r.image_settings.file_format = 'FFMPEG'
r.ffmpeg.format = 'QUICKTIME'
r.ffmpeg.codec = 'QTRLE'
r.image_settings.color_mode = 'RGBA'
out.mkdir(parents=True, exist_ok=True)
r.filepath = str(out / 'pillar.mov')
bpy.ops.render.render(animation=True)
(out / 'guide.json').write_text(json.dumps({'frames': scene.frame_end - scene.frame_start + 1, 'fps': r.fps, 'engine': r.engine, 'screens': screens, 'partner': bool(second)}), encoding='utf8')
print('GUIDE', r.engine)

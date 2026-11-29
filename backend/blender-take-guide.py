"""Render the blocking marker of a filmed take: a limbless gray pillar where the stand-in is.

Usage: blender -b take.blend --disable-autoexec -P blender-take-guide.py -- <camera name> <out dir> <width> <height> [partner json] [clay]

A video model follows whatever body motion its reference shows, so a mannequin take makes the
realized actor move like a mannequin. The pillar carries only where and when: it follows the
stand-in's hips, spans feet to head (so it shortens when he sits) and has no limbs. Only the pillar
is rendered, on a transparent film; the set is a holdout so furniture still hides it. The caller
composites pillar.mov over the take's empty-set plate.

A second person who is there the whole time (partner: {at:[x,y], pose: sit|stand, height}) gets a
still pillar of the same gray: seated or standing size scaled from the stand-in by height. guide.json
With "clay" the whole set is drawn as plain gray clay (outlined) and the pillar a lighter gray in it: frame_####.png is the guide and still.png (twice the size, no pillar) the empty clay room a
place picture is styled from. The room's look then comes from that picture, not from the set's render
(Set studio test 0-0, 2026-11-28: clay set + room picture gave the photographed room, steady for eight seconds).

guide.json also gives where each person is on every take camera's frame (x, y from the left/bottom, visible), so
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
clay = len(args) > 5 and args[5] == 'clay'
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
    elif clay:
        pass
    elif hasattr(o, 'is_holdout'):
        o.is_holdout = True
if clay:
    # The room is shown whole in clay: a ceiling hidden for the set's own renders is drawn too.
    ceiling = bpy.data.collections.get('Ceiling')
    if ceiling:
        ceiling.hide_render = False
        for o in ceiling.all_objects:
            o.hide_render = False


# In clay, a dark stripe down the front of the pillar shows which way he faces: with one reference
# video and no acting clip, a round pillar left the model guessing when he turned, and it swapped his
# back for his front in a third of a second (Set studio test 2b, 2026-11-28). A stripe carries only the
# direction; how a person turns is left to the model.
front = None
if clay:
    import math
    front = bpy.data.objects.new('AWIW.Guide pillar front', bpy.data.meshes.new('AWIW.Guide pillar front'))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.to_mesh(front.data)
    bm.free()
    scene.collection.objects.link(front)
    front['awiw_front'] = True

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
    if front is not None:
        # Facing: the hips' left-to-right line turned a quarter (left × up points forward).
        side = (m @ bones['upperleg01.L'].head) - (m @ bones['upperleg01.R'].head)
        side.z = 0
        ahead = side.cross(Vector((0, 0, 1))).normalized() if side.length > 1e-4 else Vector((0, 1, 0))
        # Only on the chest, set into the pillar's surface: a stripe the pillar's full height stood out
        # past its narrowing ends like a separate pole and came out as a dark line on the floor (2026-11-29).
        front.location = Vector((hips.x, hips.y, feet + half + .35 * half)) + ahead * .2
        front.rotation_euler = (0, 0, math.atan2(ahead.y, ahead.x))
        front.scale = Vector((.06, .09, half * .4))
        front.keyframe_insert('location', frame=frame)
        front.keyframe_insert('rotation_euler', frame=frame)
        front.keyframe_insert('scale', frame=frame)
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
if clay:
    # Cycles with one plain gray material and a light at the camera: walls seen from their back face
    # stay light (Workbench drew them black), and Freestyle outlines keep every edge readable.
    gray = bpy.data.materials.new('AWIW.Clay')
    gray.use_nodes = True
    gray.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.5, .5, .5, 1)
    gray.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1.0
    light_gray = bpy.data.materials.new('AWIW.Clay pillar')
    light_gray.use_nodes = True
    light_gray.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.85, .85, .85, 1)
    light_gray.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1.0
    dark_gray = bpy.data.materials.new('AWIW.Clay pillar front')
    dark_gray.use_nodes = True
    dark_gray.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.06, .06, .06, 1)
    dark_gray.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1.0
    for o in scene.objects:
        if o.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT'):
            continue
        paint = dark_gray if o is front else light_gray if o in (pillar, second) else gray
        if not o.material_slots:
            o.data.materials.append(paint)
        for slot in o.material_slots:
            slot.link = 'OBJECT'
            slot.material = paint
    head = bpy.data.objects.new('AWIW.Clay head light', bpy.data.lights.new('AWIW.Clay head light', 'POINT'))
    head.data.energy = 300
    head.data.shadow_soft_size = .5
    scene.collection.objects.link(head)
    head.parent = camera
    head.location = (0, .3, 0)
    r.engine = 'CYCLES'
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
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    r.use_freestyle = True
    layer = bpy.context.view_layer
    layer.use_freestyle = True
    lines = layer.freestyle_settings.linesets[0] if layer.freestyle_settings.linesets else layer.freestyle_settings.linesets.new('AWIW.Clay lines')
    lines.linestyle = lines.linestyle or bpy.data.linestyles.new('AWIW.Clay lines')
    lines.linestyle.color = (.18, .18, .18)
    r.line_thickness = 1.0
    r.film_transparent = False
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGB'
    out.mkdir(parents=True, exist_ok=True)
    # The empty clay room, larger, for styling the place picture from.
    for p in (pillar, second, front):
        if p:
            p.hide_render = True
    r.resolution_x, r.resolution_y, r.resolution_percentage = int(width) * 2, int(height) * 2, 100
    scene.frame_set(scene.frame_start)
    r.filepath = str(out / 'still.png')
    bpy.ops.render.render(write_still=True)
    for p in (pillar, second, front):
        if p:
            p.hide_render = False
    r.resolution_x, r.resolution_y = int(width), int(height)
    r.filepath = str(out / 'frame_')
    bpy.ops.render.render(animation=True)
    (out / 'guide.json').write_text(json.dumps({'frames': scene.frame_end - scene.frame_start + 1, 'fps': r.fps, 'engine': r.engine, 'screens': screens, 'partner': bool(second), 'clay': True}), encoding='utf8')
    print('GUIDE clay')
    raise SystemExit(0)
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

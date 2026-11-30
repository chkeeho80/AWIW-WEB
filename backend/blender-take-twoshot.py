"""Render the "follow to two-shot" reference of a two-person take.

Usage: blender -b take.blend --disable-autoexec -P blender-take-twoshot.py -- <out dir> <width> <height> <spec json>

spec: {"partner": {"at": [x, y], "height": m}, "sitAt": s, "heading": degrees}

The take's follow (tracking) camera walks in alongside the stand-in; about 1.5 s before he sits it
eases off him and settles on a still chest-up two-shot of both seated people, held to the end
(Set studio test FT1, 2026-11-28: faces kept apart and clear). Gray head ovals mark each face
(position and size); the walker's follows his head, the partner's is still. The room and the ovals
are rendered together as numbered PNG frames; twoshot.json gives frames, fps and where each face is
at the end (x from the left), so the realization can name them by side.
"""
import bpy
import bmesh
import json
import math
import sys
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

args = sys.argv[sys.argv.index('--') + 1:]
out = Path(args[0]).resolve()
width, height = int(args[1]), int(args[2])
spec = json.loads(args[3])
partner = spec['partner']
s = bpy.context.scene
rig = next((o for o in s.objects if o.type == 'ARMATURE' and o.get('heightM')), None)
follow = bpy.data.objects.get('Performance | close')
if rig is None or follow is None:
    raise SystemExit('This take has no stand-in or follow camera.')

sit_frame = round(float(spec.get('sitAt', 5.45)) * 24) + 1
t0, t1 = max(s.frame_start + 1, sit_frame - 36), min(s.frame_end, sit_frame + 18)
heading = math.radians(float(spec.get('heading', 0)))
forward = Vector((math.cos(heading), math.sin(heading), 0))
bones = rig.pose.bones

heads, follow_pose = {}, {}
for f in range(s.frame_start, s.frame_end + 1):
    s.frame_set(f)
    heads[f] = rig.matrix_world @ bones['head'].tail - Vector((0, 0, .1))
    follow_pose[f] = (follow.matrix_world.translation.copy(), follow.matrix_world.to_quaternion(), follow.data.lens)
walker_end = heads[s.frame_end]
# The partner's head: seated or standing, as the shoot has them (not only the seated pair of the first test, FT1).
ph = float(partner.get('height', 1.8))
if partner.get('pose') == 'stand':
    pz = ph * .92 - .1
elif spec.get('end') != 'stand':
    pz = walker_end.z - (float(rig.get('heightM', 1.85)) - ph) * .5
else:
    pz = .45 + ph * .5 - .1
# Still, or walking from at to walk.to between walk.from and walk.until (as the guide's second pillar).
pwalk = partner.get('walk') or None
pa = Vector((partner['at'][0], partner['at'][1], pz))
pb = Vector((pwalk['to'][0], pwalk['to'][1], pz)) if pwalk else pa
pf0 = (float(pwalk.get('from', .5)) if pwalk else 0) * 24 + 1
pf1 = (float(pwalk['until']) if pwalk else 0) * 24 + 1
def partner_at(f):
    u = 0 if not pwalk else max(0.0, min(1.0, (f - pf0) / max(1, pf1 - pf0)))
    return pa.lerp(pb, u * u * (3 - 2 * u))
partner_head = partner_at(s.frame_end)
# Two people who end facing each other (he walked up to the other) are seen from the side, on the side the follow
# camera is already on; a pair facing the same way (side by side on a sofa) from the way they face.
line = Vector((partner_head.x - walker_end.x, partner_head.y - walker_end.y, 0))
facing = line.length > .05 and abs(forward.dot(line.normalized())) > .5
if facing:
    perp = Vector((-line.y, line.x, 0)).normalized()
    there = follow_pose[min(s.frame_end, max(s.frame_start, sit_frame - 36))][0]
    if perp.dot(Vector((there.x - walker_end.x, there.y - walker_end.y, 0))) < 0:
        perp = -perp
    forward = perp

# The two-shot faces the pair, aimed a little below the middle of the two faces, at a distance that fits both
# with about 40 cm to spare on each side.
mid = (walker_end + partner_head) / 2
spread = (Vector((walker_end.x, walker_end.y)) - Vector((partner_head.x, partner_head.y))).length
lens = 45
distance = ((spread + .8) / 2) / math.tan(math.atan(18 / lens))
target = mid - Vector((0, 0, .22))
# The room decides too: a wall or anything tall between the camera and either face (Leo by the wall behind the
# kitchen counter, 2026-11-30) hid half his oval. Of the sides that fit (the follow side first, then the other side,
# then a little round), the first with both faces in clear sight; otherwise the clearest, stepped in before the wall
# with the lens widened as much.
actor_group = bpy.data.collections.get('AWIW.Actor')
people = {o.name for o in actor_group.all_objects} if actor_group else set()
deps = bpy.context.evaluated_depsgraph_get()
def blocked(a, b):
    way = b - a; length = way.length; way = way.normalized(); origin = a.copy(); gone = 0.0
    while gone < length - .15:
        hit, loc, _n, _i, obj, _m = s.ray_cast(deps, origin, way, distance=length - .15 - gone)
        if not hit:
            return None
        gone += (loc - origin).length
        if obj is not None and obj.name not in people and obj.type == 'MESH' and obj.hide_render is False:
            return gone
        origin = loc + way * .01; gone += .01
    return None
def turned(v, deg):
    a = math.radians(deg)
    return Vector((v.x * math.cos(a) - v.y * math.sin(a), v.x * math.sin(a) + v.y * math.cos(a), 0)).normalized()
best = None
for way in [forward, -forward if facing else turned(forward, 30), turned(forward, 25), turned(forward, -25), turned(-forward, 25) if facing else turned(forward, -30), turned(-forward, -25) if facing else turned(forward, 45)]:
    spot = target + way * distance + Vector((0, 0, .08))
    wall = blocked(target, spot)
    room = distance if wall is None else max(.9, wall - .3)
    spot = target + way * room + Vector((0, 0, .08))
    clear = blocked(spot, walker_end) is None and blocked(spot, partner_head) is None
    score = (clear, room)
    if best is None or score > best[0]:
        best = (score, way, room)
    if clear and room >= distance - .05:
        break
forward, room = best[1], best[2]
if room < distance:
    lens = max(18, lens * room / distance)
    distance = room
print('TWO_SHOT', 'clear' if best[0][0] else 'partly-blocked', round(distance, 2), round(lens, 1))
two_loc = target + forward * distance + Vector((0, 0, .08))
two_rot = (target - two_loc).to_track_quat('-Z', 'Y')

# A directed camera of the shoot (spec.camera, 'Performance | <name>' from place_shots) is rendered as it is: the
# room and the head ovals from the camera the direction set. Only the follow to two-shot builds its own path.
given = bpy.data.objects.get(spec.get('camera') or '')
if given is not None and given.type == 'CAMERA':
    cam = given; data = given.data
else:
    data = bpy.data.cameras.new('Performance | two')
    data.clip_start = .03
    cam = bpy.data.objects.new('Performance | two', data)
    s.collection.objects.link(cam)
    cam.rotation_mode = 'QUATERNION'
s.camera = cam
def ease(u):
    return u * u * (3 - 2 * u)
for f in (range(s.frame_start, s.frame_end + 1) if cam.name == 'Performance | two' else []):
    loc, rot, flens = follow_pose[f]
    u = ease(max(0, min(1, (f - t0) / max(1, t1 - t0))))
    cam.location = loc.lerp(two_loc, u)
    cam.rotation_quaternion = rot.slerp(two_rot, u)
    data.lens = flens + (lens - flens) * u
    cam.keyframe_insert('location', frame=f)
    cam.keyframe_insert('rotation_quaternion', frame=f)
    data.keyframe_insert('lens', frame=f)

# Only the room and the head ovals are rendered.
actor = bpy.data.collections.get('AWIW.Actor')
stand_in = {o.name for o in actor.all_objects} if actor else set()
if actor:
    actor.hide_render = True
for o in s.objects:
    if o.type == 'ARMATURE' or o.name in stand_in or (o.parent and o.parent.type == 'ARMATURE'):
        o.hide_render = True
material = bpy.data.materials.new('AWIW.Head oval gray')
material.use_nodes = True
shader = material.node_tree.nodes.get('Principled BSDF')
shader.inputs['Base Color'].default_value = (.05, .05, .05, 1)
shader.inputs['Roughness'].default_value = 1.0
def oval(name):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1.0)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    s.collection.objects.link(obj)
    obj.scale = Vector((.095, .11, .125))
    return obj
walker_oval, partner_oval = oval('AWIW.Head · walker'), oval('AWIW.Head · partner')
partner_oval.location = partner_head
for f in range(s.frame_start, s.frame_end + 1):
    walker_oval.location = heads[f]
    walker_oval.keyframe_insert('location', frame=f)
    if pwalk:
        partner_oval.location = partner_at(f)
        partner_oval.keyframe_insert('location', frame=f)

s.frame_set(s.frame_end)
def place(point):
    v = world_to_camera_view(s, cam, point)
    return {'x': round(v.x, 3), 'y': round(v.y, 3), 'visible': bool(v.z > 0 and 0 <= v.x <= 1 and 0 <= v.y <= 1)}
screens = {'walker_end': place(walker_end), 'partner_end': place(partner_head)}
# Where the camera stands and looks at the end (heading in degrees from +X towards +Y): the realization picks the set's
# stage picture that sees the room from the most similar side, for the room's look.
look_end = cam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
screens['camera_end'] = {'at': [round(v, 3) for v in cam.matrix_world.translation], 'heading': round(math.degrees(math.atan2(look_end.y, look_end.x)), 1)}
s.frame_set(s.frame_start)
look_start = cam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
screens['camera_start'] = {'at': [round(v, 3) for v in cam.matrix_world.translation], 'heading': round(math.degrees(math.atan2(look_start.y, look_start.x)), 1)}
s.frame_set(s.frame_start)

r = s.render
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
            s.cycles.device = 'GPU'
            break
except (KeyError, RuntimeError):
    pass
s.cycles.samples = 16
s.cycles.use_denoising = True
r.resolution_x, r.resolution_y, r.resolution_percentage = width, height, 100
r.image_settings.file_format = 'PNG'
out.mkdir(parents=True, exist_ok=True)
r.filepath = str(out / 'frame_')
bpy.ops.render.render(animation=True)
(out / 'twoshot.json').write_text(json.dumps({'frames': s.frame_end - s.frame_start + 1, 'fps': r.fps, 'screens': screens, 'device': s.cycles.device}), encoding='utf8')
print('TWOSHOT', s.cycles.device, screens)

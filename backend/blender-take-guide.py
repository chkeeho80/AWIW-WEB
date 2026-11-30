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


# The pillar moves as one flow: walking, the turn and the sit overlap. The stand-in walks up, all but stops
# (about 0.2 s) and turns on the spot for two seconds before it sits; a pillar copying that made the person walk
# up, stand square and only then turn (user, 2026-11-29). So the pillar keeps the stand-in's path and seat, but
# eases into the seat as he arrives and starts to sit four frames later, over the sit curve of a real acting clip
# (Set studio acting bible, read from its silhouette). The turn itself is left to the direction and the model;
# no facing mark (a stripe or a bump on the pillar was painted onto his chest or face).
import math
DROP = [0, .01, .02, .04, .06, .09, .12, .16, .2, .25, .31, .37, .44, .51, .57, .63, .69, .74, .79, .84, .88, .92, .95, .97, .99, 1, 1]
bones = rig.pose.bones
sizes = {}
heads = {}
frames = list(range(scene.frame_start, scene.frame_end + 1))
track, tall, ground = [], [], []
for frame in frames:
    scene.frame_set(frame)
    m = rig.matrix_world
    hips = (m @ bones['upperleg01.L'].head + m @ bones['upperleg01.R'].head) / 2
    top = (m @ bones['head'].tail).z + .06
    feet = min((m @ bones['foot.L'].head).z, (m @ bones['foot.R'].head).z) - .08
    track.append(Vector((hips.x, hips.y)))
    tall.append(top - feet)
    ground.append(feet)
    sizes[frame] = (feet, max(.3, (top - feet) / 2))
    heads[frame] = (m @ bones['head'].tail) - Vector((0, 0, .1))
fps = scene.render.fps or 24
speed = [(track[k + 1] - track[k]).length * fps for k in range(len(track) - 1)] + [0.0]
walking = sorted(v for v in speed if v > .6)
cruise = walking[len(walking) // 2] if walking else 0.0
seated = tall[-1]
sit_end = next((k for k, h in enumerate(tall) if h <= seated + .02), None)
flow = None
if cruise and sit_end is not None and sit_end >= len(DROP) + 8 and tall[0] - seated > .25:
    # He walks from the first frame and sits as soon as he arrives, then stays seated: the stand-in's own
    # sit time is not kept (keeping it left the pillar waiting off screen for 1.5 s before setting off).
    stop = max((k for k in range(sit_end - len(DROP) + 1) if speed[k] > .5 * cruise), default=None)
    if stop is not None:
        path = track[:stop + 1] + [track[sit_end]]
        run = [0.0]
        for p, q in zip(path, path[1:]):
            run.append(run[-1] + (q - p).length)
        total = run[-1]
        last = len(frames) - len(DROP) - 12        # room to sit and be seated a moment before the end
        pace = max(cruise / fps, total / max(12.0, last - 14))   # metres per frame
        start = 0.0
        arrive = int(round(total / pace + 10))     # a 20-frame ease-out at half speed on average
        sit_start = arrive + 4
        sit_end = sit_start + len(DROP) - 1
        def along(d):
            for i in range(1, len(run)):
                if run[i] >= d:
                    t = (d - run[i - 1]) / max(1e-6, run[i] - run[i - 1])
                    return path[i - 1].lerp(path[i], t)
            return path[-1]
        def travelled(k):
            t = k - start
            if t <= 0: return 0.0
            if k >= arrive: return total
            ease_from = arrive - 20 - start
            if t <= ease_from: return pace * t
            u = (t - ease_from) / 20
            return min(total, pace * ease_from + pace * 20 * (u - u * u / 2))
        flow = (sit_start, sit_end, along, travelled)
for k, frame in enumerate(frames):
    if flow:
        sit_start, sit_end, along, travelled = flow
        xy = along(travelled(k))
        size_now = tall[0] if k < sit_start else seated if k > sit_end else tall[0] + (seated - tall[0]) * DROP[k - sit_start]
        base = ground[0]
    else:
        xy, size_now, base = track[k], tall[k], ground[k]
    half = max(.3, size_now / 2)
    pillar.location = Vector((xy.x, xy.y, base + half))
    pillar.scale = Vector((.21, .21, half))
    pillar.keyframe_insert('location', frame=frame)
    pillar.keyframe_insert('scale', frame=frame)
print('GUIDE_FLOW', 'on' if flow else 'off', 'cruise', round(cruise, 2), 'sit', flow[0] if flow else None, flow[1] if flow else None)

# The walk in this camera's words, for the realization to say what this shot is: where he comes in, whether he
# walks towards, away or across, which way he faces once seated, and when he is seated. A general direction
# ("as he reaches the seat") let him lag the pillar by two seconds and stand before sitting (2026-11-29).
walk = None
take = json.loads(scene.get('AWIW_take', '{}') or '{}')
# Every motion is described, not only "walk in and sit": where it begins and ends, and when (the shot's begin/end).
if not flow:
    moving = [k for k in range(len(speed)) if speed[k] > .3]
    last = moving[-1] if moving else len(frames) - 1
    def along(d): return track[min(len(track) - 1, int(d))]
    def travelled(k): return k
    sit_end = last
    flow_words = (0, last, along, travelled)
if flow or take.get('end') == 'stand' or take.get('begin') == 'sit':
    sit_start, sit_end, along, travelled = flow if flow else flow_words
    eye = Vector((0, 0, 1.3))
    def seen(point):
        v = world_to_camera_view(scene, camera, point)
        return v.x, v.z, bool(v.z > 0 and -.02 <= v.x <= 1.02)
    sx, sdepth, svisible = seen(Vector((track[0].x, track[0].y, ground[0])) + eye)
    seat_xy = along(travelled(len(frames) - 1))
    ex, edepth, _ = seen(Vector((seat_xy.x, seat_xy.y, ground[0])) + eye)
    side = lambda x: 'left' if x < .36 else 'right' if x > .64 else 'middle'
    view = camera.matrix_world.to_3x3() @ Vector((0, 0, -1))
    heading = take.get('heading')
    facing = None
    if heading is not None:
        face = Vector((math.cos(math.radians(heading)), math.sin(math.radians(heading)), 0))
        flat = Vector((view.x, view.y, 0)).normalized()
        d = face.dot(flat)
        facing = 'camera' if d < -.5 else 'away' if d > .5 else 'side'
    walk = {'enter': side(sx), 'enterSeen': svisible, 'seat': side(ex),
            'way': 'away' if edepth - sdepth > .6 else 'toward' if sdepth - edepth > .6 else 'across',
            'facing': facing, 'seatedAt': round((sit_end + 1) / fps, 1), 'arriveAt': round(max(0, sit_start - 4) / fps, 1) if flow else round((sit_end + 1) / fps, 1),
            'begin': take.get('begin', 'stand'), 'end': take.get('end', 'sit'), **({'riseAt': take.get('riseAt', .4)} if take.get('begin') == 'sit' else {})}
    # Facts of the set the direction must say: a walk that starts at a door comes out through it, and a seat
    # at floor height is the floor. Told only "walks in from the right" and "onto the seat", the video model
    # turned the bathroom door into a curtained window and added a stool for a floor sit (2026-11-29).
    seat_at = take.get('seat')
    if isinstance(seat_at, list) and len(seat_at) == 3 and float(seat_at[2]) <= .3:
        walk['floor'] = True
    doors = bpy.data.collections.get('Doors')
    best = None
    for o in (doors.all_objects if doors else []):
        n = o.name.lower()
        if o.type != 'MESH' or any(w in n for w in ('frame', 'handle')) or o.hide_render: continue
        box = [o.matrix_world @ Vector(c) for c in o.bound_box]
        mid = sum(box, Vector()) / 8
        gap = (Vector((mid.x, mid.y)) - track[0]).length
        if gap <= .7 and (best is None or gap < best[0]):
            best = (gap, o, mid)
    if best:
        _, door, mid = best
        dx, _, dvisible = seen(Vector((mid.x, mid.y, ground[0])) + eye)
        kind = door.name.split('.')[0].lower().replace('door_', '').replace('door', '').strip('_ ')
        walk['door'] = {'kind': {'bath': 'bathroom', 'front': 'front', 'store': 'storeroom', 'bed': 'bedroom'}.get(kind, ''), 'side': side(dx), 'seen': dvisible}

# The partner: standing size from the stand-in's first frame, seated size from its last (it sits by
# then), scaled by the two heights. Still, or (standing) walking from at to walk.to between walk.from and
# walk.until seconds, eased at both ends like a person's steps.
partner_head = None
partner_heads = {}
if second:
    ratio = float(partner.get('height', 1.8)) / max(1.2, float(rig.get('heightM', 1.8)))
    feet, half = sizes[scene.frame_start] if partner.get('pose') == 'stand' else sizes[scene.frame_end]
    half = max(.3, half * ratio)
    second.scale = Vector((.21, .21, half))
    pwalk = partner.get('walk') or None
    a = Vector((partner['at'][0], partner['at'][1], 0))
    b = Vector((pwalk['to'][0], pwalk['to'][1], 0)) if pwalk else a
    fps_ = scene.render.fps
    f0 = (float(pwalk.get('from', .5)) if pwalk else 0) * fps_ + 1
    f1 = (float(pwalk['until']) if pwalk else 0) * fps_ + 1
    for frame in frames:
        u = 0 if not pwalk else max(0.0, min(1.0, (frame - f0) / max(1, f1 - f0)))
        u = u * u * (3 - 2 * u)
        at = a.lerp(b, u)
        second.location = Vector((at.x, at.y, feet + half))
        partner_heads[frame] = Vector((at.x, at.y, feet + 2 * half - .16))
        if pwalk:
            second.keyframe_insert('location', frame=frame)
    partner_head = partner_heads[scene.frame_end]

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
            row['partner_' + label] = place(cam, partner_heads[frame])
        if label == 'start':
            look0 = cam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
            row['camera_start'] = {'at': [round(v, 3) for v in cam.matrix_world.translation], 'heading': round(math.degrees(math.atan2(look0.y, look0.x)), 1)}
    # Where the camera stands and looks at the end (heading in degrees from +X towards +Y): the realization picks the
    # set's stage picture that sees the room from the most similar side.
    look = cam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
    row['camera_end'] = {'at': [round(v, 3) for v in cam.matrix_world.translation], 'heading': round(math.degrees(math.atan2(look.y, look.x)), 1)}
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
    for o in scene.objects:
        if o.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT'):
            continue
        paint = light_gray if o in (pillar, second) else gray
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
    for p in (pillar, second):
        if p:
            p.hide_render = True
    r.resolution_x, r.resolution_y, r.resolution_percentage = int(width) * 2, int(height) * 2, 100
    scene.frame_set(scene.frame_start)
    r.filepath = str(out / 'still.png')
    bpy.ops.render.render(write_still=True)
    for p in (pillar, second):
        if p:
            p.hide_render = False
    r.resolution_x, r.resolution_y = int(width), int(height)
    r.filepath = str(out / 'frame_')
    bpy.ops.render.render(animation=True)
    (out / 'guide.json').write_text(json.dumps({'frames': scene.frame_end - scene.frame_start + 1, 'fps': r.fps, 'engine': r.engine, 'screens': screens, 'partner': bool(second), 'clay': True, 'walk': walk}), encoding='utf8')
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
(out / 'guide.json').write_text(json.dumps({'frames': scene.frame_end - scene.frame_start + 1, 'fps': r.fps, 'engine': r.engine, 'screens': screens, 'partner': bool(second), 'walk': walk}), encoding='utf8')
print('GUIDE', r.engine)

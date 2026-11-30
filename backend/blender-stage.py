"""Stage pictures: the set's reference points, and the clay seen from a solved camera.

Usage:
  blender -b house.blend --disable-autoexec -P blender-stage.py -- points out.json
  blender -b house.blend --disable-autoexec -P blender-stage.py -- overlay camera.json out.png

points: corners a person can find again in a photograph of the room: each door leaf's four corners,
each window pane's four corners and the two ends of each inside wall, at the floor and at the top.
The Set studio and the Canvas AI pair a few of them with where they are in a chosen picture, and the
camera that took the picture is solved from the pairs (blender-stage.mjs).
overlay: the set in plain gray with outlines, from the solved camera, at the picture's size, to lay
over the picture and see that the walls and doors meet.
"""
import bpy
import json
import math
import sys
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
mode = args[0]
scene = bpy.context.scene

NAMES = {'bath': ('욕실 문', 'bathroom door'), 'front': ('현관문', 'front door'), 'store': ('창고 문', 'storeroom door'),
         'bed': ('침실 문', 'bedroom door'), 'work': ('작업실 문', 'study door'), 'kitchen': ('주방 문', 'kitchen door')}
SIDES = {'w': ('서쪽', 'west'), 'e': ('동쪽', 'east'), 's': ('남쪽', 'south'), 'n': ('북쪽', 'north')}


def box(o):
    return [o.matrix_world @ Vector(c) for c in o.bound_box]


def group(name):
    g = bpy.data.collections.get(name)
    return [o for o in (g.all_objects if g else []) if o.type == 'MESH' and not o.hide_render]


def ends(pts):
    """The two ends of a thin upright slab: (end_a, end_b, axis) along its long side, at mid thickness."""
    xs = [p.x for p in pts]; ys = [p.y for p in pts]
    if max(xs) - min(xs) >= max(ys) - min(ys):
        y = (min(ys) + max(ys)) / 2
        return Vector((min(xs), y)), Vector((max(xs), y)), 'x'
    x = (min(xs) + max(xs)) / 2
    return Vector((x, min(ys))), Vector((x, max(ys))), 'y'


if mode == 'points':
    out = []

    seen = set()

    def add(ko, en, kind, p):
        key = (round(p.x / .05), round(p.y / .05), round(p.z / .05))   # two walls meeting at one corner: one point
        if key in seen:
            return
        seen.add(key)
        out.append({'id': len(out) + 1, 'ko': ko, 'en': en, 'kind': kind, 'at': [round(p.x, 3), round(p.y, 3), round(p.z, 3)]})

    for o in sorted(group('Doors'), key=lambda o: o.name):
        n = o.name.lower()
        if any(w in n for w in ('frame', 'handle', 'lock', 'pad', 'knob', 'hinge')):   # the leaf only, not its fittings
            continue
        key = n.split('.')[0].replace('door_', '').replace('door', '').strip('_ ')
        ko, en = NAMES.get(key, ('문 ' + key, 'door ' + key))
        pts = box(o)
        a, b, axis = ends(pts)
        low, high = min(p.z for p in pts), max(p.z for p in pts)
        for end, side in ((a, 'w' if axis == 'x' else 's'), (b, 'e' if axis == 'x' else 'n')):
            for z, kz, ez in ((low, '아래', 'bottom'), (high, '위', 'top')):
                add(ko + ' ' + SIDES[side][0] + ' · ' + kz, en + ', ' + SIDES[side][1] + ' side, ' + ez, 'door', Vector((end.x, end.y, z)))
    for o in sorted(group('Windows'), key=lambda o: o.name):
        n = o.name.lower().split('.')[0]
        if not n.endswith('_g'):
            continue
        pts = box(o)
        a, b, axis = ends(pts)
        low, high = min(p.z for p in pts), max(p.z for p in pts)
        label = n[:-2].replace('w_', '').replace('_', ' ')
        for end, side in ((a, 'w' if axis == 'x' else 's'), (b, 'e' if axis == 'x' else 'n')):
            for z, kz, ez in ((low, '아래', 'bottom'), (high, '위', 'top')):
                add('창 ' + label + ' ' + SIDES[side][0] + ' · ' + kz, 'window ' + label + ', ' + SIDES[side][1] + ' side, ' + ez, 'window', Vector((end.x, end.y, z)))
    # Inside walls (I_*): the pieces of one wall share a name before the dot.
    walls = {}
    for o in group('Shell') or [o for o in scene.objects if o.type == 'MESH']:
        if not o.name.startswith('I_') or o.hide_render:
            continue
        pts = box(o)
        if max(p.z for p in pts) < 1.5:       # a lintel or an opening's sill, not a full-height piece
            continue
        walls.setdefault(o.name.split('.')[0], []).extend(pts)
    for name, pts in sorted(walls.items()):
        a, b, axis = ends(pts)
        top = max(p.z for p in pts)
        label = name[2:].replace('_', ' ')
        for end, side in ((a, 'w' if axis == 'x' else 's'), (b, 'e' if axis == 'x' else 'n')):
            for z, kz, ez in ((0.0, '바닥', 'floor'), (top, '천장', 'ceiling')):
                add('벽 ' + label + ' ' + SIDES[side][0] + ' 끝 · ' + kz, 'wall ' + label + ', ' + SIDES[side][1] + ' end, ' + ez, 'wall', Vector((end.x, end.y, z)))
    with open(args[1], 'w', encoding='utf8') as f:
        json.dump({'points': out}, f, ensure_ascii=False)
    print('POINTS', len(out))

elif mode == 'overlay':
    spec = json.load(open(args[1], encoding='utf8'))
    col = bpy.data.collections.get('Ceiling')
    if col:
        col.hide_render = False
        for o in col.all_objects:
            o.hide_render = False
    front = bpy.data.objects.get('Door_front')
    if front and spec.get('frontOpen'):
        front.hide_render = True
    cd = bpy.data.cameras.new('stage'); cam = bpy.data.objects.new('stage', cd); scene.collection.objects.link(cam); scene.camera = cam
    cd.lens = spec['lens']; cd.sensor_width = 36; cd.sensor_fit = 'HORIZONTAL'; cd.clip_start = .05
    cd.shift_x = spec.get('shiftX', 0); cd.shift_y = spec.get('shiftY', 0)
    cam.location = spec['location']
    cam.rotation_euler = (math.radians(90 + spec['pitch']), 0, math.radians(spec['heading'] - 90))
    # The clay of the take guides (blender-take-guide.py): Cycles, one gray material, a light at the camera
    # and Freestyle outlines. (Workbench rendered in half a second by hand but hung when the server ran it.)
    gray = bpy.data.materials.new('AWIW.Stage clay'); gray.use_nodes = True
    gray.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.5, .5, .5, 1)
    gray.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1.0
    for o in scene.objects:
        if o.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT'):
            continue
        if not o.material_slots:
            o.data.materials.append(gray)
        for slot in o.material_slots:
            slot.link = 'OBJECT'; slot.material = gray
    head = bpy.data.objects.new('AWIW.Stage light', bpy.data.lights.new('AWIW.Stage light', 'POINT'))
    head.data.energy = 300; head.data.shadow_soft_size = .5
    scene.collection.objects.link(head); head.parent = cam; head.location = (0, .3, 0)
    r = scene.render; r.engine = 'CYCLES'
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
    scene.cycles.samples = 12; scene.cycles.use_denoising = True; scene.cycles.max_bounces = 3
    r.use_freestyle = True
    layer = bpy.context.view_layer; layer.use_freestyle = True
    lines = layer.freestyle_settings.linesets[0] if layer.freestyle_settings.linesets else layer.freestyle_settings.linesets.new('AWIW.Stage lines')
    lines.linestyle = lines.linestyle or bpy.data.linestyles.new('AWIW.Stage lines')
    lines.linestyle.color = (.1, .1, .1)
    r.line_thickness = 1.2
    r.resolution_x, r.resolution_y, r.resolution_percentage = spec['width'], spec['height'], 100
    r.film_transparent = False
    r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGB'; r.filepath = args[2]
    bpy.ops.render.render(write_still=True)
    print('OVERLAY', args[2])
elif mode == 'camera':
    # A set camera as it stands: place, heading (degrees from +X towards +Y), tilt, lens and shifts (36 mm sensor fitted across).
    cam = bpy.data.objects.get(args[1])
    if not cam or cam.type != 'CAMERA':
        raise SystemExit('No such camera.')
    rx, _, rz = cam.rotation_euler
    d = cam.data
    out = {'location': [round(v, 3) for v in cam.location], 'heading': round(math.degrees(rz) + 90, 3), 'tilt': round(math.degrees(rx) - 90, 3),
           'lens': d.lens, 'sensor': d.sensor_width, 'shiftX': d.shift_x, 'shiftY': d.shift_y}
    with open(args[2], 'w', encoding='utf8') as f:
        json.dump(out, f)
    print('CAMERA', args[1])
elif mode == 'layout':
    # The room as a director reads it, for writing where each cut's camera stands: the floors (rooms) with their extent, the
    # doors and windows with where they are, and the furniture by name with its middle, size and height. Metres, x to the
    # east, y to the north (as the stage points and cameras).
    def extent(pts):
        xs = [p.x for p in pts]; ys = [p.y for p in pts]; zs = [p.z for p in pts]
        return [round(min(xs), 2), round(min(ys), 2), round(max(xs), 2), round(max(ys), 2)], round(max(zs), 2)
    def merged(objs):
        groups = {}
        for o in objs:
            top = o
            while top.parent and top.parent.name in names:
                top = top.parent
            groups.setdefault(top.name.split('.')[0], []).extend(box(o))
        return groups
    out = {'rooms': [], 'doors': [], 'windows': [], 'furniture': []}
    names = set(o.name for o in scene.objects)
    names_floors = set(o.name for o in group('Floors'))
    for name, pts in sorted(merged(group('Floors')).items()):
        ext, _ = extent(pts); out['rooms'].append({'name': name, 'extent': ext})
    for name, pts in sorted(merged([o for o in group('Doors') if not any(w in o.name.lower() for w in ('frame', 'handle', 'lock', 'pad', 'knob', 'hinge'))]).items()):
        key = name.lower().replace('door_', '').replace('door', '').strip('_ ')
        ext, top = extent(pts); out['doors'].append({'name': NAMES.get(key, ('문 ' + key, 'door ' + key))[1], 'extent': ext, 'top': top})
    for name, pts in sorted(merged([o for o in group('Windows') if o.name.lower().split('.')[0].endswith('_g')]).items()):
        ext, top = extent(pts); out['windows'].append({'name': name.lower()[:-2].replace('w_', 'window ').replace('_', ' '), 'extent': ext, 'top': top})
    # A piece of furniture is made of parts named after it (Sofa_arm_n, Sofa_seat0; K_sink, K_top for the kitchen units):
    # one entry per piece, by the first word of its parts' names.
    pieces = {}
    for name, pts in merged(group('Furniture')).items():
        word = name.split('_')[0].split(' ')[0]
        pieces.setdefault({'K': 'kitchen units'}.get(word, word.lower()), []).extend(pts)
    for name, pts in sorted(pieces.items()):
        ext, top = extent(pts)
        if (ext[2] - ext[0]) * (ext[3] - ext[1]) < .01 and top < .3:
            continue
        out['furniture'].append({'name': name, 'middle': [round((ext[0] + ext[2]) / 2, 2), round((ext[1] + ext[3]) / 2, 2)], 'extent': ext, 'height': top})
    # The walls, piece by piece (a doorway is the gap between two pieces): the floors overlap where rooms meet, so a walk the
    # scene production checks (scene-production-room.mjs) needs the walls themselves to know it goes through one.
    out['walls'] = []
    for o in group('Shell') or [o for o in scene.objects if o.type == 'MESH']:
        if o.type != 'MESH' or o.hide_render or o.name in names_floors:
            continue
        pts = box(o)
        ext, top = extent(pts)
        if top < 1.5 or min(p.z for p in pts) > .3 or min(ext[2] - ext[0], ext[3] - ext[1]) > .45:
            continue                           # a lintel, a sill, a floor or a ceiling, not a standing wall
        out['walls'].append({'name': o.name.split('.')[0], 'extent': ext})
    with open(args[1], 'w', encoding='utf8') as f:
        json.dump(out, f, ensure_ascii=False)
    print('LAYOUT', len(out['furniture']))

elif mode == 'spin':
    # The guide of a spin video (Set studio "360° spin", blender-stage.mjs): the bare structure of the set, from a stage camera,
    # gliding a little into the room in the first 1.2 s while it starts turning right, then a full circle. It reads by brightness
    # only: walls light, floor mid, doors darker, window and glass-door panes dark, the front door and open passages open, no
    # furniture. The video model draws the room around from the stage camera's picture, all of it in one take, so every side it
    # shows is the same room (Leo's home B side, 2026-11-29: frame 124 of such a spin became the B stage camera).
    spec = json.load(open(args[1], encoding='utf8'))
    out = args[2]
    col = bpy.data.collections.get('Ceiling')
    if col:
        col.hide_render = False
        for o in col.all_objects:
            o.hide_render = False
    def coll(name):
        g = bpy.data.collections.get(name)
        return set(o.name for o in g.all_objects) if g else set()
    doors, wins, floors, furn = coll('Doors'), coll('Windows'), coll('Floors'), coll('Furniture')
    def paint(name, rgb):
        m = bpy.data.materials.new(name); m.use_nodes = True
        n = m.node_tree.nodes['Principled BSDF']; n.inputs['Base Color'].default_value = (*rgb, 1); n.inputs['Roughness'].default_value = 1
        return m
    wall, floor, door, frame, glass = paint('AWIW.wall', (.78, .78, .78)), paint('AWIW.floor', (.5, .5, .5)), paint('AWIW.door', (.28, .28, .28)), paint('AWIW.frame', (.42, .42, .42)), paint('AWIW.glass', (.09, .11, .15))
    for o in scene.objects:
        if o.type != 'MESH' or o.hide_render:
            continue
        n = o.name.lower()
        if o.name in furn:
            o.hide_render = True
            continue
        m = (glass if n.split('.')[0].endswith('_g') else frame) if o.name in wins else (frame if ('frame' in n or 'handle' in n) else door) if o.name in doors else floor if o.name in floors else wall
        if not o.material_slots:
            o.data.materials.append(m)
        for slot in o.material_slots:
            slot.link = 'OBJECT'; slot.material = m
    front = bpy.data.objects.get('Door_front')
    if front:
        front.hide_render = True
    cd = bpy.data.cameras.new('spin'); cam = bpy.data.objects.new('spin', cd); scene.collection.objects.link(cam); scene.camera = cam
    cd.lens = spec['lens']; cd.sensor_width = 36; cd.sensor_fit = 'HORIZONTAL'; cd.clip_start = .05
    cd.shift_x = spec.get('shiftX', 0); cd.shift_y = spec.get('shiftY', 0)
    start = Vector(spec['location'])
    # The middle of the floor the camera stands on (else a point 1.5 m ahead): where the circle is turned.
    pivot = None
    for o in scene.objects:
        if o.name in floors and o.type == 'MESH':
            pts = box(o); xs = [p.x for p in pts]; ys = [p.y for p in pts]
            if min(xs) <= start.x <= max(xs) and min(ys) <= start.y <= max(ys):
                pivot = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, start.z)); break
    if pivot is None:
        h = math.radians(spec['heading']); pivot = Vector((start.x + 1.5 * math.cos(h), start.y + 1.5 * math.sin(h), start.z))
    if (pivot - start).length > 2.5:     # a long room: go only part of the way in
        pivot = start + (pivot - start).normalized() * 2.5
    head = bpy.data.objects.new('AWIW.Spin light', bpy.data.lights.new('AWIW.Spin light', 'POINT')); head.data.energy = 70; head.data.shadow_soft_size = .5
    scene.collection.objects.link(head); head.parent = cam; head.location = (0, .3, 0)
    fill = bpy.data.objects.new('AWIW.Spin fill', bpy.data.lights.new('AWIW.Spin fill', 'POINT')); fill.data.energy = 45; scene.collection.objects.link(fill); fill.location = (pivot.x, pivot.y, 2.2)
    F = int(spec.get('frames', 192)); rows = []
    ease = lambda t: max(0.0, min(1.0, t)) ** 2 * (3 - 2 * max(0.0, min(1.0, t)))
    for f in range(1, F + 1):
        t = (f - 1) / (F - 1)
        pos = start.lerp(pivot, ease(t / .15))
        turn = 360 * (t * t / .3 if t < .15 else (t - .075) / (1 - .075))      # starts gently, then a steady turn
        heading = spec['heading'] - min(360.0, turn)
        cam.location = pos; cam.rotation_euler = (math.radians(90 + spec.get('pitch', 0)), 0, math.radians(heading - 90))
        cam.keyframe_insert('location', frame=f); cam.keyframe_insert('rotation_euler', frame=f)
        rows.append({'frame': f, 'at': [round(pos.x, 3), round(pos.y, 3), round(pos.z, 3)], 'heading': round(heading, 2)})
    with open(out + '/spin.json', 'w', encoding='utf8') as fh:
        json.dump({'frames': rows, 'pivot': [round(pivot.x, 3), round(pivot.y, 3)]}, fh)
    r = scene.render; r.engine = 'CYCLES'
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
    scene.cycles.samples = 16; scene.cycles.use_denoising = True; scene.cycles.max_bounces = 3
    r.use_freestyle = False; r.film_transparent = False; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGB'
    r.resolution_x, r.resolution_y, r.resolution_percentage = spec.get('width', 832), spec.get('height', 544), 100
    scene.frame_start, scene.frame_end = 1, F; r.fps = 24; r.filepath = out + '/f_'
    scene.view_settings.view_transform = 'Standard'
    bpy.ops.render.render(animation=True)
    print('SPIN', F)
else:
    raise SystemExit('Unknown stage mode.')

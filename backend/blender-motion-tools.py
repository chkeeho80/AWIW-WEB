"""Tools available to the director inside the isolated Blender worker."""
import math
import json
from pathlib import Path
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

scene = bpy.context.scene
rig = next((obj for obj in scene.objects if obj.type == 'ARMATURE' and obj.get('awiw_body')), None)
if not rig:
    raise ValueError("Choose a scene containing a rigged AWIW performer.")
motion_checks = {}


def smooth(t):
    t = min(1., max(0., t))
    return t * t * (3. - 2. * t)


def move_objects(objects, offset):
    """Translate roots in world metres once, preserving child transforms."""
    members = set(objects)
    shift = Matrix.Translation(Vector(offset))
    for obj in members:
        parent = obj.parent
        while parent and parent not in members:
            parent = parent.parent
        if parent is None:
            obj.matrix_world = shift @ obj.matrix_world
    bpy.context.view_layer.update()


def joint(name):
    return rig.matrix_world @ rig.pose.bones[name].head


def world_turn(name, degrees, axis=(0, 0, 1)):
    """Add a world-axis rotation in the posed bone frame."""
    b = rig.pose.bones[name]
    r = (rig.matrix_world @ b.matrix).to_quaternion()
    turn = Quaternion(Vector(axis).normalized(), math.radians(degrees))
    local = b.matrix_basis.to_quaternion() @ r.inverted() @ turn @ r
    b.rotation_mode = 'QUATERNION'
    b.rotation_quaternion = local.normalized()
    bpy.context.view_layer.update()


def bake(source_frames, edit=None, offset=(0, 0, 0), name='Directed performance'):
    """Resample the source action, then call edit(output_frame) on each sampled pose."""
    times = list(source_frames)
    if not 2 <= len(times) <= 1440 or not all(math.isfinite(t) for t in times):
        raise ValueError('Use 2–1440 finite source frame numbers.')
    bones = list(rig.pose.bones)
    poses = {}
    for t in sorted(set(times)):
        scene.frame_set(math.floor(t), subframe=t - math.floor(t))
        poses[t] = (rig.matrix_basis.copy(), [b.matrix_basis.copy() for b in bones])
    rig.animation_data_clear()
    scene.frame_start, scene.frame_end = 1, len(times)
    previous = {}
    for frame, t in enumerate(times, 1):
        scene.frame_set(frame)
        root, matrices = poses[t]
        rig.matrix_basis = root.copy()
        if rig.parent:
            bpy.context.view_layer.update()
        rig.matrix_world = Matrix.Translation(Vector(offset)) @ rig.matrix_world if rig.parent else Matrix.Translation(Vector(offset)) @ root
        for bone, matrix in zip(bones, matrices):
            bone.rotation_mode = 'QUATERNION'
            bone.matrix_basis = matrix
        bpy.context.view_layer.update()
        if edit:
            edit(frame)
        for obj in [rig, *bones]:
            rotation = {'QUATERNION':'rotation_quaternion', 'AXIS_ANGLE':'rotation_axis_angle'}.get(obj.rotation_mode, 'rotation_euler')
            if rotation == 'rotation_quaternion':
                quat = obj.rotation_quaternion.copy()
                if obj.name in previous:
                    quat.make_compatible(previous[obj.name])
                previous[obj.name] = quat
                obj.rotation_quaternion = quat
            for channel in ('location', rotation, 'scale'):
                # Store just changing channels; include the preceding value at the edge of each hold.
                value = tuple(getattr(obj, channel))
                key = (obj.name, channel)
                old = previous.get(key)
                if old is None or any(abs(a-b)>1e-7 for a,b in zip(value,old[0])):
                    if old and old[1] < frame-1:
                        setattr(obj,channel,old[0])
                        obj.keyframe_insert(data_path=channel,frame=frame-1,group=obj.name)
                        setattr(obj,channel,value)
                    obj.keyframe_insert(data_path=channel,frame=frame,group=obj.name)
                    previous[key] = (value,frame)
    action = rig.animation_data.action
    action.name = name
    for curve in action.fcurves:
        for key in curve.keyframe_points:
            key.interpolation = 'LINEAR'
    scene.frame_set(1)
    return action


def surface_gap(surface, garment=None):
    """Lowest signed vertical gap (metres) between shorts and the target cushion; None outside its footprint."""
    garment = garment or next((o for o in scene.objects if o.get('awiw_piece') == 'training_kit'), None)
    if not garment or not surface:
        return None
    deps = bpy.context.evaluated_depsgraph_get()
    obj = surface.evaluated_get(deps)
    mesh = obj.data
    tree = BVHTree.FromPolygons([obj.matrix_world @ v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons])
    obj = garment.evaluated_get(deps)
    indices = {i for p in obj.data.polygons if p.material_index == 1 for i in p.vertices}
    gaps = []
    for i in indices:
        pt = obj.matrix_world @ obj.data.vertices[i].co
        hit = tree.ray_cast(pt + Vector((0,0,1)), Vector((0,0,-1)), 4)[0]
        if hit is not None:
            gaps.append(pt.z-hit.z)
    return round(min(gaps), 4) if gaps else None


def pose_row(frame, seat=None):
    scene.frame_set(frame)
    loc = lambda n: [round(float(x),3) for x in joint(n)]
    row = {'f':frame,'hip':loc('spine05'),'leftFoot':loc('foot.L'),'rightFoot':loc('foot.R'),'head':loc('head')}
    front=(joint('upperarm01.L')-joint('upperarm01.R')).cross(Vector((0,0,1))).normalized()
    row['facingXY']=[round(front.x,3),round(front.y,3)]
    if seat:
        row['seatGap'] = surface_gap(seat)
    return row


def motion_inventory():
    action = rig.animation_data and rig.animation_data.action
    seats = [o for o in scene.objects if o.type=='MESH' and o.name.lower().endswith('| seat') and 'stitch' not in o.name.lower()]
    rows = [pose_row(f) for f in range(scene.frame_start,scene.frame_end+1,max(1,(scene.frame_end-scene.frame_start)//24))]
    low = Vector(min(rows,key=lambda row:row['hip'][2])['hip'])
    seat = min(seats,key=lambda o:(o.matrix_world.translation-low).xy.length) if seats else None
    span = range(scene.frame_start, scene.frame_end+1, max(1,(scene.frame_end-scene.frame_start)//36))
    return {'actor':rig.name,'action':action.name if action else None,'source':action.get('source') if action else None,
            'range':[scene.frame_start,scene.frame_end],'fps':scene.render.fps,
            'sampledSeat':seat.name if seat else None,
            'looseDecor':[o.name for o in scene.objects if o.type in ('CURVE','MESH') and any(t in o.name.lower() for t in ('needle stitch','companion on','welt','companion cushion'))][:75],
            'groups':[(c.name,len(c.all_objects)) for c in bpy.data.collections],
            'seats':[(o.name,tuple(round(v,2) for v in o.matrix_world.translation)) for o in seats],
            'bodyBones':[b.name for b in rig.pose.bones if b.name.startswith(('head','neck','spine','pelvis','eye','foot','upperarm','lowerarm','hand'))],
            'camera':scene.camera and scene.camera.name,'cameraPosition':list(scene.camera.matrix_world.translation) if scene.camera else None,'markers':[(m.name,m.frame) for m in scene.timeline_markers],
            'poseSamples':[pose_row(f,seat) for f in span]}


def frame_visibility():
    from bpy_extras.object_utils import world_to_camera_view
    camera=scene.camera
    deps=bpy.context.evaluated_depsgraph_get()
    origin=camera.matrix_world.translation
    points={'leftShoe':joint('foot.L'),'rightShoe':joint('foot.R'),'crown':rig.matrix_world@rig.pose.bones['head'].tail}
    result={}
    for part,point in points.items():
        delta=point-origin
        xy=world_to_camera_view(scene,camera,point)
        hit,_,_,_,obj,_=scene.ray_cast(deps,origin,delta.normalized(),distance=max(0.,delta.length-.035))
        blocked=hit and not obj.get('awiw_piece') and not any(c.name.startswith('AWIW.Actor') for c in obj.users_collection)
        result[part]={'inFrame':xy.z>0 and .015<xy.x<.985 and .015<xy.y<.985,'blockedBy':obj.name if blocked else None}
    return result


def review_motion(frames):
    """Render the director's selected beats and measure their actual evaluated poses."""
    if not scene.camera:
        raise ValueError('Set a camera before reviewing a take.')
    if scene.frame_start!=1 or not 2<=scene.frame_end<=1440 or scene.render.fps<=0:
        raise ValueError('Start the take at frame 1 and use a valid playback rate and duration.')
    frames=sorted(set([1,scene.frame_end,*(frames or [1+round((scene.frame_end-1)*i/4) for i in range(1,4)])]))
    if len(frames)>10 or any(type(f) is not int or f<1 or f>scene.frame_end for f in frames):
        raise ValueError('Review up to eight representative frames within the take.')
    folder=workdir/'exports'/'.awiw-motion-review'
    folder.mkdir(parents=True,exist_ok=True)
    s=scene
    props=(s.render.resolution_x,s.render.resolution_y,s.render.resolution_percentage,s.cycles.samples,s.render.filepath,s.render.image_settings.file_format,s.frame_current,s.render.engine,s.render.use_sequencer)
    try:
        s.render.engine='CYCLES';s.cycles.samples=4;s.cycles.use_denoising=True
        s.render.resolution_x=448;s.render.resolution_y=252;s.render.resolution_percentage=100
        s.render.image_settings.file_format='JPEG';s.render.use_sequencer=False
        rows=[]
        for f in frames:
            rows.append({**pose_row(f),'view':frame_visibility()})
            s.render.filepath=str(folder/('%04d.jpg'%f))
            bpy.ops.render.render(write_still=True)
        (folder/'checks.json').write_text(json.dumps({'poses':rows,'artistChecks':motion_checks,'frames':s.frame_end,'fps':s.render.fps/s.render.fps_base},ensure_ascii=False),encoding='utf8')
    finally:
        s.render.resolution_x,s.render.resolution_y,s.render.resolution_percentage,s.cycles.samples,s.render.filepath,s.render.image_settings.file_format,f,s.render.engine,s.render.use_sequencer=props
        s.frame_set(f)

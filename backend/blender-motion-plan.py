"""Interpret editable timing and joint tracks expressed in the director's shot plan."""
from bisect import bisect_right


def track_value(keys, frame, ease=False):
    if not keys or any(len(k) != 2 for k in keys) or any(a[0]>=b[0] for a,b in zip(keys,keys[1:])):
        raise ValueError('Use chronological [frame,value] pairs.')
    index = bisect_right([k[0] for k in keys],frame)
    if index==0:
        return keys[0][1]
    if index==len(keys):
        return keys[-1][1]
    (a,x),(b,y)=keys[index-1:index+1]
    t=(frame-a)/(b-a)
    return x+(y-x)*(smooth(t) if ease else t)


def gaze_line():
    eyes=[rig.pose.bones[name] for name in ('eye.L','eye.R')]
    origin=sum((rig.matrix_world@eye.head for eye in eyes),Vector())/2
    direction=sum((rig.matrix_world.to_3x3()@(eye.tail-eye.head).normalized() for eye in eyes),Vector()).normalized()
    return origin,direction


def aim_gaze(target, strength=1):
    origin,forward=gaze_line()
    towards=(Vector(target)-origin).normalized()
    rotation=forward.rotation_difference(towards)
    axis,angle=rotation.to_axis_angle()
    if angle<1e-5:
        return
    for name,weight in (('spine02',.11),('spine01',.18),('neck01',.17),('neck02',.16),('neck03',.14),('head',.24)):
        world_turn(name,math.degrees(angle)*strength*weight,axis)


def apply_motion_plan(plan):
    source_keys = plan['timing']
    last = int(source_keys[-1][0])
    if source_keys[0][0]!=1 or not 2<=last<=1440:
        raise ValueError('Timing must span output frames 1..1440.')
    seat = bpy.data.objects.get(plan.get('seat',''))
    for move in plan.get('moves',[]):
        col=bpy.data.collections.get(move.get('group',''))
        members=set(col.all_objects if col else [])
        for name in move.get('objects',[]):
            members.add(bpy.data.objects[name])
        if not members:
            raise ValueError('The stage move did not match any object.')
        move_objects(members,move['offset'])
    tracks = plan.get('rotations',[])
    def overlay(frame):
        for track in tracks:
            degrees=track_value(track['keys'],frame,True)
            if abs(degrees)>1e-6:
                world_turn(track['bone'],degrees,track.get('axis',[0,0,1]))
        for look in plan.get('looks',[]):
            weight=track_value(look['keys'],frame,True)
            if weight>0:
                aim_gaze(look['target'],min(1.,weight))
    frame_map = [track_value(source_keys,f) for f in range(1,last+1)]
    if min(frame_map)<scene.frame_start or max(frame_map)>scene.frame_end:
        raise ValueError('Source timing outside the original action.')
    bake(frame_map,overlay,plan.get('actorOffset',(0,0,0)),plan.get('name','Directed performance'))
    scene.timeline_markers.clear()
    for name,f in plan.get('markers',{}).items():
        scene.timeline_markers.new(name,frame=int(f))
    camera = plan.get('camera')
    if camera:
        obj=scene.camera
        obj.animation_data_clear()
        obj.location=camera['position']
        obj.rotation_euler=(Vector(camera['target'])-obj.location).to_track_quat('-Z','Y').to_euler()
        obj.data.lens=camera.get('lens',obj.data.lens)
    for test in plan.get('checks',[]):
        a,b=test['frames']
        if not 1<=a<=b<=last:
            raise ValueError('A test refers to frames outside the take.')
        joint_name=test.get('bone','spine05')
        metric=test['metric']
        values=[]
        first_pos=first_rot=None
        for frame in range(a,b+1):
            scene.frame_set(frame)
            location=joint(joint_name)
            rot=(rig.matrix_world@rig.pose.bones[joint_name].matrix).to_quaternion()
            if first_pos is None:
                first_pos=location.copy()
                first_rot=rot.copy()
            if metric=='clearance':
                value=surface_gap(seat)
                if value is None:
                    raise ValueError('Seat check lies outside its mesh.')
            elif metric=='height_change':
                value=location.z-first_pos.z
            elif metric=='drift':
                value=(location-first_pos).length
            elif metric=='caller_bearing':
                lateral=joint('upperarm01.L')-joint('upperarm01.R')
                forward=lateral.cross(Vector((0,0,1))).xy.normalized()
                target=(Vector(test['target'])-location).xy.normalized()
                value=math.degrees(forward.angle(target))
            elif metric=='gaze_error':
                origin,direction=gaze_line()
                value=math.degrees(direction.angle((Vector(test['target'])-origin).normalized()))
            elif metric=='angle':
                q=first_rot.rotation_difference(rot)
                value=math.degrees(2*math.acos(min(1.,abs(q.w))))
            else:
                raise ValueError('Unknown check '+metric)
            values.append(value)
        mode=test.get('measure','end')
        value={'end':values[-1],'min':min(values),'max':max(values)}[mode]
        label=test['label']
        motion_checks[label+' value']=round(value,5)
        motion_checks[label]=test.get('min',-math.inf)<=value<=test.get('max',math.inf)
    scene.frame_set(1)

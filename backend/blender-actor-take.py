from bisect import bisect_left
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix
from mathutils.bvhtree import BVHTree
# Positions are metres. Heading points from the seat towards the actor's knees.
seat=Vector(spec['seat']);start=Vector((*spec['start'],seat.z));forward=Vector((cos(math.radians(spec['heading'])),sin(math.radians(spec['heading'])),0))
side=Vector((-forward.y,forward.x,0))
height=rig['heightM'];scale=rig['standingScale'];sole=rig['sole']
sit_frame=round(spec['sitAt']*24)+1
stand=seat+forward*.46
stand.z=start.z=0
hscale=height/1.82
distance=(stand-start).length
last_step=sit_frame-32
for bone in rig.pose.bones:bone.matrix_basis=Matrix.Identity(4)
rig.animation_data_clear()
rest=rig.data.bones
rigid=lambda a:Quaternion((0,0,1),a)
def unit(u):return max(0,min(1,u))
def ease(u):
    u=unit(u)
    return u*u*(3-2*u)
def orient(direction):return math.atan2(direction.x,-direction.y)
def yaw_lerp(a,b,t):return a+math.atan2(sin(b-a),cos(b-a))*t
def marker(channel,t):
    seq=walk_capture[channel]
    pos=(t%1)*len(seq);i=int(pos);a=seq[i];b=seq[(i+1)%len(seq)]
    if isinstance(a,list):return Vector(a).lerp(Vector(b),pos-i)
    return a+(b-a)*(pos-i)
hip=rest['upperleg01.L'].head_local
knee=rest['lowerleg01.L'].head_local
ankle_rest=rest['foot.L'].head_local
leg=((knee-hip).length+(ankle_rest-knee).length)*scale
ankle_height=(ankle_rest.z-sole)*scale
hip_height=hip.z*scale
direction=(stand-start).normalized() if distance>.001 else forward
# Approach the seat from its open side. Follow the curve by distance so footsteps keep their cadence.
first_mark=start.lerp(stand,1/3)
second_mark=start.lerp(stand,2/3)
lateral=(start-stand).dot(side)
clearance=min(abs(lateral)*.49,.83*hscale)
first_mark+=forward*clearance
second_mark+=forward*clearance*.87
def curve(t):
    u=1-t
    return start*u**3+3*first_mark*u*u*t+3*second_mark*u*t*t+stand*t**3
def tangent(t):
    return (1-t)**2*(first_mark-start)+2*(1-t)*t*(second_mark-first_mark)+t*t*(stand-second_mark)
route_table=[curve(i/64) for i in range(65)]
stations=[0.]
for a,b in zip(route_table,route_table[1:]):stations.append(stations[-1]+(b-a).length)
distance=stations[-1]
def route(d):
    d=max(0,min(distance,d))
    j=max(1,min(64,bisect_left(stations,d)))
    t=(j-1+(d-stations[j-1])/max(.000001,stations[j]-stations[j-1]))/64
    return curve(t),orient(tangent(t))

walk_end=max(12,min(last_step-15,round(24*(.53+distance/(1.06*hscale)))))
half_steps=max(2,round(distance/(.66*leg)))
stride=2*distance/half_steps
phase_start=.25
phase_end=phase_start+half_steps*.5
def pace(t):
    # A trapezoidal speed profile with short eases at takeoff and arrival.
    t=unit(t);r=.145
    if t<r:return t*t/(2*r*(1-r))
    if t>1-r:return 1-(1-t)**2/(2*r*(1-r))
    return (t-r/2)/(1-r)
def contact(sn,event):
    p,a=route((event+.25-phase_start)*stride)
    return p+rigid(a) @ Vector(((1 if sn=='L' else -1)*.091*hscale,0,0))
def swing_progress(sn,t,shift):
    return t-marker('ankle'+sn,t+shift)[1]/walk_capture['stride']
def step(sn,phase,weight):
    shift=0 if sn=='L' else .5
    local=(phase-shift)%1;strike=phase-local;takeoff=.53
    p=contact(sn,strike)
    if local>takeoff:
        a=swing_progress(sn,takeoff,shift);b=swing_progress(sn,1,shift)
        u=unit((swing_progress(sn,local,shift)-a)/max(.01,b-a))
        p=p.lerp(contact(sn,strike+1),u)
    pitch=max(-.78,min(.45,marker('pitch'+sn,phase)))*weight
    roll=max(sin(pitch)*.051,-sin(pitch)*.158)*hscale
    lift=max(0,marker('ankle'+sn,phase)[2])*leg*weight
    p.z=max(roll,lift)
    return p,pitch
final_yaw=orient(forward)
approach_yaw=route(distance)[1]
# Collect the trailing foot first so the pivot starts with support beneath the hips.
first=min(('L','R'),key=lambda sn:(step(sn,phase_end,0)[0]-stand).dot(direction))
def pivot(sn,t):
    k=1 if sn=='L' else -1
    p,_=step(sn,phase_end,0)
    target=stand+rigid(final_yaw) @ Vector((k*.108*hscale,k*.027*hscale,0))
    begin,end=(0,.54) if sn==first else (.44,1)
    u=unit((t-begin)/(end-begin))
    p=p.lerp(target,ease(u));p.z=.064*hscale*sin(pi*u)**1.5
    return p,0,yaw_lerp(approach_yaw,final_yaw,ease(u))

def delta_pose(name,q,delta):
    b=rig.pose.bones[name];parent=b.parent
    while parent and parent.name not in delta:parent=parent.parent
    p=delta[parent.name] if parent else Quaternion()
    r=b.bone.matrix_local.to_quaternion()
    b.rotation_mode='QUATERNION';value=(p @ r).inverted() @ q @ r
    if b.rotation_quaternion.dot(value)<0:value.negate()
    b.rotation_quaternion=value;delta[name]=q
def point_bone(name,a,b,desired,delta):
    base=(rest[b].head_local-rest[a].head_local).normalized()
    delta_pose(name,base.rotation_difference(desired.normalized()),delta)
def solve_leg(side_name,ankle,delta):
    suffix='.'+side_name;a='upperleg01'+suffix;b='lowerleg01'+suffix;c='foot'+suffix
    hip=rest[a].head_local;knee=rest[b].head_local;distal=rest[c].head_local
    d=ankle-hip;length=d.length;axis=d.normalized();l1=(knee-hip).length;l2=(distal-knee).length
    length=max(abs(l1-l2)+.0001,min(length,l1+l2-.0001))
    ankle=hip+axis*length
    along=(l1*l1-l2*l2+length*length)/(2*length)
    pole=Vector((.045 if side_name=='L' else -.045,-1,0));pole=(pole-axis*pole.dot(axis)).normalized()
    joint=hip+axis*along+pole*math.sqrt(max(0,l1*l1-along*along))
    point_bone(a,a,b,joint-hip,delta);point_bone(b,b,c,ankle-joint,delta)
def local_gesture(name,axis,angle,delta):
    b=rig.pose.bones[name];parent=b.parent
    while parent and parent.name not in delta:parent=parent.parent
    parentq=delta[parent.name] if parent else Quaternion()
    delta_pose(name,parentq @ Quaternion(axis,angle),delta)
def moved_joint(name,delta):
    bone=rest[name]
    if not bone.parent:return bone.head_local.copy(),delta.get(name,Quaternion())
    head,rotation=moved_joint(bone.parent.name,delta)
    return head+rotation @ (bone.head_local-bone.parent.head_local),delta.get(name,rotation)

def palm_frame(along,index_side):
    y=along.normalized()
    x=(index_side-y*index_side.dot(y)).normalized()
    return Matrix((x,y,x.cross(y))).transposed().to_quaternion()

def resting_hand(sn):
    wrist=rest['wrist.'+sn].head_local
    mid=rest['finger3-1.'+sn].head_local
    index=rest['finger2-1.'+sn].head_local
    pinky=rest['finger5-1.'+sn].head_local
    return mid-wrist,(index-pinky).normalized(),palm_frame(mid-wrist,index-pinky)

def lap_height(surface,p):
    if surface is None:return None
    hit=surface.ray_cast(p+Vector((0,0,.26)),Vector((0,0,-1)),.70)[0]
    return hit.z if hit is not None else None

def lap_slope(surface,p,xy):
    a=lap_height(surface,p-xy*.035);b=lap_height(surface,p+xy*.035)
    return max(-.88,min(.88,(b-a)/.070)) if a is not None and b is not None else -.16

def relaxed_arms(sn,k,phase,weight,sit,delta,thigh_surface,correction=0,pad_lifts=None):
    arm='upperarm01.'+sn;elbow='lowerarm01.'+sn;wrist='wrist.'+sn
    shoulder,_=moved_joint(arm,delta)
    upper_len=(rest[elbow].head_local-rest[arm].head_local).length
    lower_len=(rest[wrist].head_local-rest[elbow].head_local).length
    upper_cycle=marker('arm'+sn,phase)
    lower_cycle=marker('forearm'+sn,phase-.035)
    upper=Vector((k*.105,.070+.25*(upper_cycle.y-arm_mean[sn].y)*weight,-1)).normalized()
    lower=Vector((-k*.028,-.385+.22*(lower_cycle.y-forearm_mean[sn].y)*weight,-1)).normalized()
    loose_elbow=shoulder+upper*upper_len
    loose_wrist=loose_elbow+lower*lower_len
    hand_offset,across,rest_frame=hand_frames[sn]
    # The knees come under the hands as the hips descend. Let one palm arrive slightly before the other.
    settle=ease((sit-(.23 if k==1 else .32))/(.72 if k==1 else .68))
    hip,_=moved_joint('upperleg01.'+sn,delta)
    knee,_=moved_joint('lowerleg01.'+sn,delta)
    palm=hip.lerp(knee,.49 if k==1 else .53)+Vector((k*.012,0,.073))
    thigh_forward=Vector((.025*k,-1,lap_slope(thigh_surface,palm,Vector((0,-1,0))))).normalized()
    along=Vector((k*.03,-.12,-1)).lerp(thigh_forward,settle)
    index_side=Vector((-k*.08,-1,.06)).lerp(Vector((-k,-.06,lap_slope(thigh_surface,palm,Vector((-k,0,0))))),settle)
    rotation=palm_frame(along,index_side) @ rest_frame.inverted()
    # Place the centre of the palm over the actual shorts mesh, allowing for soft tissue below the knuckles.
    if thigh_surface:
        support=lap_height(thigh_surface,palm)
        if support is not None:palm.z=support+.020
        palm.z+=correction
    goal=loose_wrist.lerp(palm-rotation @ (hand_offset*.60),settle)
    axis=(goal-shoulder).normalized()
    length=max(abs(upper_len-lower_len)+.001,min((goal-shoulder).length,upper_len+lower_len-.0008))
    pole=(loose_elbow-shoulder).lerp(Vector((k*.14,.26,-.24)),settle)
    pole=(pole-axis*pole.dot(axis)).normalized()
    depth=(upper_len**2-lower_len**2+length**2)/(2*length)
    bent=shoulder+axis*depth+pole*math.sqrt(max(0,upper_len**2-depth**2))
    dest=shoulder+axis*length
    point_bone(arm,arm,elbow,bent-shoulder,delta)
    point_bone(elbow,elbow,wrist,dest-bent,delta)
    delta_pose(wrist,rotation,delta)
    for digit in range(1,6):
        for segment in (1,2,3):
            name='finger'+str(digit)+'-'+str(segment)+'.'+sn
            curl=(.23+.048*(digit-2))*(1-.70*settle)*(.72 if segment==3 else 1) if digit>1 else 0
            local_gesture(name,across,-k*curl,delta)
            if settle:
                bone=rest[name]
                current=delta[name]
                digit_axis=(bone.tail_local-bone.head_local).normalized()
                # Each pad follows the curved thigh, including where the shorts end above the knee.
                head,_=moved_joint(name,delta)
                reach=bone.length
                xy=Vector((-.60*k if digit==1 else k*(digit-3.4)*.07,-1,0)).normalized()
                # A garment hem may stand above bare skin. Support the entire
                # phalanx across that ledge before letting the tip bend down.
                slopes=[]
                for fraction in (.40,.72,1.):
                    support=lap_height(thigh_surface,head+xy*reach*fraction)
                    if support is not None:
                        pad=.023-.003*segment+(pad_lifts or {}).get(digit,0)
                        slopes.append((support+pad-head.z)/(reach*fraction))
                bend=max(-.78,min(.55,max(slopes))) if slopes else -.18-.08*segment
                laid=xy*math.sqrt(1-bend*bend)+Vector((0,0,bend))
                target=(current @ digit_axis).lerp(laid,settle).normalized()
                delta_pose(name,(current @ digit_axis).rotation_difference(target) @ current,delta)

hand_indices={}
def support_errors(sn,surface):
    # Measure skin at both the palm and individual digits, including either side of a raised hem.
    mesh=body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    if sn not in hand_indices:
        groups={g.index:(int(g.name[6]) if g.name.startswith('finger') else 0)
                for g in body.vertex_groups if g.name.endswith('.'+sn) and g.name.startswith(('wrist.','metacarpal','finger'))}
        vertices=[]
        for v in mesh.vertices:
            member=max((g for g in v.groups if g.group in groups and g.weight>.40),key=lambda g:g.weight,default=None)
            if member:vertices.append((v.index,groups[member.group]))
        hand_indices[sn]=vertices
    gaps={}
    for index,part in hand_indices[sn]:
        p=mesh.vertices[index].co;top=lap_height(surface,p)
        if top is not None:gaps[part]=min(gaps.get(part,1.),p.z-top)
    return {part:max(-.035,min(.06,.001-gap)) for part,gap in gaps.items()}

leg_faces=None
def lap_surface():
    global leg_faces
    if not kit:return None
    bpy.context.view_layer.update()
    deps=bpy.context.evaluated_depsgraph_get()
    mesh=kit.evaluated_get(deps).data
    faces=[tuple(p.vertices) for p in mesh.polygons if p.material_index==1]
    if not faces:return None
    bare=body.evaluated_get(deps).data
    if leg_faces is None:
        groups={g.index for g in body.vertex_groups if 'leg' in g.name}
        leg_faces=[tuple(p.vertices) for p in bare.polygons if any(g.group in groups and g.weight>.1 for g in bare.vertices[p.vertices[0]].groups)]
    offset=len(mesh.vertices)
    return BVHTree.FromPolygons([v.co for v in mesh.vertices]+[v.co for v in bare.vertices],faces+[tuple(i+offset for i in face) for face in leg_faces])

hand_frames={sn:resting_hand(sn) for sn in ('L','R')}
arm_mean={sn:sum((Vector(v) for v in walk_capture['arm'+sn]),Vector())/len(walk_capture['arm'+sn]) for sn in ('L','R')}
forearm_mean={sn:sum((Vector(v) for v in walk_capture['forearm'+sn]),Vector())/len(walk_capture['forearm'+sn]) for sn in ('L','R')}
kit=next((o for o in actor.all_objects if o.get('awiw_piece')=='training_kit'),None)
fps=24;s.render.fps=fps;s.frame_start=1;s.frame_end=192
wide=camera('Performance | wide',(0,0,1),(0,0,.8),37)
close=camera('Performance | close',(0,0,1),(0,0,.8),56)
mid=(start+seat)*.5;mid.z=0
wide.location=mid+forward*(3.15*hscale)+side*(1.52*hscale)+Vector((0,0,1.32*hscale))
aim(wide,mid+Vector((0,0,height*.49)))
wide.data.lens=max(23,min(32,30/max(1,(start-seat).length/2.8)))
area('Performance | soft eye light',mid+forward*2.45+side*.95+Vector((0,0,2.25)),mid+Vector((0,0,1.2)),62,1.8,(1,.87,.76))
area('Performance | cool edge',mid-forward*.9-side*1.5+Vector((0,0,2.35)),mid+Vector((0,0,1.3)),48,1.4,(.73,.84,1))
channels={'eyeBlinkLeft','eyeBlinkRight','eyeLookInLeft','eyeLookOutRight','eyeLookOutLeft','eyeLookInRight','mouthSmileLeft','mouthSmileRight','browInnerUp','jawOpen','aa_ah_ax_01','p_b_m_21','ow_08'}
channels.update(['eyeLookDownLeft','eyeLookDownRight','eyeSquintLeft','eyeSquintRight'])
track=spec.get('face') or {}
samples=track.get('frames',[]);face_fps=track.get('fps',24)
external={k for row in samples for k in row['weights']};channels.update(external)
for k in channels:
    if k not in keys:raise ValueError('Unsupported performer face control: '+k)
def performance_face(f):
    blink=max(max(0,1-abs(f-n)/2.4) for n in (23,88,154))
    look=ease((f-sit_frame-11)/18);talk=max(0,min(1,(f-sit_frame-24)/7))
    if spec.get('speech')=='quiet':talk=0
    gaze=spec.get('gaze',.33)*look;smile=spec.get('smile',.20)*look
    pulse=lambda c,w:max(0,1-abs(f-c)/w)*talk
    weights={'eyeBlinkLeft':blink*.97,'eyeBlinkRight':blink,'eyeLookInLeft':max(gaze,0),'eyeLookOutRight':max(gaze,0),
       'eyeLookOutLeft':max(-gaze,0),'eyeLookInRight':max(-gaze,0),
       'mouthSmileLeft':smile,'mouthSmileRight':smile*.7,'browInnerUp':look*.09,
       'jawOpen':pulse(sit_frame+42,7)*.1,'p_b_m_21':pulse(sit_frame+32,4)*.6,
       'aa_ah_ax_01':pulse(sit_frame+40,6)*.46,'ow_08':pulse(sit_frame+48,7)*.39}
    check_seat=ease((f-walk_end+6)/13)*(1-ease((f-last_step+4)/18))
    weights.update(eyeLookDownLeft=.22*check_seat,eyeLookDownRight=.22*check_seat,
                   eyeSquintLeft=.036+.02*look,eyeSquintRight=.051+.014*look)
    return weights
def external_track():
    # Sparse external channels are independent; interpolate only their own sample times.
    result={}
    for k in external:
        seq=[(r['frame'],r['weights'][k]) for r in samples if k in r['weights']]
        result[k]=([t for t,v in seq],[v for t,v in seq])
    return result
curves=external_track()
from bisect import bisect_right
s.timeline_markers.clear()
for label,f in [('Walk',1),('Turn',walk_end),('Sit',sit_frame),('Look',sit_frame+18)]:s.timeline_markers.new(label,frame=f)
for f in range(1,s.frame_end+1):
    travel=pace((f-1)/max(1,walk_end-1))
    phase=phase_start+half_steps*.5*travel
    weight=ease((f-1)/8)*(1-ease((f-walk_end+9)/9))*min(1,distance/(.8*hscale))
    turn=unit((f-walk_end)/(last_step-walk_end))
    p,path_yaw=route(distance*travel)
    heading=yaw_lerp(path_yaw,final_yaw,ease(turn))
    pelvis=marker('pelvis',phase);twist=marker('twist',phase)
    q=rigid(heading+twist.y*weight)
    p+=rigid(heading) @ Vector((pelvis.x*leg*weight,0,0))
    if 0<turn<1:
        p+=rigid(heading) @ Vector(((-1 if first=='L' else 1)*.023*hscale*sin(2*pi*turn),0,0))
    sit=ease((f-last_step)/32)
    seated=seat+forward*.04;seated.z=0
    p=p.lerp(seated,sit)
    base_z=ankle_height+leg*(.980+.62*(pelvis.y-.980)*weight)-hip_height
    offset_z=base_z*(1-sit)+(seat.z+.092*hscale-hip_height)*sit
    targets={}
    for sn in ('L','R'):
        if f<=walk_end:
            fp,pitch=step(sn,phase,weight);foot_yaw=path_yaw
        else:
            fp,pitch,foot_yaw=pivot(sn,turn)
        targets[sn]=(fp,pitch,foot_yaw)
        # Keep the sole on its target even when the turning hip moves away from the planted shoe.
        hip_local=rest['upperleg01.'+sn].head_local*scale
        reach_xy=(p+q @ hip_local-fp).xy.length
        reach_z=math.sqrt(max(0,(leg*.995)**2-reach_xy**2))
        offset_z=min(offset_z,fp.z+ankle_height+reach_z-hip_local.z)
    rig.location=(p.x,p.y,offset_z);rig.rotation_euler=(0,0,heading+twist.y*weight)
    rig.keyframe_insert(data_path='location',frame=f);rig.keyframe_insert(data_path='rotation_euler',frame=f)
    delta={};look=ease((f-sit_frame-10)/20)
    breath=.008*sin(f*2*pi/94)
    local_gesture('spine02',(1,0,0),.035+.28*sin(pi*sit)+.048*sit+breath,delta)
    local_gesture('spine04',(0,0,1),(twist.x-twist.y)*weight,delta)
    local_gesture('neck01',(1,0,0),.065*sin(pi*turn)+.072*sin(pi*sit)-.034*look,delta)
    local_gesture('neck02',(0,0,1),-.095*look-.45*twist.x*weight,delta)
    local_gesture('head',(0,0,1),-.32*look+.19*sin(pi*turn)+.014*sin(f*.095),delta)
    for sn,k in [('L',1),('R',-1)]:
        fp,pitch,foot_yaw=targets[sn]
        ankle=q.inverted() @ (fp-p);ankle.z=fp.z-offset_z+ankle_height
        solve_leg(sn,ankle/scale,delta)
        delta_pose('foot.'+sn,q.inverted() @ rigid(foot_yaw+k*.035) @ Quaternion((1,0,0),-pitch),delta)
    surface=lap_surface() if sit>.20 else None
    for sn,k in [('L',1),('R',-1)]:
        relaxed_arms(sn,k,phase,weight,sit,delta,surface)
    if surface and sit>.82:
        bpy.context.view_layer.update()
        influence=ease((sit-.82)/.18)
        for sn,k in [('L',1),('R',-1)]:
            adjustment=support_errors(sn,surface).get(0,0)*influence
            relaxed_arms(sn,k,phase,weight,sit,delta,surface,adjustment)
            lifts={}
            for _ in range(5):
                bpy.context.view_layer.update()
                gaps=support_errors(sn,surface)
                if all(abs(gaps.get(d,0))<.0015 for d in range(1,6)):break
                for digit in range(1,6):
                    lifts[digit]=lifts.get(digit,0)+max(-.006,min(.022,gaps.get(digit,0)))*influence
                relaxed_arms(sn,k,phase,weight,sit,delta,surface,adjustment,lifts)
    for name in delta:rig.pose.bones[name].keyframe_insert(data_path='rotation_quaternion',frame=f,group=name)

    weights=performance_face(f)
    for k,(times,vals) in curves.items():
        tm=(f-1)*face_fps/fps;j=bisect_right(times,tm)
        if j==0:weights[k]=0
        elif j==len(times):weights[k]=vals[-1]
        else:weights[k]=vals[j-1]+(vals[j]-vals[j-1])*(tm-times[j-1])/(times[j]-times[j-1])
    for k in channels:keys[k].value=weights.get(k,0);keys[k].keyframe_insert(data_path='value',frame=f,group='Facial performance')
    target=p+Vector((0,0,height*.83+offset_z));close.location=target+forward*(1.92*hscale)+side*(.72*hscale)+Vector((0,0,.105*hscale))
    aim(close,target);close.keyframe_insert(data_path='location',frame=f);close.keyframe_insert(data_path='rotation_euler',frame=f)
# Fit the fixed wide lens to the performed arc. A foot can approach the
# camera more closely in mid-stride than at either end of the blocking.
shoe=next((o for o in actor.all_objects if o.get('awiw_piece')=='shoes05'),None)
if shoe:
    original_size=(s.render.resolution_x,s.render.resolution_y)
    s.render.resolution_x,s.render.resolution_y=1920,1080
    extent=.465
    for frame in range(1,sit_frame+1,3):
        s.frame_set(frame)
        wearing=shoe.evaluated_get(bpy.context.evaluated_depsgraph_get())
        points=[wearing.matrix_world @ Vector(v) for v in wearing.bound_box]
        points.append(rig.matrix_world @ rig.pose.bones['head'].head+Vector((0,0,.17*hscale)))
        for point in points:
            uv=world_to_camera_view(s,wide,point)
            extent=max(extent,abs(uv.x-.5),abs(uv.y-.5))
    wide.data.lens*=.465/extent
    s.render.resolution_x,s.render.resolution_y=original_size
s['AWIW_take']=json.dumps(spec,ensure_ascii=False);s.frame_set(sit_frame+24);s.camera=wide

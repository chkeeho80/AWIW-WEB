from mathutils import Matrix
# Positions are metres. Heading points from the seat towards the actor's knees.
seat=Vector(spec['seat']);start=Vector((*spec['start'],seat.z));forward=Vector((cos(math.radians(spec['heading'])),sin(math.radians(spec['heading'])),0))
side=Vector((-forward.y,forward.x,0))
height=rig['heightM'];scale=rig['standingScale'];sole=rig['sole']
sit_frame=round(spec['sitAt']*24)+1
stand=seat+forward*.48
last_step=sit_frame-32;walk_end=last_step-18
hscale=height/1.82
# Bend the walking line out in front of the seat so the actor clears its nearest arm.
bend=stand+forward*.28+side*(.66 if (start-stand).dot(side)>0 else -.66)
start.z=bend.z=stand.z=0
for bone in rig.pose.bones:bone.matrix_basis=Matrix.Identity(4)
rig.animation_data_clear()
rest=rig.data.bones
rigid=lambda a: Quaternion((0,0,1),a)
def ease(u):u=max(0,min(1,u));return u*u*(3-2*u)
def orient(direction):return math.atan2(direction.x,-direction.y)
def yaw_lerp(a,b,t):return a+math.atan2(sin(b-a),cos(b-a))*t
def bez(t):return (1-t)**2*start+2*(1-t)*t*bend+t*t*stand
steps=max(4,min(12,round(((bend-start).length+(stand-bend).length)/(.42*hscale))))
yaw_end=orient(forward)
def route(t):
    if t<1:
        t=max(t,0);p=bez(t);d=(1-t)*(bend-start)+t*(stand-bend)
        return p,orient(d)
    return stand,yaw_lerp(orient(stand-bend),yaw_end,ease((t-1)/.43))
def footprint(t,k):
    p,a=route(t);return p+rigid(a) @ Vector((k*.118*hscale,0,0))
def foot_progress(t,k):
    # Each foot stays at a fixed world-space point between swings.
    marks=[0]+[i/steps for i in range(1,steps+1) if (i%2==0)==(k==1)]+[1.20 if k==1 else 1.42]
    p=footprint(0,k)
    for j in range(1,len(marks)):
        end=marks[j];begin=max(marks[j-1],end-(.91/steps if end<=1 else .19))
        dest=footprint(end,k)
        if t<begin:return p
        if t<end:
            u=(t-begin)/(end-begin);v=p.lerp(dest,ease(u));v.z+=sin(pi*u)*.085*hscale;return v
        p=dest
    return p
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
    along=(l1*l1-l2*l2+length*length)/(2*length)
    pole=Vector((.045 if side_name=='L' else -.045,-1,0));pole=(pole-axis*pole.dot(axis)).normalized()
    joint=hip+axis*along+pole*math.sqrt(max(0,l1*l1-along*along))
    point_bone(a,a,b,joint-hip,delta);point_bone(b,b,c,ankle-joint,delta)
    delta_pose(c,Quaternion(),delta)
def local_gesture(name,axis,angle,delta):
    b=rig.pose.bones[name];parent=b.parent
    while parent and parent.name not in delta:parent=parent.parent
    parentq=delta[parent.name] if parent else Quaternion()
    delta_pose(name,parentq @ Quaternion(axis,angle),delta)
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
    t=min(1,(f-1)/max(1,walk_end-1)) if f<=walk_end else 1+.43*min(1,(f-walk_end)/18)
    p,yaw=route(t);sit=ease((f-last_step)/32);seated=seat+forward*.04;seated.z=0
    p=p.lerp(seated,sit);phase=pi*t*steps
    walk_fade=(1-ease((t-.91)/.13))*ease(t/.10)
    q=rigid(yaw);base_z=-sole*scale-.019*hscale+.014*hscale*sin(phase)**2*walk_fade
    hip_h=rest['upperleg01.L'].head_local.z*scale
    # Sit bones lie below the hip joint. The character settles onto the seat at the end of the descent.
    offset_z=base_z*(1-sit)+(seat.z+.092*hscale-hip_h)*sit
    rig.location=(p.x,p.y,offset_z);rig.rotation_euler=(0,0,yaw)
    rig.keyframe_insert(data_path='location',frame=f);rig.keyframe_insert(data_path='rotation_euler',frame=f)
    delta={};look=ease((f-sit_frame-10)/20)
    local_gesture('spine04',(1,0,0),.055+.23*sin(pi*sit)-.035*sit,delta)
    local_gesture('head',(0,0,1),-.40*look+.035*sin(phase)*walk_fade,delta)
    local_gesture('neck02',(0,0,1),-.10*look,delta)
    for sn,k in [('L',1),('R',-1)]:
        fp=foot_progress(t,k);ankle=q.inverted() @ (fp-p);ankle.z=fp.z-offset_z+(rest['foot.'+sn].head_local.z-sole)*scale
        solve_leg(sn,ankle/scale,delta)
        arm='upperarm01.'+sn;elbow='lowerarm01.'+sn;hand='wrist.'+sn
        swing=.25*sin(phase)*walk_fade*k
        point_bone(arm,arm,elbow,Vector((k*.15,swing-.19*sit,-1)),delta)
        point_bone(elbow,elbow,hand,Vector((k*.055,swing-.20-.84*sit,-1+.55*sit)),delta)
        for fi in range(2,6):local_gesture('finger'+str(fi)+'-1.'+sn,(1,0,0),-.095,delta)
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
s['AWIW_take']=json.dumps(spec,ensure_ascii=False);s.frame_set(sit_frame+24);s.camera=wide

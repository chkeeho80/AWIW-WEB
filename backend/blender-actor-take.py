from mathutils import Matrix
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
walk_end=max(12,min(last_step-15,round(24*(.53+distance/(1.06*hscale)))))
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
normal=Vector((-direction.y,direction.x,0))
arc=min(.11*hscale,distance*.08)*(-1 if normal.dot(forward)<0 else 1)
def route(d):
    u=unit(d/max(distance,.0001))
    center=start.lerp(stand,u)+normal*(4*arc*u*(1-u))
    tangent=direction+normal*(4*arc*(1-2*u)/max(distance,.0001))
    return center,orient(tangent)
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
    base_z=ankle_height+leg*(.972+(pelvis.y-.972)*weight)-hip_height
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
    local_gesture('spine02',(1,0,0),.04+.35*sin(pi*sit),delta)
    local_gesture('spine04',(0,0,1),(twist.x-twist.y)*weight,delta)
    local_gesture('neck02',(0,0,1),-.095*look-.45*twist.x*weight,delta)
    local_gesture('head',(0,0,1),-.32*look+.10*sin(pi*turn),delta)
    for sn,k in [('L',1),('R',-1)]:
        fp,pitch,foot_yaw=targets[sn]
        ankle=q.inverted() @ (fp-p);ankle.z=fp.z-offset_z+ankle_height
        solve_leg(sn,ankle/scale,delta)
        delta_pose('foot.'+sn,q.inverted() @ rigid(foot_yaw+k*.035) @ Quaternion((1,0,0),-pitch),delta)
        arm='upperarm01.'+sn;elbow='lowerarm01.'+sn;hand='wrist.'+sn
        upper=Vector((k*.17,-.045,-1)).normalized().lerp(marker('arm'+sn,phase),weight)
        lower=Vector((k*.06,-.29,-1)).normalized().lerp(marker('forearm'+sn,phase),weight)
        reach=sin(pi*sit)
        upper=upper.lerp(Vector((k*.21,-.26-.37*reach,-1)).normalized(),sit+.43*reach*(1-sit))
        lower=lower.lerp(Vector((k*.10,-1.10,-.40)).normalized(),sit+.46*reach*(1-sit))
        point_bone(arm,arm,elbow,upper,delta)
        point_bone(elbow,elbow,hand,lower,delta)
        for fi in range(2,6):local_gesture('finger'+str(fi)+'-1.'+sn,(1,0,0),-.12-.016*(fi-2),delta)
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

from bisect import bisect_left
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix
from mathutils.bvhtree import BVHTree
# Positions are metres. Heading is the way the body faces at the end (seated: from the seat towards the knees).
# The motion is the direction's: begin standing at start, or seated on startSeat (facing startHeading) and get up at riseAt;
# walk; end seated on seat, or standing still at stop. ("Walk to a seat and sit" was only the motion the stand-in was first
# tested with; until 2026-11-30 it was the only one a shoot could film.)
begin_seated=spec.get('begin')=='sit';end_standing=spec.get('end')=='stand'
forward=Vector((cos(math.radians(spec['heading'])),sin(math.radians(spec['heading'])),0))
side=Vector((-forward.y,forward.x,0))
if end_standing:seat=Vector((*spec['stop'],0))
else:seat=Vector(spec['seat'])
if begin_seated:
    start_seat=Vector(spec['startSeat'])
    sh=spec.get('startHeading')
    if sh is None:
        away=Vector((seat.x-start_seat.x,seat.y-start_seat.y,0))
        sh=math.degrees(math.atan2(away.y,away.x)) if away.length>.001 else spec['heading']
    start_forward=Vector((cos(math.radians(sh)),sin(math.radians(sh)),0))
    start=start_seat+start_forward*.46
else:
    start=Vector((*spec['start'],0))
if spec.get('height') and abs(spec['height']-rig['heightM'])>.001:
    rig['standingScale']=rig['standingScale']*spec['height']/rig['heightM'];rig['heightM']=spec['height']
    rig.scale=(rig['standingScale'],)*3;rig.location.z=-rig['sole']*rig['standingScale']
height=rig['heightM'];scale=rig['standingScale'];sole=rig['sole']
sit_frame=round(spec['sitAt']*24)+1
stand=seat.copy() if end_standing else seat+forward*.46
stand.z=start.z=0
rise_frame=round(spec.get('riseAt',.4)*24)+1 if begin_seated else 1
walk_from=rise_frame+22 if begin_seated else 1   # stepping off begins as he is nearly up
hscale=height/1.82
distance=(stand-start).length
last_step=sit_frame if end_standing else sit_frame-32   # standing: arrived and turned by sitAt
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
clearance=0 if end_standing else min(abs(lateral)*.49,.83*hscale)   # a seat is approached from its open side
first_mark+=forward*clearance
second_mark+=forward*clearance*.87
# A via point (from the Set studio plan) steers around furniture: with both inner control points at
# C=(8V-start-stand)/6 the curve passes exactly through V halfway along.
if spec.get('via'):
    via=Vector((*spec['via'],0))
    first_mark=second_mark=(via*8-start-stand)/6
def curve(t):
    u=1-t
    return start*u**3+3*first_mark*u*u*t+3*second_mark*u*t*t+stand*t**3
def tangent(t):
    return (1-t)**2*(first_mark-start)+2*(1-t)*t*(second_mark-first_mark)+t*t*(stand-second_mark)
route_table=[curve(i/64) for i in range(65)]
# A door the walk goes through stands open: its leaf (and its knob) is taken out of the shot. The set's doors are closed, and
# a man walking out of the bathroom walked through a shut door in the guide, so the video drew a room of its own (towel C2,
# 2026-12-01). Only doors on the walk: every other door stays as it is.
_doors=bpy.data.collections.get('Doors')
if _doors:
    for _o in _doors.all_objects:
        if _o.type!='MESH' or any(w in _o.name.lower() for w in ('frame','jamb','head','lintel')):continue
        _c=[_o.matrix_world@Vector(v) for v in _o.bound_box];_x=[v.x for v in _c];_y=[v.y for v in _c]
        # (and the door of a room someone waits in, just behind it: Leo in the bathroom while its steam comes out, C1)
        _near=lambda p,m:min(_x)-m<=p.x<=max(_x)+m and min(_y)-m<=p.y<=max(_y)+m
        if any(_near(p,.3) for p in route_table) or _near(start,1.0) or _near(stand,1.0):
            _o.hide_render=True;_o.hide_viewport=True;print('DOOR OPEN',_o.name)
stations=[0.]
for a,b in zip(route_table,route_table[1:]):stations.append(stations[-1]+(b-a).length)
distance=stations[-1]
def route(d):
    d=max(0,min(distance,d))
    j=max(1,min(64,bisect_left(stations,d)))
    t=(j-1+(d-stations[j-1])/max(.000001,stations[j]-stations[j-1]))/64
    return curve(t),orient(tangent(t))

walk_end=max(walk_from+12,min(last_step-15,walk_from+round(24*(.53+distance/(1.06*hscale)))))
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
    return p+rigid(a) @ Vector(((1 if sn=='L' else -1)*.120*hscale,0,0))
def swing_progress(sn,t,shift):
    return t-marker('ankle'+sn,t+shift)[1]/walk_capture['stride']
def step(sn,phase,weight):
    shift=0 if sn=='L' else .5
    local=(phase-shift)%1;strike=phase-local;takeoff=.53
    p=contact(sn,strike)
    yaw=route((strike+.25-phase_start)*stride)[1]
    if local>takeoff:
        a=swing_progress(sn,takeoff,shift);b=swing_progress(sn,1,shift)
        u=unit((swing_progress(sn,local,shift)-a)/max(.01,b-a))
        # Sample the curved path under the airborne foot. Interpolating its endpoints
        # cuts inside the bend and can put the swinging shoe across the stance shoe.
        origin,yaw=route((strike+.25-phase_start+u)*stride)
        k=1 if sn=='L' else -1
        lateral=rigid(yaw) @ Vector((k,0,0))
        p=origin+lateral*(.120+.025*sin(pi*u)**2)*hscale
        other='R' if sn=='L' else 'L'
        support=contact(other,strike+.5)
        ahead=rigid(yaw) @ Vector((0,-1,0))
        overlap=ease((.36-abs((p-support).dot(ahead))/hscale)/.12)
        margin=.177*hscale-(p-support).dot(lateral)
        p+=lateral*overlap*max(0,margin)*min(1,8*u,8*(1-u))
    pitch=max(-.78,min(.45,marker('pitch'+sn,phase)))*weight
    roll=max(sin(pitch)*.051,-sin(pitch)*.158)*hscale
    lift=max(0,marker('ankle'+sn,phase)[2])*leg*weight
    p.z=max(roll,lift)
    return p,pitch,yaw
final_yaw=orient(forward)
approach_yaw=route(distance)[1]
turn_angle=yaw_lerp(approach_yaw,final_yaw,1)-approach_yaw
turn_sign=1 if turn_angle>=0 else -1
turn_data=walk_capture['turn']
turn_gain=min(1,abs(turn_angle)/turn_data['angle'])
turn_count=max(1,math.ceil(abs(turn_angle)/math.radians(100)))
if turn_count>1:
    pivot_budget=min(39,round(last_step*.40))
    walk_end=max(walk_from+12,min(walk_end,last_step-pivot_budget))

def turn_sample(name,t):
    seq=turn_data[name]
    i=unit(t)*(len(seq)-1)
    a=min(int(i),len(seq)-2)
    x,y=seq[a:a+2]
    if isinstance(x,list):return Vector(x).lerp(Vector(y),i-a)
    return x+(y-x)*(i-a)

def turn_phase(t):
    repeat=min(int(unit(t)*turn_count),turn_count-1)
    return repeat,unit(t)*turn_count-repeat

def turn_heading(t):
    repeat,phase=turn_phase(t)
    return (repeat+turn_sample('heading',phase))/turn_count

def turn_side(sn):
    return sn if turn_sign>0 else ('L' if sn=='R' else 'R')

def pivot(sn,t):
    k=1 if sn=='L' else -1
    initial,_,initial_yaw=step(sn,phase_end,0)
    phase=turn_side(sn)
    repeat,clock=turn_phase(t)
    u=turn_sample('step'+phase,clock)
    entry=approach_yaw+turn_angle*repeat/turn_count
    local=rigid(-approach_yaw) @ (initial-stand)
    # Sweep each shoe around the stance centre and keep its world transform on support.
    # A straight chord through the centre cuts through the loaded leg on large turns.
    target=Vector((k*.134*hscale,k*.021*hscale,0))
    if repeat:
        local=target
        initial_yaw=entry
    offset=local.lerp(target,u)
    offset.x+=k*.044*hscale*sin(pi*u)**2*turn_gain
    position=stand+rigid(entry+turn_angle*u/turn_count) @ offset
    position.z=(turn_sample('lift'+phase,clock)*leg+.025*hscale*sin(pi*u)**2)*min(1,.33+turn_gain)
    return position,0,yaw_lerp(initial_yaw,entry+turn_angle/turn_count,u)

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
    # Preserve small outward and fore-aft components of the measured arm swing.
    upper_delta=(upper_cycle-arm_mean[sn])*(.48*weight)
    lower_delta=(lower_cycle-forearm_mean[sn])*(.48*weight)
    for motion,channel in ((upper_delta,'arm'),(lower_delta,'forearm')):
        response=turn_sample(channel+turn_side(sn),turn_clock)
        response.x*=turn_sign
        motion+=response*turn_gain
    upper=(Vector((k*.115,.070,-1))+upper_delta).normalized()
    lower=(Vector((-k*.028,-.385,-1))+lower_delta).normalized()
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
def fit_training_shorts():
    """Fit an opaque knit lining to the cast body, under the loose outer shell."""
    if not kit or len(kit.data.materials)<2 or not kit.data.materials[1].name.startswith('Graphite | running shorts'):
        return
    shorts={i for poly in kit.data.polygons if poly.material_index==1 for i in poly.vertices}
    if not shorts:return
    heights=[kit.data.vertices[i].co.z for i in shorts]
    hem,waist=min(heights),max(heights)
    previous=rig.data.pose_position
    rig.data.pose_position='REST'
    bpy.context.view_layer.update()
    try:
        mesh=body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        leg_groups={g.index for g in body.vertex_groups if 'leg' in g.name or g.name.startswith(('pelvis','root','spine05'))}
        def on_hips(v):
            return any(g.group in leg_groups and g.weight>.08 for g in v.groups)
        # The existing masks exclude helper geometry. Continue the lining under
        # the jersey where the bent abdomen meets the shorts during sitting.
        has_jersey=any(poly.material_index==0 for poly in kit.data.polygons)
        top=waist+(.115 if has_jersey else -.006)
        faces=[tuple(poly.vertices) for poly in mesh.polygons
               if hem-.080<poly.center.z<top+.060 and on_hips(mesh.vertices[poly.vertices[0]])]
        if not faces:return
        indices=sorted({i for face in faces for i in face})
        offsets={old:new for new,old in enumerate(indices)}
        data=bpy.data.meshes.new('Running shorts | fitted lining')
        data.from_pydata([mesh.vertices[i].co+mesh.vertices[i].normal*.0025 for i in indices],[],
                         [[offsets[i] for i in face] for face in faces])
        data.update()
        liner=bpy.data.objects.new('Running shorts | compression lining',data)
        actor.objects.link(liner)
        liner.parent=body.parent;liner.matrix_parent_inverse=body.matrix_parent_inverse.copy()
        liner.matrix_basis=body.matrix_basis.copy()
        liner['awiw_piece']='shorts_lining'
        data.materials.append(kit.data.materials[1])
        for poly in data.polygons:poly.use_smooth=True
        groups=[liner.vertex_groups.new(name=g.name) for g in body.vertex_groups]
        for i in indices:
            for g in mesh.vertices[i].groups:
                if g.weight>0:groups[g.group].add([offsets[i]],g.weight,'REPLACE')
        # Cut across the underlying quads. Selecting whole faces leaves a sawtooth
        # at the hem, especially where the thigh has a coarse diagonal edge.
        import bmesh
        pattern=bmesh.new()
        try:
            pattern.from_mesh(data)
            for level,lower in ((hem-.014,True),(top,False)):
                bmesh.ops.bisect_plane(pattern,geom=list(pattern.verts)+list(pattern.edges)+list(pattern.faces),
                                      plane_co=(0,0,level),plane_no=(0,0,1),dist=.00001,
                                      clear_inner=lower,clear_outer=not lower)
            pattern.to_mesh(data)
            data.update()
        finally:
            pattern.free()
        modifier=liner.modifiers.new('Follow the performer','ARMATURE')
        modifier.object=rig
        source=next(m for m in body.modifiers if m.type=='ARMATURE')
        modifier.use_deform_preserve_volume=source.use_deform_preserve_volume
        rim=liner.modifiers.new('Finished knit edge','SOLIDIFY');rim.thickness=.0012
        # Saved casts may have a different rest surface from the base mesh because
        # their body shape keys are active. Use that same surface for the skin mask.
        fitted=body.shape_key_add(name='Temporary fitted wardrobe surface',from_mix=True)
        try:
            # A broad linear ramp interpolates across long thigh edges. Its
            # midpoint cuts the skin five millimetres inside the finished lining.
            lower_skin,upper_skin=hem-.009,top-.012
            covered={v.index:min(1,.5+(fitted.data[v.index].co.z-lower_skin)/.16,
                                   .5+(upper_skin-fitted.data[v.index].co.z)/.16)
                     for v in body.data.vertices if on_hips(v)}
        finally:
            body.shape_key_remove(fitted)
        group=body.vertex_groups.new(name='Inside running shorts')
        for index,weight in covered.items():
            if weight>0:group.add([index],weight,'REPLACE')
        mask=body.modifiers.new('Skin inside fitted shorts','MASK')
        mask.vertex_group=group.name;mask.invert_vertex_group=True
        mask.use_smooth=True;mask.threshold=.5
    finally:
        rig.data.pose_position=previous
        bpy.context.view_layer.update()

fit_training_shorts()
fps=24;s.render.fps=fps;s.frame_start=1;s.frame_end=int(spec.get('frames') or 192)   # the cut's length (blender-actors.mjs takeFrames)
wide=camera('Performance | wide',(0,0,1),(0,0,.8),37)
close=camera('Performance | close',(0,0,1),(0,0,.8),56)
close.data.dof.use_dof=True
close.data.dof.aperture_fstop=4.5
mid=(start+seat)*.5;mid.z=0
# The wide frames everyone in the shot: the second person where he starts and where he walks to (until 2026-11-30 it
# framed the walker alone, and a partner backing away left the frame).
pp=spec.get('partner') or {}
partner_spots=[Vector((*xy,0)) for xy in (pp.get('at'),(pp.get('walk') or {}).get('to')) if xy]
if partner_spots:
    group=[start,seat.copy()]+partner_spots
    for v in group:v.z=0
    mid=sum(group,Vector())/len(group);mid.z=0
wide_way=(forward*3.15+side*1.52)*hscale
if partner_spots:
    # Two who end facing each other are seen from the side (as the two-shot), not over the other's shoulder.
    line=partner_spots[-1]-stand;line.z=0
    if line.length>.05 and abs(forward.dot(line.normalized()))>.5:
        perp=Vector((-line.y,line.x,0)).normalized()
        if perp.dot(side)<0:perp=-perp
        wide_way=perp*(3.45*hscale)
wide.location=mid+wide_way+Vector((0,0,1.32*hscale))
aim(wide,mid+Vector((0,0,height*.49)))
wide.data.lens=max(23,min(32,30/max(1,(start-seat).length/2.8)))
# Keep the wide camera in the room. In a small room the fixed offset put it beyond a wall (Leo's living
# room, 2026-11-28: half a metre outside, looking in through a window). Looking from the walk towards
# the camera, the first tall thing in the way (a wall or window, not a sofa or the stand-in) is where it
# stops, a little in front; the lens widens by as much as the camera came closer, to keep the framing.
def keep_inside(cam,target):
    deps=bpy.context.evaluated_depsgraph_get()
    group=bpy.data.collections.get('AWIW.Actor')
    mine={o.name for o in group.all_objects} if group else set()
    offset=cam.location-target;length=offset.length;way=offset.normalized()
    origin=target.copy();gone=0.0
    while gone<length-.01:
        hit,loc,_n,_i,obj,_m=s.ray_cast(deps,origin,way,distance=length-gone)
        if not hit:return
        gone+=(loc-origin).length
        # Anything reaching above head-ish height blocks the view (a wall, a window's glass, a tall
        # shelf); a sofa or table below it does not.
        top=max((obj.matrix_world@Vector(c)).z for c in obj.bound_box) if obj is not None else 0
        if obj is not None and obj.name not in mine and top>=1.5:
            near=max(1.2,gone-.3)
            if near<length:
                # A slanted look meets the wall's middle (where the glass is): step in until nothing is
                # within 35 cm behind the camera, so it never sits inside the wall's thickness.
                for _ in range(12):
                    back=s.ray_cast(deps,target+way*near,way,distance=.35)
                    if not back[0] or near<=1.2:break
                    near=max(1.2,near-.1)
                cam.location=target+way*near
                cam.data.lens=max(16,cam.data.lens*near/length)
                print('WIDE_CAMERA_INSIDE',obj.name,round(length,2),'->',round(near,2))
            return
        origin=loc+way*.01;gone+=.01
chosen=bpy.data.objects.get(spec.get('camera') or '')
if chosen is not None and chosen.type=='CAMERA':
    # A camera of the set itself (its place pictures are made from that view).
    wide.matrix_world=chosen.matrix_world.copy()
    wide.data.lens=chosen.data.lens;wide.data.sensor_width=chosen.data.sensor_width;wide.data.sensor_fit=chosen.data.sensor_fit
    wide.data.shift_x=chosen.data.shift_x;wide.data.shift_y=chosen.data.shift_y
    print('WIDE_CAMERA_FROM_SET',chosen.name)
else:
    if spec.get('camera'):print('WIDE_CAMERA_UNKNOWN',spec.get('camera'))
    keep_inside(wide,mid+Vector((0,0,height*.49)))
    aim(wide,mid+Vector((0,0,height*.49)))
area('Performance | soft eye light',mid+forward*2.45+side*.95+Vector((0,0,2.25)),mid+Vector((0,0,1.2)),62,1.8,(1,.87,.76))
area('Performance | cool edge',mid-forward*.9-side*1.5+Vector((0,0,2.35)),mid+Vector((0,0,1.3)),48,1.4,(.73,.84,1))
channels={'eyeBlinkLeft','eyeBlinkRight','eyeLookInLeft','eyeLookOutRight','eyeLookOutLeft','eyeLookInRight','mouthSmileLeft','mouthSmileRight','browInnerUp','jawOpen','aa_ah_ax_01','p_b_m_21','ow_08'}
channels.update(['eyeLookDownLeft','eyeLookDownRight','eyeSquintLeft','eyeSquintRight'])
track=spec.get('face') or {}
samples=track.get('frames',[]);face_fps=track.get('fps',24)
external={k for row in samples for k in row['weights']};channels.update(external)
for k in channels:
    if k not in keys:raise ValueError('Unsupported performer face control: '+k)
if LOOK=='mannequin':spec['smile']=0;spec['speech']='quiet'
def performance_face(f):
    def eyelid(offset):
        # The lid closes faster than it opens. Let the two lids settle independently.
        def close_open(n):
            t=f-n-offset
            return ease((t+2.0)/2.0) if t<=0 else 1-ease(t/3.1)
        return max(close_open(n) for n in (23,last_step-11,sit_frame+22))
    blink_l,blink_r=eyelid(.22),eyelid(0)
    look=ease((f-sit_frame-11)/18);talk=max(0,min(1,(f-sit_frame-24)/7))
    if spec.get('speech')=='quiet':talk=0
    search=ease((f-walk_end+7)/5)*(1-ease((f-last_step+12)/7))
    gaze=spec.get('gaze',.33)*look-turn_sign*.23*turn_gain*search
    smile=spec.get('smile',.20)*look
    pulse=lambda c,w:max(0,1-abs(f-c)/w)*talk
    weights={'eyeBlinkLeft':blink_l*.97,'eyeBlinkRight':blink_r,'eyeLookInLeft':max(gaze,0),'eyeLookOutRight':max(gaze,0),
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
# ---------- the follow (tracking) camera ----------
# Where it stands is the cut's: spec.follow {angle, distance, height}. angle is degrees round the person from
# the way he faces at the end (0 his face, 90 his left, -90 his right, 180 his back), distance metres from
# his chest, height low (from about the waist, looking up), chest or high (looking down). Until 2026-11-30 it
# was always 1.92 m in front and .72 m to the side at chest height (the test of the first shoot), which put it
# behind a wall when he stopped near one, and behind the other person when two ended facing each other.
# Given no angle, the side is chosen: the first of a few that neither a wall nor the other person blocks.
follow_spec=spec.get('follow') or {}
FOLLOW_HEIGHT={'low':-.5,'chest':.105,'high':.5}
follow_lift=FOLLOW_HEIGHT.get(follow_spec.get('height'),.105)*hscale
follow_distance=float(follow_spec.get('distance') or 2.05*hscale)
follow_frames=[]
walker_track={}
# ---------- directed cameras (spec.shots) ----------
# Every camera of a cut is the direction's: a list of keys in time, each saying where the camera is (round a person —
# the angle from the way he faces at that moment, 0 his face, 90 his left, -90 his right, 180 his back — at a distance
# and a height above the floor; or a point in the room), what it looks at (walker, partner, both, or a point) and how
# much it shows (size: full, knee, waist, chest, face; or a lens in mm). Between keys the camera goes smoothly from
# one to the next while each key keeps tracking its person, so following, going round, rising overhead, pushing in
# and pulling out are all one thing. (Until 2026-11-30 the shoot had three fixed cameras: a wide 3.15 m in front, a
# follow 1.92 m in front and to the side at chest height on a 56 mm lens, and a follow that ended on a chest-up
# profile two-shot.) A key the room blocks is not moved: it is reported in spec.shotNotes for the director.
SHOT_SIZE={'wide':3.6,'full':2.15,'knee':1.45,'waist':1.0,'chest':.68,'face':.36,'feet':.55}
SHOT_HEIGHT={'floor':.25,'low':.75,'waist':1.0,'chest':1.3,'eye':1.6,'high':2.3,'overhead':3.2}
def partner_track(f):
    pp_=spec.get('partner') or {}
    if not pp_.get('at'):return None
    pw=pp_.get('walk') or None
    a=Vector((pp_['at'][0],pp_['at'][1],0));b=Vector((pw['to'][0],pw['to'][1],0)) if pw else a
    f0=(float(pw.get('from',.5)) if pw else 0)*fps+1;f1=(float(pw['until']) if pw else 0)*fps+1
    u=0 if not pw else max(0.0,min(1.0,(f-f0)/max(1,f1-f0)));u=u*u*(3-2*u)
    at=a.lerp(b,u);ph=float(pp_.get('height',1.8))
    hz=ph*.92-.1 if pp_.get('pose')=='stand' else .45+ph*.5-.1
    wf=walker_track.get(f,walker_track[max(walker_track)])[0]
    look=(wf-at);look.z=0
    if pw and not pw.get('backward') and 1<f-f0<f1-f0:look=(b-a)
    look=look.normalized() if look.length>1e-4 else Vector((1,0,0))
    return (at,Vector((at.x,at.y,hz)),look)
def person(who,f):
    f=max(1,min(f,max(walker_track)))
    if who=='partner':
        t=partner_track(f)
        if t:return t
    feet,eye,h=walker_track[f]
    return (feet,eye,Vector((math.sin(h),-math.cos(h),0)))
def smooth_person(who,f,k=8):
    # Following a person, not his hips: his place and facing averaged over a third of a second, so the camera does not
    # copy every sway of the walk.
    rows=[person(who,g) for g in range(f-k,f+k+1)]
    feet=sum((r[0] for r in rows),Vector())/len(rows);eye=sum((r[1] for r in rows),Vector())/len(rows)
    face=sum((r[2] for r in rows),Vector());face=face.normalized() if face.length>1e-4 else rows[k][2]
    return feet,eye,face
LOOK_PART={'head':-.08,'chest':-.38,'waist':-.7,'feet':None}
def look_point(look,f,part='head'):
    # What the camera looks at: a point, one person or both — at the head (default), chest, waist or feet.
    if isinstance(look,list):return Vector(look[:3]) if len(look)>=3 else Vector((look[0],look[1],1.2))
    if look=='both' and spec.get('partner'):
        a=smooth_person('walker',f)[1];b=smooth_person('partner',f)[1];return (a+b)/2-Vector((0,0,.12))
    feet,eye,_=smooth_person('partner' if look=='partner' else 'walker',f)
    if part=='feet':return Vector((feet.x,feet.y,.12))
    return eye+Vector((0,0,LOOK_PART.get(part,-.08)))
def key_place(key,f):
    frm=key.get('from') or {}
    if isinstance(frm.get('at'),list):
        at=frm['at'];return Vector((at[0],at[1],at[2] if len(at)>2 else 1.4))
    who='partner' if frm.get('who')=='partner' else 'walker'
    feet,eye,face=smooth_person(who,f)
    a=math.radians(float(frm.get('angle',0)));side_=Vector((-face.y,face.x,0))
    way=(face*math.cos(a)+side_*math.sin(a)).normalized()
    hz=frm.get('height','chest');hz=SHOT_HEIGHT.get(hz,1.3) if isinstance(hz,str) else float(hz)
    pos=feet+way*float(frm.get('distance',2.0));pos.z=hz;return pos
def key_lens(key,f,pos,target):
    size=key.get('size','waist')
    if isinstance(size,(int,float)):return float(size)
    d=max(.4,(target-pos).length);extent=SHOT_SIZE.get(size,1.0)
    lens=d*23.5/extent   # the 832x544 frame on a 36 mm sensor fitted across: 23.5 mm tall
    if key.get('look')=='both' and spec.get('partner'):
        a=smooth_person('walker',f)[1];b=smooth_person('partner',f)[1]
        spread=(Vector((a.x,a.y))-Vector((b.x,b.y))).length+.9
        lens=min(lens,d*36/spread)
    return max(12,min(135,lens))
def blocked_from(target,pos):
    deps=bpy.context.evaluated_depsgraph_get();group=bpy.data.collections.get('AWIW.Actor')
    mine={o.name for o in group.all_objects} if group else set()
    way=pos-target;length=way.length;way=way.normalized();origin=target.copy();gone=0.0
    while gone<length-.05:
        hit,loc,_n,_i,obj,_m=s.ray_cast(deps,origin,way,distance=length-gone)
        if not hit:return None
        gone+=(loc-origin).length
        if obj is not None and obj.name not in mine and not obj.hide_render:return obj.name
        origin=loc+way*.01;gone+=.01
    return None
def place_shots():
    notes=[]
    for shot in spec.get('shots') or []:
        name=str(shot.get('name') or 'shot')[:60];keys=sorted(shot.get('keys') or [],key=lambda k:float(k.get('t',0)))
        if not keys:continue
        cam=camera('Performance | '+name,(0,0,1),(0,0,.8),35)
        cam.rotation_mode='QUATERNION'
        frames_=[max(1,min(s.frame_end,round(float(k.get('t',0))*fps)+1)) for k in keys]
        for ki,(k,kf) in enumerate(zip(keys,frames_)):
            pos=key_place(k,kf);target=look_point(k.get('look','walker'),kf,k.get('part','head'));hit=blocked_from(target,pos)
            if hit:notes.append({'shot':name,'key':ki,'t':k.get('t',0),'blockedBy':hit})
        for f in range(1,s.frame_end+1):
            j=0
            while j+1<len(frames_) and frames_[j+1]<=f:j+=1
            a,fa=keys[j],frames_[j];b,fb=(keys[j+1],frames_[j+1]) if j+1<len(keys) else (a,fa)
            u=0 if fb<=fa or f<=fa else min(1,(f-fa)/(fb-fa));u=u*u*(3-2*u)
            pa,pb=key_place(a,f),key_place(b,f);ta,tb=look_point(a.get('look','walker'),f,a.get('part','head')),look_point(b.get('look','walker'),f,b.get('part','head'))
            fa_,fb_=a.get('from') or {},b.get('from') or {}
            if 'at' not in fa_ and 'at' not in fb_ and fa_.get('who','walker')==fb_.get('who','walker') and b is not a:
                # Round the same person: the angle, distance and height go over, so the camera travels round him on an
                # arc (from his front to over his shoulder it never passes through him).
                mid_key={'from':{'who':fa_.get('who','walker'),'angle':float(fa_.get('angle',0))+(float(fb_.get('angle',0))-float(fa_.get('angle',0)))*u,
                    'distance':float(fa_.get('distance',2))+(float(fb_.get('distance',2))-float(fa_.get('distance',2)))*u,
                    'height':(lambda ha,hb:ha+(hb-ha)*u)(*[SHOT_HEIGHT.get(h,1.3) if isinstance(h,str) else float(h) for h in (fa_.get('height','chest'),fb_.get('height','chest'))])}}
                pos=key_place(mid_key,f)
            else:pos=pa.lerp(pb,u)
            target=ta.lerp(tb,u)
            la,lb=key_lens(a,f,pa,ta),key_lens(b,f,pb,tb)
            cam.location=pos;cam.rotation_quaternion=(target-pos).to_track_quat('-Z','Y');cam.data.lens=la+(lb-la)*u
            cam.keyframe_insert('location',frame=f);cam.keyframe_insert('rotation_quaternion',frame=f);cam.data.keyframe_insert('lens',frame=f)
        print('SHOT_CAMERA',name,len(keys))
    spec['shotNotes']=notes
    if notes:print('SHOT_NOTES',json.dumps(notes))
def follow_way(angle):
    a=math.radians(angle);return (forward*cos(a)+side*sin(a)).normalized()
def room_clear(target,way,length):
    # How far the camera can stand from target along way before a wall, a window or anything tall (not the
    # people, not a sofa or a table below head height) is in the way, keeping .3 m in front of it.
    deps=bpy.context.evaluated_depsgraph_get()
    group=bpy.data.collections.get('AWIW.Actor')
    mine={o.name for o in group.all_objects} if group else set()
    origin=target.copy();gone=0.0
    while gone<length+.3:
        hit,loc,_n,_i,obj,_m=s.ray_cast(deps,origin,way,distance=length+.3-gone)
        if not hit:return length
        gone+=(loc-origin).length
        top=max((obj.matrix_world@Vector(c)).z for c in obj.bound_box) if obj is not None else 0
        if obj is not None and obj.name not in mine and top>=1.2:return max(.6,min(length,gone-.3))
        origin=loc+way*.01;gone+=.01
    return length
def partner_blocks(target,spot):
    # The other person (a standing or seated column at partner.at) between the camera and him.
    pp=spec.get('partner') or {};pa=(pp.get('walk') or {}).get('to') or pp.get('at')   # where he is at the end
    if not pa:return False
    a=Vector((target.x,target.y));b=Vector((spot.x,spot.y));c=Vector((pa[0],pa[1]))
    ab=b-a;u=max(0,min(1,(c-a).dot(ab)/max(ab.length_squared,1e-6)))
    return u>.15 and (a+ab*u-c).length<.42
def follow_angle():
    if follow_spec.get('angle') is not None:return float(follow_spec['angle'])
    end=stand+Vector((0,0,height*.83))
    best=None
    for angle in (21,-21,55,-55,90,-90,130,-130):
        way=follow_way(angle);room=room_clear(end,way,follow_distance)
        if partner_blocks(end,end+way*follow_distance):continue
        if room>=follow_distance-.05:return angle
        if best is None or room>best[1]:best=(angle,room)
    return best[0] if best else 21
def place_follow():
    angle=follow_angle();way=follow_way(angle)
    # Per frame: as far as the room allows (a wall comes nearer as he walks), smoothed so the camera never jumps.
    reach=[room_clear(t,way,follow_distance) for _f,t,_e in follow_frames]
    n=len(reach);near=[min(reach[max(0,i-18):i+19]) for i in range(n)]
    soft=[sum(near[max(0,i-12):i+13])/len(near[max(0,i-12):i+13]) for i in range(n)]
    for (f,target,eye_world),d in zip(follow_frames,soft):
        close.location=target+way*d+Vector((0,0,follow_lift))
        close.data.dof.focus_distance=(close.location-eye_world).length
        close.data.dof.keyframe_insert(data_path='focus_distance',frame=f)
        aim(close,target);close.keyframe_insert(data_path='location',frame=f);close.keyframe_insert(data_path='rotation_euler',frame=f)
    spec['followUsed']={'angle':angle,'distance':round(min(soft),2) if soft else follow_distance,'height':follow_spec.get('height') or 'chest'}
    print('FOLLOW_CAMERA',json.dumps(spec['followUsed']))
for f in range(1,s.frame_end+1):
    travel=pace((f-walk_from)/max(1,walk_end-walk_from))
    phase=phase_start+half_steps*.5*travel
    weight=ease((f-walk_from)/8)*(1-ease((f-walk_end+9)/9))*min(1,distance/(.8*hscale))
    turn=unit((f-walk_end)/(last_step-walk_end))
    p,path_yaw=route(distance*travel)
    _,turn_clock=turn_phase(turn)
    heading=yaw_lerp(path_yaw,final_yaw,turn_heading(turn))
    # Getting up: seated facing the way the seat faces, then turning onto the path as he stands.
    rise=1-ease((f-rise_frame)/28) if begin_seated else 0
    if begin_seated:heading=yaw_lerp(orient(start_forward),heading,ease((f-rise_frame-8)/max(1,walk_from+6-rise_frame-8)))
    pelvis=marker('pelvis',phase);twist=marker('twist',phase)
    q=rigid(heading+twist.y*weight)
    p+=rigid(heading) @ Vector((pelvis.x*leg*weight,0,0))
    shift=turn_sample('weightShift',turn_clock)*leg*turn_gain
    shift.x*=turn_sign
    p+=rigid(heading) @ Vector((shift.x,shift.y,0))
    sit=0 if end_standing else ease((f-last_step)/32)
    seated=seat+forward*.04;seated.z=0
    p=p.lerp(seated,sit)
    if begin_seated:
        risen=start_seat+start_forward*.04;risen.z=0
        p=p.lerp(risen,rise)
    base_z=ankle_height+leg*(.980+.62*(pelvis.y-.980)*weight)-hip_height
    offset_z=(base_z+shift.z)*(1-sit)+(seat.z+.092*hscale-hip_height)*sit
    if begin_seated:offset_z=offset_z*(1-rise)+(start_seat.z+.092*hscale-hip_height)*rise
    sitv=max(sit,rise)   # seated now, at either end
    targets={}
    for sn in ('L','R'):
        if f<=walk_end:
            fp,pitch,foot_yaw=step(sn,phase,weight)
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
    hip_roll,shoulder_roll,lean=marker('bodyTilt',phase)
    local_gesture('spine05',(0,1,0),-hip_roll*weight-.58*shift.x/leg,delta)
    local_gesture('spine04',(0,0,1),(twist.x-twist.y)*weight+turn_sign*turn_sample('chestYaw',turn_clock)*turn_gain,delta)
    local_gesture('spine03',(0,1,0),(hip_roll-shoulder_roll)*weight,delta)
    local_gesture('spine02',(1,0,0),.035+(.042+lean)*weight+.28*sin(pi*sitv)+.048*sitv+breath,delta)
    local_gesture('neck01',(1,0,0),.065*sin(pi*turn)+.072*sin(pi*sitv)-.034*look,delta)
    local_gesture('neck02',(0,0,1),-.095*look-.45*twist.x*weight,delta)
    # Eyes and head find the seat before the pelvis finishes steering.
    anticipation=turn_gain*turn_sign*(turn_heading(turn+.17)-turn_heading(turn))
    local_gesture('head',(0,0,1),-.32*look+.85*anticipation+.014*sin(f*.095),delta)
    for sn,k in [('L',1),('R',-1)]:
        local_gesture('clavicle.'+sn,(0,1,0),k*(.015*sin(f*.073)+.68*pelvis.x*weight+.34*shift.x/leg),delta)
    for sn,k in [('L',1),('R',-1)]:
        fp,pitch,foot_yaw=targets[sn]
        ankle=q.inverted() @ (fp-p);ankle.z=fp.z-offset_z+ankle_height
        solve_leg(sn,ankle/scale,delta)
        delta_pose('foot.'+sn,q.inverted() @ rigid(foot_yaw+k*.035) @ Quaternion((1,0,0),-pitch),delta)
    surface=lap_surface() if sitv>.20 else None
    for sn,k in [('L',1),('R',-1)]:
        relaxed_arms(sn,k,phase,weight,sitv,delta,surface)
    if surface and sitv>.82:
        bpy.context.view_layer.update()
        influence=ease((sitv-.82)/.18)
        for sn,k in [('L',1),('R',-1)]:
            adjustment=support_errors(sn,surface).get(0,0)*influence
            relaxed_arms(sn,k,phase,weight,sitv,delta,surface,adjustment)
            lifts={}
            for _ in range(5):
                bpy.context.view_layer.update()
                gaps=support_errors(sn,surface)
                if all(abs(gaps.get(d,0))<.0015 for d in range(1,6)):break
                for digit in range(1,6):
                    lifts[digit]=lifts.get(digit,0)+max(-.006,min(.022,gaps.get(digit,0)))*influence
                relaxed_arms(sn,k,phase,weight,sitv,delta,surface,adjustment,lifts)
    for name in delta:rig.pose.bones[name].keyframe_insert(data_path='rotation_quaternion',frame=f,group=name)

    weights=performance_face(f)
    for k,(times,vals) in curves.items():
        tm=(f-1)*face_fps/fps;j=bisect_right(times,tm)
        if j==0:weights[k]=0
        elif j==len(times):weights[k]=vals[-1]
        else:weights[k]=vals[j-1]+(vals[j]-vals[j-1])*(tm-times[j-1])/(times[j]-times[j-1])
    for k in channels:keys[k].value=weights.get(k,0);keys[k].keyframe_insert(data_path='value',frame=f,group='Facial performance')
    target=p+Vector((0,0,height*.83+offset_z))
    eye,_=moved_joint('eye.L',delta)
    eye_world=Vector((p.x,p.y,offset_z))+q @ (eye*scale)
    follow_frames.append((f,target.copy(),eye_world.copy()))
    walker_track[f]=(Vector((p.x,p.y,0)),eye_world.copy(),heading)
place_follow()
place_shots()
# Fit the fixed wide lens to the performed arc. A foot can approach the
# camera more closely in mid-stride than at either end of the blocking.
shoe=next((o for o in actor.all_objects if o.get('awiw_piece')=='shoes05'),None)
# (A set camera keeps its own lens: its place pictures are made from exactly that view.)
if shoe and not (chosen is not None and chosen.type=='CAMERA'):
    original_size=(s.render.resolution_x,s.render.resolution_y)
    s.render.resolution_x,s.render.resolution_y=1920,1080
    extent=.465
    for frame in range(1,sit_frame+1,3):
        s.frame_set(frame)
        wearing=shoe.evaluated_get(bpy.context.evaluated_depsgraph_get())
        points=[wearing.matrix_world @ Vector(v) for v in wearing.bound_box]
        points.append(rig.matrix_world @ rig.pose.bones['head'].head+Vector((0,0,.17*hscale)))
        ph=float(pp.get('height',1.8))
        for spot in partner_spots:points+=[spot+Vector((0,0,.05)),spot+Vector((0,0,ph+.12))]
        for point in points:
            uv=world_to_camera_view(s,wide,point)
            extent=max(extent,abs(uv.x-.5),abs(uv.y-.5))
    wide.data.lens*=.465/extent
    s.render.resolution_x,s.render.resolution_y=original_size
s['AWIW_take']=json.dumps(spec,ensure_ascii=False);s.frame_set(min(s.frame_end,sit_frame+24));s.camera=wide

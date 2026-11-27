def use_capture(start=0., end=None, origin=None, heading=0., name='Captured performance'):
    """Retarget a selected CMU BVH excerpt (seconds) to the actor, in metres and degrees."""
    import io
    import contextlib
    path = workdir/'motion.bvh'
    if not path.is_file():
        raise ValueError('Select a catalog clip in the motion request before calling use_capture.')
    seconds = None
    with path.open(encoding='ascii') as stream:
        for line in stream:
            if line.startswith('Frames:'):
                frames = int(line.partition(':')[2])
            if line.startswith('Frame Time:'):
                seconds = float(line.partition(':')[2])
                break
    fps = scene.render.fps/scene.render.fps_base
    if seconds is None or not 0 <= start < (frames-1)*seconds:
        raise ValueError('Invalid motion excerpt.')
    end = min(end if end is not None else start+min(10.,(frames-1)*seconds-start), (frames-1)*seconds)
    count = 1+int((end-start)*fps)
    if not 2<=count<=1440:
        raise ValueError('Choose a shorter valid motion excerpt.')
    with contextlib.redirect_stdout(io.StringIO()):
        bpy.ops.import_anim.bvh(filepath=str(path),rotate_mode='QUATERNION',axis_forward='-Z',axis_up='Y',use_fps_scale=False,update_scene_fps=False,update_scene_duration=False)
    cap=bpy.context.object
    rb=rig.data.bones; cb=cap.pose.bones
    def rest(name):return rb[name].head_local
    def src(name):return cap.matrix_world @ cb[name].head
    def length_chain(get,names):return sum((get(a)-get(b)).length for a,b in zip(names,names[1:]))
    scale=rig.matrix_world.to_scale().x
    factor=scale*length_chain(rest,['upperleg01.L','lowerleg01.L','foot.L'])/length_chain(src,['LeftUpLeg','LeftLeg','LeftFoot'])
    turn=Quaternion((0,0,1),math.radians(heading))
    t0=1+start/seconds
    scene.frame_set(math.floor(t0),subframe=t0%1)
    initial=(src('LeftUpLeg')+src('RightUpLeg'))*.5
    base=Vector(origin) if origin is not None else (joint('upperleg01.L')+joint('upperleg01.R'))*.5
    rot0=rig.matrix_world.to_quaternion()
    resthip=(rest('upperleg01.L')+rest('upperleg01.R'))*.5
    basis=lambda lateral,up: Matrix((lateral.normalized(),up.cross(lateral).normalized(),lateral.cross(up.cross(lateral)).normalized())).transposed().to_quaternion()
    samples=[]
    for f in range(1,count+1):
        t=1+(start+(f-1)/fps)/seconds
        scene.frame_set(math.floor(t),subframe=t%1)
        samples.append({b.name: turn @ (src(b.name)-initial)*factor+base for b in cb})
    def retarget(f):
        measured=samples[f-1].__getitem__
        delta={}
        def setrot(n,q):
            b=rig.pose.bones[n];p=b.parent
            while p and p.name not in delta:p=p.parent
            parent=delta[p.name] if p else Quaternion()
            bind=b.bone.matrix_local.to_quaternion()
            b.rotation_mode='QUATERNION';b.rotation_quaternion=(parent@bind).inverted()@q@bind
            delta[n]=q
        def align(n,restv,vec,parent):
            q=(parent@restv).rotation_difference(rot0.inverted()@vec)@parent
            setrot(n,q);return q
        pelvis=(measured('LeftUpLeg')+measured('RightUpLeg'))*.5
        chest=(measured('LeftArm')+measured('RightArm'))*.5
        hiprot=rot0.inverted()@basis(measured('LeftUpLeg')-measured('RightUpLeg'),chest-pelvis)
        root=rest('root')
        rig.location=pelvis-rot0@((root+hiprot@(resthip-root))*scale)
        setrot('root',hiprot)
        torso=rot0.inverted()@basis(measured('LeftArm')-measured('RightArm'),chest-pelvis)
        for n,w in [('spine05',.3),('spine03',.65),('spine01',1.)]:setrot(n,hiprot.slerp(torso,w))
        for side,suffix in [('Left','.L'),('Right','.R')]:
            for chain,source,parent in [(['upperarm01','lowerarm01','wrist'],['Arm','ForeArm','Hand'],torso),(['upperleg01','lowerleg01','foot'],['UpLeg','Leg','Foot'],hiprot)]:
                for j in range(2):
                    n=chain[j]+suffix
                    parent=align(n,rest(chain[j+1]+suffix)-rest(n),measured(side+source[j+1])-measured(side+source[j]),parent)
            ankle=measured(side+'Foot');toe=measured(side+'ToeBase')
            align('foot'+suffix,Vector((0,-1,-.24)),toe-ankle,hiprot)

    # Source motion is read from the imported armature. Start from the performer's neutral pose.
    rig.animation_data_clear()
    for bone in rig.pose.bones:bone.matrix_basis=Matrix.Identity(4)
    try:
        bake([1.]*count,retarget,name=name)
    finally:
        bpy.data.objects.remove(cap,do_unlink=True)

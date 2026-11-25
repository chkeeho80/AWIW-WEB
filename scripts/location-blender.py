"""AWIW Director's headless Blender worker, using only a server-authored scene recipe."""
import bpy
import json
import math
import os
import sys
from pathlib import Path
from mathutils import Matrix, Quaternion, Vector

args = sys.argv[sys.argv.index("--") + 1:]
op, spec_path = args[:2]
job = Path(spec_path).parent
spec = json.loads(Path(spec_path).read_text(encoding="utf-8-sig"))
scene = bpy.context.scene
AXIS = Matrix.Rotation(math.pi / 2, 4, 'X')
def world(p):
    return Vector((p[0], -p[1], p[2]))
def convert(vals):
    return AXIS @ Matrix([vals[n:n+4] for n in range(0,16,4)]).transposed() @ AXIS.inverted()
def save(path):
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
def collection(name):
    col=bpy.data.collections.new(name)
    scene.collection.children.link(col)
    return col
def surface(name, color, rough=.55):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    m.use_nodes=True
    bs=m.node_tree.nodes.get("Principled BSDF")
    bs.inputs['Base Color'].default_value=(*color,1)
    bs.inputs['Roughness'].default_value=rough
    return m,bs
def daylight(assets, lake):
    w=bpy.data.worlds.new("Exterior daylight")
    scene.world=w; w.use_nodes=True
    bg=w.node_tree.nodes.get("Background")
    if lake:
        tex=w.node_tree.nodes.new('ShaderNodeTexEnvironment')
        tex.image=bpy.data.images.load(str(assets/'lakeside.jpg'),check_existing=True)
        w.node_tree.links.new(tex.outputs['Color'],bg.inputs['Color'])
    else:
        bg.inputs['Color'].default_value=(.65,.78,1,1)
    bg.inputs['Strength'].default_value=.85
    sun=bpy.data.lights.new("Window light",'SUN');sun.energy=2.4;sun.angle=.07
    obj=bpy.data.objects.new("Window light",sun);scene.collection.objects.link(obj);obj.rotation_euler=(.67,-.64,-.34)
def build():
    bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
    assets=Path(spec['assets']);folder=Path(spec['tourFolder']);recipe=spec['set']
    library=collection("Architecture");props=collection("Furnishings")
    mats=[]
    for d in recipe['surfaces']:
        m,bs=surface(d['name'],d['color'],d['roughness']);mats.append(m)
        bs.inputs['Metallic'].default_value=d['metal']
        bs.inputs['Alpha'].default_value=d['alpha']
        if d['alpha']<1:m.surface_render_method='DITHERED'
        bs.inputs['Emission Color'].default_value=(*d['emission'],1)
        if any(d['emission']):bs.inputs['Emission Strength'].default_value=1
        name=d['texture']
        if not name:continue
        path=(assets if name in ('garden.jpg','oak.jpg') else folder)/Path(name).name
        t=m.node_tree.nodes.new('ShaderNodeTexImage');t.image=bpy.data.images.load(str(path),check_existing=True)
        uv=m.node_tree.nodes.new('ShaderNodeTexCoord');mapping=m.node_tree.nodes.new('ShaderNodeMapping')
        mapping.inputs['Scale'].default_value=(*d['repeat'],1);mapping.inputs['Location'].default_value=(*d['offset'],0)
        ln=m.node_tree.links;ln.new(uv.outputs['UV'],mapping.inputs['Vector']);ln.new(mapping.outputs['Vector'],t.inputs['Vector'])
        tint=m.node_tree.nodes.new('ShaderNodeMixRGB');tint.blend_type='MULTIPLY';tint.inputs[0].default_value=1;tint.inputs[2].default_value=(*d['color'],1)
        ln.new(t.outputs['Color'],tint.inputs[1]);ln.new(tint.outputs[0],bs.inputs['Base Color'])
    prototypes={}
    for batch in recipe['geometry']:
        shape=batch['shape'];mi=batch['material'];key=(shape,mi)
        if key not in prototypes:
            data=recipe['meshes'][shape];verts=data['vertices'];tri=data['triangles']
            mesh=bpy.data.meshes.new(mats[mi].name+' '+shape)
            mesh.from_pydata([(verts[i],-verts[i+2],verts[i+1]) for i in range(0,len(verts),3)],[],[tri[i:i+3] for i in range(0,len(tri),3)])
            mesh.materials.append(mats[mi]);uv=mesh.uv_layers.new(name='UVMap')
            for loop in mesh.loops:
                n=2*loop.vertex_index;uv.data[loop.index].uv=data['uv'][n:n+2]
            for face in mesh.polygons:face.use_smooth=shape!='box'
            prototypes[key]=mesh
        for matrix in batch['matrices']:
            obj=bpy.data.objects.new(prototypes[key].name,prototypes[key]);library.objects.link(obj);obj.matrix_world=convert(matrix)
    groups={}
    for part in recipe['props']:
        name=part['asset']
        if name not in groups:
            # Keep one source collection per prop. Its instances share all meshes and textures.
            col=bpy.data.collections.new(name);groups[name]=col
            before=set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=str(assets/'props'/(name+'.glb')))
            for obj in set(bpy.data.objects)-before:
                for old in list(obj.users_collection):old.objects.unlink(obj)
                col.objects.link(obj)
        item=bpy.data.objects.new(name,None);props.objects.link(item);item.instance_type='COLLECTION';item.instance_collection=groups[name];item.matrix_world=convert(part['matrix'])
    daylight(assets,recipe['lake'])
    for i,(x,y,z) in enumerate(recipe['lamps']):
        light=bpy.data.lights.new("Practical",'POINT');light.energy=160;light.color=(1,.81,.61);light.shadow_soft_size=.24
        obj=bpy.data.objects.new("Room light "+str(i+1),light);library.objects.link(obj);obj.location=(x,-z,y-.1)
        fill=bpy.data.lights.new("Ceiling bounce",'AREA');fill.energy=320;fill.shape='DISK';fill.size=3.2;fill.color=(1,.92,.83)
        obj=bpy.data.objects.new("Soft fill "+str(i+1),fill);library.objects.link(obj);obj.location=(x,-z,y+.15)
    scene.render.engine='CYCLES';scene.cycles.samples=12
    scene['AWIW set revision']=spec['setId']
    bpy.ops.file.pack_all()
    save(spec['output'])

def actor(label, palette):
    bones={}
    def bone(name,head,tail,parent=None):bones[name]=(head,tail,parent)
    bone('Chest',(0,0,.91),(0,0,1.46))
    bone('Head',(0,0,1.46),(0,0,1.76),'Chest')
    for side,k in [('L',1),('R',-1)]:
        x=.1*k
        bone('Thigh.'+side,(x,0,.93),(x,0,.52))
        bone('Shin.'+side,(x,0,.52),(x,.018,.095),'Thigh.'+side)
        bone('Foot.'+side,(x,.018,.095),(x,.18,.065),'Shin.'+side)
        bone('Arm.'+side,(k*.188,0,1.42),(k*.235,0,1.14),'Chest')
        bone('Forearm.'+side,(k*.235,0,1.14),(k*.245,.055,.91),'Arm.'+side)
    arm=bpy.data.armatures.new(label+' skeleton');rig=bpy.data.objects.new(label,arm);scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
    for n,(h,t,par) in bones.items():
        b=arm.edit_bones.new(n);b.head=h;b.tail=t
        if par:b.parent=arm.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT');rig.select_set(False)
    skin,shirt,pants,hair,shoes=[surface(label+' '+n,c)[0] for n,c in zip(['skin','shirt','trousers','hair','shoes'],palette)]
    def attach(obj,name,bone,m):
        obj.name=label+' '+name
        for f in obj.data.polygons:f.use_smooth=True
        obj.data.materials.append(m);obj.parent=rig;obj.location=(0,0,0)
        g=obj.vertex_groups.new(name=bone);g.add(list(range(len(obj.data.vertices))),1,'REPLACE')
        mod=obj.modifiers.new('Performer skeleton','ARMATURE');mod.object=rig
    def fabric(name,bone,sections,m):
        verts=[];faces=[];count=24
        for z,x,y,rx,ry in sections:
            for j in range(count):
                theta=j*math.tau/count
                verts.append((x+math.cos(theta)*rx,y+math.sin(theta)*ry,z))
        for i in range(len(sections)-1):
            for j in range(count):
                n=(j+1)%count
                faces.append((i*count+j,i*count+n,(i+1)*count+n,(i+1)*count+j))
        faces.extend([tuple(reversed(range(count))),tuple(range(len(verts)-count,len(verts)))])
        mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces)
        obj=bpy.data.objects.new(name,mesh);scene.collection.objects.link(obj);attach(obj,name,bone,m)
    def ell(name,bone,center,size,m,rot=0):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12)
        obj=bpy.context.object
        obj.data.transform(Matrix.Translation(center) @ Matrix.Rotation(rot,4,'X') @ Matrix.Diagonal((*size,1)))
        attach(obj,name,bone,m)
    fabric('overshirt','Chest',[(.91,0,0,.176,.126),(.94,0,0,.18,.128),(1.10,0,0,.165,.12),(1.29,0,.005,.202,.139),(1.39,0,0,.222,.127),(1.43,0,0,.19,.105),(1.475,0,0,.078,.083)],shirt)
    fabric('collar','Chest',[(1.445,0,0,.089,.093),(1.485,0,0,.073,.075)],shirt)
    ell('waist','Chest',(0,0,.966),(.171,.121,.12),pants)
    ell('neck','Head',(0,0,1.49),(.065,.072,.087),skin)
    ell('face','Head',(0,.012,1.632),(.101,.097,.137),skin)
    ell('hair','Head',(0,-.013,1.692),(.105,.099,.093),hair,-.14)
    if label=='B':
        ell('tied hair','Head',(0,-.103,1.65),(.077,.073,.084),hair)
        ell('fringe','Head',(.055,.057,1.69),(.05,.047,.059),hair,-.24)
    ell('nose','Head',(0,.098,1.627),(.022,.028,.03),skin)
    for s,k in [('L',1),('R',-1)]:
        ell('eye '+s,'Head',(k*.039,.098,1.651),(.011,.006,.008),hair)
        ell('ear '+s,'Head',(k*.10,0,1.636),(.018,.024,.029),skin)
        fabric('sleeve '+s,'Arm.'+s,[(1.12,k*.233,0,.057,.061),(1.18,k*.229,0,.064,.067),(1.35,k*.211,0,.081,.086),(1.42,k*.191,0,.071,.079),(1.447,k*.187,0,.035,.051)],shirt)
        ell('forearm '+s,'Forearm.'+s,(k*.242,.034,1.037),(.050,.053,.132),shirt,.19)
        ell('hand '+s,'Forearm.'+s,(k*.245,.06,.902),(.043,.038,.072),skin)
        fabric('trousers '+s,'Thigh.'+s,[(.49,k*.1,0,.064,.078),(.64,k*.1,0,.079,.093),(.85,k*.099,0,.099,.114),(.973,k*.087,0,.087,.1)],pants)
        fabric('trouser cuff '+s,'Shin.'+s,[(.076,k*.1,.016,.061,.070),(.23,k*.1,.01,.067,.076),(.394,k*.1,0,.074,.08),(.55,k*.1,0,.064,.077)],pants)
        ell('shoe '+s,'Foot.'+s,(k*.1,.073,.075),(.075,.145,.07),shoes)
    return rig

def pose(rig,bone,axis,angle,t):
    b=rig.pose.bones[bone];local=b.bone.matrix_local.to_3x3().inverted() @ Vector(axis)
    b.rotation_quaternion=Quaternion(local.normalized(),angle);b.keyframe_insert('rotation_quaternion',frame=t)
def camera(name,lens):
    data=bpy.data.cameras.new(name);data.lens=lens;data.clip_start=.045
    cam=bpy.data.objects.new(name,data);scene.collection.objects.link(cam);cam.rotation_mode='QUATERNION';return cam
def camera_at(cam,pos,target,t):
    cam.location=pos;q=(target-pos).to_track_quat('-Z','Y')
    q.make_compatible(cam.rotation_quaternion);cam.rotation_quaternion=q
    cam.keyframe_insert('location',frame=t);cam.keyframe_insert('rotation_quaternion',frame=t)
def lighting(mode):
    if mode=='night':
        scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.025
        for lamp in bpy.data.lights:
            if lamp.type=='SUN':
                lamp.energy=.09;lamp.color=(.40,.57,1.)
            elif lamp.type=='AREA':
                lamp.energy=65;lamp.color=(1.,.68,.44)
            elif lamp.type=='POINT':
                lamp.energy=210;lamp.color=(1.,.64,.35)
def stage():
    p=spec['performance'];fs=p['frames'];end=len(fs);lighting(spec.get('light'))
    A=actor('A',[(.54,.31,.20),(.035,.21,.25),(.047,.06,.085),(.044,.022,.015),(.065,.039,.024)])
    B=actor('B',[(.62,.39,.25),(.57,.21,.066),(.12,.098,.083),(.084,.046,.028),(.055,.034,.026)])
    follow=camera('Follow A',22);reverse=camera('Over B shoulder',30)
    seat=world(p['seat']);sitting=p['seated'];# Sample the actual cushion at this mark before placing the performer.
    seat_height=.50
    if sitting:
        hit,point,_,_,_,_=scene.ray_cast(bpy.context.evaluated_depsgraph_get(),seat+Vector((.26,0,1.40)),Vector((0,0,-1)),distance=1.35)
        if hit and .25<point.z-seat.z<.85:seat_height=point.z-seat.z
    B.location=seat+Vector((0,0,seat_height+.09-.93 if sitting else 0))
    if sitting:
        for s in ('L','R'):
            pose(B,'Thigh.'+s,(1,0,0),1.23,1);pose(B,'Shin.'+s,(1,0,0),-1.23,1);pose(B,'Foot.'+s,(1,0,0),0,1)
            pose(B,'Arm.'+s,(1,0,0),.38,1);pose(B,'Forearm.'+s,(1,0,0),.89,1)
    last=0;target_pos=world(fs[-1]['p'])
    facing=math.atan2(-(target_pos.x-seat.x),target_pos.y-seat.y)
    look=max(-1.34,min(1.34,facing));reaction=p['reacted']
    for frame,turn in [(1,0),(max(1,reaction-1),0),(reaction+6,look*.18),(reaction+16,look)]:
        pose(B,'Head',(0,0,1),turn*.73,frame);pose(B,'Chest',(0,0,1),turn*.27,frame)
    for i in sorted(set(range(0,end,3))|{end-1}):
        t=i+1;f=fs[i];pos=world(f['p']);an=f['angle'];phase=f['dist']*math.pi/.68
        stride=min(1,i/5,max(0,(p['travel']*24-i)/6))
        A.location=pos+Vector((0,0,.024*stride*abs(math.sin(phase))))
        ang=an-math.pi;last+=math.atan2(math.sin(ang-last),math.cos(ang-last));A.rotation_euler.z=last
        A.keyframe_insert('location',frame=t);A.keyframe_insert('rotation_euler',frame=t)
        for s,sign in [('L',1),('R',-1)]:
            v=math.sin(phase)*sign;hip=.48*v*stride;knee=-.60*max(0,-v)*stride
            pose(A,'Thigh.'+s,(1,0,0),hip,t);pose(A,'Shin.'+s,(1,0,0),knee,t)
            pose(A,'Foot.'+s,(1,0,0),-.65*(hip+knee),t);pose(A,'Arm.'+s,(1,0,0),-.37*v*stride,t)
            pose(A,'Forearm.'+s,(1,0,0),.17+.11*max(0,-v)*stride,t)
        # Follow the same navigable track around corners and down the stairs.
        trail=world(fs[max(0,min(round(p['travel']*24),i)-37)]['p'])
        direction=Vector((math.sin(an),-math.cos(an),0))
        if i<37:trail-=direction*(1-i/37)*1.93
        camera_at(follow,trail+Vector((0,0,1.64)),pos+Vector((0,0,1.15)),t)
        target=pos+Vector((0,0,1.20));eye=seat+Vector((0,0,1.15 if sitting else 1.62))
        towards=target_pos-seat;towards.z=0;towards.normalize()
        shoulder=Vector((-towards.y,towards.x,0))
        over=eye-.85*towards+.40*shoulder+Vector((0,0,.22))
        bounds=p['roomBounds'];over.x=max(bounds[0]+.55,min(bounds[1]-.55,over.x));over.y=max(-bounds[3]+.55,min(-bounds[2]-.55,over.y))
        interior=bounds[0]<pos.x<bounds[1] and bounds[2]<-pos.y<bounds[3] and abs(seat.z-pos.z)<.20
        camera_at(reverse,over,target if interior else eye+.25*towards,t)
    scene.render.fps=24;scene.frame_start=1;scene.frame_end=end
    scene.camera=follow
    for cam,name,t in [(follow,'Follow A',1),(reverse,'Over B shoulder',p['edit'][156])]:
        marker=scene.timeline_markers.new(name,frame=t);marker.camera=cam
    scene['AWIW edit frames']=json.dumps(p['edit'])
    scene['AWIW B reaction frame']=reaction
    scene.frame_set(1)
    save(spec['output'])
def cycles(samples):
    scene.render.engine='CYCLES';scene.cycles.samples=samples;scene.cycles.use_denoising=True
    prefs=bpy.context.preferences.addons['cycles'].preferences
    for backend in ('OPTIX','CUDA','HIP','METAL','ONEAPI'):
        try:
            prefs.compute_device_type=backend;prefs.refresh_devices();devices=[d for d in prefs.devices if d.type==backend]
            if devices:
                for d in prefs.devices:d.use=d.type==backend
                scene.cycles.device='GPU';break
        except (TypeError,RuntimeError):pass
def still():
    cycles(40);lighting(spec['mode'])
    p=spec['pose'];cam=camera('Director still',24);cam.location=(p['x'],-p['z'],p['y'])
    direction=Vector((math.sin(p['yaw'])*math.cos(p['pitch']),-math.cos(p['yaw'])*math.cos(p['pitch']),math.sin(p['pitch'])))
    cam.rotation_quaternion=direction.to_track_quat('-Z','Y')
    cam.data.sensor_fit='VERTICAL';cam.data.lens=cam.data.sensor_height/(2*math.tan(math.radians(spec['fov'])/2))
    scene.camera=cam;scene.render.resolution_x=1920;scene.render.resolution_y=1080;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='JPEG';scene.render.image_settings.quality=96
    scene.render.filepath=spec['output'];bpy.ops.render.render(write_still=True)
def render():
    p=spec['performance'];selection=spec['camera'];cycles(5)
    scene.render.resolution_x=spec.get('width',960);scene.render.resolution_y=spec.get('height',540);scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='JPEG';scene.render.image_settings.quality=92
    scene.render.use_persistent_data=True
    # Set the camera explicitly for each edit frame; timeline markers are retained in the downloadable scene.
    for m in scene.timeline_markers:m.camera=None
    indexes=spec.get('indexes',list(range(240)))
    for i in indexes:
        scene.frame_set(p['edit'][i])
        use_reverse=selection=='reverse' or selection=='edit' and i>=156
        scene.camera=bpy.data.objects['Over B shoulder' if use_reverse else 'Follow A']
        scene.render.filepath=str(Path(spec['framesDir'])/('%04d.jpg'%i))
        bpy.ops.render.render(write_still=True)
        if 'cachePaths' in spec:os.replace(scene.render.filepath,spec['cachePaths'][i])
        print('AWIW_FRAME',i+1,flush=True)
if op=='set':build()
elif op=='stage':stage()
elif op=='still':still()
elif op=='render':render()
else:raise ValueError('Unknown Director operation')

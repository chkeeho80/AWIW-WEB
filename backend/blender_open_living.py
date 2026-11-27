"""Open the two facing rooms onto the entrance gallery and set up coverage in metres."""
import math
import random
import bpy
from mathutils import Vector
from blender_house_interiors import Workshop

FRAME = {'Pier', 'Lintel', 'Oak jamb', 'Oak door head', 'Open room door', 'Door knob'}

def strip_partition(room):
    _, _, south, north = room['bounds']
    wall = room['door'][0]
    for obj in list(bpy.data.objects['Level_%02d' % (room['floor']+1)].children):
        kind = obj.name.split('.')[0]
        if kind not in FRAME:
            continue
        corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        center = sum(corners, Vector()) / 8
        reach = 1.1 if kind in {'Open room door', 'Door knob'} else .14
        if south < center.y < north and abs(center.x-wall) < reach:
            bpy.data.objects.remove(obj, do_unlink=True)

def camera(name, eye, aim, lens):
    obj = bpy.data.objects.get(name)
    if obj is None:
        obj = bpy.data.objects.new(name,bpy.data.cameras.new(name))
        bpy.context.scene.collection.objects.link(obj)
    obj.location = eye
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = (Vector(aim)-Vector(eye)).to_track_quat('-Z','Y')
    obj.data.lens = lens
    return obj

def garden(model,room,w):
    # A planted court softens the edge of the architectural site against the HDRI.
    x0,x1,y0,y1=room['bounds']
    sign=-1 if x0<0 else 1
    outer=x0 if sign==-1 else x1
    w.col=bpy.data.collections['Site'];w.root=bpy.data.objects['Site']
    stone=next((m for m in bpy.data.materials if m.get('AWIW PBR') and m.name.split(' | ')[-1].split('.')[0]=='stone'),None)
    stone=stone or bpy.data.materials.get('Honed stone') or bpy.data.objects['Floor slab'].active_material
    length=y1-y0+1.4
    w.block('Garden terrace',(outer+sign*1.45,(y0+y1)/2,-.12),(2.9,length,.17),stone,.014)
    edge=outer+sign*3.08
    w.block('Planting bed',(edge,(y0+y1)/2,.14),(.78,length,.48),stone,.024)
    w.block('Bed soil',(edge,(y0+y1)/2,.391),(.69,length-.1,.025),bpy.data.materials.get('Smoked walnut') or stone,.002)
    foliage=[]
    for name,color in [('Sedge sage',(.135,.195,.066)),('Sedge sun',(.23,.28,.11)),('Sedge shadow',(.062,.125,.049))]:
        m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);foliage.append(m)
    rng=random.Random(6713)
    verts=[];faces=[];indices=[]
    for k in range(round(length*5)):
        cx=edge+rng.uniform(-.22,.22);cy=y0-.58+k/5
        for blade in range(85):
            angle=rng.uniform(0,math.tau);radius=rng.uniform(.07,.48);h=rng.uniform(.29,.99);wid=rng.uniform(.005,.016)
            x=cx+rng.uniform(-.06,.06);y=cy+rng.uniform(-.06,.06);tone=rng.randrange(3)
            first=len(verts)
            for j in range(7):
                t=j/6;reach=radius*t**1.65;b=wid*(1.02-t)
                px=x+math.cos(angle)*reach;py=y+math.sin(angle)*reach
                z=.4+h*(1.55*t-.75*t*t)
                verts.extend([(px+b*math.sin(angle),py-b*math.cos(angle),z),(px,py,z+b*.45),(px-b*math.sin(angle),py+b*math.cos(angle),z)])
                if j:
                    i=first+j*3
                    faces.extend([(i-3,i-2,i+1,i),(i-2,i-1,i+2,i+1)]);indices.extend([tone,tone])
    ob=w.mesh('Planted sedge border',verts,faces,foliage[0],(0,0,0),True)
    for m in foliage[1:]:ob.data.materials.append(m)
    for f,i in zip(ob.data.polygons,indices):f.material_index=i
    # Keep a real foreground under the windows; the landscape continues in the environment.
    turf=bpy.data.objects.get('Meadow')
    if turf:turf.dimensions=(model['width']+7.4,model['depth']+4.2,turf.dimensions.z)

def interior_faces(room,plaster):
    west,east,south,north=room['bounds']
    outer=west if west<0 else east
    wall_sign=-1 if west<0 else 1
    group=bpy.data.objects['Level_%02d'%(room['floor']+1)]
    for o in group.children:
        if o.type!='MESH' or o.name.split('.')[0] not in {'Pier','Spandrel','Lintel'}:continue
        c=o.matrix_world @ (sum((Vector(v) for v in o.bound_box),Vector())/8)
        side=abs(c.x-outer)<.1 and south-.02<c.y<north+.02
        end=west<c.x<east and abs(c.y-south)<.1
        if not (side or end):continue
        mesh=o.data.copy();o.data=mesh;mesh.materials.append(plaster)
        for poly in mesh.polygons:
            n=o.matrix_world.to_3x3() @ poly.normal
            if (side and n.x*wall_sign<-.3) or (end and n.y>.3):poly.material_index=len(mesh.materials)-1

def connect(model, living, kitchen):
    w=Workshop({},studio_palette=False)
    w.level(living['floor'])
    z=living['door'][2]
    add_court=not living.get('openHall') and living['floor']==0
    for r in (living,kitchen):
        if r.get('openHall'):
            continue
        strip_partition(r)
        r['openHall']=True
        # A plaster beam over the former partition carries the upper floor.
        _,_,south,north=r['bounds']
        finish=bpy.data.objects['Room partition'].active_material if bpy.data.objects.get('Room partition') else bpy.data.materials['Honed stone']
        interior_faces(r,finish)
        beam=w.block('Gallery beam',(r['door'][0],(south+north)/2,z+model['storey']-.32),(.22,north-south,.26),finish)
        beam['AWIW structural']=True
    if add_court:garden(model,living,w)
    x0,x1,y0,y1=living['bounds']
    k0,k1,_,_=kitchen['bounds']
    side=1 if x0<0 else -1
    width,depth=x1-x0,y1-y0
    def living_point(inward,along,h):
        return [(x0+width*inward if side==1 else x1-width*inward),y0+depth*along,z+h]
    def kitchen_point(inward,along,h):
        return [(k1-(k1-k0)*inward if side==1 else k0+(k1-k0)*inward),y0+depth*along,z+h]
    eye=living_point(.89,.064,1.37);aim=living_point(.41,.74,.99)
    camera(living['camera'],eye,aim,25)
    living.update(eye=eye,aim=aim)
    shots=model.setdefault('shots',[])
    for suffix,label,eye,aim,lens in [
        ('reverse','주방에서 거실',kitchen_point(.88,.28,1.51),living_point(.43,.73,1.08),36),
        ('kitchen','거실에서 주방',living_point(.26,.58,1.38),kitchen_point(.36,.76,1.20),33),
        ('seat','소파 가까이',living_point(.76,.43,1.16),living_point(.44,.83,.71),38)
    ]:
        key='shot-'+living['id'][5:]+'-'+suffix
        camera(key,eye,aim,lens)
        current=dict(id=key,name=label,roomId=living['id'],eye=eye,aim=aim,camera=key)
        shots[:]=[s for s in shots if s['id']!=key];shots.append(current)
        if key not in model['cameras']:model['cameras'].append(key)
    # Cross the entrance gallery ahead of the stair treads.
    if living['floor']==0 and y0+depth*.30<model['stair'][0]-.35:
        name='Living to kitchen'
        keys=[
            (1,living_point(.54,.16,1.46),living_point(.42,.80,.99)),
            (40,living_point(.72,.21,1.49),living_point(.84,.85,1.08)),
            (80,living_point(.99,.25,1.51),kitchen_point(.58,.69,1.14)),
            (119,kitchen_point(.98,.27,1.53),kitchen_point(.44,.76,1.17)),
            (156,kitchen_point(.62,.30,1.54),kitchen_point(.46,.78,1.16)),
        ]
        obj=camera(name,keys[0][1],keys[0][2],30)
        obj.animation_data_clear()
        prev=None
        for frame,eye,aim in keys:
            obj.location=eye
            rot=(Vector(aim)-Vector(eye)).to_track_quat('-Z','Y')
            if prev:rot.make_compatible(prev)
            obj.rotation_quaternion=rot;prev=rot
            obj.keyframe_insert(data_path='location',frame=frame)
            obj.keyframe_insert(data_path='rotation_quaternion',frame=frame)
        for curve in obj.animation_data.action.fcurves:
            for key in curve.keyframe_points:
                key.handle_left_type=key.handle_right_type='AUTO_CLAMPED'
        model['crossing']={'camera':name,'roomId':living['id'],'frames':156,'fps':24}
        if name not in model['cameras']:model['cameras'].append(name)
        bpy.context.scene.frame_set(bpy.context.scene.frame_current)

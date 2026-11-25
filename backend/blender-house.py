"""Build, photograph and save an original house entirely in Blender, in metres."""
import bpy
import json
import math
import random
import sys
from pathlib import Path
from mathutils import Vector, Quaternion

spec_path = Path(sys.argv[sys.argv.index('--') + 1])
out = spec_path.parent
plan = json.loads(spec_path.read_text(encoding='utf-8-sig'))
rng = random.Random(43)
W, D, H = plan['width'], plan['depth'], 3.20
levels = plan['floors']
hall = 1.92
front, back = -D/2, D/2
scene = bpy.context.scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.render.threads_mode = 'AUTO'
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
prefs = bpy.context.preferences.addons['cycles'].preferences
for backend in ('OPTIX','CUDA','HIP','METAL','ONEAPI'):
    try:
        prefs.compute_device_type = backend
        prefs.refresh_devices()
        if any(d.type == backend for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = 'GPU'
            break
    except (TypeError, RuntimeError):
        pass

def report(stage):
    print('HOUSE '+stage, flush=True)

def rgb(code):
    srgb = [int(code[i:i+2],16)/255 for i in (0,2,4)]
    return tuple(v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in srgb)

def material(name, color, rough=.58, texture=None):
    mat = bpy.data.materials.new(name)
    base = rgb(color)
    mat.diffuse_color = (*base,1)
    mat.use_nodes = True
    nt = mat.node_tree
    bs = nt.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*base,1)
    bs.inputs['Roughness'].default_value = rough
    if texture:
        coord = nt.nodes.new('ShaderNodeTexCoord')
        vec = nt.nodes.new('ShaderNodeVectorMath')
        vec.operation='MULTIPLY'
        vec.inputs[1].default_value = (1.6,32,4) if texture=='grain' else (4,4,5)
        nt.links.new(coord.outputs['Generated'],vec.inputs[0])
        noise=nt.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value=3.5 if texture=='grain' else 14
        noise.inputs['Detail'].default_value=3
        nt.links.new(vec.outputs[0],noise.inputs['Vector'])
        ramp=nt.nodes.new('ShaderNodeValToRGB')
        for e,scale in zip(ramp.color_ramp.elements,(.58,1.25)):
            e.color=(*[min(1,v*scale) for v in base],1)
        nt.links.new(noise.outputs['Fac'],ramp.inputs[0])
        nt.links.new(ramp.outputs[0],bs.inputs['Base Color'])
        bump=nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value=.17
        bump.inputs['Distance'].default_value=.025 if texture=='grain' else .012
        nt.links.new(noise.outputs['Fac'],bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
    return mat

palettes={'cedar':('a06a45','ded3be','bb865b'),'limestone':('bfb6a2','e5e1d4','a58360'),'charcoal':('3f4646','d5cebc','9d7452')}
clad,stone,wood_color=palettes[plan['style']]
siding=material('Facade | vertical boards',clad,.55,'grain')
stone=material('Honed stone',stone,.64,'grain' if plan['style']=='cedar' else 'stone')
oak=material('Oiled oak',wood_color,.49,'grain')
walnut=material('Smoked walnut','684833',.45,'grain')
plaster=material('Warm lime plaster','e9e2d2',.72,'stone')
dark=material('Bronze window frames','343b39',.32)
slate=material('Roof metal','47504f',.37)
linen=material('Oatmeal linen','d9c7aa',.90,'weave')
olive=material('Moss velvet','626c53',.86,'weave')
rust=material('Ochre wool','ad6846',.88,'weave')
rug=material('Woven wool','b3a28d',.93,'weave')
white=material('Porcelain','f4eee3',.3)
glass=material('Clear glazing','c0dfe6',.16)
glass.diffuse_color=(*rgb('c0dfe6'),.085)
glass.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value=.085
glass.surface_render_method='DITHERED'
brass=material('Satin brass','bc9150',.30)
brass.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value=.65
lawn=material('Meadow','747e54',.95,'stone')
gravel=material('Limestone gravel','acaa98',.91,'stone')
leaves=[material('Foliage '+str(i),c,.9) for i,c in enumerate(['506846','758453','899467','637b54'])]
lampmat=material('Opal glass','fff0c8',.27)
lampbs=lampmat.node_tree.nodes['Principled BSDF']
lampbs.inputs['Emission Color'].default_value=(*rgb('ffd39f'),1)
lampbs.inputs['Emission Strength'].default_value=2.0

def group(name):
    col=bpy.data.collections.new(name)
    scene.collection.children.link(col)
    root=bpy.data.objects.new(name,None)
    col.objects.link(root)
    return col,root

def use(pair):
    global col,parent
    col,parent=pair

def object_mesh(name,mesh,mat,loc):
    ob=bpy.data.objects.new(name,mesh)
    col.objects.link(ob);ob.parent=parent;ob.location=loc
    if len(mesh.materials)==0:mesh.materials.append(mat)
    return ob

meshes={}
faces=[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
def box(name,x,y,z,w,d,h,mat,bevel=0,rz=0):
    if min(w,d,h)<.001:return None
    key=(mat.name,round(w,4),round(d,4),round(h,4),bevel)
    mesh=meshes.get(key)
    if not mesh:
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata([(a*w/2,b*d/2,c*h/2) for c in (-1,1) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]],[],faces)
        if bevel:
            import bmesh
            bm=bmesh.new();bm.from_mesh(mesh)
            bmesh.ops.bevel(bm,geom=list(bm.edges),offset=min(bevel,min(w,d,h)*.43),segments=3,affect='EDGES')
            bm.to_mesh(mesh);bm.free()
        meshes[key]=mesh
    ob=object_mesh(name,mesh,mat,(x,y,z));ob.rotation_euler.z=rz
    return ob

def roundmesh(shape,mat):
    key=(shape,mat.name)
    if key in meshes:return meshes[key]
    import bmesh
    bm=bmesh.new()
    if shape=='tube':bmesh.ops.create_cone(bm,cap_ends=True,segments=16,radius1=1,radius2=1,depth=2)
    else:bmesh.ops.create_uvsphere(bm,u_segments=16,v_segments=10,radius=1)
    mesh=bpy.data.meshes.new(shape);bm.to_mesh(mesh);bm.free()
    for f in mesh.polygons:f.use_smooth=len(f.vertices)<=4
    meshes[key]=mesh;return mesh

def soft(name,x,y,z,w,d,h,mat):
    ob=object_mesh(name,roundmesh('sphere',mat),mat,(x,y,z));ob.scale=(w/2,d/2,h/2);return ob

def rod(name,a,b,r,mat):
    v=Vector(b)-Vector(a)
    ob=object_mesh(name,roundmesh('tube',mat),mat,(Vector(a)+Vector(b))*.5)
    ob.scale=(r,r,v.length/2);ob.rotation_euler=v.to_track_quat('Z','Y').to_euler()
    return ob

def puck(name,x,y,z,r,h,mat):
    return rod(name,(x,y,z-h/2),(x,y,z+h/2),r,mat)

def area(name,loc,power,size,color,target=None):
    light=bpy.data.lights.new(name,'AREA')
    light.energy=power;light.shape='DISK';light.size=size;light.color=color
    ob=bpy.data.objects.new(name,light);col.objects.link(ob);ob.parent=parent;ob.location=loc
    if target:ob.rotation_euler=(Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler()
    return ob

def pendant(x,y,z):
    rod('Fabric cable',(x,y,z+2.52),(x,y,z+3.04),.012,dark)
    puck('Brass cap',x,y,z+2.50,.052,.09,brass)
    soft('Opal pendant',x,y,z+2.36,.33,.33,.28,lampmat)

def chair(x,y,z,rot=0):
    dx,dy=math.sin(rot),math.cos(rot)
    box('Chair seat',x,y,z+.47,.53,.54,.10,olive,.045,rot)
    box('Chair back',x-.22*dx,y+.22*dy,z+.74,.52,.08,.5,walnut,.04,rot)
    for i in (-1,1):
        for j in (-1,1):
            px=x+i*.19*dy-j*.18*dx;py=y+i*.19*dx+j*.18*dy
            rod('Chair leg',(px,py,z+.02),(px,py,z+.45),.026,walnut)

def art(x,y,z,scale=1):
    box('Framed print',x,y,z,1.20*scale,.045,.89*scale,walnut,.014)
    box('Cotton paper',x,y-.028,z,1.13*scale,.016,.82*scale,linen)
    soft('Print | ochre sun',x+.15*scale,y-.039,z+.08*scale,.40*scale,.008,.40*scale,rust)
    box('Print | horizon',x-.12*scale,y-.045,z-.14*scale,.68*scale,.008,.17*scale,olive)

def greenery(x,y,z,s):
    puck('Ceramic planter',x,y,z+.20*s,.23*s,.4*s,stone)
    for a in range(8):
        t=a*2.40;h=(.65+.07*(a%4))*s
        end=(x+math.cos(t)*.24*s,y+math.sin(t)*.24*s,z+h)
        rod('Stem',(x,y,z+.25*s),end,.010*s,olive)
        ob=soft('Leaf',*end,.15*s,.29*s,.095*s,leaves[a%4]);ob.rotation_euler.z=t

def furnish(kind,x,y,z,w,d):
    rear=y+d/2-.18
    if kind=='living':
        sy=rear-.6
        box('Sofa plinth',x,sy,z+.22,2.53,.91,.26,walnut,.05)
        box('Upholstered back',x,sy+.34,z+.68,2.56,.22,.73,olive,.1)
        for k in (-1,0,1):
            box('Seat cushion',x+k*.755,sy-.08,z+.45,.74,.69,.23,olive,.095)
            ob=box('Back cushion',x+k*.75,sy+.20,z+.76,.70,.22,.49,olive,.085);ob.rotation_euler.x=-.12
        for k in (-1,1):
            box('Sofa arm',x+k*1.22,sy,z+.55,.15,.89,.49,olive,.07)
            ob=box('Loose pillow',x+k*.86,sy+.03,z+.74,.39,.18,.37,rust if k<0 else linen,.075);ob.rotation_euler.y=.19*k
        box('Living rug',x,sy-.92,z+.023,min(w-.4,3.15),min(d-.4,2.0),.03,rug,.014)
        puck('Coffee table top',x+.18,sy-1.24,z+.38,.49,.09,oak)
        puck('Coffee table base',x+.18,sy-1.24,z+.17,.18,.32,walnut)
        puck('Stone bowl',x+.18,sy-1.24,z+.455,.13,.06,stone)
        art(x,rear+.135,z+1.65);greenery(x-w*.36,y+.05,z,.95)
    elif kind=='bedroom':
        by=rear-1.12
        box('Oak bedframe',x,by,z+.25,1.80,2.14,.39,oak,.055)
        box('Mattress',x,by,z+.52,1.76,2.03,.25,white,.105)
        box('Quilt',x,by-.27,z+.66,1.8,1.49,.16,linen,.073)
        box('Wool bed runner',x,by-.67,z+.746,1.81,.40,.036,olive,.015)
        box('Headboard',x,rear-.05,z+.71,1.89,.135,1.25,walnut,.055)
        for k in (-1,1):
            ob=box('Linen pillow',x+k*.41,by+.66,z+.715,.71,.42,.19,white,.082);ob.rotation_euler.z=.04*k
            box('Nightstand',x+k*1.18,by+.72,z+.27,.43,.48,.52,oak,.028)
            puck('Bedside lamp',x+k*1.18,by+.72,z+.69,.12,.24,lampmat)
    elif kind=='kitchen':
        depth=.63; cy=rear-depth/2
        box('Kitchen cabinets',x,cy,z+.45,w-.60,depth,.88,oak,.018)
        box('Quartz worktop',x,cy,z+.925,w-.50,depth+.06,.065,white,.022)
        for k in range(1,6):
            px=x-(w-.6)/2+k*(w-.6)/6
            box('Cabinet reveal',px,cy-depth/2-.012,z+.47,.012,.018,.78,dark)
        box('Sink',x-.46,cy,z+.964,.60,.39,.017,dark,.007)
        rod('Tap',(x-.46,cy+.23,z+.96),(x-.46,cy+.23,z+1.25),.025,brass)
        rod('Spout',(x-.46,cy+.23,z+1.25),(x-.46,cy+.04,z+1.25),.025,brass)
        box('Island',x,y-.13,z+.44,1.79,.75,.86,walnut,.02)
        box('Island stone',x,y-.13,z+.91,2,.90,.085,stone,.032)
        for k in (-.55,.55):puck('Counter stool',x+k,y-.82,z+.62,.21,.08,oak);puck('Stool stem',x+k,y-.82,z+.31,.055,.60,dark)
        pendant(x,y-.1,z)
    elif kind=='dining':
        box('Dining tabletop',x,y,z+.77,1.84,.91,.10,oak,.045)
        for k in (-.65,.65):box('Trestle',x+k,y,z+.38,.12,.64,.72,walnut,.026)
        for k in (-.52,.52):
            for j in (-1,1):chair(x+k,y+j*.71,z,0 if j>0 else math.pi)
        pendant(x,y,z);art(x,rear+.13,z+1.55)
    elif kind=='bath':
        box('Stone tub',x-.1,rear-.49,z+.34,min(1.8,w-.5),.86,.66,white,.16)
        box('Tub basin',x-.1,rear-.49,z+.664,1.43,.61,.055,stone,.025)
        box('Vanity',x,y-.46,z+.64,1.03,.49,.55,walnut,.028)
        soft('Porcelain basin',x,y-.46,z+.95,.60,.41,.12,white)
    else:
        box('Writing desk',x,rear-.52,z+.78,1.8,.78,.09,oak,.033)
        for k in (-.73,.73):box('Desk support',x+k,rear-.52,z+.38,.075,.62,.76,walnut,.018)
        chair(x,rear-1.15,z,math.pi)
        for k in range(4):
            box('Floating shelf',x,rear,z+1.3+.36*k,1.60,.25,.05,oak)
            for j in range(5):
                box('Clothbound book',x-.6+j*.12,rear-.02,z+1.46+.36*k,.075,.175,.25+.028*(j%2),[rust,olive,linen][j%3],.006)
    area('Interior bounce',(x,y,z+2.87),225,max(1.5,min(w,d)*.6),(1,.85,.69))

def strip(name,axis,at,a,b,z0,z1,mat,thick=.16):
    if axis=='x':return box(name,at,(a+b)/2,(z0+z1)/2,thick,b-a,z1-z0,mat)
    return box(name,(a+b)/2,at,(z0+z1)/2,b-a,thick,z1-z0,mat)

def opening(axis,at,a,b,z,mat,door=False,overlap=0):
    """Two real wall piers plus a lintel. The light and camera can pass through the aperture."""
    mid=(a+b)/2; width=1.18 if door else min((b-a)*.74,4.45)
    lo,hi=mid-width/2,mid+width/2
    sill,head=(0,2.39) if door else (.52,2.68)
    strip('Pier',axis,at,a-overlap,lo,z,z+H-.15,mat)
    strip('Pier',axis,at,hi,b+overlap,z,z+H-.15,mat)
    strip('Lintel',axis,at,lo,hi,z+head,z+H-.15,mat)
    if door:
        strip('Oak jamb',axis,at,lo,lo+.055,z,z+head,oak,.21)
        strip('Oak jamb',axis,at,hi-.055,hi,z,z+head,oak,.21)
        strip('Oak door head',axis,at,lo,hi,z+head-.055,z+head,oak,.21)
        if axis=='x':
            sign=-1 if at<0 else 1
            box('Open room door',at+sign*.51,lo+.09,z+1.15,1.04,.052,2.29,oak,.012)
            puck('Door knob',at+sign*.89,lo+.052,z+1,.032,.05,brass)
        return
    strip('Spandrel',axis,at,lo,hi,z,z+sill,mat)
    strip('Glazing',axis,at,lo,hi,z+sill,z+head,glass,.016)
    strip('Sill',axis,at,lo-.045,hi+.045,z+sill-.055,z+sill+.045,dark,.23)
    strip('Window head',axis,at,lo,hi,z+head-.05,z+head,dark,.17)
    for u in (lo+.028,mid,hi-.028):strip('Window mullion',axis,at,u-.03,u+.03,z+sill,z+head,dark,.105)

def floor_slab(x0,x1,y0,y1,z):
    box('Floor slab',(x0+x1)/2,(y0+y1)/2,z-.105,x1-x0,y1-y0,.21,plaster)
    box('Finished floor',(x0+x1)/2,(y0+y1)/2,z-.009,x1-x0,y1-y0,.025,oak)

report('structure')
level_groups=[group('Level_%02d'%(i+1)) for i in range(len(levels))]
roof=group('Roof'); site=group('Site'); cameras=group('Cameras')
rooms=[]; stair0=back-6.3; stair1=back-1.25; stair_half=.65
for i, kinds in enumerate(levels):
    use(level_groups[i]);z=i*H;skin=stone if i==0 else siding
    if i==0:floor_slab(-W/2,W/2,front,back,z)
    else:
        floor_slab(-W/2,-stair_half,front,back,z);floor_slab(stair_half,W/2,front,back,z)
        floor_slab(-stair_half,stair_half,front,stair0,z);floor_slab(-stair_half,stair_half,stair1,back,z)
    if i<len(levels)-1:
        count=18;step=(stair1-stair0)/count
        for k in range(count):
            y=stair0+(k+.5)*step;top=z+(k+1)*H/count
            box('Oak stair tread',0,y,top-.052,1.28,step+.024,.104,oak,.012)
            box('Riser',0,y-step*.43,top-.12,1.25,.04,.16,walnut)
        for sign in (-1,1):
            x=.64*sign
            rod('Stair stringer',(x,stair0,z-.09),(x,stair1,z+H-.09),.075,dark)
            rod('Oak handrail',(x,stair0,z+.93),(x,stair1,z+H+.93),.036,oak)
            for k in range(0,count+1,2):
                t=k/count;y=stair0+t*(stair1-stair0);h=z+t*H
                rod('Stair baluster',(x,y,h+.04),(x,y,h+.92),.018,dark)
    if i:
        for sign in (-1,1):
            x=sign*(stair_half+.05)
            rod('Landing rail',(x,stair0,z+.98),(x,stair1,z+.98),.034,walnut)
            for k in range(10):
                y=stair0+(stair1-stair0)*k/9
                rod('Void guard',(x,y,z),(x,y,z+.97),.017,dark)
        rod('Well end rail',(-stair_half,stair0,z+.98),(stair_half,stair0,z+.98),.035,oak)
    opening('y',front,-hall,hall,z,skin,door=i==0)
    opening('y',back,-hall,hall,z,skin)
    for side in (-1,1):
        bank=[(j,room) for j,room in enumerate(kinds) if j%2==(0 if side==-1 else 1)]
        x0,x1=(-W/2,-hall) if side<0 else (hall,W/2)
        opening('y',front,x0,x1,z,skin);opening('y',back,x0,x1,z,skin)
        if i and side==-1:
            edge=x0+.22
            for s in range(max(5,int((x1-x0)*.33/.13))):
                box('Cedar privacy screen',edge+.135*s,front-.24,z+1.49,.055,.17,2.97,walnut,.008)
        if i==0 and side==1:
            for s in range(5):
                box('Terrace brise soleil',x0+.22+(x1-x0-.44)*s/4,front-.68,z+2.64,.065,1.22,.14,oak,.006)
            box('Window overhang',(x0+x1)/2,front-.64,z+2.74,x1-x0,1.25,.09,oak,.015)
        total=sum(r['weight'] for _,r in bank);low=front
        for n,(j,room) in enumerate(bank):
            high=low+D*room['weight']/total
            cx=(x0+x1)/2;cy=(low+high)/2
            if n:strip('Room partition','y',low,x0,x1,z,z+H-.14,plaster,.125)
            opening('x',side*hall,low,high,z,plaster,True)
            opening('x',side*W/2,low,high,z,skin)
            furnish(room['kind'],cx,cy,z,x1-x0,high-low)
            room_id='room-%02d-%02d'%(i+1,j+1)
            # Lens is inside the door, offset from the open door leaf.
            pos=[side*(hall+1.20),low+min(.72,(high-low)*.14),z+1.55]
            aim=[cx,cy+.22*(high-low),z+1.15]
            rooms.append(dict(id=room_id,name=room['name'],kind=room['kind'],floor=i,eye=pos,aim=aim,
                              door=[side*hall,cy,z],bounds=[x0,x1,low,high]))
            low=high
    # Continuous shadow band and pergola give the facade readable depth.
    if i:
        for y in (front,back):box('Eave belt',0,y,z-.12,W+.20,.24,.24,dark,.016)
        for x in (-W/2,W/2):box('Eave belt',x,0,z-.12,.24,D+.2,.24,dark,.016)
    for k in (-1,1):
        x=k*(W/2-.20)
        for j in range(3):
            box('Facade fin',x-k*j*.14,front-.16,z+(H-.2)/2,.065,.19,H-.2,walnut,.008)
    for y in (front+1.5,back-1):
        area('Gallery illumination',(0,y,z+2.95),155,1.65,(1,.83,.64))
    for y in (front,back):box('Stone course',0,y,z-.12,W+.14,.20,.18,stone,.015)
use(roof)
top=H*len(levels)
box('Roof ceiling',0,0,top-.10,W+.45,D+.48,.23,plaster,.02)
roof_form=plan.get('roof','flat')
rise=0 if roof_form=='flat' else min(2.65,W*.17)
def profile(x):
    if roof_form=='gable':return top+.08+rise*max(0,1-2*abs(x)/(W+.76))
    if roof_form=='shed':return top+.08+rise*(.5+x/(W+.76))
    return top+.08
roof_edges=[-W/2-.38,0,W/2+.38] if roof_form=='gable' else [-W/2-.38,W/2+.38]
for a,b in zip(roof_edges,roof_edges[1:]):
    za,zb=profile(a),profile(b);dx=b-a;dz=zb-za;theta=-math.atan2(dz,dx)
    ob=box('Standing seam roof',(a+b)/2,0,(za+zb)/2,math.hypot(dx,dz),D+1.04,.14,slate,.025);ob.rotation_euler.y=theta
    for y in (front-.5,back+.5):
        ob=box('Eave fascia',(a+b)/2,y,(za+zb)/2-.045,math.hypot(dx,dz),.11,.20,dark,.01);ob.rotation_euler.y=theta
    if rise:
        # Make the gable and clerestory end walls follow the actual roof plane.
        for y in (front,back):
            ax=max(a,-W/2);bx=min(b,W/2)
            mesh=bpy.data.meshes.new('Gable wall')
            vs=[(x,y+dy,h) for dy in (-.075,.075) for x,h in [(ax,top-.02),(bx,top-.02),(bx,profile(bx)),(ax,profile(ax))]]
            mesh.from_pydata(vs,[],faces);object_mesh('Gable infill',mesh,siding,(0,0,0))
for x in (-W/2,W/2):
    h=profile(x)-top
    if h>.08:box('Eave infill',x,0,top+h/2,.15,D,h,siding)
for k in range(math.floor(W/.51)+1):
    x=-W/2+k*.51;box('Raised zinc seam',x,0,profile(x)+.083,.025,D+1.0,.034,slate,.008)
use(site)
box('Meadow',0,0,-.31,180,180,.2,lawn)
box('Stone foundation',0,0,-.17,W+.24,D+.24,.20,stone,.025)
box('Entry terrace',0,front-1.24,-.088,W*.72,2.55,.17,oak,.025)
for j in range(13):box('Deck joint',0,front-.12-j*.19,.001,W*.715,.013,.008,walnut)
box('Entry canopy',0,front-.85,2.71,3.50,1.72,.17,oak,.02)
for x in (-1.60,1.60):
    box('Porch post',x,front-1.61,1.30,.10,.10,2.62,dark,.013)
for j in range(7):
    box('Approach paver',0,front-2.8-j*.77,-.135,1.75,.62,.15,stone,.036)
for sign in (-1,1):
    box('Garden bed',sign*(W/2-1.10),front-.66,-.09,2.25,1.14,.19,gravel,.08)
    for k in range(32):
        x=sign*(W/2-1.15)+rng.uniform(-1,1);y=front-.72+rng.uniform(-.36,.36)
        s=rng.uniform(.12,.26);soft('Dwarf shrub',x,y,.08,s*1.65,s,s,leaves[k%4])
# Native branching silhouettes surround the set without blocking the entrance lens.
for tx,ty,size in [(-W*.73,back+2,1.2),(-W*.81,front+.8,.89),(W*.73,back+3,1.15),(W*.74,1,.82),(-2,back+7,1.25),(4,back+9,.95)]:
    rod('Tree trunk',(tx,ty,-.20),(tx+.12,ty,2.6*size),.13*size,walnut)
    for j in range(14):
        a=j*2.4;r=(.40+rng.random()*1.2)*size
        tip=(tx+r*math.cos(a),ty+r*math.sin(a),(2.35+rng.random()*1.8)*size)
        rod('Bough',(tx,ty,1.5*size),tip,.045*size,walnut)
        for k in range(4):
            ang=a+1.5*k;twig=(tip[0]+math.cos(ang)*.61*size,tip[1]+math.sin(ang)*.61*size,tip[2]+.26*size)
            rod('Twig',tip,twig,.015*size,walnut)
            # Many thin individual leaves share one mesh; daylight passes through the canopy.
            verts=[];polys=[]
            for leaf in range(70):
                angle=rng.random()*math.tau;radius=.56*math.sqrt(rng.random())*size
                lx=twig[0]+math.cos(angle)*radius;ly=twig[1]+math.sin(angle)*radius;lz=twig[2]+rng.uniform(-.35,.34)*size
                t=rng.random()*math.tau;length=rng.uniform(.085,.15)*size;w=length*.29;base=len(verts)
                vx,vy=math.cos(t)*length,math.sin(t)*length;wx,wy=-math.sin(t)*w,math.cos(t)*w
                verts.extend([(lx-vx,ly-vy,lz-.025),(lx+wx,ly+wy,lz+.045),(lx+vx,ly+vy,lz+.012),(lx-wx,ly-wy,lz-.015)])
                polys.append((base,base+1,base+2,base+3))
            mesh=bpy.data.meshes.new('Leaf spray');mesh.from_pydata(verts,[],polys);object_mesh('Leaves',mesh,leaves[(k+j)%4],(0,0,0))

report('cameras')
use(cameras)
world=bpy.data.worlds.new('Daylight and blue hour')
scene.world=world;world.use_nodes=True
bg=world.node_tree.nodes['Background']
sky=world.node_tree.nodes.new('ShaderNodeTexSky')
sky.sky_type='NISHITA';sky.sun_disc=False;sky.sun_elevation=math.radians(29);sky.sun_rotation=2.17
world.node_tree.links.new(sky.outputs['Color'],bg.inputs['Color'])
sun=bpy.data.lights.new('Late afternoon sun','SUN');sun.angle=.11
sunob=bpy.data.objects.new('Late afternoon sun',sun);col.objects.link(sunob)
sunob.rotation_euler=(math.radians(37),math.radians(-24),math.radians(-23))
def lighting(mode):
    if mode=='day':
        if not bg.inputs['Color'].links:world.node_tree.links.new(sky.outputs['Color'],bg.inputs['Color'])
        bg.inputs['Strength'].default_value=.21;sun.energy=3.1;sun.color=(1,.90,.76)
    else:
        for ln in list(bg.inputs['Color'].links):world.node_tree.links.remove(ln)
        bg.inputs['Color'].default_value=(.12,.22,.46,1);bg.inputs['Strength'].default_value=.32
        sun.energy=.30;sun.color=(.47,.63,1)
    lampbs.inputs['Emission Strength'].default_value=1.3 if mode=='day' else 3.2

def camera(name,eye,aim,lens):
    camdata=bpy.data.cameras.new(name);camdata.lens=lens;camdata.clip_start=.045;camdata.clip_end=350
    cam=bpy.data.objects.new(name,camdata);col.objects.link(cam)
    cam.location=eye;cam.rotation_mode='QUATERNION';cam.rotation_quaternion=(Vector(aim)-Vector(eye)).to_track_quat('-Z','Y')
    return cam

span=max(W,D,top*1.5)
hero=camera('Exterior',(-W*.98,front-span*1.36,top*.63+1.4),(0,0,(top+rise)*.42),34)
plan_cameras=[]
for i in range(len(levels)):
    z=i*H
    cam=camera('Floor %02d'%(i+1),(-W*.83,front-D*.84,z+max(W,D)*1.42),(0,0,z+.40),42)
    cam.data.type='ORTHO';cam.data.ortho_scale=math.hypot(W,D)*1.55
    plan_cameras.append(cam)
for room in rooms:
    ob=camera(room['id']+' '+room['name'],room['eye'],room['aim'],22)
    room['camera']=ob.name

fps=15
tour=camera('Walkthrough',(0,front-4,1.65),(0,0,1.55),22)
frames=1;last=None;last_rot=None
def mark(pos,aim,dwell=.0):
    global frames,last,last_rot
    v=Vector(pos);q=(Vector(aim)-v).to_track_quat('-Z','Y')
    if last_rot:
        q.make_compatible(last_rot)
        angle=2*math.acos(max(-1,min(1,q.dot(last_rot))))
        frames+=max(2,round(max((v-last).length/2.5,angle/1.9)*fps))
    tour.location=v;tour.rotation_quaternion=q
    for attr in ('location','rotation_quaternion'):tour.keyframe_insert(attr,frame=frames)
    if dwell:
        frames+=max(1,round(dwell*fps))
        for attr in ('location','rotation_quaternion'):tour.keyframe_insert(attr,frame=frames)
    last=v;last_rot=q

mark((0,front-6,1.7),(0,front+1,1.6),.35)
mark((0,front+.55,1.6),(0,front+3,1.6))
for i in range(len(levels)):
    z=i*H;eye=z+1.62
    # Visit one aisle at a time, crossing only in the clear front or rear landing.
    for side in (-1,1):
        aisle=side*1.21
        mark((aisle,front+.64,eye),(aisle,back,eye))
        for room in [r for r in rooms if r['floor']==i and r['door'][0]*side>0]:
            _,y,_=room['door']
            mark((aisle,y,eye),(side*(hall+1.3),y,eye))
            mark((side*(hall+.83),y,eye),(room['aim'][0],room['aim'][1],z+1.23),.42)
            mark((aisle,y,eye),(aisle,back,eye))
        mark((aisle,front+.64,eye),(0,front+.7,eye))
    if i<len(levels)-1:
        mark((0,stair0-.45,eye),(0,stair1,z+H+1.3))
        mark((0,stair0,eye),(0,stair1,z+H+1.3))
        mark((0,stair1,eye+H),(0,back,eye+H))
        mark((0,back-.56,eye+H),(-1.23,back-.56,eye+H))
        mark((-1.23,back-.56,eye+H),(-1.23,front+1,eye+H))
if tour.animation_data:
    for fc in tour.animation_data.action.fcurves:
        for key in fc.keyframe_points:key.interpolation='LINEAR'
scene.frame_start=1;scene.frame_end=frames;scene.render.fps=fps;scene.frame_set(1)
scene.camera=hero;lighting('day')
scene['Roof form']=roof_form;scene['House title']=plan['name'];scene['Source']='AWIW Blender native house'
scene['House plan']=json.dumps(plan,ensure_ascii=False)
scene.world.color=(.5,.55,.62)
for screen in bpy.data.screens:
    for a in screen.areas:
        if a.type=='VIEW_3D':
            space=a.spaces.active;space.region_3d.view_location=(0,0,top/2)
            space.region_3d.view_distance=span*1.6;space.region_3d.view_rotation=hero.rotation_quaternion
            space.clip_end=400;space.overlay.show_floor=False
scene.render.resolution_x=1600;scene.render.resolution_y=900
scene.render.image_settings.file_format='JPEG';scene.render.image_settings.quality=92
mesh_count=sum(o.type=='MESH' for o in scene.objects)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'house.blend'),compress=True)
result=dict(rooms=rooms,levels=len(levels),width=W,depth=D,height=top,fps=fps,frames=frames,
            stair=[stair0,stair1,stair_half],hall=hall,storey=H,
            objects=mesh_count,cameras=[o.name for o in cameras[0].objects if o.type=='CAMERA'])
if plan.get('shellOnly'):
    (out/'model.json').write_text(json.dumps(result,ensure_ascii=False),encoding='utf8')
    sys.exit(0)
report('model')
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from blender_house_preview import export_preview
export_preview(out/'house.glb')
def frame(cam,file,width):
    scene.camera=cam;scene.render.resolution_x=width;scene.render.resolution_y=round(width*9/16)
    scene.render.filepath=str(out/file);bpy.ops.render.render(write_still=True)

for mode in ('day','night'):
    lighting(mode);report('exterior-'+mode);frame(hero,'exterior-'+mode+'.jpg',1440)
    for room in rooms:
        report(room['id']+'-'+mode);frame(bpy.data.objects[room['camera']],room['id']+'-'+mode+'.jpg',1152)
lighting('day')
use(site)
# A neutral ground receives shadows for the architectural cutaways.
cut_group=group('Cutaway backdrop');use(cut_group)
backdrop=box('Studio ground',0,0,-.25,400,400,.08,material('Studio clay','b8b2a6',.95))
for i,cam in enumerate(plan_cameras):
    backdrop.location.z=i*H-.28;
    report('floor-%02d'%(i+1));roof[0].hide_render=True
    for j,pair in enumerate(level_groups):pair[0].hide_render=(j!=i)
    site[0].hide_render=True
    frame(cam,'floor-%02d.jpg'%(i+1),1280)
(out/'model.json').write_text(json.dumps(result,ensure_ascii=False),encoding='utf8')
report('ready')

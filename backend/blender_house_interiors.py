"""Furnish an existing, measured house in Blender coordinates (metres)."""
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

MEDIA = Path(__file__).resolve().parents[1] / 'public' / 'media' / 'blender-props'
SKY = Path(__file__).resolve().parents[1] / 'public' / 'media' / 'sky' / 'lakeside.jpg'
TAU = math.tau

# Remove only furniture authored by the parametric house builder.
REPLACED = {
    'Living rug', 'Sofa plinth', 'Upholstered back', 'Seat cushion', 'Back cushion', 'Sofa arm',
    'Loose pillow', 'Coffee table top', 'Coffee table base', 'Stone bowl', 'Framed print',
    'Cotton paper', 'Print | ochre sun', 'Print | horizon', 'Ceramic planter', 'Stem', 'Leaf',
    'Chair seat', 'Chair back', 'Chair leg', 'Sink', 'Tap', 'Spout', 'Kitchen cabinets',
    'Quartz worktop', 'Cabinet reveal', 'Island', 'Island stone', 'Counter stool', 'Stool stem',
    'Fabric cable', 'Brass cap', 'Opal pendant', 'Porcelain basin', 'Tub basin', 'Stone tub',
    'Vanity', 'Bedside lamp', 'Quilt', 'Wool bed runner', 'Linen pillow', 'Floating shelf',
    'Clothbound book',
}


class Workshop:
    def __init__(self, finishes, *, studio_palette=True):
        self.finishes = finishes
        self.catalogue = {}
        self.blocks = {}
        self.assets_used = {}
        self.surfaces = {}
        if not studio_palette:
            return
        for name, rgb, rough, metallic in [
            ('Enamel - deep eucalyptus', (.07,.13,.125), .42, 0),
            ('Brushed stainless', (.48,.51,.52), .29, .91),
            ('Stoneware - blue ash', (.095,.21,.24), .24, 0),
            ('Espresso glass', (.021,.027,.028), .16, .32),
            ('Ivory hand glazed tile', (.74,.77,.69), .24, 0),
        ]:
            m = bpy.data.materials.new(name)
            m.use_nodes = True
            shader = m.node_tree.nodes['Principled BSDF']
            shader.inputs['Base Color'].default_value = (*rgb,1)
            shader.inputs['Roughness'].default_value = rough
            shader.inputs['Metallic'].default_value = metallic
            self.surfaces[name] = m
        self.walnut = bpy.data.materials['Smoked walnut']
        self.brass = bpy.data.materials['Satin brass']
        self.chalk = bpy.data.materials['Porcelain']
        self.green = self.surfaces['Enamel - deep eucalyptus']
        self.metal = self.surfaces['Brushed stainless']
        self.black = self.surfaces['Espresso glass']
        self.blue = self.surfaces['Stoneware - blue ash']
        self.stone = finishes.get('stone', bpy.data.materials['Honed stone'])

    def level(self, index):
        name = 'Level_%02d' % (index + 1)
        self.col, self.root = bpy.data.collections[name], bpy.data.objects[name]

    def link(self, name, mesh, loc, material=None):
        obj = bpy.data.objects.new(name, mesh)
        self.col.objects.link(obj)
        obj.parent = self.root
        obj.location = loc
        if material and not mesh.materials:
            mesh.materials.append(material)
        return obj

    def mesh(self, name, verts, faces, material, loc, smooth=False):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        for poly in mesh.polygons:
            poly.use_smooth = smooth
        return self.link(name, mesh, loc, material)

    def block(self, name, loc, size, mat, bevel=.009):
        key = (tuple(round(n,4) for n in size),mat.name,bevel)
        mesh = self.blocks.get(key)
        if mesh is None:
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1)
            for v in bm.verts:
                for i in range(3):
                    v.co[i] *= size[i]
            if bevel:
                bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel,min(size)*.42), segments=3, affect='EDGES')
            mesh = bpy.data.meshes.new(name)
            bm.to_mesh(mesh)
            bm.free()
            uv = mesh.uv_layers.new()
            for poly in mesh.polygons:
                axis = max(range(3),key=lambda i:abs(poly.normal[i]))
                u,v = [(1,2),(0,2),(0,1)][axis]
                for i in poly.loop_indices:
                    pt = mesh.vertices[mesh.loops[i].vertex_index].co
                    uv.data[i].uv = (pt[u],pt[v])
            self.blocks[key] = mesh
        return self.link(name,mesh,loc,mat)

    def profile(self, name, loc, rings, mat, aspect=1, exponent=1, pleats=0):
        # Closed section with an optional return on the inside for hollow ceramics.
        n = 96
        verts = []
        for radius,z in rings:
            for j in range(n):
                a = j*TAU/n
                def signed(t):
                    return math.copysign(abs(t)**exponent,t)
                r = radius * (1 + pleats*math.cos(a*48))
                verts.append((r*signed(math.cos(a)),r*aspect*signed(math.sin(a)),z))
        faces = [(k*n+j,k*n+(j+1)%n,(k+1)*n+(j+1)%n,(k+1)*n+j)
                 for k in range(len(rings)-1) for j in range(n)]
        faces += [tuple(reversed(range(n))),tuple(range((len(rings)-1)*n,len(rings)*n))]
        return self.mesh(name,verts,faces,mat,loc,True)

    def tube(self, name, pts, r, mat, cyclic=False):
        curve = bpy.data.curves.new(name,'CURVE')
        curve.dimensions='3D'
        curve.bevel_depth=r
        curve.bevel_resolution=3
        spline=curve.splines.new('POLY')
        spline.points.add(len(pts)-1)
        for pt,co in zip(spline.points,pts):
            pt.co=(*co,1)
        spline.use_cyclic_u=cyclic
        return self.link(name,curve,(0,0,0),mat)

    def spot(self, name, loc, target, watts, size, color=(1,.79,.55)):
        light=bpy.data.lights.new(name,'AREA')
        light.energy,light.size,light.color=watts,size,color
        obj=self.link(name,light,loc)
        obj.visible_glossy=False
        obj.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()

    def prop(self, asset, name, loc, scale=1, angle=0):
        if asset not in self.catalogue:
            before=set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=str(MEDIA/'props'/(asset+'.glb')))
            spawned=set(bpy.data.objects)-before
            parts=[(o.data,o.matrix_world.copy()) for o in spawned if o.type=='MESH']
            bounds=[m@v.co for data,m in parts for v in data.vertices]
            lo=[min(v[i] for v in bounds) for i in range(3)]
            hi=[max(v[i] for v in bounds) for i in range(3)]
            origin=Matrix.Translation((-(lo[0]+hi[0])/2,-(lo[1]+hi[1])/2,-lo[2]))
            for data,m in parts:
                for mat in data.materials:
                    if not mat: continue
                    mat['AWIW PBR']=('Residential collection/' if asset.startswith('atelier_') else 'Poly Haven/')+asset
                    for node in mat.node_tree.nodes:
                        if node.type=='TEX_IMAGE' and node.image and not node.image.packed_file:
                            node.image.pack()
            self.catalogue[asset]=[(data,origin@m) for data,m in parts]
            for o in spawned:
                bpy.data.objects.remove(o,do_unlink=True)
        root=self.link('Furniture - '+name,None,loc)
        root.scale=(scale,)*3
        root.rotation_euler.z=angle
        for mesh,local in self.catalogue[asset]:
            child=self.link(name,mesh,(0,0,0))
            child.parent=root
            child.matrix_basis=local
        self.assets_used[asset]=self.assets_used.get(asset,0)+1
        return root


def book(w,x,y,z,width,angle,cloth):
    # Cover boards overhang the smaller cream page block.
    for title,offset,thick,fac,mat in [('Lower cover',.003,.006,1,cloth),('Cut pages',.021,.032,.969,w.chalk),('Linen binding',.040,.006,1,cloth)]:
        ob=w.block(title,(x,y,z+offset),(width*fac,width*.71*fac,thick),mat,.002)
        ob.rotation_euler.z=angle


def lamp(w,x,y,z,height=.58):
    w.profile('Turned lamp base',(x,y,z),[(.11,0),(.125,.018),(.09,.05),(.048,.10),(.042,height*.42),(.027,height*.58)],w.blue)
    w.tube('Brass lampholder',[(x,y,z+height*.45),(x,y,z+height*.84)],.019,w.brass)
    mat=bpy.data.materials['Oatmeal linen']
    w.profile('Pleated linen shade',(x,y,z),[(.158,height*.6),(.16,height*.61),(.10,height),(.096,height),(.153,height*.615)],mat,pleats=.043)
    w.spot('Reading light',(x,y,z+height*.69),(x,y,z),16,.18)


def drapery(w,r):
    x0,x1,y0,y1=r['bounds']
    z=r['door'][2]
    side=-1 if x1<0 else 1
    wall=(x0 if side<0 else x1)-side*.19
    half=min((y1-y0)*.74,4.45)/2
    y=(y0+y1)/2
    w.tube('Curtain rail',[(wall,y-half-.14,z+2.77),(wall,y+half+.14,z+2.77)],.016,w.brass)
    for sign in (-1,1):
        verts=[]
        n=48
        for k in range(9):
            height=k/8
            for j in range(n+1):
                t=j/n
                fold=math.cos(t*TAU*5.2+.2*(1-height))
                verts.append((wall-side*(.065*fold+.024),y+sign*(half+.09-t*min(.51,half*.42)*(1+.18*(1-height))),
                              z+.064+height*2.65+.012*fold*(1-height)))
        faces=[(k*(n+1)+j,k*(n+1)+j+1,(k+1)*(n+1)+j+1,(k+1)*(n+1)+j) for k in range(8) for j in range(n)]
        w.mesh('Ripple-fold linen',verts,faces,bpy.data.materials['Oatmeal linen'],(0,0,0),True)


def print_series(w,x,wall,z,width):
    # A continuous landscape photograph across a pair of walnut-framed prints.
    mat=bpy.data.materials.get('Lakeside landscape print')
    if not mat:
        mat=bpy.data.materials.new('Lakeside landscape print')
        mat.use_nodes=True
        mat['AWIW PBR']='Poly Haven/lakeside_sunrise'
        tree=mat.node_tree
        im=tree.nodes.new('ShaderNodeTexImage')
        im.image=bpy.data.images.load(str(SKY),check_existing=True)
        im.image.pack()
        tree.links.new(im.outputs['Color'],tree.nodes['Principled BSDF'].inputs['Base Color'])
    for idx,sign in enumerate((-1,1)):
        cx=x+sign*width*.26
        fw=width*.48
        h=fw*.82
        w.block('Walnut gallery frame',(cx,wall-.028,z),(fw,.045,h),w.walnut)
        w.block('Archival mat board',(cx,wall-.053,z),(fw-.028,.01,h-.028),w.chalk,.002)
        a,b=fw*.395,h*.37
        ob=w.mesh('Lakeside photographic print',[(-a,0,-b),(a,0,-b),(a,0,b),(-a,0,b)],[(0,1,2,3)],mat,(cx,wall-.061,z))
        uv=ob.data.uv_layers.new()
        for p,coord in zip(uv.data,[(0,0),(1,0),(1,1),(0,1)]):
            p.uv=(.16+.08*(idx+coord[0]),.44+.102*coord[1])


def tap(w,x,y,z):
    pts=[(x,y,z),(x,y,z+.205)]
    for j in range(21):
        a=math.pi*j/20
        pts.append((x,y-.078+.078*math.cos(a),z+.21+.078*math.sin(a)))
    pts.append((x,y-.156,z+.18))
    w.tube('Swan neck mixer',pts,.012,w.metal)
    w.profile('Mixer escutcheon',(x,y,z),[(.035,0),(.035,.011),(.026,.015),(.023,.083)],w.metal)
    w.tube('Mixer lever',[(x+.020,y,z+.063),(x+.066,y,z+.10)],.009,w.metal)


def pendant(w,x,y,z):
    w.tube('Braided flex',[(x,y,z+2.02),(x,y,z+2.99)],.005,w.black)
    w.profile('Spun metal pendant',(x,y,z+2.0),[(.19,0),(.193,.015),(.16,.068),(.09,.13),(.035,.19),(.033,.224)],w.green)
    w.profile('Pendant diffuser',(x,y,z+2.001),[(.181,0),(.182,.006)],bpy.data.materials['Opal glass'])
    w.spot('Pendant pool',(x,y,z+1.97),(x,y,z+1),23,.27)


def kitchen(w,r):
    x0,x1,lo,hi=r['bounds']
    x=(x0+x1)/2
    z=r['door'][2]
    span=x1-x0-.54
    wall=hi-.095
    cy=wall-.34
    front=cy-.324
    a,b=x-span/2,x+span/2
    tower=.66 if span>=3.5 and not r['back_window'] else 0
    counter_left=a+tower
    sx=x-span*.15
    hw,hd=.285,.202
    def panel(name,left,right,bottom,top):
        w.block(name,((left+right)/2,front-.014,z+(top+bottom)/2),(right-left,.026,top-bottom),w.green)
        px=(left+right)/2
        w.tube('Brass drawer pull',[(px-.065,front-.029,z+top-.07),(px-.065,front-.053,z+top-.07),(px+.065,front-.053,z+top-.07),(px+.065,front-.029,z+top-.07)],.006,w.brass)
    w.block('Kitchen cabinets - inset toe kick',(x,cy+.034,z+.057),(span-.10,.55,.11),w.black)
    for left,right in [(counter_left,sx-hw-.014),(sx+hw+.014,b)]:
        w.block('Kitchen cabinet carcase',((left+right)/2,cy,z+.49),(right-left,.637,.77),w.walnut)
    w.block('Under-sink cabinet floor',(sx,cy,z+.127),(hw*2+.028,.637,.04),w.walnut)
    if tower:
        px=a+tower/2
        w.block('Refrigerator housing',(px,cy,z+1.115),(tower,.645,2.00),w.walnut,.016)
        for bot,top in [(.12,.72),(.726,2.10)]:
            w.block('Refrigerator panel',(px,front-.022,z+(bot+top)/2),(tower-.016,.042,top-bot),w.green)
        hx=px+tower*.33
        w.tube('Fridge bar pull',[(hx,front-.046,z+.83),(hx,front-.082,z+.83),(hx,front-.082,z+1.32),(hx,front-.046,z+1.32)],.009,w.brass)
    run=b-counter_left
    modules=max(4,round(run/.66))
    oveni=modules-2
    for n in range(modules):
        left=counter_left+run*n/modules+.003
        right=counter_left+run*(n+1)/modules-.003
        if n==oveni:
            ox=(left+right)/2
            w.block('Oven black door',(ox,front-.02,z+.48),(right-left,.04,.69),w.black)
            w.block('Oven glass',(ox,front-.047,z+.455),(right-left-.085,.015,.35),w.surfaces['Brushed stainless'])
            w.block('Smoked oven window',(ox,front-.059,z+.465),(right-left-.104,.011,.315),w.black)
            w.tube('Oven bar',[(ox-.19,front-.093,z+.679),(ox+.19,front-.093,z+.679)],.011,w.metal)
            for dx in (-.14,.14):
                dial=w.profile('Oven dial',(ox+dx,front-.047,z+.768),[(.021,0),(.021,.023)],w.metal)
                dial.rotation_euler.x=math.pi/2
        elif n%2:
            panel('Inset cupboard door',left,right,.12,.87)
        else:
            for bot,top in [(.12,.42),(.427,.68),(.687,.87)]:panel('Drawer face',left,right,bot,top)
    for left,right,ylo,yhi in [(counter_left,sx-hw,cy-.36,cy+.34),(sx+hw,b,cy-.36,cy+.34),(sx-hw,sx+hw,cy-.36,cy-hd),(sx-hw,sx+hw,cy+hd,cy+.34)]:
        w.block('Honed worktop',((left+right)/2,(ylo+yhi)/2,z+.899),(right-left,yhi-ylo,.054),w.stone,.004)
    w.profile('Undermount stainless bowl',(sx,cy,z+.923),[(.218,-.201),(.248,-.177),(.290,-.022),(.298,0),(.284,.002),(.278,-.018),(.243,-.168),(.221,-.184),(.024,-.192)],w.metal,aspect=.714,exponent=.24)
    w.profile('Basket strainer',(sx,cy,z+.732),[(.033,0),(.033,.003),(.027,.005),(.020,.003)],w.metal)
    for i in range(6):
        a=i*TAU/6
        w.profile('Drain perforation',(sx+.016*math.cos(a),cy+.016*math.sin(a),z+.736),[(.003,0),(.003,.001)],w.black)
    tap(w,sx,cy+.26,z+.927)
    w.block('Ceramic induction hob',(ox,cy,z+.933),(.56,.48,.014),w.black,.007)
    for dx in (-.126,.126):
        for dy in (-.111,.111):
            radius=.087 if dx*dy>0 else .075
            w.tube('Etched hob ring',[(ox+dx+radius*math.cos(j*TAU/48),cy+dy+radius*math.sin(j*TAU/48),z+.941) for j in range(48)],.0018,w.metal,True)
    w.prop('vintage_electric_kettle','Enamel kettle',(b-.27,cy-.02,z+.926),.98,-.38)
    if not r['back_window']:
        th=.112
        tiles=max(6,round(run/.29))
        for row in range(4):
            for i in range(tiles):
                w.block('Glazed backsplash',(counter_left+(i+.5)*run/tiles,wall-.018,z+.93+th*(row+.5)),(run/tiles-.004,.028,th-.004),w.surfaces['Ivory hand glazed tile'],.004)
        shelfw=run*.48
        cx=counter_left+shelfw*.54
        w.block('Walnut plate shelf',(cx,wall-.135,z+1.66),(shelfw,.26,.045),w.walnut)
        for j in range(4):
            w.profile('Breakfast bowl',(cx-shelfw*.31,wall-.15,z+1.69+.022*j),[(.054,0),(.078,.022),(.103,.058),(.10,.061),(.051,.012)],w.chalk)
        for j in range(3):
            w.profile('Glazed stoneware jar',(cx+shelfw*.05+j*.135,wall-.13,z+1.69),[(.047,0),(.054,.015),(.054,.14+.022*j),(.043,.15+.022*j)],w.blue)
        w.block('Extractor hood',(ox,wall-.21,z+1.91),(.79,.42,.10),w.metal)
        w.block('Extractor chimney',(ox,wall-.12,z+2.47),(.28,.23,1.06),w.metal)
        w.spot('Shelf task light',(cx,wall-.23,z+1.61),(cx,cy-.1,z+.90),22,.52)
    # Only build an island when the counter aisle and the doorway have sufficient clearance.
    if hi-lo>=3.85 and span>=3.23:
        length=min(2.02,span-.98)
        ix=x+(.15 if x>0 else -.15)
        iy=cy-1.98
        w.block('Island plinth',(ix,iy+.04,z+.067),(length-.25,.66,.13),w.black)
        w.block('Island body',(ix,iy+.04,z+.49),(length-.16,.70,.75),w.walnut,.025)
        for j in range(round((length-.20)/.054)):
            xx=ix-(length-.22)/2+j*.054
            w.block('Tambour oak stave',(xx,iy-.323,z+.49),(.041,.057,.75),w.walnut,.016)
        w.block('Island stone',(ix,iy-.065,z+.916),(length,.96,.073),w.stone,.022)
        for sign in (-1,1):
            px=ix+sign*length*.26
            py=iy-.70
            w.profile('Saddle stool',(px,py,z+.62),[(.15,0),(.20,.015),(.191,.044),(.15,.041),(.038,.027)],w.walnut,aspect=.83)
            for dx,dy in [(-1,-1),(-1,1),(1,-1),(1,1)]:
                w.tube('Stool leg',[(px+dx*.17,py+dy*.143,z+.02),(px+dx*.115,py+dy*.092,z+.634)],.014,w.black)
            w.tube('Stool footrest',[(px-.15,py-.125,z+.225),(px+.15,py-.125,z+.225)],.012,w.brass)
            pendant(w,px,iy,z)
        w.prop('bananas','Fresh fruit',(ix+.32,iy,z+.976),.49,-.38)
        w.profile('Fruit platter',(ix+.32,iy,z+.953),[(.085,0),(.12,.008),(.17,.035),(.169,.041),(.08,.016)],w.blue)

def rug(w,x,y,z,width,depth):
    """Bound wool rug with a flat, stepped-diamond weave and slim contrasting borders."""
    wool=bpy.data.materials['Woven wool']
    dark=bpy.data.materials['Moss velvet']
    rust=bpy.data.materials['Ochre wool']
    w.block('Bound wool rug',(x,y,z+.007),(width,depth,.014),wool,.006)
    verts=[]
    faces=[]
    indices=[]
    nx,ny=100,65
    for j in range(ny):
        for i in range(nx):
            edge=min(i,nx-1-i,j,ny-1-j)
            border=edge in (2,4,7)
            dx=abs((i+.5)%18-9)/9
            dy=abs((j+.5)%16-8)/8
            diamond=.70<dx+dy<.93 or dx+dy<.17
            if not border and (edge<=8 or not diamond): continue
            k=len(verts)
            for di,dj in ((0,0),(1,0),(1,1),(0,1)):
                verts.append((((i+di)/nx-.5)*width,((j+dj)/ny-.5)*depth,0))
            faces.append((k,k+1,k+2,k+3))
            indices.append(int(edge==4 or not border and (i//18+j//16)%2))
    ob=w.mesh('Two-tone kilim weave',verts,faces,dark,(x,y,z+.0145))
    ob.data.materials.append(rust)
    for poly,index in zip(ob.data.polygons,indices):
        poly.material_index=index


def bedding(w,x,y,z,guest):
    # A quilt drapes over the mattress edges. Stitching compresses the loft along each channel.
    nx,ny=72,60
    verts=[]
    for j in range(ny+1):
        v=j/ny
        for i in range(nx+1):
            u=i/nx*2-1
            xx=u*.95
            yy=(v-.5)*1.92-.17
            drop=max(0,(abs(u)-.88)/.12)**1.2*.19+max(0,(.08-v)/.08)*.11
            wave=.015*math.sin(19*u+7*v)+.011*math.cos(13*v-10*u)
            quilting=.023*(math.sin(5*math.pi*u)**2)*(math.sin(6*math.pi*v)**2)
            zz=.687+wave*.68+quilting*.68-drop
            verts.append((xx,yy,zz))
    faces=[(j*(nx+1)+i,j*(nx+1)+i+1,(j+1)*(nx+1)+i+1,(j+1)*(nx+1)+i) for j in range(ny) for i in range(nx)]
    mat=w.finishes.get('fabric',bpy.data.materials['Oatmeal linen'])
    ob=w.mesh('Channel quilt',verts,faces,mat,(x,y,z),True)
    uv=ob.data.uv_layers.new()
    for li,loop in enumerate(ob.data.loops):
        p=verts[loop.vertex_index]
        uv.data[li].uv=(p[0]*1.6,p[1]*1.6)
    solid=ob.modifiers.new('Bound quilt edge','SOLIDIFY')
    solid.thickness=.014
    col=bpy.data.materials['Ochre wool' if guest else 'Moss velvet']
    for side in (-1,1):
        cx=x+side*.40
        py=y+.62
        rings=48
        verts=[]
        faces=[]
        for j in range(17):
            v=math.pi*j/16
            for i in range(rings):
                a=i*TAU/rings
                def sp(t,q):return math.copysign(abs(t)**q,t)
                xx=.375*sp(math.cos(a),.42)*math.sin(v)
                yy=.235*sp(math.sin(a),.42)*math.sin(v)
                zz=.122*sp(math.cos(v),1.1)+yy*.25+.008*math.cos(28*a)*math.sin(v)**6
                verts.append((xx,yy,zz))
        for j in range(16):
            for i in range(rings):
                k=j*rings
                faces.append((k+i,k+rings+i,k+rings+(i+1)%rings,k+(i+1)%rings))
        w.mesh('Linen sleeping pillow',verts,faces,bpy.data.materials['Oatmeal linen'],(cx,py,z+.767),True)
        w.tube('Pillow piping',[(cx+verts[i][0],py+verts[i][1],z+.767+verts[i][2]) for i in range(8*rings,9*rings)],.003,col,True)
    # Folded, ribbed throw across the foot, following the same drape.
    strip=[]
    for j in range(15):
        for i in range(nx+1):
            u=i/nx*2-1
            xx=u*.95
            yy=-.70+j*.025+.018*math.sin(u*5)
            v=(yy+.17)/1.92+.5
            quilt=.687+.68*(.015*math.sin(19*u+7*v)+.011*math.cos(13*v-10*u)+.023*math.sin(5*math.pi*u)**2*math.sin(6*math.pi*v)**2)
            drop=max(0,(abs(u)-.88)/.12)**1.2*.19
            strip.append((xx,yy,quilt+.009+.003*math.cos(j*1.35)-drop))
    w.mesh('Folded woven throw',strip,[(j*(nx+1)+i,j*(nx+1)+i+1,(j+1)*(nx+1)+i+1,(j+1)*(nx+1)+i) for j in range(14) for i in range(nx)],col,(x,y,z),True)


def furnish_scene(model, finishes):
    for ob in list(bpy.context.scene.objects):
        if ob.parent and ob.parent.name.startswith('Level_') and ob.name.split('.')[0] in REPLACED:
            bpy.data.objects.remove(ob,do_unlink=True)
    # Thin flat window panes pass sunlight into the house in Cycles, while keeping
    # camera reflections and refraction. Without this, only indirect fill reaches the rooms.
    glazing=bpy.data.materials['Clear glazing'].node_tree
    glass=glazing.nodes['Principled BSDF']
    if glass.inputs['Transmission Weight'].default_value>.9:
        mix=glazing.nodes.new('ShaderNodeMixShader')
        mix.name='AWIW thin glass shadows'
        rays=glazing.nodes.new('ShaderNodeLightPath')
        transparent=glazing.nodes.new('ShaderNodeBsdfTransparent')
        glazing.links.new(rays.outputs['Is Shadow Ray'],mix.inputs[0])
        glazing.links.new(glass.outputs[0],mix.inputs[1])
        glazing.links.new(transparent.outputs[0],mix.inputs[2])
        output=next(n for n in glazing.nodes if n.type=='OUTPUT_MATERIAL' and n.is_active_output)
        glazing.links.new(mix.outputs[0],output.inputs['Surface'])
    sun=bpy.data.objects.get('Late afternoon sun')
    if sun:
        sun.rotation_euler=Vector((.89,.46,-.38)).to_track_quat('-Z','Y').to_euler()
        sun.data.angle=math.radians(2.0)
    # Large invisible fill disks otherwise appear as white ellipses in window reflections.
    for ob in bpy.context.scene.objects:
        if ob.type=='LIGHT' and ob.data.type=='AREA':
            ob.visible_glossy=False
            if ob.name.startswith('Interior bounce'):
                ob.data.energy*=.44
    w=Workshop(finishes)
    for r in model['rooms']:
        w.level(r['floor'])
        x0,x1,lo,hi=r['bounds']
        z=r['door'][2]
        x=(x0+x1)/2
        y=(lo+hi)/2
        wide=x1-x0
        depth=hi-lo
        side=1 if x>0 else -1
        r={**r,'back_window':abs(hi-model['depth']/2)<.01}
        kind=r['kind']
        if kind!='bath':
            drapery(w,r)
        if kind=='living':
            sy=hi-.76
            scale=min(1,(wide-.78)/2.73)
            w.prop('sofa_03','Three-seat sofa',(x,sy,z+.015),scale)
            ty=sy-min(1.38,depth*.37)
            coffee_scale=.64
            w.prop('coffee_table_round_01','Occasional table',(x+.06,ty,z+.045),coffee_scale)
            top=z+.045+.49*coffee_scale
            book(w,x+.12,ty,top,.27,-.18,w.green)
            w.profile('Thrown ceramic cup',(x-.15,ty+.08,top),[(.031,0),(.042,.01),(.044,.073),(.041,.076),(.03,.017)],w.blue)
            if depth>3.75 and wide>3.75:
                w.prop('modern_arm_chair_01','Lounge chair',(x+side*(wide/2-.83),ty-.26,z+.03),.89,-side*1.94)
            if wide>4.25:
                w.prop('potted_plant_02','Rubber plant',(x-side*(wide/2-.55),sy+.10,z+.015),1.30)
            rug(w,x,sy-.8,z+.009,min(wide-.56,3.20),min(depth-.44,2.12))
            if not r['back_window']:
                print_series(w,x,hi-.072,z+1.86,min(2.1,wide*.47))
            if wide>3.82:
                px=x+side*(wide/2-.44)
                w.profile('Reading lamp weighted foot',(px,sy,z+.018),[(.18,0),(.18,.035),(.12,.046)],w.black)
                w.tube('Reading lamp brass upright',[(px,sy,z+.064),(px,sy,z+1.54)],.013,w.brass)
                w.profile('Reading lamp shade',(px,sy,z+1.26),[(.234,0),(.237,.012),(.165,.30),(.159,.30),(.229,.014)],bpy.data.materials['Oatmeal linen'],pleats=.045)
                w.spot('Armchair reading light',(px,sy,z+1.42),(x,sy-.20,z+.55),25,.22)
        elif kind=='kitchen':
            kitchen(w,r)
        elif kind=='dining':
            for dx in (-.50,.50):
                for sign in (-1,1):
                    w.prop('dining_chair_02','Dining chair',(x+dx,y+sign*.76,z+.015),1,0 if sign>0 else math.pi)
            pendant(w,x-.43,y,z)
            pendant(w,x+.43,y,z)
            w.prop('ceramic_vase_03','Table vase',(x-.07,y,z+.822),.78,.25)
            for k in range(3):
                w.profile('Stacked earthenware',(x+.32,y+.05,z+.822+k*.009),[(.068,0),(.121,.01),(.122,.018),(.063,.009)],w.chalk)
        elif kind=='bedroom':
            by=hi-1.30
            bedding(w,x,by,z,int(r['id'][-2:])>2)
            for sign in (-1,1):
                lamp(w,x+sign*1.18,by+.72,z+.532)
            if depth>4.6 and wide>4.2:
                w.prop('modern_arm_chair_01','Bedroom slipper chair',(x+side*(wide/2-.67),lo+.91,z+.016),.81,-side*2.44)
        elif kind=='study':
            py=hi-.70
            w.prop('dining_chair_02','Desk chair',(x,py-.72,z+.015),1,math.pi-.13)
            lamp(w,x-.59,py,z+.827,.46)
            book(w,x+.22,py-.06,z+.828,.32,.07,w.green)
            book(w,x+.23,py-.05,z+.871,.28,-.03,w.blue)
            if wide>4.15:
                w.prop('potted_plant_02','Study plant',(x+side*(wide/2-.57),py-.11,z+.02),1.21)
            if not r['back_window']:
                print_series(w,x,hi-.073,z+1.81,1.36)
        elif kind=='bath':
            w.block('Wet room stone floor',(x,y,z+.009),(wide-.15,depth-.15,.012),w.stone,.002)
            tx=x+.12
            ty=hi-.68
            w.profile('Stone tub - freestanding',(tx,ty,z+.02),[(.63,0),(.72,.045),(.78,.19),(.866,.55),(.876,.586),(.864,.600),(.821,.593),(.809,.55),(.68,.206),(.58,.137),(.07,.125)],w.chalk,aspect=.515,exponent=.69)
            tap(w,tx,ty+.47,z+.62)
            w.tube('Floor mounted bath filler',[(tx,ty+.47,z+.02),(tx,ty+.47,z+.62)],.024,w.metal)
            # A compact washstand against the interior wall, clear of the room door.
            vx=x-side*min(.98,wide*.21)
            vy=lo+.48
            w.block('Vanity',(vx,vy,z+.55),(.96,.53,.47),w.walnut,.023)
            w.block('Vanity worktop',(vx,vy,z+.80),(1,.55,.046),w.stone)
            w.profile('Countertop washbowl',(vx,vy,z+.824),[(.14,0),(.205,.032),(.236,.11),(.234,.139),(.220,.141),(.198,.07),(.10,.022),(.022,.015)],w.chalk,aspect=.84)
            tap(w,vx,vy+.20,z+.826)
            if depth>4:
                w.block('Bath caddy',(tx+.28,ty,z+.63),(.28,.93,.037),w.walnut)
                w.profile('Bath salts',(tx+.28,ty+.12,z+.65),[(.043,0),(.052,.016),(.052,.105),(.046,.111)],w.blue)
    return {'collection':'studio','catalogue':w.assets_used}

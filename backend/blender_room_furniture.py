"""Construct editable objects from a measured interior design. Dimensions are metres."""
import math
import bpy
from mathutils import Vector
from blender_upholstery import curved, tufted, cloth
from blender_house_interiors import Workshop, MEDIA

TAU = math.tau


def signed(value, exponent):
    return math.copysign(abs(value) ** exponent, value)


class Furniture(Workshop):
    def __init__(self):
        super().__init__({},studio_palette=False)
        self.palette = {}
        self.walnut = bpy.data.materials.get('Smoked walnut') or self.surface('wood','#543828')

    def surface(self, finish, color):
        key = (finish, color)
        if key in self.palette:
            return self.palette[key]
        mat = bpy.data.materials.new(finish + ' ' + color)
        mat.use_nodes = True
        rgb = [int(color[i:i+2], 16) / 255 for i in (1, 3, 5)]
        rgba = tuple(v / 12.92 if v < .04045 else ((v+.055)/1.055)**2.4 for v in rgb) + (1,)
        mat.diffuse_color = rgba
        tree = mat.node_tree
        bs = tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value = rgba
        bs.inputs['Roughness'].default_value = {'brass':.26,'metal':.29,'ceramic':.26,'glass':.09,'fabric':.81}.get(finish,.48)
        if finish in ('brass','metal'):
            bs.inputs['Metallic'].default_value = .87
        if finish == 'glass':
            bs.inputs['Transmission Weight'].default_value = .84
        if finish in ('fabric','wood','stone'):
            tex = tree.nodes.new('ShaderNodeTexNoise')
            tex.inputs['Scale'].default_value = {'fabric':280,'wood':5,'stone':32}[finish]
            coords = tree.nodes.new('ShaderNodeTexCoord')
            scale = tree.nodes.new('ShaderNodeVectorMath')
            scale.operation = 'MULTIPLY'
            scale.inputs[1].default_value = (1,14,5) if finish=='wood' else (1,1,1)
            tree.links.new(coords.outputs['Object'],scale.inputs[0])
            tree.links.new(scale.outputs[0],tex.inputs['Vector'])
            bump = tree.nodes.new('ShaderNodeBump')
            bump.inputs['Strength'].default_value = .19
            bump.inputs['Distance'].default_value = .001 if finish=='fabric' else .004
            tree.links.new(tex.outputs['Fac'],bump.inputs['Height'])
            tree.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
            if finish=='fabric':
                bs.inputs['Sheen Weight'].default_value = .32
            if finish=='wood':
                ramp=tree.nodes.new('ShaderNodeValToRGB')
                ramp.color_ramp.elements[0].color=tuple(v*.52 for v in rgba[:3])+(1,)
                ramp.color_ramp.elements[1].color=rgba
                tree.links.new(tex.outputs['Fac'],ramp.inputs['Fac'])
                tree.links.new(ramp.outputs['Color'],bs.inputs['Base Color'])
        self.palette[key]=mat
        return mat

    def pillow(self,name,center,dims,mat,soft=.42,welt=True):
        x,y,z=center
        a,b,c=[v*.5 for v in dims]
        verts=[]; faces=[]
        for j in range(25):
            lat=-math.pi/2+j*math.pi/24
            for k in range(64):
                t=k*TAU/64
                radius=signed(math.cos(lat),soft)
                verts.append((a*radius*signed(math.cos(t),soft), b*radius*signed(math.sin(t),soft), c*signed(math.sin(lat),soft)))
        for j in range(24):
            for k in range(64):
                q=j*64+k; nxt=j*64+(k+1)%64
                faces.append((q,nxt,nxt+64,q+64))
        ob=self.mesh(name,verts,faces,mat,center,True)
        if welt:
            ring=[(x+a*1.002*signed(math.cos(k*TAU/96),soft),y+b*1.002*signed(math.sin(k*TAU/96),soft),z) for k in range(96)]
            self.tube('Upholstery piping',ring,.0035,mat,True)
        return ob

    def build(self,item,room):
        self.level(room['floor'])
        x0,_,y0,_=room['bounds']; z0=room['door'][2]
        x,y,z=item['at']
        parent=self.root
        root=self.link('Furniture - '+item['id'],None,(0,0,0))
        self.root=root
        root['AWIW room']=room['id']; root['AWIW item']=item['id']; root['Design name']=item['name']
        a,b,h=item['size']; form=item['form']; detail=item.get('detail','tailored')
        mat=self.surface(item['material'],item['color'])
        accent=self.surface('wood' if form in ('cabinet','bed') else 'fabric',item.get('accent','#ac9276'))
        trim=self.surface('brass' if detail=='fluted' else 'metal','#aa8852' if detail=='fluted' else '#353332')
        def block(label,at,size,material=mat,r=.014):
            return self.block(label,at,size,material,r)
        def profile(label,at,rings,material=mat,aspect=1,exp=1,pleats=0):
            return self.profile(label,at,rings,material,aspect,exp,pleats)
        def post(label,p,q,r,material=trim):
            return self.tube(label,[p,q],r,material)
        def feet(height):
            for s in (-1,1):
                for t in (-1,1):
                    post('Taper frame foot',(s*a*.43,t*b*.41,.012),(s*a*.37,t*b*.35,height),min(.021,a*.025))
        if (MEDIA/'props'/(form+'.glb')).is_file():
            self.prop(form,item['name'],(0,0,0))
        elif form in ('sofa','chair') and item.get('seatStyle')=='chesterfield':
            tufted(self,a,b,h,mat,accent,trim)
        elif form in ('sofa','chair') and item.get('seatStyle')=='crescent':
            curved(self,a,b,h,mat,accent)
        elif form in ('sofa','chair','bed'):
            bed=form=='bed'; n=1 if bed or form=='chair' else min(4,max(2,round(a/.78)))
            baseh=h*(.26 if bed else .32)
            feet(baseh*.78)
            block('Upholstered frame',(0,0,baseh*.85),(a*.96,b*.92,baseh*.58),mat,.065)
            back_h=h*.66
            self.pillow('Rolled back',(0,b*.39,h-back_h/2),(a,b*.21,back_h),mat,.32,False)
            seat_z=h*(.46 if bed else .45)
            for i in range(n):
                cx=((i+.5)/n-.5)*a*(.96 if bed else .85)
                self.pillow('Seat pad',(cx,-b*.065,seat_z),(a*(.96 if bed else .85)/n,b*.81,h*.22),mat)
                px=cx if not bed else -a*.23
                ob=self.pillow('Loose back pillow',(px,b*.225,h*.68),(a*(.41 if bed else .78/n),b*(.25 if bed else .23),h*.38),accent,.55,False)
                ob.rotation_euler.x=math.radians(-10)
                if bed:
                    ob=self.pillow('Second pillow',(-px,b*.23,h*.68),(a*.41,b*.25,h*.38),accent,.55,False)
                    ob.rotation_euler.z=-.08
            if not bed:
                for s in (-1,1):
                    self.pillow('Padded arm',(s*a*.458,0,h*.51),(a*.096,b*.91,h*.42),mat,.38,False)
            else:
                self.pillow('Folded coverlet',(0,-b*.21,h*.585),(a*.95,b*.42,h*.06),accent,.25,False)
        elif form=='table':
            oval=detail in ('rounded','fluted','arched')
            if oval: profile('Shaped tabletop',(0,0,0),[(a*.48,h*.90),(a*.50,h*.93),(a*.498,h*.985),(a*.48,h)],mat,b/a,.82)
            else: block('Tabletop',(0,0,h*.955),(a,b,h*.09),mat,min(.05,h*.04))
            if detail in ('fluted','rounded'):
                profile('Pedestal',(0,0,0),[(a*.22,0),(a*.235,h*.05),(a*.18,h*.18),(a*.15,h*.72),(a*.22,h*.91)],trim,b/a,.85,.045 if detail=='fluted' else 0)
            else: feet(h*.92)
        elif form=='lamp':
            profile('Weighted lamp foot',(0,0,0),[(a*.25,0),(a*.28,h*.026),(a*.23,h*.054),(a*.07,h*.09)],trim,b/a)
            post('Stem',(0,0,h*.06),(0,0,h*.9),min(.021,.04*a))
            shadeh=h*(.31 if h>1 else .42)
            profile('Open shade',(0,0,h-shadeh),[(a*.495,0),(a*.50,.009),(a*.34,shadeh),(a*.32,shadeh),(a*.48,.01)],mat,b/a,1,.022 if detail=='fluted' else 0)
            self.spot('Practical light',(0,0,h-shadeh+.025),(0,0,0),24,.15)
        elif form=='rug':
            profile('Bound rug',(0,0,0),[(a*.493,0),(a*.5,h*.55),(a*.493,h)],mat,b/a,.75 if detail=='rounded' else .16)
        elif form=='cabinet':
            feet(h*.15)
            block('Carcass',(0,0,h*.56),(a,b,h*.88),mat)
            n=max(2,min(6,round(a/.46)))
            for i in range(n):
                cx=((i+.5)/n-.5)*a
                block('Cabinet door',(cx,-b*.497,h*.55),(a/n-.006,.024,h*.80),accent)
                post('Cabinet handle',(cx,-b*.53,h*.58),(cx,-b*.53,h*.70),.009)
        elif form=='curtain':
            verts=[]; faces=[]
            for j in range(19):
                for k in range(97):
                    t=k/96; v=j/18
                    verts.append(((t-.5)*a,b*.46*math.cos(t*TAU*12+.24*math.sin(v*3)),v*h+.008*math.sin(t*TAU*12)*(1-v)))
            for j in range(18):
                for k in range(96):
                    p=j*97+k; faces.append((p,p+1,p+98,p+97))
            self.mesh('Pleated drape',verts,faces,mat,(0,0,0),True)
        elif form=='slatted_ceiling':
            count=max(2,round(a/.065))
            pitch=a/count
            block('Acoustic backing',(0,0,h-.005),(a,b,.010),trim,.001)
            for i in range(count):
                block('Oak ceiling batten',(-a/2+(i+.5)*pitch,0,h*.44),(pitch*.86,b,h*.88),mat,.002)
        elif form=='panel':
            block('Wall field',(0,0,h/2),(a,b*.48,h),mat)
            for factor in (.96,.88):
                for s in (-1,1):
                    block('Panel stile',(s*a*factor*.5,-b*.30,h*.5),(max(.016,a*.018),b*.43,h*factor),accent,.008)
                    block('Panel rail',(0,-b*.30,h*(.5+s*factor*.5)),(a*factor,b*.43,max(.016,a*.018)),accent,.008)
        elif form=='vase':
            profile('Thrown body',(0,0,0),[(a*.21,0),(a*.49,h*.22),(a*.5,h*.47),(a*.19,h*.84),(a*.23,h),(a*.19,h),(a*.15,h*.86)],mat,b/a,1,.035 if detail=='fluted' else 0)
        if item.get('throw') and form in ('sofa','chair'):
            cloth(self,a,b,h,accent)
        for p in item.get('parts',[]):
            dims=tuple(q*d for q,d in zip(p['size'],(a,b,h)))
            center=tuple(q*d for q,d in zip(p['at'],(a,b,h)))
            m=self.surface(p['material'],p['color'])
            shape=p['shape']
            if shape=='sweep':
                curve=bpy.data.curves.new('Bent frame section','CURVE')
                curve.dimensions='3D';curve.resolution_u=10
                curve.bevel_depth=p.get('radius',.015);curve.bevel_resolution=4
                curve.use_fill_caps=True
                spline=curve.splines.new('BEZIER')
                spline.bezier_points.add(len(p['points'])-1)
                for bp,co in zip(spline.bezier_points,p['points']):
                    bp.co=[k*d for k,d in zip(co,dims)]
                    bp.handle_left_type=bp.handle_right_type='AUTO'
                ob=self.link('Bent frame section',curve,center,m)
            elif shape=='turned':
                dx,dy,dz=dims
                ob=profile('Turned profile',center,[(r*dx,z*dz) for r,z in p['rings']],m,dy/dx)
            elif shape in ('pillow','ellipsoid'):
                ob=self.pillow('Detail '+shape,center,dims,m,1 if shape=='ellipsoid' else .4,False)
            elif shape in ('disc','cone','rail'):
                dx,dy,dz=dims
                ob=profile('Turned '+shape,center,[(dx*.5,-dz*.5),(dx*(.09 if shape=='cone' else .5),dz*.5)],m,dy/dx)
            else: ob=block('Joinery detail',center,dims,m,min(dims)*.10)
            ob.rotation_euler=[math.radians(v) for v in p.get('rotation',(0,0,0))]
        bpy.context.view_layer.update()
        meshes=[o for o in root.children_recursive if o.type in ('MESH','CURVE')]
        points=[o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
        if not points: raise ValueError('No geometry for '+item['id'])
        low=[min(p[k] for p in points) for k in range(3)]
        high=[max(p[k] for p in points) for k in range(3)]
        sx,sy,sz=[v/max(.0001,u-l) for v,u,l in zip((a,b,h),high,low)]
        center=Vector(((low[0]+high[0])/2,(low[1]+high[1])/2,low[2]))
        for child in root.children: child.location-=center
        root.scale=(sx,sy,sz);root.location=(x0+x,y0+y,z0+z)
        root.rotation_euler.z=math.radians(item['yaw'])
        self.root=parent

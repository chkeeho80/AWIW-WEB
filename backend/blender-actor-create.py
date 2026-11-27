import numpy as np
rig.name=spec['name'];actor['actorId']=spec['actorId'];actor['identity']=json.dumps(spec,ensure_ascii=False)
# Body type: re-mix the baked MPFB macro targets (average/max muscle x average/max weight). The
# performer ships as the athletic mix; there is no minimum-weight target, so slim extrapolates the
# heavy target slightly below zero.
PHYSIQUES={
  'slim':{'$md-universal-$ma-$yn-$av$mu-$av$wg':.78,'$md-universal-$ma-$yn-$av$mu-max$wg':-.32,'$md-universal-$ma-$yn-max$mu-$av$wg':.12,'$md-universal-$ma-$yn-max$mu-max$wg':0,
          '$md-$ma-$yn-$av$mu-$av$wg-$id$pr':.25,'$md-$ma-$yn-max$mu-$av$wg-$id$pr':0,'$md-$ma-$yn-max$mu-max$wg-$id$pr':0,'muscle':0},
  'regular':{'$md-universal-$ma-$yn-$av$mu-$av$wg':.62,'$md-universal-$ma-$yn-$av$mu-max$wg':.12,'$md-universal-$ma-$yn-max$mu-$av$wg':.2,'$md-universal-$ma-$yn-max$mu-max$wg':0,
          '$md-$ma-$yn-$av$mu-$av$wg-$id$pr':.2,'$md-$ma-$yn-max$mu-$av$wg-$id$pr':.05,'$md-$ma-$yn-max$mu-max$wg-$id$pr':0,'muscle':.25},
  'athletic':None,
  'big':{'$md-universal-$ma-$yn-$av$mu-$av$wg':.05,'$md-universal-$ma-$yn-$av$mu-max$wg':.3,'$md-universal-$ma-$yn-max$mu-$av$wg':.2,'$md-universal-$ma-$yn-max$mu-max$wg':.45,
          '$md-$ma-$yn-$av$mu-$av$wg-$id$pr':0,'$md-$ma-$yn-max$mu-$av$wg-$id$pr':.1,'$md-$ma-$yn-max$mu-max$wg-$id$pr':.2,'muscle':1}}
mix=PHYSIQUES.get(spec.get('physique','athletic'))
def mixed_shape():
    base=np.empty(len(keys['Basis'].data)*3,dtype=np.float32);keys['Basis'].data.foreach_get('co',base);base=base.reshape(-1,3)
    out=base.copy();buf=np.empty(base.size,dtype=np.float32)
    for k in keys[1:]:
        if k.mute or abs(k.value)<1e-6 or k.relative_key.name!='Basis':continue
        k.data.foreach_get('co',buf);out+=k.value*(buf.reshape(-1,3)-base)
    return out
if mix:
    before=mixed_shape()
    for name,value in mix.items():
        if name=='muscle':
            for k in keys:
                if k.name.endswith('-muscle-incr') or k.name.startswith('torso-muscle'):
                    k.value=k.value*value
            continue
        if name in keys:
            keys[name].slider_min=min(keys[name].slider_min,value);keys[name].value=value
    bpy.context.view_layer.update()
    from mathutils.kdtree import KDTree
    delta=mixed_shape()-before;bw=body.matrix_world;b3=bw.to_3x3()
    tree=KDTree(len(before))
    for i,p in enumerate(before):tree.insert(bw@Vector(p.tolist()),i)
    tree.balance()
    for o in actor.all_objects:
        if o.type!='MESH' or o is body or str(o.get('awiw_piece','')) not in ('training_kit','shoes05','short01'):continue
        inv=o.matrix_world.inverted().to_3x3();ow=o.matrix_world
        co=np.empty(len(o.data.vertices)*3,dtype=np.float32);o.data.vertices.foreach_get('co',co);co=co.reshape(-1,3)
        for i,p in enumerate(co):
            hits=tree.find_n(ow@Vector(p.tolist()),6)
            w=np.array([1/(d+.004) for _,_,d in hits]);d=(np.array([delta[j] for _,j,_ in hits])*w[:,None]).sum(0)/w.sum()
            co[i]+=np.array(inv@(b3@Vector(d.tolist())))
        o.data.vertices.foreach_set('co',co.ravel());o.data.update()
rig['physique']=spec.get('physique','athletic')
# Fit head and jaw width across skin, all facial targets, accessories and the bind skeleton.
eye_z=rig.data.bones['eye.L'].head_local.z
jaw_z=rig.data.bones['jaw'].tail_local.z
shoulder_z=rig.data.bones['upperarm01.L'].head_local.z
def fit_xyz(a):
    z=a[:,2];face=np.exp(-((z-eye_z)/.097)**4);jaw=np.exp(-((z-jaw_z)/.046)**2)
    a[:,0]*=1+spec.get('build',0)*.105*np.exp(-((z-shoulder_z)/.18)**2)+spec['faceWidth']*.15*face+spec['jawWidth']*.17*jaw
    return a
for o in actor.all_objects:
    if o.type=='CURVES':
        strand_points=o.data.position_data
        coords=np.empty(len(strand_points)*3,dtype=np.float32)
        strand_points.foreach_get('vector',coords)
        strand_points.foreach_set('vector',fit_xyz(coords.reshape(-1,3)).ravel())
        o.data.update_tag()
        continue
    if o.type!='MESH':continue
    for layer in ([o.data.vertices]+[k.data for k in o.data.shape_keys.key_blocks] if o.data.shape_keys else [o.data.vertices]):
        a=np.empty(len(layer)*3,dtype=np.float32);layer.foreach_get('co',a)
        layer.foreach_set('co',fit_xyz(a.reshape(-1,3)).ravel())
    o.data.update()
bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
for b in rig.data.edit_bones:
    b.head=fit_xyz(np.array([b.head]))[0];b.tail=fit_xyz(np.array([b.tail]))[0]
bpy.ops.object.mode_set(mode='OBJECT');update()
deps=bpy.context.evaluated_depsgraph_get()
head_top=max(v.co.z for v in body.evaluated_get(deps).data.vertices)
shoe=next(o for o in actor.all_objects if o.get('awiw_piece')=='shoes05')
sole=min(v.co.z for v in shoe.evaluated_get(deps).data.vertices)
scale=spec['height']/(head_top-sole);rig.scale=(scale,)*3;rig.location.z=-sole*scale
rig['sole']=sole;rig['standingScale']=scale;rig['heightM']=spec['height']
palette={'original':None,'slate':(.48,.63,.78,1),'umber':(.75,.52,.36,1)}
tint=palette[spec['wardrobe']]
if tint:
    outfit=next(o for o in actor.all_objects if o.get('awiw_piece')=='training_kit')
    for material in outfit.data.materials:
        nt=material.node_tree;surface=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED')
        slot=surface.inputs['Base Color'];tex=slot.links[0].from_socket if slot.is_linked else None
        mix=nt.nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=.85;mix.inputs[2].default_value=tint
        if tex:nt.links.new(tex,mix.inputs[1])
        nt.links.new(mix.outputs[0],slot)
for side,k in [('L',1),('R',-1)]:
    pose_direction('upperarm01.'+side,(.13*k,.02,-1));update()
    pose_direction('lowerarm01.'+side,(.05*k,-.12,-1));update()
s.world=bpy.data.worlds.new('Casting studio');s.world.use_nodes=True
world=s.world.node_tree.nodes.get('Background');world.inputs[0].default_value=(.29,.36,.40,1);world.inputs[1].default_value=.14
h=spec['height']
# Extend the cove past the edges of the frame and round the floor-wall junction.
pts=[(-9,0),(1.2,0)]+[(1.2+1.15*sin(i*pi/24),1.15*(1-cos(i*pi/24))) for i in range(1,13)]+[(2.35,8)]
verts=[(x,y,z) for y,z in pts for x in (-10,10)];faces=[(j,j+1,j+3,j+2) for j in range(0,len(verts)-2,2)]
mesh=bpy.data.meshes.new('Studio cyclorama');mesh.from_pydata(verts,[],faces);mesh.update()
cove=bpy.data.objects.new('Casting | cyclorama',mesh);s.collection.objects.link(cove)
m=bpy.data.materials.new('Blue grey paper');m.diffuse_color=(.042,.06,.075,1);mesh.materials.append(m)
for p in mesh.polygons:p.use_smooth=True
area('Casting | broad window',(-1.60,-1.35,h+.50),(0,0,h*.78),113,1.18,(1,.9,.79))
area('Casting | bounce',(1.46,-1.2,h*.86),(0,0,h*.81),15,1.80,(.79,.88,1))
area('Casting | edge',(.76,.80,h+.24),(0,0,h*.82),37,1.35,(.77,.88,1))
area('Casting | catchlight',(0,-2.82,h*.98),(0,0,h*.91),4,.34,(1,.91,.84))
portrait=camera('Casting portrait',(.36,-1.49,h*.93),(0,-.02,h*.875),78)
full=camera('Full body',(.66,-3.45,h*.60),(0,0,h*.51),58)

quality(44);still(full,out/'full-body.jpg',660,920);still(portrait,workdir/'preview.jpg',850,960)
s.camera=portrait;s.cycles.device='CPU'

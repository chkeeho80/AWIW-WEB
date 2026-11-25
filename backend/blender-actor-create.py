import numpy as np
rig.name=spec['name'];actor['actorId']=spec['actorId'];actor['identity']=json.dumps(spec,ensure_ascii=False)
# Fit head and jaw width across skin, all facial targets, accessories and the bind skeleton.
eye_z=rig.data.bones['eye.L'].head_local.z
jaw_z=rig.data.bones['jaw'].tail_local.z
shoulder_z=rig.data.bones['upperarm01.L'].head_local.z
def fit_xyz(a):
    z=a[:,2];face=np.exp(-((z-eye_z)/.097)**4);jaw=np.exp(-((z-jaw_z)/.046)**2)
    a[:,0]*=1+spec.get('build',0)*.105*np.exp(-((z-shoulder_z)/.18)**2)+spec['faceWidth']*.15*face+spec['jawWidth']*.17*jaw
    return a
for o in actor.all_objects:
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
s.world=bpy.data.worlds.new('Casting room');s.world.color=(.23,.23,.23)
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,0))
floor=bpy.context.object;floor.name='Casting floor';m=bpy.data.materials.new('Warm grey');m.diffuse_color=(.22,.20,.19,1);floor.data.materials.append(m)
h=spec['height'];area('Softbox',(-2,-3,3.3),(0,0,h*.78),255,2.4,(1,.88,.77))
area('Fill',(2,-2,2.1),(0,0,h*.78),95,2.3,(.79,.88,1));area('Hair light',(0,1.8,2.6),(0,0,h*.8),170,1.5,(1,.84,.7))
portrait=camera('Casting portrait',(.22,-1.65,h*.91),(0,0,h*.85),69)
full=camera('Full body',(.6,-3.5,h*.59),(0,0,h*.51),40)
quality(24);still(full,out/'full-body.jpg',660,920);still(portrait,workdir/'preview.jpg',850,960)
s.camera=portrait;s.cycles.device='CPU'

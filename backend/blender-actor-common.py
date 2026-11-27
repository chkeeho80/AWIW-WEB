import bpy, math, json
from mathutils import Vector, Quaternion
from math import sin, cos, pi
s=bpy.context.scene
out=workdir/'exports'
out.mkdir(exist_ok=True)
with bpy.data.libraries.load(str(workdir/'performer.blend'),link=False) as (available,loaded):
    if 'AWIW.Actor' not in available.collections:raise ValueError('The selected file has no AWIW actor collection.')
    loaded.collections=['AWIW.Actor']
actor=loaded.collections[0]
s.collection.children.link(actor)
rig=next(o for o in actor.all_objects if o.get('awiw_body'))
body=next(o for o in actor.all_objects if o.get('awiw_face'))
keys=body.data.shape_keys.key_blocks
# The stand-in measures place, path, height and camera; the video model draws the real person
# from pictures. So by default it is a plain gray mannequin: the same rig and body mesh (vertex
# groups, shape keys and kit slots stay for contact checks), flat materials, no hair or face detail.
LOOK=spec.get('look','mannequin')
def mannequin_look(objects):
    def flat(name,color,rough):
        m=bpy.data.materials.get(name) or bpy.data.materials.new(name)
        m.use_nodes=True;nt=m.node_tree;nt.nodes.clear()
        out=nt.nodes.new('ShaderNodeOutputMaterial');b=nt.nodes.new('ShaderNodeBsdfPrincipled')
        b.inputs['Base Color'].default_value=(*color,1);b.inputs['Roughness'].default_value=rough
        nt.links.new(b.outputs[0],out.inputs[0]);return m
    skin=flat('AWIW.Mannequin.Body',(.58,.58,.56),.5)
    kit=flat('AWIW.Mannequin.Kit',(.12,.13,.15),.75)
    shoes=flat('AWIW.Mannequin.Shoes',(.05,.05,.055),.6)
    hidden=('teeth','tongue','eyelash','eyebrow','short01')
    for o in objects:
        if o.type=='ARMATURE':continue
        tag=(str(o.get('awiw_piece',''))+' '+o.name).lower()
        if o.type=='CURVES' or o.name.lower().startswith('hair') or any(h in tag for h in hidden):
            o.hide_render=True;continue
        if not hasattr(o.data,'materials'):continue
        m=kit if ('training_kit' in tag or 'shorts' in tag) else shoes if 'shoes' in tag else skin
        if not o.data.materials:o.data.materials.append(m)
        for i in range(len(o.data.materials)):o.data.materials[i]=m
if LOOK=='mannequin':mannequin_look(list(actor.all_objects))
def aim(o,p):
    o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
def camera(name,pos,target,lens):
    data=bpy.data.cameras.new(name);data.lens=lens;data.clip_start=.03
    o=bpy.data.objects.new(name,data);s.collection.objects.link(o);o.location=pos;aim(o,target);return o
def area(name,pos,target,watts,size,color):
    l=bpy.data.lights.new(name,'AREA');l.energy=watts;l.shape='DISK';l.size=size;l.color=color
    o=bpy.data.objects.new(name,l);s.collection.objects.link(o);o.location=pos;aim(o,target);return o
def quality(samples):
    s.render.engine='CYCLES';s.cycles.samples=samples;s.cycles.use_denoising=True;s.cycles.use_auto_tile=False
    prefs=bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type='OPTIX';prefs.refresh_devices()
        for d in prefs.devices:d.use=d.type=='OPTIX'
        s.cycles.device='GPU' if any(d.use for d in prefs.devices) else 'CPU'
    except (TypeError,RuntimeError):s.cycles.device='CPU'
    s.render.use_border=False;s.render.use_crop_to_border=False;s.render.film_transparent=False;s.render.resolution_percentage=100
    s.render.image_settings.file_format='JPEG';s.render.image_settings.quality=94
def still(cam,file,w,h):
    s.camera=cam;s.render.resolution_x=w;s.render.resolution_y=h;s.render.filepath=str(file)
    bpy.ops.render.render(write_still=True)
def pose_direction(name,direction):
    # Rotate in armature space, independently of the parent's pose and the rest bone's roll.
    b=rig.pose.bones[name];rest=b.bone.matrix_local.to_quaternion()
    parent=b.parent.matrix.to_quaternion() @ b.parent.bone.matrix_local.to_quaternion().inverted() if b.parent else Quaternion()
    orient=parent @ rest
    q=(orient @ Vector((0,1,0))).rotation_difference(Vector(direction).normalized()) @ orient
    b.rotation_mode='QUATERNION';b.rotation_quaternion=orient.inverted() @ q
def update():bpy.context.view_layer.update()

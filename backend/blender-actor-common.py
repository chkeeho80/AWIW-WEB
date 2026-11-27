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

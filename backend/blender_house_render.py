"""Save a native house and photograph the same cameras in each lighting mode."""
import bpy
from blender_house_preview import export_preview, embed_credits


def save_and_render(out, model):
    scene=bpy.context.scene
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX','CUDA','HIP','METAL','ONEAPI'):
        try:
            prefs.compute_device_type = kind
            prefs.refresh_devices()
            if any(d.type==kind for d in prefs.devices):
                for d in prefs.devices: d.use = d.type==kind
                scene.cycles.device = 'GPU'
                break
        except (RuntimeError,TypeError):
            pass
    scene.cycles.samples=32
    bpy.context.preferences.filepaths.save_version=0
    embed_credits()
    background=scene.world.node_tree.nodes.get('Background') if scene.world and scene.world.use_nodes else None
    if background:
        env=next((link.from_node for link in background.inputs['Color'].links if link.from_node.type=='TEX_ENVIRONMENT'),None)
        if env and env.image:
            preview=env.image.copy()
            width=min(2048,env.image.size[0]);preview.scale(width,max(1,width//2))
            preview.save_render(str(out/'environment.jpg'),scene=scene)
            bpy.data.images.remove(preview)
            model['environmentPreview']='environment.jpg'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'house.blend'),compress=True,relative_remap=False)
    print('HOUSE GLB',flush=True)
    export_preview(out/'house.glb')
    scene.render.use_persistent_data=True
    def frame(camera,filename,width):
        print('HOUSE '+filename, flush=True)
        scene.cycles.samples=80 if width==1600 else 32
        scene.camera = bpy.data.objects[camera]
        scene.render.resolution_x = width
        scene.render.resolution_y = round(width*9/16)
        scene.render.filepath = str(out/filename)
        bpy.ops.render.render(write_still=True)

    designs=model.get('designs',{})
    if designs:
        clay=bpy.data.materials.new('Photographic clay override')
        clay.use_nodes=True
        shader=clay.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value=(.64,.64,.64,1)
        shader.inputs['Roughness'].default_value=.81
        originals=[]
        # Retain transmission and practical lights for readable daylight interiors.
        for mesh in list(bpy.data.meshes)+list(bpy.data.curves):
            for index,mat in enumerate(mesh.materials):
                if mat and mat.name not in ('Clear glazing','Opal glass') and not mat.name.startswith('glass #'):
                    originals.append((mesh,index,mat))
                    mesh.materials[index]=clay
        for room in model['rooms']:
            if room['id'] in designs:
                frame(room['camera'],room['id']+'-clay.jpg',1152)
        for mesh,index,mat in originals:
            mesh.materials[index]=mat

    for mode in ('day','night'):
        if mode == 'night':
            from blender_house_preview import night_lighting
            night_lighting(scene)
        frame('Exterior','exterior-'+mode+'.jpg',1440)
        for room in model['rooms']+model.get('shots',[]):
            width=1600 if room.get('openHall') or room.get('roomId') else 1152
            frame(room['camera'],room['id']+'-'+mode+'.jpg',width)
        if mode == 'day':
            bpy.data.collections['Roof'].hide_render = True
            bpy.data.collections['Site'].hide_render = True
            for i in range(model['levels']):
                camera = 'Floor %02d'%(i+1)
                for j in range(model['levels']):
                    bpy.data.collections['Level_%02d'%(j+1)].hide_render = i!=j
                frame(camera,'floor-%02d.jpg'%(i+1),1280)
            for col in (['Roof','Site']+['Level_%02d'%(i+1) for i in range(model['levels'])]):
                bpy.data.collections[col].hide_render = False

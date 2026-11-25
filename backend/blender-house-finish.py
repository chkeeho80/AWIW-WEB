"""Finish a saved native house. Pack each selected image into the new master."""
import json
import math
import sys
import tempfile
import zipfile
from pathlib import Path
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_house_preview import export_preview

spec = Path(sys.argv[sys.argv.index('--') + 1])
out = spec.parent
settings = json.loads(spec.read_text(encoding='utf8'))
model = json.loads((Path(bpy.data.filepath).parent / 'model.json').read_text(encoding='utf8'))
scene = bpy.context.scene
assets = settings['assets']
surfaces = {'Oiled oak':'joinery','Facade | vertical boards':'cladding','Warm lime plaster':'walls',
            'Honed stone':'stone','Moss velvet':'fabric','Oatmeal linen':'fabric','Meadow':'ground'}
used = {}
materials = {}

def photo(slot, role, path):
    image = bpy.data.images.load(str(path), check_existing=False)
    image.name = assets[slot]['id'] + '.' + role
    if role in ('rough','normal'):
        image.colorspace_settings.name = 'Non-Color'
    image.pack()
    image.filepath = '//textures/' + image.name + path.suffix
    return image

def finish(slot, files):
    asset = assets[slot]
    mat = bpy.data.materials.new(asset['provider'] + ' | ' + asset['id'] + ' | ' + slot)
    mat['AWIW PBR'] = asset['provider'] + '/' + asset['id']
    mat.use_nodes = True
    nt = mat.node_tree
    shader = nt.nodes.get('Principled BSDF')
    normal = nt.nodes.new('ShaderNodeNormalMap')
    normal.inputs['Strength'].default_value = .55
    nt.links.new(normal.outputs['Normal'],shader.inputs['Normal'])
    for role, target in [('color',shader.inputs['Base Color']),('rough',shader.inputs['Roughness']),('normal',normal.inputs['Color'])]:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = photo(slot,role,Path(files[role]))
        nt.links.new(tex.outputs['Color'], target)
    return mat

for slot, asset in assets.items():
    files = asset['files']
    if slot == 'environment':
        tree = scene.world.node_tree
        env = tree.nodes.new('ShaderNodeTexEnvironment')
        env.image = photo(slot,'environment',Path(files['sky']))
        bg = tree.nodes['Background']
        tree.links.new(env.outputs['Color'], bg.inputs['Color'])
        bg.inputs['Strength'].default_value = .65
        bpy.data.lights['Late afternoon sun'].energy = 2.1
        continue
    with tempfile.TemporaryDirectory(dir=out) as scratch:
        if 'archive' in files:
            with zipfile.ZipFile(files['archive']) as archive:
                files = {}
                for role, suffix in [('color','Color'),('rough','Roughness'),('normal','NormalGL')]:
                    info = archive.getinfo(asset['id']+'_1K-JPG_'+suffix+'.jpg')
                    if info.file_size < 1 or info.file_size > 12*1024**2:
                        raise ValueError('Unsupported texture map size')
                    dest = Path(scratch)/(role+'.jpg')
                    dest.write_bytes(archive.read(info))
                    files[role] = dest
        materials[slot] = finish(slot, files)

def cushion_mesh(obj):
    # Rounded upholstery fills the original bounding box and retains the seam at its edge.
    corners = list(zip(*obj.bound_box))
    center = [(min(c)+max(c))/2 for c in corners]
    radius = [(max(c)-min(c))/2 for c in corners]
    verts = [(center[0],center[1],center[2]-radius[2])]
    faces = []
    segments, rings = 48, 24
    def rounded(x,power):
        return math.copysign(abs(x)**power,x)
    for j in range(1,rings):
        latitude = math.pi*(j/rings-.5)
        for k in range(segments):
            angle = k*math.tau/segments
            ring = rounded(math.cos(latitude),.42)
            coords = [ring*rounded(math.cos(angle),.32),ring*rounded(math.sin(angle),.32),rounded(math.sin(latitude),.42)]
            verts.append(tuple(c+r*v for c,r,v in zip(center,radius,coords)))
    top = len(verts)
    verts.append((center[0],center[1],center[2]+radius[2]))
    for k in range(segments):
        n = (k+1)%segments
        faces.append((0,1+n,1+k))
        for j in range(rings-2):
            a=1+j*segments
            faces.append((a+k,a+n,a+segments+n,a+segments+k))
        a=1+(rings-2)*segments
        faces.append((a+k,a+n,top))
    mesh = bpy.data.meshes.new(obj.name+' upholstery')
    mesh.from_pydata(verts,[],faces)
    mesh.materials.append(obj.active_material)
    for face in mesh.polygons:
        face.use_smooth=True
    obj.data=mesh
    return mesh

def dyed_fabric(mat):
    dyed=mat.copy()
    dyed.name=mat.name+' · olive upholstery'
    tree=dyed.node_tree
    base=tree.nodes.get('Principled BSDF').inputs['Base Color']
    color=base.links[0].from_socket
    mix=tree.nodes.new('ShaderNodeMixRGB')
    mix.blend_type='MULTIPLY'
    mix.inputs[0].default_value=1
    mix.inputs[2].default_value=(.42,.48,.34,1)
    tree.links.new(color,mix.inputs[1])
    tree.links.new(mix.outputs[0],base)
    return dyed

olive = dyed_fabric(materials['fabric']) if assets.get('fabric',{}).get('id')=='Fabric086' else None
for obj in scene.objects:
    if obj.type != 'MESH' or not obj.active_material:
        continue
    base_name = obj.name.split('.')[0]
    slot = surfaces.get(obj.active_material.name)
    if base_name in ('Cotton paper','Print | horizon','Stem','Ceramic planter','Stone bowl'):
        continue
    if base_name in ('Linen pillow','Loose pillow'):
        slot = 'fabric'
    if obj.name.startswith('Finished floor'):
        slot = 'floor'
    if slot not in materials:
        continue
    mesh = obj.data
    if slot=='fabric' and base_name in ('Loose pillow','Linen pillow','Seat cushion','Back cushion','Upholstered back','Sofa arm','Quilt'):
        mesh = cushion_mesh(obj)
    elif mesh.users > 1:
        mesh = mesh.copy()
        obj.data = mesh
    mesh.materials[0] = olive if olive and obj.active_material.name=='Moss velvet' else materials[slot]
    uv = mesh.uv_layers.active or mesh.uv_layers.new()
    scale = assets[slot]['meters']
    matrix = obj.matrix_world
    normals = matrix.to_3x3().inverted_safe().transposed()
    points = [matrix @ v.co for v in mesh.vertices]
    for face in mesh.polygons:
        normal = normals @ face.normal
        axis = max(range(3), key=lambda a: abs(normal[a]))
        horizontal, vertical = [(1,2),(0,2),(0,1)][axis]
        sign = -1 if (normal[axis] < 0) != (axis == 1) else 1
        for i in face.loop_indices:
            p = points[mesh.loops[i].vertex_index]
            uv.data[i].uv = (p[horizontal]*sign/scale,p[vertical]/scale)
    used[slot] = used.get(slot,0) + 1

if 'environment' in assets:
    glazing = bpy.data.materials['Clear glazing'].node_tree.nodes['Principled BSDF']
    glazing.inputs['Alpha'].default_value = 1
    glazing.inputs['Transmission Weight'].default_value = 1
    glazing.inputs['Base Color'].default_value = (.98,.99,1,1)
    glazing.inputs['Roughness'].default_value = .035
    glazing.inputs['IOR'].default_value = 1.45

if settings.get('interior') == 'studio':
    print('HOUSE interior furnishings', flush=True)
    from blender_house_interiors import furnish_scene
    model['interior'] = furnish_scene(model, materials)
    scene['AWIW interior'] = json.dumps(model['interior'])

scene['AWIW finishes'] = json.dumps({k:{n:v for n,v in a.items() if n!='files'} for k,a in assets.items()})
scene['House title'] = settings['name']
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
scene.cycles.samples = 32
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'house.blend'),compress=True,relative_remap=False)
print('HOUSE GLB',flush=True)
export_preview(out/'house.glb')
scene.render.use_persistent_data = True

def frame(camera,filename,width):
    print('HOUSE '+filename, flush=True)
    scene.camera = bpy.data.objects[camera]
    scene.render.resolution_x = width
    scene.render.resolution_y = round(width*9/16)
    scene.render.filepath = str(out/filename)
    bpy.ops.render.render(write_still=True)

for mode in ('day','night'):
    if mode == 'night':
        from blender_house_preview import night_lighting
        night_lighting(scene)
    frame('Exterior','exterior-'+mode+'.jpg',1440)
    for room in model['rooms']:
        frame(room['camera'],room['id']+'-'+mode+'.jpg',1152)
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
model['texturedObjects'] = used
(out/'model.json').write_text(json.dumps(model,ensure_ascii=False),encoding='utf8')

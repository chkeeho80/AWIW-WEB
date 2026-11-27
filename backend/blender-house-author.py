"""Author measured furnishings into a native house; each revision has its own master."""
import json
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from blender_room_furniture import Furniture
from blender_house_render import save_and_render

# These are the structural members of the legacy generated Level collections.
STRUCTURE=set('Pier|Lintel|Oak jamb|Oak door head|Open room door|Door knob|Spandrel|Glazing|Sill|Window head|Window mullion|Floor slab|Finished floor|Oak stair tread|Riser|Stair stringer|Oak handrail|Stair baluster|Landing rail|Void guard|Well end rail|Cedar privacy screen|Terrace brise soleil|Window overhang|Room partition|Eave belt|Facade fin|Stone course|Gallery illumination|Interior bounce'.split('|'))


def remove_item(obj):
    for child in list(obj.children):
        remove_item(child)
    bpy.data.objects.remove(obj,do_unlink=True)


def clear_room(room,object_id):
    group=bpy.data.objects['Level_%02d'%(room['floor']+1)]
    x0,x1,y0,y1=room['bounds']
    removed=[]
    for obj in list(group.children):
        if obj.get('AWIW room'):
            matches=obj['AWIW room']==room['id'] and (not object_id or obj.get('AWIW item')==object_id)
        elif object_id or obj.get('AWIW structural') or obj.name.split('.')[0] in STRUCTURE:
            matches=False
        else:
            pos=obj.matrix_world.translation
            if obj.type in ('MESH','CURVE'):
                pos=obj.matrix_world @ (sum((Vector(v) for v in obj.bound_box),Vector())/8)
            matches=x0<pos.x<x1 and y0<pos.y<y1
        if matches:
            removed.append(obj.name)
            remove_item(obj)
    if object_id and len(removed)!=1:
        raise ValueError('Selected item does not identify exactly one Blender furniture group')


spec=Path(sys.argv[sys.argv.index('--')+1])
settings=json.loads(spec.read_text(encoding='utf8'))
model=json.loads((Path(bpy.data.filepath).parent/'model.json').read_text(encoding='utf8'))
designs=model.setdefault('designs',{})
shop=Furniture()
for room in model['rooms']:
    fresh=settings['rooms'].get(room['id'])
    if not fresh: continue
    print('HOUSE '+room['name'],flush=True)
    target=settings.get('objectId')
    clear_room(room,target)
    for obj in fresh['items']: shop.build(obj,room)
    if target:
        previous=designs[room['id']]
        previous['items']=[fresh['items'][0] if item['id']==target else item for item in previous['items']]
        previous['lastRevision']=fresh['intent']
    else:
        designs[room['id']]=fresh
if settings.get('openRooms'):
    from blender_open_living import connect
    lookup={r['id']:r for r in model['rooms']}
    connect(model,*(lookup[key] for key in settings['openRooms']))
model['objects']=sum(o.type=='MESH' for o in bpy.context.scene.objects)
model['interior']={'collection':'authored'}
bpy.context.scene['AWIW interior']=json.dumps(designs,ensure_ascii=False)
bpy.context.scene['House title']=settings['name']
bpy.data.orphans_purge(do_recursive=True)
save_and_render(spec.parent,model)
(spec.parent/'model.json').write_text(json.dumps(model,ensure_ascii=False),encoding='utf8')

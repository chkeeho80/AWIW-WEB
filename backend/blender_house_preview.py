"""Export a compact preview, keeping the native procedural shader graphs intact."""
import bpy
from pathlib import Path

NOTICE = Path(__file__).resolve().parents[1]/'public'/'media'/'blender-props'/'NOTICE'

def embed_credits():
    credit=bpy.data.texts.get('Asset credits') or bpy.data.texts.new('Asset credits')
    credit.clear()
    credit.write(NOTICE.read_text(encoding='utf8'))
    credit.use_fake_user=True
    return credit.as_string()

def export_preview(path):
    # glTF supports PBR colors but cannot translate Blender Noise / Color Ramp nodes.
    reconnect = []
    try:
        for material in bpy.data.materials:
            if not material.use_nodes or material.get('AWIW PBR'):
                continue
            tree = material.node_tree
            shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if shader is None:
                continue
            shadow = tree.nodes.get('AWIW thin glass shadows')
            if shadow:
                # glTF has no path-dependent shader. Export the actual glass BSDF.
                for link in list(shadow.outputs[0].links):
                    reconnect.append((tree, link.from_socket, link.to_socket))
                    tree.links.new(shader.outputs[0], link.to_socket)
            for socket in (shader.inputs['Base Color'], shader.inputs['Normal']):
                for link in list(socket.links):
                    reconnect.append((tree, link.from_socket, socket))
                    tree.links.remove(link)
        bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_copyright=embed_credits(), export_cameras=False,
                                  export_lights=False, export_apply=True, export_animations=False, export_extras=False)
    finally:
        for tree, source, target in reconnect:
            tree.links.new(source, target)


def night_lighting(scene):
    bg = scene.world.node_tree.nodes['Background']
    for link in list(bg.inputs['Color'].links):
        scene.world.node_tree.links.remove(link)
    bg.inputs['Color'].default_value = (.12,.22,.46,1)
    bg.inputs['Strength'].default_value = .32
    sun = bpy.data.lights['Late afternoon sun']
    sun.energy=.30
    sun.color=(.47,.63,1)
    opal=bpy.data.materials.get('Opal glass')
    if opal:
        opal.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=3.2

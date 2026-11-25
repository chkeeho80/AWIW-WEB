"""Export a compact preview, keeping the native procedural shader graphs intact."""
import bpy

def export_preview(path):
    # glTF supports PBR colors but cannot translate Blender Noise / Color Ramp nodes.
    reconnect = []
    try:
        for material in bpy.data.materials:
            if not material.use_nodes:
                continue
            tree = material.node_tree
            shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if shader is None:
                continue
            for socket in (shader.inputs['Base Color'], shader.inputs['Normal']):
                for link in list(socket.links):
                    reconnect.append((tree, link.from_socket, socket))
                    tree.links.remove(link)
        bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_cameras=False,
                                  export_lights=False, export_animations=False, export_extras=False)
    finally:
        for tree, source, target in reconnect:
            tree.links.new(source, target)

"""Render an independent, fully packed Blender interior using its real cameras."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

spec = Path(sys.argv[sys.argv.index("--") + 1])
out = spec.parent
plan = json.loads(spec.read_text(encoding="utf-8"))
scene = bpy.context.scene
cameras = sorted((o for o in scene.objects if o.type == "CAMERA"), key=lambda o: o.name)
shot_ids = ["room-01-01", "shot-01-01-window", "shot-01-01-fabric", "shot-01-01-table", "shot-01-01-reverse", "shot-01-01-curtain"]
labels = ["거실 전경", "창가에서", "직물과 좌방석", "식탁과 과일", "반대 방향", "커튼과 창호"]
if len(cameras) != len(shot_ids):
    raise ValueError("The interior master is missing a camera.")

if plan["lighting"] == "overcast":
    scene.objects["Late sun through west sash"].data.energy = 0
    scene.objects["Sky bounce at west opening"].data.energy = 480
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = .95

if plan.get("camera"):
    shot = plan["camera"]
    data = bpy.data.cameras.new("Directed shot")
    camera = bpy.data.objects.new("Directed shot", data)
    scene.collection.objects.link(camera)
    camera.location = shot["eye"]
    camera.rotation_euler = (Vector(shot["target"]) - camera.location).to_track_quat("-Z", "Y").to_euler()
    data.lens = shot["lens"]
    data.clip_start = .03
    cameras.append(camera)
    shot_ids.append("shot-01-01-directed")
    labels.append("지정 카메라")

# Saved masters must render on a workstation without a compatible GPU too.
prefs = bpy.context.preferences.addons["cycles"].preferences
scene.cycles.device = "CPU"
for backend in ("OPTIX", "HIP", "METAL", "ONEAPI", "CUDA"):
    try:
        prefs.compute_device_type = backend
        prefs.get_devices()
    except (TypeError, RuntimeError):
        continue
    usable = [device for device in prefs.devices if device.type == backend]
    if usable:
        for device in prefs.devices:
            device.use = device.type == backend
        scene.cycles.device = "GPU"
        break

scene.render.engine = "CYCLES"
scene.render.resolution_x, scene.render.resolution_y = 1920, 1280
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 95
scene.cycles.samples = 192
scene.cycles.adaptive_threshold = .016
scene.cycles.use_denoising = True
scene.camera = cameras[0]
scene["project_name"] = plan["name"]
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out / "house.blend"), compress=True, relative_remap=False)

def render(camera, filename, label):
    print("HOUSE " + label, flush=True)
    scene.camera = camera
    scene.render.filepath = str(out / filename)
    bpy.ops.render.render(write_still=True)

for camera, shot_id, label in zip(cameras, shot_ids, labels):
    render(camera, shot_id + "-day.jpg", label)

# Both spherical captures use the same production geometry, lights and materials as the stills.
pano_data = bpy.data.cameras.new("360")
pano_data.type = "PANO"
pano_data.panorama_type = "EQUIRECTANGULAR"
pano_data.clip_start = .025
pano = bpy.data.objects.new("Room panorama", pano_data)
scene.collection.objects.link(pano)
scene.render.resolution_x, scene.render.resolution_y = 4096, 2048
scene.cycles.samples = 96
panoramas = []
for i, (eye, aim) in enumerate([((.38, -1.78, 1.55), (-.84, 1.8, 1.55)), ((1.77, -.43, 1.50), (-.94, 1.81, 1.50))]):
    pano.location = eye
    pano.rotation_euler = (Vector(aim) - pano.location).to_track_quat("-Z", "Y").to_euler()
    key = "panorama-" + str(i + 1) + ".jpg"
    render(pano, key, "360° " + str(i + 1))
    panoramas.append(key)
room = {"id": shot_ids[0], "kind": "living", "floor": 0, "name": labels[0]}
model = {"study": True, "rooms": [room], "panoramas": panoramas,
         "shots": [{"id": key, "roomId": room["id"], "name": label} for key, label in zip(shot_ids[1:], labels[1:])]}
(out / "model.json").write_text(json.dumps(model, ensure_ascii=False), encoding="utf-8")

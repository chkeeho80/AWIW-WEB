quality(14)
s.render.use_sequencer=False;s.render.use_compositing=False
s.render.use_persistent_data=True
# The same action and timing are rendered twice, then kept editable on the scene timeline.
poster_frame=sit_frame+36
if abs(poster_frame-154)<4:poster_frame+=5
s.frame_set(poster_frame)
still(close,workdir/'preview.jpg',1152,648)
still(wide,out/'stage.jpg',1440,810)
# Key moments of the blocking for people to check: start, turn, sitting down, seated.
for label,f in [('1-start',1),('2-turn',walk_end),('3-sit',sit_frame),('4-seated',poster_frame)]:
    s.frame_set(f);still(wide,out/('moment-'+label+'.jpg'),960,540)
s.frame_set(poster_frame)
for cam,name in ([(wide,'wide'),(close,'close')] if spec.get('films') else []):
    s.camera=cam;s.render.resolution_x=1920;s.render.resolution_y=1080
    s.cycles.samples=24 if cam==close else 14
    s.render.image_settings.file_format='FFMPEG';s.render.ffmpeg.format='MPEG4';s.render.ffmpeg.codec='H264'
    s.render.ffmpeg.constant_rate_factor='HIGH';s.render.ffmpeg.ffmpeg_preset='REALTIME'
    s.render.filepath=str(out/(name+'.mp4'));bpy.ops.render.render(animation=True)
s.camera=wide;s.frame_set(sit_frame);s.cycles.device='CPU';s.render.filepath='//renders/take-'
(out/'timing.json').write_text(json.dumps({'actorId':spec['actorId'],'setId':spec['setId'],'fps':24,'frames':192,'sitFrame':sit_frame,'cameras':[wide.name,close.name],'faceSource':'import' if spec.get('face') else 'authored'}),encoding='utf8')

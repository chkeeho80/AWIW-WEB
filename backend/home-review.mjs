import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mediaToolPath } from './media-tools.mjs';

const run = promisify(execFile);
const near = (made, asked, room) => Math.abs(made - asked) <= room;

/**
 * What came out otherwise than it was asked for: its size (a picture, a video) and its length (a video, a sound).
 * Nothing when it is as asked, or when it can not be measured: a result is never held back for this.
 */
export async function differs({ buffer, source, width, height, seconds }) {
  try {
    const made = buffer ? await pictureSize(buffer) : await mediaSize(source);
    const size = width && made.width && !(near(made.width, width, width * .04) && near(made.height, height, height * .04));
    const length = seconds && made.seconds && !near(made.seconds, seconds, Math.max(.5, seconds * .05));
    if (!size && !length) return null;
    return { ...(size ? { size: { asked: [width, height], made: [made.width, made.height] } } : {}),
      ...(length ? { seconds: { asked: seconds, made: Math.round(made.seconds * 10) / 10 } } : {}) };
  } catch { return null; }
}
async function pictureSize(buffer) {
  const { default: sharp } = await import('sharp'), { autoOrient, width, height } = await sharp(buffer).metadata();
  return autoOrient || { width, height };
}
async function mediaSize(source) {
  const { stdout } = await run(mediaToolPath('ffprobe'), ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_entries',
    'stream=codec_type,width,height,duration:stream_disposition=attached_pic:stream_side_data=rotation:format=duration', '-of', 'json', source.path],
  { windowsHide: true, timeout: 8000, maxBuffer: 262144 });
  const { streams = [], format } = JSON.parse(stdout), picture = streams.find(item => item.codec_type === 'video' && !item.disposition?.attached_pic);
  const turned = Math.abs((picture?.side_data_list?.find(item => Number.isFinite(item.rotation))?.rotation || 0) % 180) === 90;
  return { ...(picture ? turned ? { width: picture.height, height: picture.width } : { width: picture.width, height: picture.height } : {}),
    seconds: Number(picture?.duration || format?.duration) || 0 };
}

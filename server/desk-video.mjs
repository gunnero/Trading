import {execFile, spawnSync} from 'node:child_process';
import {mkdtemp, open, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {deskError} from './desk-memory.mjs';
import {stageBunnyClip} from './desk-video-link.mjs';

const execute = promisify(execFile);
export const maxVideoBytes = 50 * 1024 * 1024;
const maxDuration = 600;
const formats = {'video/mp4': 'mov', 'video/quicktime': 'mov', 'video/webm': 'matroska'};
const binary = process.env.OPENING_BELL_FFMPEG || 'ffmpeg';

export function deskVideoAvailable() {
  return spawnSync(binary, ['-version'], {stdio: 'ignore', timeout: 3000}).status === 0;
}

async function withDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), 'desk-lesson-'));
  try { return await run(directory); }
  finally { await rm(directory, {recursive: true, force: true}); }
}

async function decodeFile(video, format, directory, signal) {
  const ffmpeg = async (args, logLevel = 'error') => execute(binary, [
    '-nostdin', '-hide_banner', '-loglevel', logLevel, '-max_alloc', '128000000',
    '-protocol_whitelist', 'file,pipe', '-f', format, '-threads', '2', '-i', video,
    '-filter_threads', '2', ...args,
  ], {timeout: 42_000, maxBuffer: 128_000, signal});
  try {
    const probe = await ffmpeg(['-map', '0:v:0', '-t', '0', '-f', 'null', '-'], 'info');
    const input = probe.stderr.split('Stream mapping:')[0];
    const durationParts = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(input);
    const duration = durationParts && Number(durationParts[1]) * 3600 + Number(durationParts[2]) * 60 + Number(durationParts[3]);
    if (!duration || duration > maxDuration) throw deskError(422, 'Choose a video with a known duration of up to 10 minutes.');
    const interval = Math.max(duration / 12, 0.25);
    const audioPath = join(directory, 'audio.mp3');
    const hasAudio = /Stream #0:[^\n]+Audio:/.test(input);
    const jobs = [ffmpeg(['-map', '0:v:0', '-an', '-t', String(duration), '-vf', `fps=1/${interval},scale=1280:960:force_original_aspect_ratio=decrease:force_divisible_by=2`,
      '-frames:v', '12', '-threads', '2', '-q:v', '4', join(directory, 'frame-%02d.jpg')])];
    if (hasAudio) jobs.push(ffmpeg(['-map', '0:a:0', '-vn', '-t', String(duration), '-ac', '1', '-ar', '16000', '-b:a', '48k', audioPath]));
    const outcomes = await Promise.allSettled(jobs);
    const failed = outcomes.find(outcome => outcome.status === 'rejected');
    if (failed) throw failed.reason;
    const names = (await readdir(directory)).filter(name => /^frame-\d{2}\.jpg$/.test(name)).sort();
    if (!names.length) throw deskError(422, 'No usable video frames could be read.');
    const frames = await Promise.all(names.map(async (name, index) => ({
      second: Math.round(Math.min(duration, (index + 0.5) * interval) * 10) / 10,
      jpeg: await readFile(join(directory, name)),
    })));
    const audio = hasAudio ? await readFile(audioPath) : null;
    return {duration, frames, audio};
  } catch (err) {
    if (err.status) throw err;
    throw deskError(422, 'The video could not be decoded. Try a short MP4 or paste the transcript.');
  }
}

export async function readDeskVideo(req, signal) {
  const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (!Object.hasOwn(formats, type || '')) throw deskError(415, 'Choose an MP4, MOV or WebM video.');
  if (Number(req.headers['content-length']) > maxVideoBytes) throw deskError(413, 'Choose a video up to 50 MB.');
  return withDirectory(async directory => {
    const video = join(directory, 'upload');
    let size = 0;
    const file = await open(video, 'wx', 0o600);
    try {
      for await (const part of req.iterator({destroyOnReturn: false})) {
        signal.throwIfAborted();
        size += part.length;
        if (size > maxVideoBytes) {
          req.resume();
          throw deskError(413, 'Choose a video up to 50 MB.');
        }
        await file.writeFile(part);
      }
    } finally { await file.close(); }
    return decodeFile(video,formats[type],directory,signal);
  });
}

export async function readDeskVideoLink(options, signal, downloader) {
  return withDirectory(async directory => {
    const {file,range} = await stageBunnyClip(options,directory,signal,downloader);
    const decoded = await decodeFile(file,'hls',directory,signal);
    return {...decoded,range,frames:decoded.frames.map(frame=>({...frame,second:Math.round((frame.second+range.start)*10)/10}))};
  });
}

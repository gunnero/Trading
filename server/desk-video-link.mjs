import {lookup} from 'node:dns';
import {request} from 'node:https';
import {BlockList} from 'node:net';
import {writeFile} from 'node:fs/promises';
import {join, extname} from 'node:path';
import {deskError} from './desk-memory.mjs';

const maxBytes = 50 * 1024 * 1024;
const maxClip = 300;
const playlistLimit = 256 * 1024;
const assetPath = /^\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\//i;
const mediaExtension = /^\.(ts|m4s|mp4|m4a|aac|cmfv|cmfa|fmp4)$/i;
const publicOnly = new BlockList();
for (const [address, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
  ['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) publicOnly.addSubnet(address,bits);

function lookupPublic(host, options, done) {
  lookup(host, {family: 4, all: true}, (error, addresses) => {
    const entry = addresses?.find(item => item.family === 4 && !publicOnly.check(item.address));
    if (error || !entry) return done(new Error('CDN address unavailable'));
    if (options.all) return done(null,[entry]);
    return done(null,entry.address,4);
  });
}

async function readResource(url, limit, signal, countChunk) {
  const response = await new Promise((resolve,reject) => {
    const req = request(url, {agent:false, family:4, lookup:lookupPublic, signal:AbortSignal.any([signal,AbortSignal.timeout(12_000)])}, resolve);
    req.once('error',reject);
    req.end();
  });
  try {
    if ([401,403,410].includes(response.statusCode)) throw deskError(422,'Bunny denied access to this video. Use a fresh link that allows access from DESK.');
    if (response.statusCode !== 200) throw deskError(422,'Bunny could not serve this playlist or one of its video segments.');
    if (Number(response.headers['content-length']) > limit) throw deskError(413,'This video section exceeds the 50 MB download limit.');
    const chunks = [];
    let length = 0;
    for await (const chunk of response) {
      length += chunk.length;
      if (length > limit) throw deskError(413,'This video section exceeds the 50 MB download limit.');
      countChunk?.(chunk.length);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks,length);
  } finally { response.destroy(); }
}

function bunnyLink(link, now) {
  const invalid = () => deskError(400,'Paste a direct HTTPS Bunny Stream playlist link ending in .m3u8.');
  if (typeof link !== 'string' || !link.trim() || link.length > 2048) throw invalid();
  let input;
  try { input = new URL(link.trim()); } catch { throw invalid(); }
  if (input.protocol !== 'https:' || !/^vz-[a-z0-9-]+\.b-cdn\.net$/.test(input.hostname) ||
      input.username || input.password || input.port || input.search || input.hash) throw invalid();
  const first = input.pathname.split('/')[1] || '';
  const signature = first.startsWith('bcdn_token=') ? '/' + first : '';
  const path = input.pathname.slice(signature.length);
  const scope = path.match(assetPath)?.[0];
  if (!scope || !/^[\/A-Za-z0-9_.-]+\.m3u8$/i.test(path)) throw invalid();
  if (signature) {
    if (!/^\/bcdn_token=[a-zA-Z0-9._~%-]+(?:&[a-zA-Z_]+=[a-zA-Z0-9._~+%,:-]*)*$/.test(signature)) throw invalid();
    const params = new URLSearchParams(signature.slice(1));
    const expires = params.get('expires');
    const directory = params.get('token_path');
    if (!/^\d{1,12}$/.test(expires || '') || (directory && !scope.startsWith(directory))) throw invalid();
    if (Number(expires) * 1000 <= now()) throw deskError(422,'This Bunny Stream link has expired. Paste a fresh signed link.');
  }
  function resolve(reference, parent = path, playlist = false) {
    let child;
    try { child = new URL(reference,input.origin + parent); } catch { throw invalid(); }
    const childPath = signature && child.pathname.startsWith(signature + '/') ? child.pathname.slice(signature.length) : child.pathname;
    if (child.origin !== input.origin || child.username || child.password || child.search || child.hash ||
        !childPath.startsWith(scope) || !/^[\/A-Za-z0-9_.-]+$/.test(childPath) ||
        !(playlist ? /\.m3u8$/i : mediaExtension).test(extname(childPath))) {
      throw deskError(422,'The playlist references media outside its supported Bunny video directory.');
    }
    return {path:childPath,url:new URL(input.origin + signature + childPath)};
  }
  return {initial:resolve(path,path,true),resolve};
}

const attribute = (line, name) => new RegExp('(?:^|,)' + name + '=(?:"([^"\\r\\n]+)"|([^,]+))').exec(line.split(':').slice(1).join(':'))?.slice(1).find(Boolean);

function playlistLines(bytes) {
  const lines = bytes.toString('utf8').replace(/^\uFEFF/,'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if (lines[0] !== '#EXTM3U' || lines.length > 20_000) throw deskError(422,'Bunny did not return a supported HLS playlist.');
  if (lines.some(line=>/^#EXT-X-(?:SESSION-KEY:|KEY:(?!METHOD=NONE(?:,|$)))/.test(line))) {
    throw deskError(422,'This video uses stream encryption. Use an authorized video export or a transcript.');
  }
  return lines;
}

function mediaSegments(lines, resolve) {
  if (!lines.includes('#EXT-X-ENDLIST') || lines.some(line=>/^#EXT-X-(?:BYTERANGE:|I-FRAMES-ONLY|DISCONTINUITY$|GAP$)/.test(line))) {
    throw deskError(422,'Use a recorded Bunny video with standard, complete segments.');
  }
  const segments = [];
  let duration = 0, next = null, map = null;
  for (const line of lines) {
    if (line.startsWith('#EXTINF:')) {
      next = Number(line.slice(8).split(',')[0]);
      if (!(next > 0 && next <= 60)) throw deskError(422,'The playlist contains an invalid segment duration.');
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const uri = attribute(line,'URI');
      if (!uri || attribute(line,'BYTERANGE')) throw deskError(422,'This video uses an unsupported segment layout.');
      map = resolve(uri);
    } else if (!line.startsWith('#')) {
      if (!next) throw deskError(422,'The playlist is missing a segment duration.');
      segments.push({resource:resolve(line),map,start:duration,end:duration+next,duration:next});
      duration += next;
      next = null;
    }
  }
  if (next || !segments.length) throw deskError(422,'The playlist does not have complete video segments.');
  return {segments,duration};
}

function variantFor(lines) {
  const variants=lines.flatMap((line,index)=>{
    if (!line.startsWith('#EXT-X-STREAM-INF:') || !lines[index+1] || lines[index+1].startsWith('#')) return [];
    const bandwidth=Number(attribute(line,'AVERAGE-BANDWIDTH') || attribute(line,'BANDWIDTH'));
    if (!(bandwidth > 0)) return [];
    return [{uri:lines[index+1],bandwidth,audio:attribute(line,'AUDIO')}];
  }).sort((a,b)=>a.bandwidth-b.bandwidth);
  if (!lines.some(line=>line.startsWith('#EXT-X-STREAM-INF:'))) return null;
  if (!variants.length) throw deskError(422,'No supported video rendition was listed.');
  return variants.findLast(item=>item.bandwidth<=1_150_000) || variants[0];
}

function localPlaylist(segments, getFile) {
  const target = Math.ceil(Math.max(...segments.map(segment=>segment.duration)));
  const lines = ['#EXTM3U','#EXT-X-VERSION:7','#EXT-X-PLAYLIST-TYPE:VOD',`#EXT-X-TARGETDURATION:${target}`];
  let previousMap;
  for (const segment of segments) {
    if (segment.map && segment.map.path !== previousMap) {
      lines.push(`#EXT-X-MAP:URI="${getFile(segment.map)}"`);
      previousMap=segment.map.path;
    }
    lines.push(`#EXTINF:${segment.duration.toFixed(6)},`,getFile(segment.resource));
  }
  return [...lines,'#EXT-X-ENDLIST',''].join('\n');
}

export async function stageBunnyClip({link,start=0}, directory, signal, {download=readResource,now=Date.now}={}) {
  if (!Number.isSafeInteger(start) || start < 0 || start > 24*60*60) throw deskError(400,'Enter a valid video start time.');
  const remote = bunnyLink(link,now);
  const cancel = new AbortController();
  const downloadSignal = AbortSignal.any([signal,cancel.signal,AbortSignal.timeout(50_000)]);
  try {
    const getPlaylist = async item => playlistLines(await download(item.url,playlistLimit,downloadSignal));
    const master = await getPlaylist(remote.initial);
    const variant = variantFor(master);
    const video = variant ? remote.resolve(variant.uri,remote.initial.path,true) : remote.initial;
    const videoMedia = mediaSegments(variant ? await getPlaylist(video) : master, ref=>remote.resolve(ref,video.path));
    if (start >= videoMedia.duration) throw deskError(422,'The start time is after the end of this video.');
    const first = videoMedia.segments.findIndex(segment=>segment.end>start);
    const clipStart = videoMedia.segments[first].start;
    const window = variant ? Math.min(maxClip,Math.max(30,Math.floor(maxBytes*8*.82/variant.bandwidth))) : maxClip;
    const selected = videoMedia.segments.slice(first).filter(segment=>segment.end-clipStart<=window+.01);
    if (!selected.length) throw deskError(422,'This playlist does not have a segment in the requested section.');
    const end = selected.at(-1).end;
    let audio;
    if (variant?.audio) {
      const tracks = master.filter(line=>line.startsWith('#EXT-X-MEDIA:') && attribute(line,'TYPE')==='AUDIO' && attribute(line,'GROUP-ID')===variant.audio);
      const integrated = tracks.find(line=>attribute(line,'DEFAULT')==='YES') || tracks[0];
      const uri = integrated && attribute(integrated,'URI');
      if (uri) {
        const track = remote.resolve(uri,remote.initial.path,true);
        audio = mediaSegments(await getPlaylist(track),ref=>remote.resolve(ref,track.path)).segments.filter(segment=>segment.start<end && segment.end>clipStart);
        if (!audio.length) throw deskError(422,'No narration segments cover this video section.');
      }
    }
    const files = new Map();
    function getFile(resource) {
      if (!files.has(resource.path)) files.set(resource.path,{url:resource.url,name:`segment-${files.size}${extname(resource.path).toLowerCase()}`});
      return files.get(resource.path).name;
    }
    const playlist = localPlaylist(selected,getFile);
    const audioPlaylist = audio ? localPlaylist(audio,getFile) : null;
    if (files.size > 400) throw deskError(422,'This section has too many video segments. Choose a video export or transcript.');
    const pending = [...files.values()];
    let next = 0, used = 0;
    function charge(length) {
      used += length;
      if (used > maxBytes) throw deskError(413,'This video section exceeds the 50 MB download limit.');
    }
    async function worker() {
      try {
        while (next < pending.length) {
          downloadSignal.throwIfAborted();
          const file = pending[next++];
          let counted = 0;
          const data = await download(file.url,maxBytes-used,downloadSignal,length=>{counted+=length;charge(length);});
          charge(data.length-counted);
          if (!data.length) throw deskError(422,'Bunny returned an empty video segment.');
          await writeFile(join(directory,file.name),data,{flag:'wx',mode:0o600});
        }
      } catch (error) {
        if (!cancel.signal.aborted) cancel.abort(error);
        throw error;
      }
    }
    const outcomes = await Promise.allSettled([worker(),worker(),worker(),worker()]);
    if (outcomes.some(result=>result.status==='rejected')) throw cancel.signal.reason || downloadSignal.reason;
    await writeFile(join(directory,'video.m3u8'),playlist,{mode:0o600});
    if (audioPlaylist) {
      await writeFile(join(directory,'audio.m3u8'),audioPlaylist,{mode:0o600});
      await writeFile(join(directory,'master.m3u8'), '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Narration",DEFAULT=YES,AUTOSELECT=YES,URI="audio.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1200000,AUDIO="audio"\nvideo.m3u8\n',{mode:0o600});
    }
    return {file:join(directory,audioPlaylist?'master.m3u8':'video.m3u8'),range:{start:clipStart,end,total:videoMedia.duration}};
  } catch (error) {
    if (error?.status) throw error;
    throw deskError(422,'The Bunny video could not be read in time. Try a fresh link, a video file, or a transcript.');
  }
}

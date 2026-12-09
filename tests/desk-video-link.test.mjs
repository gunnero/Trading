import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stageBunnyClip} from '../server/desk-video-link.mjs';

const origin = 'https://vz-lesson-fixture.b-cdn.net';
const asset = '/12345678-1234-1234-1234-123456789abc/';
const signature = '/bcdn_token=synthetic-only&expires=1893456000&token_path=' + encodeURIComponent(asset);
const link = origin + signature + asset + 'playlist.m3u8';
const now = () => Date.parse('2026-12-09');
const signal = () => new AbortController().signal;
const media = (names, length = 6) => '#EXTM3U\n#EXT-X-VERSION:7\n' + names.map(name => `#EXTINF:${length},\n${name}`).join('\n') + '\n#EXT-X-ENDLIST\n';

async function sandbox(run) {
  const directory = await mkdtemp(join(tmpdir(),'desk-hls-test-'));
  try { return await run(directory); }
  finally { await rm(directory,{recursive:true,force:true}); }
}

test('a signed Bunny master downloads only the selected clip and writes credential-free local HLS',async()=>sandbox(async directory=>{
  const reads = [];
  const video = ['0.ts','1.ts','2.ts'];
  const master = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Original",DEFAULT=YES,URI="audio.m3u8"\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=600000,AUDIO="a"\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=3000000\nlarge.m3u8\n';
  const download = async url => {
    assert.equal(url.origin,origin);
    assert.ok(url.pathname.startsWith(signature+asset));
    const name = url.pathname.slice((signature+asset).length);
    reads.push(name);
    if (name === 'playlist.m3u8') return Buffer.from(master);
    if (name === 'low.m3u8') return Buffer.from(media(video.map(name=>asset+name)));
    if (name === 'audio.m3u8') return Buffer.from(media(['first.aac','second.aac','third.aac']));
    if (name === '1.ts' || name === '2.ts' || name === 'second.aac' || name === 'third.aac') return Buffer.from([1,2,3]);
    assert.fail('Unexpected asset fetch');
  };
  const clip = await stageBunnyClip({link,start:7},directory,signal(),{download,now});
  assert.deepEqual(clip.range,{start:6,end:18,total:18});
  assert.equal(reads.length,7);
  assert.ok(clip.file.endsWith('master.m3u8'));
  const playlists = (await readdir(directory)).filter(name=>name.endsWith('.m3u8'));
  assert.equal(playlists.length,3);
  for (const name of playlists) assert.doesNotMatch(await readFile(join(directory,name),'utf8'),/https?:|bcdn_token|synthetic-only/);
}));

test('expired, encrypted and out-of-directory links fail without forwarding the token',async()=>sandbox(async directory=>{
  let calls = 0;
  const download = async ()=>{ calls++; return Buffer.from(media(['https://example.invalid/other.ts'])); };
  await assert.rejects(stageBunnyClip({link:link.replace('1893456000','1680000000')},directory,signal(),{download,now}),/expired/);
  await assert.rejects(stageBunnyClip({link:link.replace(origin,'https://example.invalid')},directory,signal(),{download,now}),/direct HTTPS Bunny/);
  assert.equal(calls,0);
  await assert.rejects(stageBunnyClip({link},directory,signal(),{download,now}),/outside its supported Bunny video directory/);
  assert.equal(calls,1);
  await assert.rejects(stageBunnyClip({link},directory,signal(),{now,download:async()=>Buffer.from(media(['0.ts']).replace('#EXT-X-VERSION:7','#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"'))}),/stream encryption/);
}));

test('long lessons download one bounded window and keep fragment initialization local',async()=>sandbox(async directory=>{
  const names = Array.from({length:85},(_,i)=>`fragment-${i}.m4s`);
  const download = async url => {
    if (url.pathname.endsWith('playlist.m3u8')) return Buffer.from(media(names,10).replace('#EXT-X-VERSION:7','#EXT-X-VERSION:7\n#EXT-X-MAP:URI="init.mp4"'));
    assert.doesNotMatch(url.pathname,/fragment-(?:0|5|36|84)\.m4s/);
    return Buffer.from([0,1,2]);
  };
  const section=await stageBunnyClip({link:origin+asset+'playlist.m3u8',start:60},directory,signal(),{download,now});
  assert.deepEqual(section.range,{start:60,end:360,total:850});
  const local=await readFile(section.file,'utf8');
  assert.match(local,/#EXT-X-MAP:URI="segment-0.mp4"/);
  assert.equal(local.match(/^#EXTINF:/gm).length,30);
}));

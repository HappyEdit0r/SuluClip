import {spawn} from 'node:child_process';
import {mkdtemp,rm,readdir,readFile,writeFile,stat,mkdir,open} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createHash} from 'node:crypto';
const base=process.env.SULULU_BASE_URL?.replace(/\/$/,'');
const secret=process.env.PROCESSOR_API_SECRET;
if(!base||!secret)throw new Error('Set SULULU_BASE_URL and PROCESSOR_API_SECRET on the FFmpeg worker.');
let stopping=false,currentChild;
const headers=()=>({'Authorization':`Bearer ${secret}`,...(process.env.SITES_SERVICE_TOKEN?{'OAI-Sites-Authorization':`Bearer ${process.env.SITES_SERVICE_TOKEN}`}:{})});
async function call(endpoint,data,lease){
  const res=await fetch(base+endpoint,{method:'POST',headers:{...headers(),'Content-Type':'application/json',...(lease?{'X-Job-Lease':lease}:{})},body:JSON.stringify(data)});
  if(!res.ok)throw new Error(`Processor API ${res.status}: ${(await res.text()).slice(0,500)}`);return res.json();
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function command(exe,args,onProgress){return new Promise((resolve,reject)=>{
  const child=spawn(exe,args,{stdio:['ignore','pipe','pipe']});currentChild=child;let out='',err='';
  child.stdout.on('data',d=>{const text=d.toString();out=(out+text).slice(-1000000);onProgress?.(text);});child.stderr.on('data',d=>err=(err+d.toString()).slice(-16000));
  child.on('error',reject);child.on('close',code=>{currentChild=null;code===0?resolve(out):reject(new Error(`${exe} exited ${code}: ${err.slice(-5000)}`));});
});}
async function sendOutput(job,name,filename){
  const size=(await stat(filename)).size;if(!size)return;const result=await call(`/api/worker/jobs/${job.id}/outputs`,{name,size},job.lease);const handle=await open(filename,'r');
  try{let n=1,offset=0;while(offset<size){const length=Math.min(result.chunkSize,size-offset),buffer=Buffer.alloc(length);let read=0;while(read<length){const got=await handle.read(buffer,read,length-read,offset+read);if(!got.bytesRead)throw new Error('Unexpected end of processor output');read+=got.bytesRead;}
    const checksum=createHash('sha256').update(buffer).digest('hex');let uploaded=false;
    for(let attempt=0;attempt<5;attempt++)try{const res=await fetch(`${base}/api/worker/jobs/${job.id}/outputs/${result.id}/${n}`,{method:'PUT',headers:{...headers(),'X-Job-Lease':job.lease,'x-chunk-sha256':checksum},body:buffer});if(!res.ok)throw new Error(`Output chunk failed ${res.status}: ${await res.text()}`);uploaded=true;break;}catch(e){if(attempt===4)throw e;await delay(1000*2**attempt);}
    if(!uploaded)throw new Error('Output transfer failed');offset+=length;n++;
  }}finally{await handle.close();}
  await call(`/api/worker/jobs/${job.id}/outputs/${result.id}/complete`,{},job.lease);
}
async function* sourceChunks(endpoint,lease,size,onDownload,shouldStop){
  if(!Number.isSafeInteger(size)||size<=0)throw new Error('The source file size is unavailable.');
  const chunkSize=8*1024*1024;
  for(let start=0;start<size;start+=chunkSize){
    const end=Math.min(start+chunkSize,size)-1;
    for(let attempt=0;;attempt++){
      if(stopping||shouldStop())throw new Error('Source download interrupted.');
      try{
        const response=await fetch(base+endpoint,{
          headers:{...headers(),'X-Job-Lease':lease,Range:`bytes=${start}-${end}`},
          signal:AbortSignal.timeout(120_000)
        });
        if(response.status!==206||response.headers.get('content-range')!==`bytes ${start}-${end}/${size}`){
          await response.body?.cancel();
          throw new Error(`Invalid source range response (HTTP ${response.status}).`);
        }
        const chunk=Buffer.from(await response.arrayBuffer());
        if(chunk.length!==end-start+1)throw new Error('Incomplete source range.');
        yield chunk;
        onDownload(end+1);
        break;
      }catch(error){
        if(attempt===3)throw new Error(`Source download stopped at ${start} of ${size} bytes: ${error.message}`);
        await delay(1000*2**attempt);
      }
    }
  }
}
async function processJob(claim){
  const {job,media,input}=claim;const dir=await mkdtemp(path.join(process.env.PROCESSOR_TEMP||tmpdir(),'sululu-'));const output=path.join(dir,'outputs');await mkdir(output);let progress=0,downloaded=0,leaseError=null;
  const heartbeat=setInterval(()=>call(`/api/worker/jobs/${job.id}/progress`,{progress,downloaded,downloadTotal:media.size},job.lease).catch(e=>{leaseError=e;currentChild?.kill('SIGTERM');}),20000);
  try{
    console.log(`Processing ${job.id}: ${media.format} → ${job.output}`);
    const source=path.join(dir,`source.${media.format}`);
    await pipeline(Readable.from(sourceChunks(input,job.lease,media.size,bytes=>{downloaded=bytes;},()=>leaseError)),createWriteStream(source));
    progress=3;
    const info=JSON.parse(await command('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-print_format','json','-show_format','-show_streams',source]));
    const duration=Number(info.format?.duration)||0;const video=info.streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic);if(!video)throw new Error('No video stream was found.');
    const audio=info.streams.filter(s=>s.codec_type==='audio');
    const compatible=video.codec_name==='h264'&&video.pix_fmt==='yuv420p'&&['Baseline','Constrained Baseline','Main','High'].includes(video.profile);
    const audioOptions=audio.flatMap((stream,i)=>stream.codec_name==='aac'&&stream.profile==='LC'&&stream.channels<=2
      ?[`-c:a:${i}`,'copy']
      :[`-c:a:${i}`,'aac',`-b:a:${i}`,'160k',`-ac:a:${i}`,'2']);
    const videoFile=path.join(output,'video.mp4');
    const encode=async(args,start,span)=>{await command('ffmpeg',['-nostdin','-hide_banner','-y','-progress','pipe:1','-stats_period','1','-protocol_whitelist','file,pipe',...args],text=>{const match=[...text.matchAll(/out_time_us=(\d+)/g)].pop();if(match&&duration)progress=Math.min(90,start+Number(match[1])/1e6/duration*span);});if(leaseError)throw leaseError;};
    // Every job creates an optimized MP4; bundle/HLS jobs also create real variants.
    await encode(['-i',source,'-map',`0:${video.index}`,'-map','0:a?','-c:v',compatible?'copy':'libx264',...(!compatible?['-threads','2','-preset',process.env.FFMPEG_PRESET||'veryfast','-crf','22','-pix_fmt','yuv420p','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2']:[]),...audioOptions,'-movflags','+faststart',videoFile],3,job.output==='mp4'?85:35);
    if(job.output!=='mp4'){
      const heights=[1080,720,480].filter(h=>h<=video.height);if(!heights.length)heights.push(Math.max(2,Math.floor(video.height/2)*2));
      const rates={1080:5000000,720:2800000,480:1400000};const lines=['#EXTM3U','#EXT-X-VERSION:3','#EXT-X-INDEPENDENT-SEGMENTS'];
      for(let i=0;i<heights.length;i++){const height=heights[i],width=Math.max(2,Math.round(video.width*height/video.height/2)*2),bitrate=rates[height]||800000;
        await encode(['-i',videoFile,'-map','0:v:0','-map','0:a:0?','-vf',`scale=${width}:${height}`,'-c:v','libx264','-threads','2','-preset',process.env.FFMPEG_PRESET||'veryfast','-crf','22','-maxrate',String(bitrate-192000),'-bufsize',String(bitrate*2),'-pix_fmt','yuv420p','-force_key_frames','expr:gte(t,n_forced*6)','-sc_threshold','0','-c:a','aac','-b:a','128k','-ac','2','-f','hls','-hls_time','6','-hls_playlist_type','vod','-hls_flags','independent_segments','-hls_segment_filename',path.join(output,`s${height}-%06d.ts`),path.join(output,`v${height}.m3u8`)],38+i/heights.length*50,50/heights.length);
        lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${bitrate},RESOLUTION=${width}x${height}`,`v${height}.m3u8`);
      }
      await writeFile(path.join(output,'index.m3u8'),lines.join('\n')+'\n');
    }
    progress=91;
    // Text-based subtitles become sidecar VTT. Bitmap subtitles cannot be losslessly converted to text.
    let subIndex=0;for(const stream of info.streams.filter(s=>s.codec_type==='subtitle')){if(['subrip','ass','ssa','webvtt','mov_text','text'].includes(stream.codec_name)){const name=`subtitle-${subIndex++}-${(stream.tags?.language||'und').replace(/[^a-zA-Z0-9-]/g,'')}.vtt`;await command('ffmpeg',['-nostdin','-hide_banner','-y','-protocol_whitelist','file,pipe','-i',source,'-map',`0:${stream.index}`,'-c:s','webvtt',path.join(output,name)]);}}
    await command('ffmpeg',['-nostdin','-hide_banner','-y','-protocol_whitelist','file,pipe','-ss',String(Math.min(5,duration/4)),'-i',source,'-map',`0:${video.index}`,'-frames:v','1','-vf',`scale=${Math.min(960,video.width)}:-2`,path.join(output,'thumbnail.jpg')]);
    const files=await readdir(output);for(let i=0;i<files.length;i++){if(stopping)throw new Error('Worker shutting down; lease recovery will retry.');await sendOutput(job,files[i],path.join(output,files[i]));progress=91+(i+1)/files.length*8;}
    const expected=path.join(output,job.output==='mp4'?'video.mp4':'index.m3u8');if(!(await stat(expected)).size)throw new Error('Output file does not exist.');
    await call(`/api/worker/jobs/${job.id}/finish`,{duration,codecs:{video:compatible?'h264 (copied)':'h264',audio:audio.length?'aac':null,originalVideo:video.codec_name,originalAudio:audio.map(a=>a.codec_name)}},job.lease);console.log(`Verified output completed for ${job.id}`);
  }catch(e){console.error(`Job ${job.id} failed: ${e.message}`);if(!stopping&&!leaseError)await call(`/api/worker/jobs/${job.id}/fail`,{error:e.message},job.lease).catch(err=>console.error(err.message));}
  finally{clearInterval(heartbeat);await rm(dir,{recursive:true,force:true});}
}
for(const executable of ['ffmpeg','ffprobe']){
  await command(executable,['-version']);
}
console.log('FFmpeg and FFprobe are available.');
process.on('SIGTERM',()=>{stopping=true;currentChild?.kill('SIGTERM');});process.on('SIGINT',()=>{stopping=true;currentChild?.kill('SIGTERM');});
while(!stopping){try{const claim=await call('/api/worker/claim',{});if(claim.job)await processJob(claim);else await delay(5000);}catch(e){console.error(e.message);await delay(10000);}}

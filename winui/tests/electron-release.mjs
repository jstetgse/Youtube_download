import { createRequire } from 'node:module';
import { readFile, readdir, stat, mkdtemp } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[resolve('../desktop'),resolve('../../desktop')]}));
const folder=resolve('artifacts/stable');
const dest=await mkdtemp(resolve('artifacts/bridge/feed-'));
const file=join(dest,'releases.cjs');
await esbuild.build({entryPoints:['../desktop/src/releases.ts'],bundle:true,platform:'node',format:'cjs',outfile:file});
const {checkAppRelease,downloadApp,parseManifest}=require(file);
const repo='jstetgse/Media-Downloader-Releases';
const prefix='https://github.com/'+repo+'/releases/download/v2.0.0/';
const assets=await Promise.all((await readdir(folder)).filter(name=>/\.(exe|zip|json|sig|txt)$/.test(name)).map(async name=>({name,size:(await stat(join(folder,name))).size})));
let corrupt=false;
globalThis.fetch=async input=>{
  const url=String(input);
  if(url==='https://api.github.com/repos/'+repo+'/releases/latest')
    return Response.json({tag_name:'v2.0.0',draft:false,prerelease:false,assets});
  assert.ok(url.startsWith(prefix));
  const name=url.slice(prefix.length);
  assert.ok(assets.some(a=>a.name===name));
  return new Response(corrupt?Buffer.from('broken'):Readable.toWeb(createReadStream(join(folder,name))));
};
const {manifest,version}=await checkAppRelease('1.2.1',new AbortController().signal);
assert.equal(version,'2.0.0');
const sig=await readFile(join(folder,'update.json.sig'));
sig[0]^=1;
const data=await readFile(join(folder,'update.json'));
assert.throws(()=>parseManifest(data,sig,version));
if(!process.argv.includes('--failure-only'))for(const item of Object.values(manifest.assets)){
  let result=0;
  await downloadApp(version,item,join(dest,item.name),new AbortController().signal,n=>result=n);
  assert.equal(result,100);
  console.log('PASS 1.2.1 verified',item.name,item.bytes);
}
corrupt=true;
// Cleanup is owned by Updater.apply, not the stream verifier.
const updaterFile=join(dest,'updater.cjs');
await esbuild.build({entryPoints:['../desktop/src/updater.ts'],bundle:true,platform:'node',format:'cjs',outfile:updaterFile,
  plugins:[{name:'isolated-profile',setup(build){
    build.onResolve({filter:/^electron$/},()=>({path:'electron',namespace:'profile'}));
    build.onLoad({filter:/.*/,namespace:'profile'},()=>({contents:'export const app={getPath:()=>'+JSON.stringify(dest)+',getVersion:()=>"1.2.1"};export const dialog={},shell={};'}));
  }}]});
const {Updater}=require(updaterFile);
for(const mode of ['invalid','cancel']){
  let launched=false;
  const updater=new Updater({}, {},state=>{if(mode==='cancel' && state.progress===0)updater.skip()});
  updater.state.offer={mode:'installed',version};
  updater.offerFile=manifest.assets.installed;
  corrupt=mode==='invalid';
  await updater.apply(null,async()=>{launched=true;throw Error('unexpected handoff')},()=>{launched=true});
  assert.equal(launched,false);
  assert.match(updater.snapshot().notice,mode==='cancel'?/취소/:/크기|SHA/);
  assert.deepEqual(await readdir(join(dest,'app-updates')),[]);
}
console.log('PASS rejected signature, changed EXE and cancellation before handoff, staging cleared');
console.log(dest);

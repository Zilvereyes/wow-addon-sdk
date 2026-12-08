import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {prepareGraphContext} from '../scripts/selected-source-context.mjs';
import {createGraphFileHost} from '../scripts/selected-source-native.mjs';

const json=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
function context(alter=()=>{}){
  const p={profile:json('../docs/proposals/selected-source-graph-profile.json'),...json('../examples/classic-era-resolution-profile.json'),
    xmlPolicy:json('../examples/xml-provider-profile.json').policy,inlineProfile:json('../examples/xml-inline-lua-profile.json'),luaInputProfile:'bounded'};
  alter(p);return prepareGraphContext(p);
}
async function fixture(run){
  const temporary=path.resolve(os.tmpdir()),root=fs.mkdtempSync(path.join(temporary,'wow-sdk-graph-native-'));
  try{fs.mkdirSync(path.join(root,'Demo'));fs.writeFileSync(path.join(root,'Demo','Core.lua'),'Out = 1');await run(root);}
  finally{assert.equal(path.dirname(root),temporary);assert.ok(path.basename(root).startsWith('wow-sdk-graph-native-'));fs.rmSync(root,{recursive:true,force:true});}
}
test('native component lookup preserves matched spelling and reads only explicitly requested text',()=>fixture(async root=>{
  const opens=[],io={...fs,openSync(name,flags,...rest){opens.push(name);assert.equal(flags&(fs.constants.O_WRONLY|fs.constants.O_RDWR|fs.constants.O_CREAT|fs.constants.O_TRUNC),0);return fs.openSync(name,flags,...rest);}};
  const host=await createGraphFileHost(root,context(),{io});
  try{
    const lookup=await host.resolvePath('demo\\core.LUA');assert.equal(lookup.status,'ready');assert.equal(lookup.sourcePath,path.join('Demo','Core.lua'));
    assert.deepEqual(opens,[]);const source=await host.readSource(lookup.sourcePath,1024);
    assert.equal(source.bytes.toString(),'Out = 1');assert.equal(opens.length,1);
    assert.equal(await host.verifySource(lookup.sourcePath,source.fingerprint,1024),true);
    assert.equal(host.metrics().chargedReadBytes,14);assert.equal(fs.readFileSync(opens[0],'utf8'),'Out = 1');
    for(const input of ['../outside.lua','/root.lua','NUL.lua','Demo/Core.lua:stream'])assert.equal((await host.resolvePath(input)).status,'blocked');
    assert.equal((await host.resolvePath('Demo/Missing.lua')).status,'missing');assert.equal(opens.length,2);
  }finally{await host.close();}
}));

test('native root/intermediate/final links are rejected without opening their content',()=>fixture(async root=>{
  const target=path.join(root,'Demo'),link=path.join(root,'Link');fs.symlinkSync(target,link,process.platform==='win32'?'junction':'dir');
  let opens=0;const io={...fs,openSync(...args){opens++;return fs.openSync(...args);}};
  const host=await createGraphFileHost(root,context(),{io});
  try{assert.equal((await host.resolvePath('Link/Core.lua')).status,'blocked');assert.equal((await host.resolvePath('Link')).status,'blocked');assert.equal(opens,0);}
  finally{await host.close();}
  await assert.rejects(createGraphFileHost(link,context()),/graph-native-link/u);
}));

test('directory and source integrity changes invalidate their original snapshots',()=>fixture(async root=>{
  const host=await createGraphFileHost(root,context());
  try{
    const directory=await host.listDirectory('Demo'),source=await host.readSource(path.join('Demo','Core.lua'),1024);
    fs.writeFileSync(path.join(root,'Demo','Core.lua'),'Out = 2');
    assert.equal(await host.verifySource(path.join('Demo','Core.lua'),source.fingerprint,1024),false);
    fs.writeFileSync(path.join(root,'Demo','Other.lua'),'');
    assert.equal(await host.verifyDirectory('Demo',directory.fingerprint),false);
    assert.equal((await host.resolvePath('Demo/Core.lua')).status,'blocked');
  }finally{await host.close();}
}));

test('root/network preflight and lower entry/read/deadline budgets fail closed',()=>fixture(async root=>{
  for(const value of ['relative','C:relative','\\\\server\\share','file:///source'])await assert.rejects(createGraphFileHost(value,context()),/graph-native-root/u);
  const entries=await createGraphFileHost(root,context(p=>p.profile.limits={directoryEntries:1}));
  try{assert.equal((await entries.resolvePath('Demo/Core.lua')).status,'budget');}finally{await entries.close();}
  const bytes=await createGraphFileHost(root,context(p=>p.profile.limits={readBytes:7}));
  try{await assert.rejects(bytes.readSource(path.join('Demo','Core.lua'),1024),/graph-native-budget/u);}finally{await bytes.close();}
  let now=0;const inspectorFactory=()=>({async inspect(paths){return paths.map(()=>({ok:true,reparsePoint:false}));},async close(){}});
  const timed=await createGraphFileHost(root,context(p=>p.profile.limits={operationMilliseconds:5000}),{now:()=>now,inspectorFactory});
  try{now=5001;assert.equal((await timed.resolvePath('Demo/Core.lua')).status,'budget');}finally{await timed.close();}
}));

test('bootstrap failure stays primary while inspector cleanup failures are recorded',()=>fixture(async root=>{
  const io={...fs,lstatSync(){throw Error('private root failure detail');}};
  const inspectorFactory=()=>({async inspect(){return[];},async close(){throw Error('graph-attributes-reap');}});
  await assert.rejects(createGraphFileHost(root,context(),{io,inspectorFactory}),error=>{
    assert.equal(error.code,'graph-native-root');
    assert.deepEqual(error.failureDetailsByCode,{closeHost:{'graph-attributes-reap':1}});
    assert.equal(JSON.stringify(error.failureDetailsByCode).includes('private'),false);
    return true;
  });
}));

test('native growth charges the sentinel and keeps failed reservations without publication',()=>fixture(async root=>{
  const file=path.join(root,'Demo','Core.lua');fs.writeFileSync(file,'x');let mutated=false;
  const io={...fs,readSync(...args){if(!mutated){mutated=true;fs.writeFileSync(file,'xx');}return fs.readSync(...args);}};
  const host=await createGraphFileHost(root,context(p=>p.profile.limits={readBytes:2}),{io});
  try{
    await assert.rejects(host.readSource(path.join('Demo','Core.lua'),1024),/graph-native-changed/u);
    assert.equal(host.metrics().chargedReadBytes,2);assert.equal(host.metrics().consumedReadBytes,2);
    await assert.rejects(host.readSource(path.join('Demo','Core.lua'),1024),/graph-native-budget/u);
  }finally{await host.close();}
}));

test('native hard links retain separate exact paths and are each actually read',()=>fixture(async root=>{
  fs.linkSync(path.join(root,'Demo','Core.lua'),path.join(root,'Demo','Other.lua'));
  const host=await createGraphFileHost(root,context());
  try{
    for(const name of ['Core.lua','Other.lua']){
      const result=await host.resolvePath('Demo/'+name);assert.equal(result.sourcePath,path.join('Demo',name));
      assert.equal((await host.readSource(result.sourcePath,1024)).bytes.toString(),'Out = 1');
    }
    assert.equal(host.metrics().chargedReadBytes,14);
  }finally{await host.close();}
}));

test('directory depth counts containing folders, with exact and one-over file boundaries',()=>fixture(async root=>{
  fs.mkdirSync(path.join(root,'Demo','UI'));fs.writeFileSync(path.join(root,'Demo','UI','Deep.lua'),'');
  const host=await createGraphFileHost(root,context(p=>p.profile.limits={directoryDepth:1}));
  try{
    assert.equal((await host.resolvePath('Demo',{directory:true})).status,'ready');
    assert.equal((await host.resolvePath('Demo/Core.lua')).status,'ready');
    assert.equal((await host.resolvePath('Demo/UI/Deep.lua')).status,'budget');
  }finally{await host.close();}
}));

test('bulk attribute rejection retains an expired operation budget outcome',()=>fixture(async root=>{
  let now=0,bulk=false;
  const io={...fs,opendirSync(name,...args){if(name===path.join(root,'Demo'))bulk=true;return fs.opendirSync(name,...args);}};
  const inspectorFactory=()=>({async inspect(paths){if(bulk){now=5001;throw Error('authored attribute deadline');}return paths.map(()=>({ok:true,reparsePoint:false}));},async close(){}});
  const host=await createGraphFileHost(root,context(p=>p.profile.limits={operationMilliseconds:5000}),{io,now:()=>now,inspectorFactory});
  try{assert.equal((await host.resolvePath('Demo/Core.lua')).status,'budget');}finally{await host.close();}
}));

test('cached directory changes block content opening even when the requested bytes are unchanged',()=>fixture(async root=>{
  let opens=0;const io={...fs,openSync(...args){opens++;return fs.openSync(...args);}};
  const host=await createGraphFileHost(root,context(),{io});
  try{
    await host.listDirectory('Demo');fs.writeFileSync(path.join(root,'Demo','New.lua'),'-- authored');
    await assert.rejects(host.readSource(path.join('Demo','Core.lua'),1024),/graph-native-changed/u);
    assert.equal(opens,0);assert.equal(fs.readFileSync(path.join(root,'Demo','Core.lua'),'utf8'),'Out = 1');
  }finally{await host.close();}
}));

test('native failure observations distinguish a changed root snapshot from later verification failures',()=>fixture(async root=>{
  const events=[];
  let opens=0;
  const io={...fs,openSync(...args){opens++;return fs.openSync(...args);}};
  const host=await createGraphFileHost(root,context(),{io,inspectorFactory:null,onFailure(event){
    events.push(event);
    throw Error('Observer failure must leave the native outcome intact');
  }});
  try{
    const sourcePath=path.join('Demo','Core.lua');
    const directory=await host.listDirectory('');
    const source=await host.readSource(sourcePath,64);
    assert.equal(await host.verifySource(sourcePath,source.fingerprint,64),true);
    assert.deepEqual(events,[]);
    assert.equal(await host.verifyDirectory('','unissued'),false);
    fs.writeFileSync(path.join(root,'AuthoredSibling.txt'),'Changes the root directory only.');
    const before=opens;
    await assert.rejects(host.readSource(sourcePath,64),{code:'graph-native-changed'});
    assert.equal(await host.verifySource(sourcePath,source.fingerprint,64),false);
    assert.equal(await host.verifyDirectory('',directory.fingerprint),false);
    assert.equal(opens,before);
    assert.deepEqual(events,[
      {operation:'verifyDirectory',outcome:'mismatch',code:null,check:'unissued-fingerprint'},
      {operation:'readSource',outcome:'rejected',code:'graph-native-changed',check:'root-directory-stamp'},
      {operation:'verifySource',outcome:'mismatch',code:'graph-native-changed',check:'root-directory-invalidated'},
      {operation:'verifyDirectory',outcome:'mismatch',code:null,check:'directory-fingerprint'},
    ]);
  }finally{await host.close();}
}));

test('native failure observations omit operating-system error details',()=>fixture(async root=>{
  const events=[];
  let blocked=false;
  const io={...fs,lstatSync(absolute,options){
    if(blocked)throw Object.assign(Error('Unavailable: '+absolute),{code:'EACCES',path:absolute});
    return fs.lstatSync(absolute,options);
  }};
  const host=await createGraphFileHost(root,context(),{io,inspectorFactory:null,onFailure:event=>events.push(event)});
  try{
    const sourcePath=path.join('Demo','Core.lua');
    const source=await host.readSource(sourcePath,64);
    blocked=true;
    assert.equal(await host.verifySource(sourcePath,source.fingerprint,64),false);
    blocked=false;
    const restored=await host.readSource(sourcePath,64);
    assert.equal(restored.fingerprint,source.fingerprint);
    assert.deepEqual(events,[
      {operation:'verifySource',outcome:'mismatch',code:'graph-native-io',check:null},
    ]);
  }finally{await host.close();}
}));

test('warm source reads coalesce only unchanged adjacent root attribute checks',()=>fixture(async root=>{
  const opensAtRootInspection=[],rootBatches=[];
  let rootStats=0,opens=0,changeOnInspection=false,rootChanged=false;
  const io={...fs,lstatSync(name,...args){
    const stat=fs.lstatSync(name,...args);
    if(name!==root)return stat;
    rootStats++;
    if(rootChanged)stat.mtimeNs+=1n;
    return stat;
  },openSync(...args){opens++;return fs.openSync(...args);}};
  const inspectorFactory=()=>({async inspect(paths){
    if(paths.includes(root)){
      opensAtRootInspection.push(opens);
      if(paths.length>1)rootBatches.push(paths);
      if(changeOnInspection)rootChanged=true;
    }
    return paths.map(()=>({ok:true,reparsePoint:false}));
  },async close(){}});
  const host=await createGraphFileHost(root,context(),{io,inspectorFactory});
  const sourcePath=path.join('Demo','Core.lua');
  try{
    const first=await host.readSource(sourcePath,1024);
    rootStats=0;opensAtRootInspection.length=0;
    const unchanged=await host.readSource(sourcePath,1024);
    assert.deepEqual(unchanged,first);
    assert.equal(rootStats,6);
    assert.deepEqual(opensAtRootInspection,[1,2]);
    assert.equal(rootBatches.at(-1)[0],path.parse(root).root);
    assert.equal(rootBatches.at(-2).at(-1),root);
    assert.deepEqual(rootBatches.at(-1),[...rootBatches.at(-2),path.join(root,sourcePath),path.join(root,'Demo')]);

    rootStats=0;opensAtRootInspection.length=0;
    changeOnInspection=true;
    await assert.rejects(host.readSource(sourcePath,1024),/graph-native-changed/u);
    assert.equal(opens,2);
    assert.deepEqual(opensAtRootInspection,[2,2]);
    assert.ok(rootStats>=2);
  }finally{await host.close();}
}));

test('adjacent directory attestation preserves fresh stamps for walks and verification',()=>fixture(async root=>{
  const folder=path.join(root,'Demo'),source=path.join('Demo','Core.lua');
  const absoluteSource=path.join(root,source);
  let sourceInspections=0,folderInspections=0,changed=false,changeDuringInspection=false,opens=0;
  const io={...fs,lstatSync(name,...args){
    const stat=fs.lstatSync(name,...args);
    if(name===folder&&changed)stat.mtimeNs+=1n;
    return stat;
  },openSync(...args){opens++;return fs.openSync(...args);}};
  const inspectorFactory=()=>({async inspect(paths){
    if(paths.length===1&&paths[0]===absoluteSource)sourceInspections++;
    if(paths.length===1&&paths[0]===folder){
      folderInspections++;
      if(changeDuringInspection)changed=true;
    }
    return paths.map(()=>({ok:true,reparsePoint:false}));
  },async close(){}});
  const host=await createGraphFileHost(root,context(),{io,inspectorFactory});
  try{
    await host.listDirectory('');
    folderInspections=0;
    const snapshot=await host.listDirectory('Demo');
    assert.equal(folderInspections,2);
    folderInspections=0;
    assert.deepEqual(await host.listDirectory('Demo'),snapshot);
    assert.equal(folderInspections,1);

    folderInspections=0;
    assert.equal(await host.verifyDirectory('Demo',snapshot.fingerprint),true);
    assert.equal(folderInspections,2);

    folderInspections=0;
    sourceInspections=0;
    assert.equal((await host.readSource(source,1024)).bytes.toString(),'Out = 1');
    assert.equal(folderInspections,1);

    folderInspections=0;
    changeDuringInspection=true;
    await assert.rejects(host.readSource(source,1024),{code:'graph-native-changed'});
    assert.equal(folderInspections,2);
    assert.equal(sourceInspections,2);
    assert.equal(opens,1);
  }finally{await host.close();}
}));

test('a root attribute batch rejects missing rows, reparse attributes, identity changes and deadline expiry before reading',()=>fixture(async root=>{
  let mode=null,changed=false,now=0,opens=0;
  const io={...fs,lstatSync(name,...args){
    const stat=fs.lstatSync(name,...args);
    if(changed&&name===root)stat.ino+=1n;
    return stat;
  },openSync(...args){opens++;return fs.openSync(...args);}};
  const factory=()=>({async inspect(paths){
    const rows=paths.map(()=>({ok:true,reparsePoint:false}));
    if(mode&&paths.length>1&&paths.at(-1)===root){
      if(mode==='attributes')rows.pop();
      if(mode==='link')rows[0].reparsePoint=true;
      if(mode==='changed')changed=true;
      if(mode==='budget')now=5000;
    }
    return rows;
  },async close(){}});
  for(const code of ['attributes','link','changed','budget']){
    mode=null;changed=false;now=0;
    const host=await createGraphFileHost(root,context(p=>p.profile.limits={operationMilliseconds:5000}),{io,now:()=>now,inspectorFactory:factory});
    try{
      mode=code;
      await assert.rejects(host.readSource(path.join('Demo','Core.lua'),1024),{code:'graph-native-'+code});
      assert.equal(opens,0);
    }finally{await host.close();}
  }
}));

test('a transient entry attribute denial is unavailable and does not invalidate an unchanged directory',()=>fixture(async root=>{
  let deny=true;
  const events=[];
  const inspectorFactory=()=>({async inspect(paths){
    return paths.map(name=>{
      if(deny&&name===path.join(root,'Demo','Core.lua')){deny=false;return {ok:false,reparsePoint:false};}
      return {ok:true,reparsePoint:false};
    });
  },async close(){}});
  const host=await createGraphFileHost(root,context(),{inspectorFactory,onFailure:event=>events.push(event)});
  try{
    await assert.rejects(host.listDirectory('Demo'),{code:'graph-native-attributes'});
    assert.deepEqual(events.at(-1),{operation:'listDirectory',outcome:'rejected',code:'graph-native-attributes',check:null,subcode:'graph-attributes-unavailable'});
    const snapshot=await host.listDirectory('Demo');
    assert.equal(await host.verifyDirectory('Demo',snapshot.fingerprint),true);
  }finally{await host.close();}
}));

test('root chains outside an existing helper frame stay on the serial path',async()=>{
  const anchor=path.parse(path.resolve(os.tmpdir())).root;
  const directory={dev:1n,ino:1n,isDirectory:()=>true,isFile:()=>false,isSymbolicLink:()=>false};
  const io={lstatSync:()=>directory,realpathSync:value=>value};
  for(const segments of [Array(128).fill('a'),Array(116).fill('b'.repeat(240))]){
    const requests=[];
    const inspectorFactory=()=>({async inspect(paths){
      requests.push(paths.length);
      return paths.map(()=>({ok:true,reparsePoint:false}));
    },async close(){}});
    const host=await createGraphFileHost(path.join(anchor,...segments),context(),{io,inspectorFactory});
    try{
      requests.length=0;
      assert.deepEqual(await host.resolvePath('',{directory:true}),{status:'ready',sourcePath:''});
      assert.deepEqual(requests,Array(segments.length+1).fill(1));
    }finally{await host.close();}
  }
});

test('an intermediate directory replaced at open yields no source bytes or fingerprint',()=>fixture(async root=>{
  fs.mkdirSync(path.join(root,'Other'));fs.writeFileSync(path.join(root,'Other','Core.lua'),'Wrong=1');
  let replaced=false,reads=0,closes=0;
  const io={...fs,openSync(...args){
    if(!replaced){
      replaced=true;assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));
      fs.renameSync(path.join(root,'Demo'),path.join(root,'Retired'));
      fs.symlinkSync(path.join(root,'Other'),path.join(root,'Demo'),process.platform==='win32'?'junction':'dir');
    }
    return fs.openSync(...args);
  },readSync(...args){reads++;return fs.readSync(...args);},closeSync(...args){closes++;return fs.closeSync(...args);}};
  const host=await createGraphFileHost(root,context(),{io});
  try{
    await assert.rejects(host.readSource(path.join('Demo','Core.lua'),1024),/graph-native-changed/u);
    assert.equal(reads,0);assert.equal(closes,1);assert.equal(host.metrics().consumedReadBytes,0);
  }finally{await host.close();}
}));

test('changed root identity and lower retained-record/string limits stop before source I/O',()=>fixture(async root=>{
  let changed=false,opens=0;
  const io={...fs,lstatSync(name,...args){const stat=fs.lstatSync(name,...args);
    return changed&&name===root?new Proxy(stat,{get(target,key){const value=Reflect.get(target,key);return key==='ino'?value+1n:typeof value==='function'?value.bind(target):value;}}):stat;},
  openSync(...args){opens++;return fs.openSync(...args);}};
  const host=await createGraphFileHost(root,context(),{io});
  try{changed=true;assert.equal((await host.resolvePath('Demo/Core.lua')).status,'blocked');assert.equal(opens,0);}finally{await host.close();}
  for(const limits of [{retainedRecords:1},{retainedStringUnits:1}]){
    let bounded;
    // This assertion isolates retained-memory denial, not stock helper startup.
    // Actual Windows reparse/helper checks retain their separate native fixtures.
    const inspectorFactory=()=>({inspect:async paths=>paths.map(()=>({ok:true,reparsePoint:false})),close:async()=>{}});
    try{await assert.rejects(createGraphFileHost(root,context(p=>p.profile.limits=limits),{inspectorFactory}).then(value=>{bounded=value;return value;}),/graph-native-budget/u);}
    finally{await bounded?.close();}
  }
}));

test('repeated owned directory results are charged before copying cached entries',()=>fixture(async root=>{
  const host=await createGraphFileHost(root,context(p=>p.profile.limits={retainedRecords:32}));
  let bounded=false;
  try{
    for(let i=0;i<20;i++)try{await host.listDirectory('Demo');}catch(error){assert.equal(error.code,'graph-native-budget');bounded=true;break;}
    assert.equal(bounded,true);assert.ok(host.metrics().retainedRecords<=32);
  }finally{await host.close();}
}));

test('empty directory result containers and fingerprints also consume retained budgets',()=>fixture(async root=>{
  fs.unlinkSync(path.join(root,'Demo','Core.lua'));
  const host=await createGraphFileHost(root,context(p=>p.profile.limits={retainedRecords:32}));
  let bounded=false;
  try{
    const first=await host.listDirectory('Demo');assert.deepEqual(first.entries,[]);assert.equal(typeof first.fingerprint,'string');
    for(let i=0;i<20;i++)try{await host.listDirectory('Demo');}catch(error){assert.equal(error.code,'graph-native-budget');bounded=true;break;}
    assert.equal(bounded,true);assert.ok(host.metrics().retainedRecords<=32);
  }finally{await host.close();}
}));

test('repeated empty source buffers and result fingerprints consume retained output budgets',()=>fixture(async root=>{
  fs.writeFileSync(path.join(root,'Demo','Core.lua'),'');
  const host=await createGraphFileHost(root,context(p=>p.profile.limits={retainedRecords:32}));let bounded=false;
  try{
    const first=await host.readSource(path.join('Demo','Core.lua'),1024);assert.equal(first.bytes.length,0);assert.equal(host.metrics().chargedReadBytes,0);
    for(let i=0;i<20;i++)try{await host.readSource(path.join('Demo','Core.lua'),1024);}catch(error){assert.equal(error.code,'graph-native-budget');bounded=true;break;}
    assert.equal(bounded,true);assert.ok(host.metrics().retainedRecords<=32);
  }finally{await host.close();}
}));

test('verification requires an issued exact snapshot before opening or enumerating input',()=>fixture(async root=>{
  let opens=0,lists=0;const io={...fs,openSync(...args){opens++;return fs.openSync(...args);},opendirSync(...args){lists++;return fs.opendirSync(...args);}};
  const host=await createGraphFileHost(root,context(),{io});
  try{
    assert.equal(await host.verifySource(path.join('Demo','Core.lua'),'unissued',1024),false);assert.equal(opens,0);
    assert.equal(await host.verifyDirectory('Demo','unissued'),false);assert.equal(lists,0);
    const original=await host.readSource(path.join('Demo','Core.lua'),1024);
    assert.equal(await host.verifySource(path.join('Demo','Core.lua'),original.fingerprint,1024),true);
  }finally{await host.close();}
}));

test('Linux exact-case collisions and invalid UTF-8 names never select an arbitrary entry',
  {skip:process.platform==='win32'?'case-distinct/invalid-byte filenames require Linux':false},()=>fixture(async root=>{
    fs.writeFileSync(path.join(root,'Demo','core.lua'),'');
    let host=await createGraphFileHost(root,context(p=>p.profile.pathPolicy.caseComparison='exact'));
    try{assert.equal((await host.resolvePath('Demo/Core.lua')).status,'ambiguous');}finally{await host.close();}
    fs.unlinkSync(path.join(root,'Demo','core.lua'));
    fs.writeFileSync(Buffer.concat([Buffer.from(path.join(root,'Demo')+'/'),Buffer.from([0xFF])]),'');
    host=await createGraphFileHost(root,context());
    try{assert.equal((await host.resolvePath('Demo/Core.lua')).status,'blocked');}finally{await host.close();}
  }));

test('final source verification checks a joint post-read frame and reattests its files and folders',()=>fixture(async root=>{
  const relative=path.join('Demo','Core.lua'),source=path.join(root,relative),folder=path.dirname(source);
  for(const fault of [null,'reparse','source-stat','directory-stamp','budget']){
    let opens=0,changed;

    const io={...fs,openSync(...args){opens++;return fs.openSync(...args);},lstatSync(name,...args){
      const stat=fs.lstatSync(name,...args);
      if(name===changed)stat.mtimeNs+=1n;
      return stat;
    }};
    const frames=[],failures=[];
    let now=0;
    const inspectorFactory=()=>({async inspect(paths){
      const rows=paths.map(()=>({ok:true,reparsePoint:false}));
      if(opens===2&&paths.includes(root)&&paths.includes(source)&&paths.includes(folder)){
        frames.push([...paths]);
        if(fault==='reparse')rows[paths.indexOf(source)].reparsePoint=true;
        if(fault==='source-stat')changed=source;
        if(fault==='directory-stamp')changed=folder;
        if(fault==='budget')now=900000;
      }
      return rows;
    },async close(){}});
    const host=await createGraphFileHost(root,context(),{io,inspectorFactory,now:()=>now,onFailure:e=>failures.push(e)});
    try{
      const first=await host.readSource(relative,1024);
      const verification=host.verifySource(relative,first.fingerprint,1024);
      if(fault==='budget')await assert.rejects(verification,{code:'graph-native-budget'});
      else assert.equal(await verification,fault===null);
      assert.equal(opens,2);
      assert.equal(frames.length,1);
      assert.deepEqual(frames[0].slice(-3),[root,source,folder]);
      if(fault?.endsWith('stat')||fault==='directory-stamp')assert.equal(failures.at(-1).check,fault,`fault=${fault}; failures=${JSON.stringify(failures)}`);
      if(fault==='reparse')assert.equal(failures.at(-1).code,'graph-native-link');
    }finally{await host.close();}
  }
}));

test('an oversized joint post-read frame preserves separate checks',async()=>{
  const anchor=path.parse(path.resolve(os.tmpdir())).root;
  const root=path.join(anchor,...Array(126).fill('a')),folder=path.join(root,'Demo');
  const sourcePath=path.join('Demo','Core.lua'),source=path.join(root,sourcePath);
  const content=Buffer.from('Fixture = 1');
  const stat=(file)=>({dev:1n,ino:file?2n:1n,size:file?BigInt(content.length):0n,mtimeNs:1n,ctimeNs:1n,
    isDirectory:()=>!file,isFile:()=>file,isSymbolicLink:()=>false});
  const record=(name,file)=>({...stat(file),name:Buffer.from(name)});
  const frames=[];
  let opened=false;
  const io={lstatSync:name=>stat(name===source),realpathSync:name=>name,
    opendirSync(name){
      const entry=name===root?record('Demo',false):record('Core.lua',true);
      let pending=true;
      return {readSync(){if(!pending)return null;pending=false;return entry;},closeSync(){}};
    },
    openSync(name,flags){assert.equal(name,source);assert.equal(flags&3,0);opened=true;return 1;},
    fstatSync:()=>stat(true),
    readSync(_fd,buffer,offset,length,position){return content.copy(buffer,offset,position,Math.min(content.length,position+length));},
    closeSync(){},
  };
  const inspectorFactory=()=>({async inspect(paths){
    assert.ok(paths.length<=128);
    if(opened)frames.push([...paths]);
    return paths.map(()=>({ok:true,reparsePoint:false}));
  },async close(){}});
  const host=await createGraphFileHost(root,context(),{io,inspectorFactory});
  try{
    assert.deepEqual((await host.readSource(sourcePath,1024)).bytes,content);
    assert.deepEqual(frames.map(paths=>paths.length),[1,127,1]);
    assert.deepEqual(frames[0],[source]);
    assert.equal(frames[1].at(-1),root);
    assert.deepEqual(frames[2],[folder]);
  }finally{await host.close();}
});

test('oversized TOC identity keeps the read limit and every containment, link and change check',()=>fixture(async root=>{
  const name=path.join('Demo','Large.toc'),content=Buffer.alloc(16*1024*1024+1,35),outside=fs.mkdtempSync(path.join(path.resolve(os.tmpdir()),'wow-sdk-graph-outside-'));
  fs.writeFileSync(path.join(root,name),content);fs.writeFileSync(path.join(outside,'Large.toc'),content);
  const host=await createGraphFileHost(root,context());
  try{
    const edge=path.join('Demo','Edge.toc');fs.writeFileSync(path.join(root,edge),content.subarray(1));
    assert.equal((await host.readSource(edge,16*1024*1024)).bytes.length,16*1024*1024);
    await assert.rejects(host.readSource(name,16*1024*1024),/graph-native-input/u);
    await assert.rejects(host.readSource(name,16*1024*1024+1),/graph-native-input/u);
    await assert.rejects(host.readSource(name,64*1024*1024),/graph-native-input/u);
    const found=await host.inspectOversizedToc(name);
    assert.deepEqual([found.byteLength,found.sha256,Object.hasOwn(found,'bytes')],[content.length,createHash('sha256').update(content).digest('hex'),false]);
    assert.deepEqual(await host.inspectOversizedToc(name),found);
    await assert.rejects(host.inspectOversizedToc(path.join('Demo','Core.lua')),/graph-native-input/u);
    fs.renameSync(path.join(root,'Demo'),path.join(root,'Moved'));
    fs.symlinkSync(outside,path.join(root,'Demo'),process.platform==='win32'?'junction':'dir');
    await assert.rejects(host.inspectOversizedToc(name),/graph-native-/u);
  }finally{await host.close();fs.rmSync(outside,{recursive:true,force:true});}
}));

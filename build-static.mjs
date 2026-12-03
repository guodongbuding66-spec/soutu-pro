import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('public');
const files = [
  'index.html',
  'styles.css',
  'v9.css',
  'workspace.css',
  'workspace.js',
  'app.js',
  'search-launch-bridge.js',
  'search-launch.html',
  'search-launch.js',
  'v9.js',
  'investigation-workflow.js',
  'price-intelligence.js',
  'price-reliability.js',
  'competitor-intelligence-ui.js',
  'competitor-intelligence.js',
  'price-history.js',
  'provenance-lineage.js',
  'verification-audit.js',
  'evidence-verification.js',
  'perspective-worker.js',
  'fingerprint-worker.js',
  'config.js',
  'manifest.webmanifest',
  'icon.svg',
  'maskable.svg',
  'sw.js'
];

const read=file=>fs.readFileSync(path.resolve(file),'utf8');
const releaseVersion=JSON.parse(read('package.json')).version;
const releaseCommit=String(process.env.VERCEL_GIT_COMMIT_SHA||process.env.GITHUB_SHA||'local').trim()||'local';
const sourceIndex=read('index.html');
const sourceVersion=(sourceIndex.match(/<meta name="soutu-version" content="([^"]+)"/i)||[])[1]||releaseVersion;
const normalizeReleaseIndex=html=>html.split(sourceVersion).join(releaseVersion);
const normalizeRuntimeVersion=(file,text)=>{
  if(file==='app.js')return text.replace(/const APP_VERSION='[^']+';/,`const APP_VERSION='${releaseVersion}';`);
  if(file==='v9.js')return text.replace(/const V9_VERSION = '[^']+';/,`const V9_VERSION = '${releaseVersion}';`);
  return text;
};

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const file of files) {
  const target=path.join(outDir,file);
  if(file==='index.html')fs.writeFileSync(target,normalizeReleaseIndex(sourceIndex));
  else if(file==='app.js'||file==='v9.js')fs.writeFileSync(target,normalizeRuntimeVersion(file,read(file)));
  else fs.copyFileSync(path.resolve(file),target);
}

// Package only distributable MV3 runtime assets, using a deterministic ZIP (stored).
function crc32(bytes){let crc=0xffffffff;for(const n of bytes){crc^=n;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
function zipExtension(){
 const names=['manifest.json','background.js','collector.js','popup.html','popup.js','capture.html','capture.js'];
 const chunks=[],central=[];let offset=0,centralSize=0;
 for(const filename of names){const name=Buffer.from(filename),data=fs.readFileSync(path.resolve('extension',filename)),crc=crc32(data);
  const head=Buffer.alloc(30);head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(0x800,6);head.writeUInt16LE(33,12);head.writeUInt32LE(crc,14);head.writeUInt32LE(data.length,18);head.writeUInt32LE(data.length,22);head.writeUInt16LE(name.length,26);chunks.push(head,name,data);
  const dir=Buffer.alloc(46);dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x800,8);dir.writeUInt16LE(33,14);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(data.length,20);dir.writeUInt32LE(data.length,24);dir.writeUInt16LE(name.length,28);dir.writeUInt32LE(offset,42);central.push(dir,name);offset+=head.length+name.length+data.length;centralSize+=dir.length+name.length;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(names.length,8);end.writeUInt16LE(names.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);
 fs.mkdirSync(path.join(outDir,'extension'),{recursive:true});fs.writeFileSync(path.join(outDir,'extension','soutu-pro-extension.zip'),Buffer.concat([...chunks,...central,end]));
}
zipExtension();

const releaseIndex=normalizeReleaseIndex(sourceIndex);
const releaseApp=normalizeRuntimeVersion('app.js',read('app.js'));
const releaseV9=normalizeRuntimeVersion('v9.js',read('v9.js'));
const releaseMeta={version:releaseVersion,commit:releaseCommit,builtAt:new Date().toISOString()};
fs.writeFileSync(path.join(outDir,'release.json'),`${JSON.stringify(releaseMeta,null,2)}\n`);

let standalone=releaseIndex;
standalone=standalone
  .replace(/<link rel="stylesheet" href="\.\/workspace\.css\?v=[^"]+" \/>/, () => `<style>\n${read('workspace.css')}\n</style>`)
  .replace(/<script src="\.\/workspace\.js\?v=[^"]+"><\/script>/, () => `<script>\n${read('workspace.js')}\n</script>`)
  .replace(/<link rel="stylesheet" href="\.\/styles\.css\?v=[^"]+" \/>/, () => `<style>\n${read('styles.css')}\n</style>`)
  .replace(/<link rel="stylesheet" href="\.\/v9\.css\?v=[^"]+" \/>/, () => `<style>\n${read('v9.css')}\n</style>`)
  .replace(/<script src="\.\/config\.js\?v=[^"]+"><\/script>/, () => `<script>\n${read('config.js')}\n</script>`)
  .replace(/<script src="\.\/search-launch-bridge\.js\?v=[^"]+"><\/script>/, () => `<script>\n${read('search-launch-bridge.js')}\n</script>`)
  .replace(/<script src="\.\/app\.js\?v=[^"]+"><\/script>/, () => `<script>\n${releaseApp}\n</script>`)
  .replace(/<script src="\.\/v9\.js\?v=[^"]+"><\/script>/, () => `<script>\n${releaseV9}\n</script>`)
  .replace(/<\/body>(?=\s*<\/html>\s*$)/i, () => `<script id="soutu-investigation-workflow">\n${read('investigation-workflow.js')}\n</script>\n<script>\n${read('price-intelligence.js')}\n</script>\n<script>\n${read('price-reliability.js')}\n</script>\n<script>\n${read('competitor-intelligence-ui.js')}\n</script>\n<script>\n${read('competitor-intelligence.js')}\n</script>\n<script>\n${read('price-history.js')}\n</script>\n<script id="soutu-provenance-lineage">\n${read('provenance-lineage.js')}\n</script>\n<script id="soutu-verification-audit">\n${read('verification-audit.js')}\n</script>\n<script id="soutu-evidence-verification">\n${read('evidence-verification.js')}\n</script>\n</body>`);
fs.writeFileSync(path.join(outDir,'standalone.html'),standalone);

console.log(`Static frontend copied to ${outDir}; release ${releaseVersion} @ ${releaseCommit}; standalone generated from current assets including price + competitor intelligence, reliability + history + provenance lineage + evidence verification`);
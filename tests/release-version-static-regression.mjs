import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';

const read=p=>fs.readFileSync(p,'utf8');
const pkg=JSON.parse(read('package.json'));
const vercel=JSON.parse(read('vercel.json'));
const version=pkg.version;
const cacheVersion=version.replace(/\./g,'-');
const config=read('config.js');
const build=read('build-static.mjs');
const sw=read('sw.js');

assert(/^\d+\.\d+\.\d+$/.test(version),'package version must be semver');
assert(config.includes(`||'${version}'`),'feature loader fallback must match package release');
assert(sw.includes(`soutu-pro-v${cacheVersion}-shell`),'service worker cache namespace must match package release');
assert(build.includes("JSON.parse(read('package.json')).version"),'static build must derive release version from package.json');
assert(build.includes('normalizeReleaseIndex'),'static build must normalize index release metadata');
assert(build.includes('normalizeRuntimeVersion'),'static build must normalize runtime versions');
assert(build.includes('VERCEL_GIT_COMMIT_SHA')&&build.includes("release.json"),'static build must emit commit-addressable release metadata');
assert.equal(vercel.outputDirectory,'public','Vercel must deploy the generated public directory');
assert(!Object.hasOwn(vercel,'ignoreCommand'),'production builds must not be skipped by an Ignore Build Step');
assert(vercel.headers?.some(rule=>rule.source==='/release.json'&&rule.headers?.some(h=>h.key==='Cache-Control'&&/no-store/.test(h.value||''))),'release metadata must bypass CDN/browser caching');

execFileSync(process.execPath,['build-static.mjs'],{stdio:'pipe',env:{...process.env,VERCEL_GIT_COMMIT_SHA:'qa-release-sha',GITHUB_SHA:'qa-release-sha'}});
const publicHtml=read('public/index.html');
const publicApp=read('public/app.js');
const publicV9=read('public/v9.js');
const release=JSON.parse(read('public/release.json'));
const standalone=read('public/standalone.html');

assert(publicHtml.includes(`content="${version}"`),'public index meta version mismatch');
assert(publicHtml.includes(`v${version}`),'public visible version badge mismatch');
assert(publicHtml.includes(`?v=${version}`),'public asset cache-bust mismatch');
assert(publicApp.includes(`const APP_VERSION='${version}';`),'public app runtime version mismatch');
assert(publicV9.includes(`const V9_VERSION = '${version}';`),'public V9 runtime version mismatch');
assert(standalone.includes(`const APP_VERSION='${version}';`),'standalone app runtime version mismatch');
assert(standalone.includes(`const V9_VERSION = '${version}';`),'standalone V9 runtime version mismatch');
for(const asset of ['search-launch.html','search-launch.js','search-launch-bridge.js','investigation-workflow.js'])assert(fs.existsSync('public/'+asset),`native search asset missing: ${asset}`);
assert(standalone.includes('window.SOUTU_INVESTIGATION='),'standalone investigation workflow missing');
assert(standalone.includes('window.SOUTU_SEARCH_LAUNCH={arm,transport,id,validId}'),'standalone native bridge missing');
assert.deepEqual({version:release.version,commit:release.commit},{version,commit:'qa-release-sha'},'release metadata mismatch');
assert(!Number.isNaN(Date.parse(release.builtAt)),'release metadata builtAt must be ISO date');

console.log(`Release/deployment regression passed for ${version}`);

// Replacement strings must preserve dollar signs in embedded JavaScript.
assert(standalone.includes(publicApp),'standalone must preserve app source verbatim, including $$ selector helpers');
for(const [i,match] of [...standalone.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].entries())new vm.Script(match[1],{filename:`standalone-script-${i}.js`});

const zip=fs.readFileSync('public/extension/soutu-pro-extension.zip');
let pos=0,names=[];
while(zip.readUInt32LE(pos)===0x04034b50){
 const len=zip.readUInt32LE(pos+18),nameLen=zip.readUInt16LE(pos+26),extra=zip.readUInt16LE(pos+28),name=zip.subarray(pos+30,pos+30+nameLen).toString(),start=pos+30+nameLen+extra;
 assert.deepEqual(zip.subarray(start,start+len),fs.readFileSync('extension/'+name));names.push(name);pos=start+len;
}
assert.deepEqual(names,['manifest.json','background.js','collector.js','popup.html','popup.js','capture.html','capture.js']);
assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
assert(publicHtml.includes('soutu-pro-extension.zip'),'extension download link missing');
console.log('Extension distributable ZIP regression passed');

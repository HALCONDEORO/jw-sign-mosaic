'use strict';
// Resolve the last successful Pages deployment and verify what the public URL serves.
const {execFileSync} = require('node:child_process');
const {appendFileSync} = require('node:fs');
const {createHash} = require('node:crypto');
const repository = 'HALCONDEORO/jw-sign-mosaic';
const site = 'https://halcondeoro.github.io/jw-sign-mosaic/';
const api = `https://api.github.com/repos/${repository}`;
const shaPattern = /^[a-f0-9]{40}$/;
const keep = (obj, name) => obj && typeof obj[name] === 'string' ? obj[name] : '';
const bytes = options => ({redirect:'error',signal:AbortSignal.timeout(15000),...options});

async function readJson(path) {
  const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
  if (process.env.GH_TOKEN) headers.Authorization=`Bearer ${process.env.GH_TOKEN}`;
  const result=await fetch(api+path,bytes({headers}));
  if (!result.ok) throw new Error(`GitHub deployments lookup returned HTTP ${result.status}`);
  const data=await result.json();
  if (!Array.isArray(data)) throw new Error('Invalid GitHub deployments response');
  return data;
}
async function deployed() {
  const entries=await readJson('/deployments?environment=github-pages&per_page=20');
  for (const entry of entries) {
    if (entry.environment!=='github-pages' || !Number.isSafeInteger(entry.id) || !shaPattern.test(keep(entry,'sha'))) continue;
    const statuses=await readJson(`/deployments/${entry.id}/statuses?per_page=30`);
    // A queued/failed deployment does not supersede a previous successful deployment.
    const active=statuses.find(status=>status.state==='success' && keep(status,'environment_url')===site);
    if (!active) continue;
    const git=execFileSync('git',['show',`${entry.sha}:index.html`]);
    const response=await fetch(site,bytes({headers:{'Cache-Control':'no-cache'}}));
    if (!response.ok) throw new Error(`Pages returned HTTP ${response.status}`);
    const published=Buffer.from(await response.arrayBuffer());
    if (!git.equals(published)) throw new Error(`The live Pages HTML does not match deployment ${entry.id} (${entry.sha}); wait for Pages and rerun. Nothing will be deployed.`);
    return {id:entry.id,sha:entry.sha,sha256:createHash('sha256').update(published).digest('hex')};
  }
  throw new Error('No successful GitHub Pages deployment for the expected public URL was found; refusing to publish without a baseline.');
}
(async()=>{
  const result=await deployed();
  const expected=process.env.MOSAIC_EXPECTED_BASELINE;
  if (expected && result.sha!==expected) throw new Error(`Pages changed from ${expected} to ${result.sha} during this check. Rerun against the new baseline.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,`sha=${result.sha}\nsha256=${result.sha256}\n`);
  console.log(`Verified Pages deployment ${result.id}, commit ${result.sha}, index SHA-256 ${result.sha256}.`);
})().catch(err=>{console.error(err.message);process.exitCode=1;});

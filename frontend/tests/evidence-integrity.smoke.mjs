import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, readFile, unlink, writeFile, realpath } from 'node:fs/promises';
import { join, basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';

// Test-only fixture manipulation, never a live server or evidence repository.
assert.equal(process.env.CASEFILE_DISPOSABLE_SMOKE, 'yes');
const evidenceDir = await realpath(process.env.CASEFILE_SMOKE_EVIDENCE_DIR);
assert.equal(basename(evidenceDir), 'evidence');
assert.equal(dirname(dirname(evidenceDir)), await realpath(tmpdir()));
const api = 'http://127.0.0.1:8000/api';
const ui = 'http://127.0.0.1:5173';
async function call(path, method='GET', body) {
  const response = await fetch(api+path, { method, headers:{'Content-Type':'application/json'}, body:body===undefined?undefined:JSON.stringify(body) });
  assert(response.ok, await response.clone().text());
  return response.json();
}
const fixture = title => ({title,summary:'Disposable synthetic integrity test',commander:'Test analyst',severity:'SEV2',tags:[]});
const a = await call('/incidents','POST',fixture('Integrity case A'));
const b = await call('/incidents','POST',fixture('Integrity case B'));
await call('/incidents/'+a.id+'/links','POST',{target_id:b.id,kind:'related',note:'Synthetic test',actor:'Test analyst'});
async function upload(id,name) {
  const content = Buffer.from('Synthetic fixture '+randomUUID());
  const hash = createHash('sha256').update(content).digest('hex');
  const form = new FormData();
  form.append('file',new Blob([content],{type:'text/plain'}),name);
  form.append('collected_by','Test analyst');
  const r = await fetch(api+'/incidents/'+id+'/evidence/upload',{method:'POST',body:form});
  assert(r.ok,await r.clone().text());
  const e=await r.json();
  assert.equal(e.sha256,hash);
  const path=join(evidenceDir,hash.slice(0,2),hash.slice(2,4),hash);
  assert.deepEqual(await readFile(path),content);
  return {e,path};
}
const matching=await upload(a.id,'matching-fixture.txt');
const changed=await upload(a.id,'changed-fixture.txt');
const missing=await upload(a.id,'missing-fixture.txt');
const other=await upload(b.id,'matching-fixture.txt');
await call('/incidents/'+a.id+'/evidence','POST',{name:'metadata-only',kind:'log',source:'Synthetic source',sha256:'a'.repeat(64),collected_by:'Test analyst',notes:''});
await chmod(changed.path,0o600);
await writeFile(changed.path,'Synthetic changed bytes');
await unlink(missing.path);

const browser=await chromium.launch({executablePath:process.env.CASEFILE_TEST_CHROMIUM || undefined,headless:true});
try {
  const page=await browser.newPage({viewport:{width:1450,height:950}});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(ui+'/incidents/'+a.id);
  await page.getByRole('tab',{name:'Evidence'}).click();
  const row=name=>page.getByRole('row').filter({has:page.getByText(name,{exact:true})});
  const verify = async (name, result) => {
    const r=row(name);
    await r.getByRole('button',{name:`Verify: ${name}`}).click();
    await r.getByRole('status').getByText(result,{exact:true}).waitFor();
    await r.getByText(/Checked .* UTC · this view/).waitFor();
  };
  await row('metadata-only').getByText('No stored file').waitFor();
  assert.equal(await row('metadata-only').getByRole('button',{name:/Verify/}).count(),0);
  await verify('matching-fixture.txt','Hash matches');
  await verify('changed-fixture.txt','Hash mismatch');
  await verify('missing-fixture.txt','Stored file missing');
  console.log('PASS real hash match, mismatch, missing file and metadata-only cases');

  const path='**/api/incidents/'+a.id+'/evidence/'+matching.e.id+'/verify';
  await page.route(path,r=>r.fulfill({status:503,json:{detail:'Synthetic service error'}}));
  await row('matching-fixture.txt').getByRole('button',{name:/Verify again/}).click();
  await row('matching-fixture.txt').getByText(/Could not verify/).waitFor();
  assert.equal(await row('matching-fixture.txt').getByText('Hash matches',{exact:true}).count(),0);
  await page.unroute(path);
  await page.route(path,r=>r.fulfill({json:{evidence_id:other.e.id,sha256:matching.e.sha256,computed_sha256:matching.e.sha256,intact:true}}));
  await row('matching-fixture.txt').getByRole('button',{name:/Retry verification/}).click();
  await row('matching-fixture.txt').getByText(/Unexpected verification response/).waitFor();
  await page.unroute(path);
  await row('matching-fixture.txt').getByRole('button',{name:/Retry verification/}).click();
  await row('matching-fixture.txt').getByText('Hash matches',{exact:true}).waitFor();
  console.log('PASS failure clears previous success; reject wrong evidence ID; retry restores correct result');

  await page.route(path,async r=>{
    await new Promise(resolve=>setTimeout(resolve,1800));
    try { await r.fulfill({json:{evidence_id:matching.e.id,sha256:matching.e.sha256,computed_sha256:matching.e.sha256,intact:true}}); } catch {}
  });
  await row('matching-fixture.txt').getByRole('button',{name:/Verify again/}).click();
  await row('matching-fixture.txt').getByText('Checking stored file…').waitFor();
  assert(await row('matching-fixture.txt').getByRole('button',{name:/Checking/}).isDisabled());
  await page.getByRole('tab',{name:'Related incidents'}).click();
  await page.getByRole('link',{name:new RegExp(b.reference)}).click();
  await page.getByRole('tab',{name:'Evidence'}).click();
  await row('matching-fixture.txt').getByText('Not checked').waitFor();
  await page.waitForTimeout(2000);
  assert.equal(await row('matching-fixture.txt').getByText('Hash matches',{exact:true}).count(),0);
  await verify('matching-fixture.txt','Hash matches');
  assert.deepEqual(errors,[]);
  console.log('PASS pending control and delayed result isolation across cases; no browser exceptions');
} finally { await browser.close(); }

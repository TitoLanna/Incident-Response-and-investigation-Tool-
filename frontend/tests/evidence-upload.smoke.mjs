import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

assert.equal(process.env.CASEFILE_DISPOSABLE_SMOKE, 'yes');
const api = 'http://127.0.0.1:8000/api';
const ui = 'http://127.0.0.1:5173';
async function read(path, init) {
  const response = await fetch(api+path, init);
  assert(response.ok, await response.clone().text());
  return response.json();
}
const a = await read('/incidents', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
  title:'Suspicious sign-in investigation', summary:'Synthetic demonstration only', commander:'Test analyst', severity:'SEV2', tags:['demo']
})});
const evidencePath = '/incidents/'+a.id+'/evidence';
const uploaded = () => read(evidencePath);
const path = '**/api'+evidencePath+'/upload';
const content = Buffer.from('timestamp,event\n2026-12-24T09:15:00Z,synthetic_signin\n');
const digest = createHash('sha256').update(content).digest('hex');
const browser = await chromium.launch({executablePath:process.env.CASEFILE_TEST_CHROMIUM || undefined,headless:true});
try {
  const page=await browser.newPage({viewport:{width:1450,height:950}});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(ui+'/incidents/'+a.id);
  await page.getByRole('tab',{name:'Evidence'}).click();
  const dialog=page.getByRole('dialog',{name:'Add evidence'});
  const open=()=>page.getByRole('button',{name:'Add evidence',exact:true}).click();
  const select=(name,buffer)=>dialog.getByLabel('Evidence file').setInputFiles({name,mimeType:'text/csv',buffer});
  const upload=()=>dialog.getByRole('button',{name:'Upload evidence'}).click();
  const row=name=>page.getByRole('row').filter({has:page.getByText(name,{exact:true})});
  const screenshots=process.env.CASEFILE_UPLOAD_SCREENSHOTS;
  if (screenshots) await mkdir(screenshots,{recursive:true});
  await open();
  await dialog.waitFor();
  await page.keyboard.press('Control+k');
  assert(await dialog.evaluate(e=>e.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert(await page.getByRole('button',{name:'Add evidence',exact:true}).evaluate(el=>el===document.activeElement));
  await open();
  await select('empty.csv',Buffer.alloc(0));
  await upload();
  await dialog.getByRole('alert').getByText('Choose a non-empty file.').waitFor();
  assert.equal((await uploaded()).length,0);
  await select('synthetic-auth-export.csv',content);
  await dialog.getByLabel('Source').fill('Synthetic identity provider export');
  await dialog.getByLabel('Kind').selectOption('log');
  await dialog.getByLabel('Notes').fill('Reviewed sample sign-in events. No real data.');
  assert.equal(await dialog.getByLabel('Name',{exact:true}).inputValue(),'synthetic-auth-export.csv');
  assert.equal(await dialog.getByLabel(/SHA-256/).count(),0);
  if (screenshots) await page.screenshot({path:join(screenshots,'01-upload-dialog.png')});
  let posts=0;
  await page.route(path,async route=>{
    posts++;
    assert.match(route.request().headers()['content-type'],/^multipart\/form-data; boundary=/);
    assert(!route.request().postData().includes('name="sha256"'));
    await new Promise(r=>setTimeout(r,600));
    await route.continue();
  });
  await upload();
  await dialog.getByText('Uploading and hashing file…').waitFor();
  assert(await dialog.getByRole('button',{name:'Saving…'}).isDisabled());
  await page.keyboard.press('Escape');
  await dialog.waitFor();
  await dialog.waitFor({state:'hidden'});
  await page.unroute(path);
  assert.equal(posts,1);
  const records=await uploaded();
  assert.equal(records.length,1);
  assert.equal(records[0].name,'synthetic-auth-export.csv');
  assert.equal(records[0].source,'Synthetic identity provider export');
  assert.equal(records[0].notes,'Reviewed sample sign-in events. No real data.');
  assert.equal(records[0].kind,'log');
  assert.equal(records[0].sha256,digest);
  assert.equal(records[0].has_file,true);
  assert.equal(records[0].size_bytes,content.length);
  const downloaded=await fetch(api+evidencePath+'/'+records[0].id+'/file');
  assert(downloaded.ok);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),content);
  await row('synthetic-auth-export.csv').getByRole('button',{name:/Verify:/}).click();
  await row('synthetic-auth-export.csv').getByText('Hash matches',{exact:true}).waitFor();
  const region = page.getByRole('region',{name:'Evidence records'});
  const action = row('synthetic-auth-export.csv').getByRole('button',{name:'Supersede'});
  assert(await action.evaluate(el => {
    const parent=el.closest('.evidence-table-scroll').getBoundingClientRect();
    const rect=el.getBoundingClientRect();
    return rect.right <= parent.right && rect.left >= parent.left;
  }));
  assert(await region.evaluate(el=>el.scrollWidth >= el.clientWidth));
  if (screenshots) await page.screenshot({path:join(screenshots,'02-upload-verified.png')});
  await page.reload(); await page.getByRole('tab',{name:'Evidence'}).click();
  await row('synthetic-auth-export.csv').getByText(/Stored file/).waitFor();
  console.log('PASS actual multipart upload, server SHA-256 and bytes, pending guard, verification, persistence, focus return');

  await open();
  await select('oversized.csv',Buffer.alloc(26*1024*1024,65));
  await upload();
  await dialog.getByRole('alert').getByText(/File is larger/).waitFor();
  assert.equal((await uploaded()).length,1);
  await select('retry.csv',Buffer.from('retry synthetic evidence'));
  await upload(); await dialog.waitFor({state:'hidden'});
  assert.equal((await uploaded()).length,2);
  console.log('PASS empty-file rejection and real server size-limit error, then retry');

  await open();
  await dialog.getByLabel('Metadata only').check();
  await dialog.getByLabel('Name',{exact:true}).fill('External source reference');
  await dialog.getByLabel(/SHA-256/).fill('a'.repeat(64));
  await dialog.getByRole('button',{name:'Add evidence',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await row('External source reference').getByText('No stored file').waitFor();
  assert.equal((await uploaded()).length,3);
  console.log('PASS metadata-only mode remains functional');

  await open(); await select('uncertain.csv',Buffer.from('synthetic uncertain response'));
  await page.route(path,async route=>{
    const result=await route.fetch();
    assert.equal(result.status(),201);
    await route.fulfill({status:503,json:{detail:'Synthetic lost response'}});
  });
  await upload();
  await dialog.getByRole('alert').getByText(/Save could not be confirmed/).waitFor();
  assert(await dialog.getByRole('button',{name:'Upload evidence'}).isDisabled());
  assert.equal((await uploaded()).length,4);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.unroute(path);
  await page.reload(); await page.getByRole('tab',{name:'Evidence'}).click();
  await row('uncertain.csv').waitFor();
  assert.equal((await uploaded()).length,4);
  assert.deepEqual(errors,[]);
  console.log('PASS uncertain commit prevents duplicate retry and is recoverable on reload; no JS exceptions');
} finally { await browser.close(); }

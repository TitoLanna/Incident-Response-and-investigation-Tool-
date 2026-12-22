import { chromium } from 'playwright';
import assert from 'node:assert/strict';
// Run only against the isolated, disposable test instance created by
// run-case-context-smoke.sh, never a live or shared database.
assert.equal(process.env.CASEFILE_DISPOSABLE_SMOKE, 'yes');
const api = 'http://127.0.0.1:8000/api';
const ui = 'http://127.0.0.1:5173';
async function call(path, method='GET', body) {
  const r = await fetch(api + path, {method, headers: {'Content-Type':'application/json'}, body:body===undefined?undefined:JSON.stringify(body)});
  assert(r.ok, await r.clone().text()); return r.json();
}
const fixture = (title) => ({title, summary:'Synthetic smoke test only', commander:'Test analyst', severity:'SEV2', tags:[]});
const a = await call('/incidents','POST',fixture('Synthetic case A'));
const b = await call('/incidents','POST',fixture('Synthetic case B'));
const c = await call('/incidents','POST',fixture('Synthetic case C'));
await call('/incidents/'+a.id,'PATCH',{severity:'SEV1',actor:'Test analyst'});
await call('/incidents/'+a.id+'/links','POST',{target_id:b.id,kind:'duplicate_of',note:'Synthetic matching event',actor:'Test analyst'});
await call('/incidents/'+c.id+'/links','POST',{target_id:a.id,kind:'parent_of',note:'Synthetic parent',actor:'Test analyst'});
const browser = await chromium.launch({executablePath:process.env.CASEFILE_TEST_CHROMIUM || undefined,headless:true});
try {
 const page = await browser.newPage({viewport:{width:1450,height:950}});
 const errors=[]; page.on('pageerror',err=>errors.push(err.message));
 await page.goto(ui+'/incidents/'+a.id);
 await page.getByRole('tab',{name:'History'}).click();
 await page.getByText('SEV2 → SEV1',{exact:false}).waitFor();
 await page.getByText('Reported actor: Test analyst').first().waitFor();
 const changes=page.getByRole('region',{name:'Case history'});
 await changes.locator('li').filter({hasText:'SEV2 → SEV1'}).getByText('Field details').click();
 assert((await changes.innerText()).includes('Before:'));
 await page.getByRole('tab',{name:'Related incidents'}).click();
 const rel=page.getByRole('region',{name:'Related incidents'});
 await rel.getByText('duplicate of',{exact:true}).waitFor();
 await rel.getByText('child of',{exact:true}).waitFor();
 await rel.getByText('Reason: Synthetic matching event').waitFor();
 await rel.getByRole('link',{name:new RegExp(b.reference)}).click();
 await page.getByRole('tab',{name:'Related incidents'}).click();
 await rel.getByText('has duplicate',{exact:true}).waitFor();
 console.log('PASS real API History + forward/reverse relationship labels and navigation');
 await page.route('**/api/incidents/'+b.id+'/audit?limit=100', async route => {
    const real = await call('/incidents/'+b.id+'/audit');
    await route.fulfill({json:[{id:99999,at:'2026-12-22T17:01:00Z',actor:'Synthetic actor',action:'future_action',entity_type:'future_entity',entity_id:3,incident_id:b.id,before:null,after:{value:'example'}},...real]});
 });
 await page.getByRole('tab',{name:'History'}).click();
 await changes.getByText('Unrecognized action').waitFor();
 await changes.getByText('Action code: future_action').waitFor();
 assert(await changes.getByText('Reported actor: Test analyst').count()>0);
 console.log('PASS unrecognized row does not hide valid rows');
 await page.unroute('**/api/incidents/'+b.id+'/audit?limit=100');
 await page.route('**/api/incidents/'+b.id+'/audit?limit=100',route=>route.fulfill({status:503,json:{detail:'Synthetic timeout'}}));
 await page.getByRole('button',{name:'Refresh history'}).click();
 await page.getByRole('alert').getByText(/Synthetic timeout/).waitFor();
 await page.unroute('**/api/incidents/'+b.id+'/audit?limit=100');
 await page.getByRole('button',{name:'Retry'}).click();
 await changes.getByText('Reported actor: Test analyst').first().waitFor();
 console.log('PASS History error + retry');
 // Empty state and delayed response isolation on client-side navigation.
 await page.route('**/api/incidents/'+b.id+'/audit?limit=100', async route => {
   await new Promise(r=>setTimeout(r,1800));
   try { await route.fulfill({json:[{id:1234,at:'2026-12-22T17:01:00Z',actor:'STALE ACTOR',action:'create',entity_type:'incidents',entity_id:b.id,incident_id:b.id,before:null,after:null}]}); } catch {}
 });
 await page.getByRole('button',{name:'Refresh history'}).click();
 await changes.getByRole('status').getByText('Loading…').waitFor();
 await page.getByRole('tab',{name:'Related incidents'}).click();
 await rel.getByRole('link',{name:new RegExp(a.reference)}).click();
 await page.getByRole('tab',{name:'History'}).click();
 await changes.getByText('SEV2 → SEV1',{exact:false}).waitFor();
 await page.waitForTimeout(2000);
 assert.equal(await changes.getByText('STALE ACTOR').count(),0);
 await page.route('**/api/incidents/'+a.id+'/links',route=>route.fulfill({json:[]}));
 await page.getByRole('tab',{name:'Related incidents'}).click();
 await rel.getByText('No linked incidents yet.').waitFor();
 await page.unroute('**/api/incidents/'+a.id+'/links');
 await page.route('**/api/incidents/'+a.id+'/links',route=>route.fulfill({status:503,json:{detail:'Synthetic link timeout'}}));
 await page.getByRole('button',{name:'Refresh links'}).click();
 await page.getByRole('alert').getByText(/Synthetic link timeout/).waitFor();
 await page.unroute('**/api/incidents/'+a.id+'/links');
 await page.getByRole('button',{name:'Retry'}).click();
 await rel.getByText('child of',{exact:true}).waitFor();
 await page.route('**/api/incidents/'+a.id+'/audit?limit=100',route=>route.fulfill({json:[]}));
 await page.getByRole('tab',{name:'History'}).click();
 await changes.getByText('No recorded changes yet.').waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS delayed case switching and empty states; no browser exceptions');
} finally { await browser.close(); }

import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

assert.equal(process.env.CASEFILE_DISPOSABLE_SMOKE, 'yes');
const api = 'http://127.0.0.1:8000/api';
const ui = 'http://127.0.0.1:5173';
async function read(path) {
  const response = await fetch(api + path);
  assert(response.ok, await response.clone().text());
  return response.json();
}
const browser = await chromium.launch({executablePath: process.env.CASEFILE_TEST_CHROMIUM || undefined, headless: true});
const shots=process.env.CASEFILE_ZOOM_SCREENSHOTS;
if (shots) await mkdir(shots,{recursive:true});

async function noPageOverflow(page, name) {
  const result = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    content: document.querySelector('.content')?.scrollWidth,
    contentWidth: document.querySelector('.content')?.clientWidth,
  }));
  assert(result.document <= result.viewport + 1, name + ': ' + JSON.stringify(result));
  assert(result.content <= result.contentWidth + 1, name + ': ' + JSON.stringify(result));
}
async function reachable(control) {
  await control.scrollIntoViewIfNeeded();
  const result = await control.evaluate(el => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x,y);
    return {within: r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1,
      hit: hit === el || el.contains(hit), r: r.toJSON()};
  });
  assert(result.within && result.hit, 'Control clipped or covered: ' + JSON.stringify(result));
}
try {
  // 320×256 CSS px approximates 400% browser zoom from 1280×1024;
  // 640×512 approximates 200%; short 1024px viewport catches vertical clipping.
  for (const [width,height] of [[320,256],[640,512],[1024,450]]) {
    const page = await browser.newPage({viewport:{width,height}});
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    const title='Synthetic narrow viewport '+width;
    await page.goto(ui+'/incidents');
    await page.getByRole('heading',{name:'Incidents',exact:true}).waitFor();
    await noPageOverflow(page,'Queue '+width);
    const declare=page.getByRole('button',{name:'Declare incident',exact:true});
    await reachable(declare); await declare.click();
    const modal=page.getByRole('dialog',{name:'Declare incident'});
    await modal.getByLabel('Title').fill(title);
    await page.keyboard.press('Control+k');
    assert(await modal.evaluate(el=>el.contains(document.activeElement)));
    const commander=modal.getByLabel('Commander');
    await reachable(commander); await commander.fill('Synthetic commander');
    const submit=modal.getByRole('button',{name:'Declare incident'});
    await reachable(submit); await submit.click();
    await page.waitForURL(/\/incidents\/\d+$/);
    const id=Number(page.url().split('/').pop());
    assert.equal((await read('/incidents/'+id)).commander,'Synthetic commander');
    await page.getByRole('tab',{name:'Timeline'}).waitFor();
    await noPageOverflow(page,'Case timeline '+width);
    const status=page.getByRole('button',{name:'Update status'});
    await reachable(status); await status.focus(); await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    assert.equal(await status.getAttribute('aria-expanded'),'false');
    assert(await status.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
    const investigating=page.getByRole('button',{name:'Investigating',exact:true});
    await reachable(investigating); await investigating.focus(); await page.keyboard.press('Enter');
    await page.getByRole('button',{name:'Update status'}).waitFor();
    await page.waitForFunction(()=>document.querySelector('.step.current')?.textContent==='Investigating');
    assert.equal((await read('/incidents/'+id)).status,'investigating');
    await page.getByRole('tab',{name:'Tasks'}).click();
    await page.getByLabel('Task title').fill('Synthetic review');
    const assignee=page.getByLabel('Assignee',{exact:true});
    await reachable(assignee); await assignee.fill('Synthetic reviewer');
    const addTask=page.getByRole('button',{name:'Add task'});
    await reachable(addTask); await addTask.click();
    await page.locator('.task-title').getByText('Synthetic review',{exact:true}).waitFor();
    assert((await read('/incidents/'+id+'/tasks')).some(t=>t.title==='Synthetic review' && t.assignee==='Synthetic reviewer'));
    await noPageOverflow(page,'Case tasks '+width);
    await page.getByRole('tab',{name:'Evidence'}).click();
    const add=page.getByRole('button',{name:'Add evidence',exact:true});
    await reachable(add); await add.click();
    const dialog=page.getByRole('dialog',{name:'Add evidence'});
    const bytes=Buffer.from('Synthetic high-zoom fixture '+width);
    const name='synthetic-long-filename-for-narrow-viewport-'+width+'.txt';
    await dialog.getByLabel('Evidence file').setInputFiles({name,mimeType:'text/plain',buffer:bytes});
    const source=dialog.getByLabel('Source');
    await reachable(source); await source.fill('Synthetic source');
    const upload=dialog.getByRole('button',{name:'Upload evidence'});
    await reachable(upload);
    if(shots && width===320) await page.screenshot({path:join(shots,'upload-320.png')});
    await upload.click(); await dialog.waitFor({state:'hidden'});
    const evidence=await read('/incidents/'+id+'/evidence');
    assert.equal(evidence.length,1);
    assert.equal(evidence[0].sha256,createHash('sha256').update(bytes).digest('hex'));
    const row=page.getByRole('row').filter({has:page.getByText(name,{exact:true})});
    const verify=row.getByRole('button',{name:'Verify: '+name});
    await reachable(verify); await verify.focus(); await page.keyboard.press('Enter');
    await row.getByText('Hash matches',{exact:true}).waitFor();
    await noPageOverflow(page,'Evidence '+width);
    if (width === 320) assert(await page.getByRole('region',{name:'Evidence records'}).evaluate(el=>el.scrollWidth <= el.clientWidth+1));
    if(shots && width===320) { await page.locator('.toast').waitFor({state:'hidden'}); await page.screenshot({path:join(shots,'verified-320.png')}); }
    await page.getByRole('tab',{name:'History'}).click();
    await noPageOverflow(page,'History '+width);
    await page.getByRole('tab',{name:'Related incidents'}).click();
    await noPageOverflow(page,'Related '+width);
    await page.getByRole('tab',{name:'Summary'}).click();
    await noPageOverflow(page,'Summary '+width);
    await page.getByRole('link',{name:'Dashboard',exact:true}).click();
    await page.getByRole('heading',{name:/Good (morning|afternoon|evening)/}).waitFor();
    await page.getByRole('region',{name:'Active incidents'}).getByText(title,{exact:true}).waitFor();
    await noPageOverflow(page,'Dashboard '+width);
    await page.getByRole('link',{name:'Incidents',exact:true}).click();
    const queue=page.getByRole('region',{name:'Incident queue'});
    await queue.getByText(title,{exact:true}).waitFor();
    await noPageOverflow(page,'Populated incident queue '+width);
    await queue.focus();
    if (width===320) {
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.querySelector('.queue-table-scroll').scrollLeft>0);
    }
    const queueRow=queue.getByRole('row').filter({hasText:title});
    await queueRow.focus(); await page.keyboard.press('Enter');
    await page.waitForURL(ui+'/incidents/'+id);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS '+width+'×'+height+' CSS px: declare/assign, status, task assignment, upload/hash, keyboard verify, all case tabs and dashboard');
  }
} finally { await browser.close(); }

import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
assert.equal(process.env.CASEFILE_DISPOSABLE_SMOKE, 'yes')
const api = 'http://127.0.0.1:8000/api',
  demo = 'http://127.0.0.1:8081',
  ui = 'http://127.0.0.1:8082'
const read = async (path) => {
  const res = await fetch(api + path)
  assert(res.ok, await res.clone().text())
  return res.json()
}
const browser = await chromium.launch({
  executablePath: process.env.CASEFILE_TEST_CHROMIUM || undefined,
  headless: true,
})
const screenshots = process.env.CASEFILE_MOBILE_SCREENSHOTS
if (screenshots) await mkdir(screenshots, { recursive: true })
const errors = []
async function pageAt(url, width = 402, height = 874) {
  const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error('PAGE ERROR', e.message)
  })
  p.on('console', (msg) => {
    if (msg.type() === 'error') console.log('Browser:', msg.text().slice(0, 300))
  })
  await p.goto(url)
  return p
}
async function snap(p, name) {
  if (screenshots) await p.screenshot({ path: join(screenshots, name) })
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
try {
  const p = await pageAt(demo)
  let external = 0
  p.on('request', (r) => {
    if (r.url().includes('/api/')) external++
  })
  await p.getByText('Offline synthetic demo · No real evidence', { exact: true }).waitFor()
  await p.getByText('Credential stuffing against customer login', { exact: true }).waitFor()
  await p.getByText('My tasks', { exact: true }).waitFor()
  const navBounds = await p.getByText('My tasks', { exact: true }).boundingBox()
  assert(navBounds && navBounds.y + navBounds.height <= 874)
  await snap(p, '01-mobile-incidents.png')
  await p.getByLabel('Search incidents').fill('credential')
  await p.getByRole('button', { name: /INC-0042 Credential stuffing/ }).click()
  await p.getByText('NEXT ACTION', { exact: true }).waitFor()
  await snap(p, '02-mobile-case.png')
  await p.getByRole('button', { name: /Evidence 1/ }).click()
  await button(p, 'Add evidence').click()
  await button(p, 'Files').click()
  await p.getByLabel('Evidence name').waitFor()
  await p.getByLabel('Source').fill('Synthetic fixture only')
  await snap(p, '03-mobile-upload.png')
  await button(p, 'Upload file').click()
  await button(p, 'Verify integrity').click()
  await p.getByText('Demo match', { exact: true }).waitFor()
  await snap(p, '04-mobile-verification.png')
  assert.equal(external, 0)
  await p.close()
  console.log(
    'PASS offline demo inbox, filtered case, simulated evidence upload and clearly labeled demo verification; zero API requests',
  )

  const q = await pageAt(ui, 412, 892)
  await q.getByText('Local synthetic API · No real evidence', { exact: true }).waitFor()
  await q.getByText('Declare', { exact: true }).waitFor()
  // Declare from the actual local API, then update status and add timeline event.
  await button(q, 'Declare').click()
  const title = 'Mobile synthetic investigation ' + Date.now()
  await q.getByLabel('Incident title').fill(title)
  await q.getByLabel('Summary').fill('Disposable synthetic test only')
  await button(q, 'Declare incident').click()
  await q.waitForURL(/\/incident\/\d+$/)
  const id = Number(q.url().split('/').pop())
  assert.equal((await read('/incidents/' + id)).title, title)
  await button(q, 'Update status').click()
  await button(q, 'Investigating').click()
  await button(q, 'Confirm status').click()
  await q.waitForURL(ui + '/incident/' + id)
  assert.equal((await read('/incidents/' + id)).status, 'investigating')
  await button(q, 'Add event').click()
  await q.getByLabel('Event description').fill('Mobile synthetic timeline note')
  await button(q, 'Save event').click()
  await q.waitForURL(ui + '/incident/' + id)
  assert(
    (await read('/incidents/' + id + '/timeline')).some(
      (e) => e.description === 'Mobile synthetic timeline note',
    ),
  )
  console.log('PASS real API declaration, allowed status transition, and recorded timeline note')

  await q.getByRole('button', { name: /Evidence 0/ }).click()
  await button(q, 'Add evidence').click()
  const bytes = Buffer.from('mobile synthetic evidence ' + Date.now())
  const chosen = q.waitForEvent('filechooser')
  await button(q, 'Files').click()
  await (await chosen).setFiles({ name: 'synthetic-mobile.txt', mimeType: 'text/plain', buffer: bytes })
  await q.getByLabel('Evidence name').waitFor()
  await q.getByLabel('Source').fill('Disposable fixture')
  await button(q, 'Upload file').click()
  await q.waitForURL(/\/incident\/\d+\/evidence\/\d+$/)
  const records = await read('/incidents/' + id + '/evidence')
  assert.equal(records.length, 1)
  const record = records[0]
  assert.equal(record.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(record.size_bytes, bytes.length)
  await button(q, 'Verify integrity').click()
  await q.getByText('Hash matches', { exact: true }).waitFor()
  await snap(q, '05-real-api-verified.png')
  // Fail closed if the server reports a different record ID.
  await q.route('**/verify', (route) =>
    route.fulfill({
      status: 200,
      json: {
        evidence_id: record.id + 1,
        sha256: record.sha256,
        computed_sha256: record.sha256,
        intact: true,
        detail: 'Wrong evidence',
      },
    }),
  )
  await button(q, 'Verify again').click()
  await q.getByText('Unexpected verification response.', { exact: true }).waitFor()
  await q.unroute('**/verify')
  await button(q, 'Retry verification').click()
  await q.getByText('Hash matches', { exact: true }).waitFor()
  console.log(
    'PASS real multipart upload, server hash and size, real verification, reject wrong evidence id, retry',
  )
  // The UI must distinguish mismatch, missing storage and a metadata-only record.
  for (const [computed, label] of [
    ['a'.repeat(64), 'Hash mismatch'],
    [null, 'Stored file missing'],
  ]) {
    await q.route('**/verify', (route) =>
      route.fulfill({
        status: 200,
        json: {
          evidence_id: record.id,
          sha256: record.sha256,
          computed_sha256: computed,
          intact: false,
          detail: label,
        },
      }),
    )
    await button(q, 'Verify again').click()
    await q.getByText(label, { exact: true }).waitFor()
    await q.unroute('**/verify')
  }
  await q.goto(ui + '/incident/' + id)
  await q.getByRole('button', { name: /Evidence 1/ }).click()
  await button(q, 'Add evidence').click()
  await button(q, 'Metadata only').click()
  await q.getByLabel('Evidence name').fill('Synthetic source reference')
  await button(q, 'Add record').click()
  await q.getByText('No stored file', { exact: true }).waitFor()
  assert.equal(await button(q, 'Verify integrity').count(), 0)
  assert(
    (await read('/incidents/' + id + '/evidence')).some(
      (e) => e.name === 'Synthetic source reference' && !e.has_file,
    ),
  )
  // Lost response after a successful real POST: do not retry and create duplicates.
  await q.goto(ui + '/incident/' + id)
  await q.getByRole('button', { name: /Evidence 2/ }).click()
  await button(q, 'Add evidence').click()
  const emptyPicker = q.waitForEvent('filechooser')
  await button(q, 'Files').click()
  await (await emptyPicker).setFiles({ name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) })
  await q.getByText('Choose a non-empty file with a known size.', { exact: true }).waitFor()
  const secondPicker = q.waitForEvent('filechooser')
  await button(q, 'Files').click()
  await (
    await secondPicker
  ).setFiles({ name: 'uncertain.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetic uncertainty') })
  await q.route('**/evidence/upload', async (route) => {
    const response = await route.fetch()
    assert.equal(response.status(), 201)
    await route.fulfill({ status: 503, json: { detail: 'Simulated lost response' } })
  })
  await button(q, 'Upload file').click()
  await q
    .getByText('Upload could not be confirmed. Return to the case and refresh before retrying.', {
      exact: true,
    })
    .waitFor()
  assert(await button(q, 'Upload file').isDisabled())
  assert.equal(
    (await read('/incidents/' + id + '/evidence')).filter((e) => e.name === 'uncertain.txt').length,
    1,
  )
  await q.unroute('**/evidence/upload')
  console.log(
    'PASS mismatch/missing/metadata states, empty-file rejection and ambiguous response duplicate guard',
  )

  // Reload actual account/task data, mark a seeded demo task complete, verify via API.
  const list = await read('/tasks?assignee=Matthias%20Otoo&include_done=true')
  const target = list.find((t) => t.status !== 'done')
  assert(target)
  await q.goto(ui + '/tasks')
  await q.getByRole('checkbox', { name: 'Mark ' + target.title + ' done' }).click()
  await q.getByRole('checkbox', { name: 'Mark ' + target.title + ' not done' }).waitFor()
  assert.equal(
    (await read('/tasks?assignee=Matthias%20Otoo&include_done=true')).find((t) => t.id === target.id).status,
    'done',
  )
  await snap(q, '06-mobile-tasks.png')
  assert.deepEqual(errors, [])
  await q.close()
  console.log('PASS real task completion and no uncaught browser exceptions')
} finally {
  await browser.close()
}

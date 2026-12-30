import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { catalog } from '../../src/mcp/catalog.ts'
import { internal, published } from '../../src/events/protocol.ts'

const contract = readFileSync('specs/03-contracts.md', 'utf8')
const rows = contract
  .split('\n')
  .filter((line) => line.startsWith('| '))
  .map((line) => line.split('|').map((cell) => cell.trim().replaceAll('`', '')))

test('every advertised tool has one documented entry with the right access and parameter names', () => {
  const tools = rows.filter((row) => row[2]?.startsWith('harness_'))
  assert.deepEqual(tools.map((row) => row[2]).sort(), catalog.map(({ wire }) => wire.name).sort())
  for (const { wire } of catalog) {
    const row = tools.find((row) => row[2] === wire.name)!
    assert.equal(row[4], wire.annotations?.readOnlyHint ? '读' : '写', wire.name)
    const names =
      row[5]
        .replace(/\[.*?\]/g, '')
        .replace(/\bpage\b/g, 'offset, limit')
        .match(/[a-z_]+/g) ?? []
    assert.deepEqual(names.sort(), Object.keys(wire.inputSchema.properties ?? {}).sort(), wire.name)
  }
})

test('published events and internal records have distinct, complete reference tables', () => {
  for (const [kind, names] of [
    ['发布', Object.keys(published)],
    ['内部', internal],
  ] as const)
    assert.deepEqual(
      rows
        .filter((row) => row[1] === kind)
        .map((row) => row[2])
        .sort(),
      [...names].sort(),
    )
})

test('the quick start parallel request is valid against the actual input schema', () => {
  const guide = readFileSync('specs/v0.5/README.md', 'utf8')
  const sample = JSON.parse(guide.split('```json')[1].split('```')[0])
  assert.equal(sample.name, 'harness_start_task')
  const { schema } = catalog.find(({ wire }) => wire.name === sample.name)!
  schema.parse(sample.arguments)
  assert.equal(sample.arguments.parallel_tasks.length, 3)
})

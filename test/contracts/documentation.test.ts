import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import type { Server } from '@modelcontextprotocol/server'
import type { Data } from '../../src/types.ts'
import { registerContext, cardUri } from '../../src/mcp/context.ts'
import { resourceBase } from '../../src/mcp/uri.ts'
import { catalog } from '../../src/mcp/catalog.ts'
import { internal, published } from '../../src/events/protocol.ts'

for (const lang of ['zh', 'en']) {
  const ext = lang === 'en' ? '.en' : ''
  const contract = readFileSync(`specs/03-mcp${ext}.md`, 'utf8')
  const rows = contract
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .map((line) => line.split('|').map((cell) => cell.trim().replaceAll('`', '')))

  test(
    lang +
      ' · every advertised tool has one documented entry with the right access, parameters and required fields',
    () => {
      const tools = rows.filter((row) => row[1]?.startsWith('harness_'))
      assert.deepEqual(tools.map((row) => row[1]).sort(), catalog.map(({ wire }) => wire.name).sort())
      for (const { wire } of catalog) {
        const row = tools.find((row) => row[1] === wire.name)!
        assert.equal(
          row[3],
          wire.annotations?.readOnlyHint ? (ext ? 'Read' : '读') : ext ? 'Write' : '写',
          wire.name,
        )
        const params =
          row[4]
            .replace(/\[.*?\]/g, '')
            .replace(/\bpage\b/g, 'offset?, limit?')
            .match(/[a-z_]+\??/g) ?? []
        const names = params.map((param) => param.replace(/\?$/, ''))
        const required = params.filter((param) => !param.endsWith('?'))
        assert.deepEqual(names.sort(), Object.keys(wire.inputSchema.properties ?? {}).sort(), wire.name)
        assert.deepEqual(required.sort(), [...(wire.inputSchema.required ?? [])].sort(), wire.name)
      }
    },
  )

  test(lang + ' · published events and internal records have distinct, complete reference tables', () => {
    for (const [kind, names] of [
      [ext ? 'Published' : '发布', Object.keys(published)],
      [ext ? 'Internal' : '内部', internal],
    ] as const)
      assert.deepEqual(
        rows
          .filter((row) => row[1] === kind)
          .map((row) => row[2])
          .sort(),
        [...names].sort(),
      )
  })

  test(lang + ' · parallel work and follow-up examples satisfy their tool schemas', () => {
    const examples = Array.from(contract.matchAll(/```json\n([\s\S]+?)\n```/g), ([, body]) =>
      JSON.parse(body),
    )
    const requests = examples.filter((sample) => sample.name?.startsWith('harness_'))
    assert.deepEqual(
      requests.map(({ name }) => name),
      ['harness_start_task', 'harness_followup_task'],
    )
    for (const { name, arguments: args } of requests) {
      const { schema } = catalog.find(({ wire }) => wire.name === name)!
      schema.parse(args)
    }
    assert.equal(requests[0].arguments.parallel_tasks.length, 3)
  })

  test(lang + ' · A21 references the registered card, resource templates and prompts', async () => {
    const handlers: Data = {}
    registerContext(
      {
        setRequestHandler(key: string, fn: unknown) {
          handlers[key] = fn
        },
      } as unknown as Server,
      { tools: () => ['harness_review_delivery'], call: async () => ({ connection_id: 'fixture' }) },
    )
    const {
      contents: [card],
    } = await handlers['resources/read']({ params: { uri: cardUri } })
    const apps = contract.split('<a id="apps"></a>')[1].split('<a id=')[0]
    for (const field of ['harness_review_delivery', '_meta.ui.resourceUri', card.uri, card.mimeType])
      assert.ok(apps.includes(field), field)
    const { resourceTemplates } = await handlers['resources/templates/list']()
    for (const { uriTemplate } of resourceTemplates) {
      const path = uriTemplate.slice(resourceBase('fixture').length)
      assert.ok(contract.includes(path), path)
    }
    const { prompts } = await handlers['prompts/list']()
    for (const prompt of prompts) {
      const signature = prompt.name + '(' + prompt.arguments.map((arg: Data) => arg.name).join(', ') + ')'
      assert.ok(contract.includes(signature), signature)
    }
  })
}

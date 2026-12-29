import { createHash } from 'node:crypto'
import { Fault, type Data } from '../types.ts'
import { settingsSchema } from './schema.ts'

const sharedRef = 'OPENAI_API_KEY'
const sources = new Set(['file', 'env', 'project-env', 'user-env'])

function recordKey(id: string) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,255}$/.test(id))
    throw new Fault('CREDENTIAL_UNAVAILABLE')
  return 'dot-work-with-dsh/tunnel-' + createHash('sha256').update(id).digest('hex')
}

function secret(value: unknown): string {
  if (typeof value !== 'string' || !/^[!-~]{1,4096}$/.test(value) || /^sk-admin-/i.test(value))
    throw new Fault('CREDENTIAL_UNAVAILABLE')
  return value
}

function settings(value: unknown) {
  try {
    return settingsSchema.parse(value)
  } catch {
    throw new Fault('CONFIG_INVALID')
  }
}

export async function openSettings(ctx: Data) {
  let domain: Data
  try {
    domain = await ctx.get('storageDomain').open({
      name: 'dot_work_with_dsh',
      version: 1,
      tables: {},
      global: { schema: settingsSchema.optional(), initial: undefined },
    })
  } catch {
    throw new Fault('STORAGE_UNAVAILABLE')
  }

  let closing: Promise<void> | undefined
  async function credential<T>(operation: (provider: Data) => Promise<T>): Promise<T> {
    try {
      if (closing) throw new Fault('CREDENTIAL_UNAVAILABLE')
      return await operation(ctx.get('credentials'))
    } catch {
      throw new Fault('CREDENTIAL_UNAVAILABLE')
    }
  }

  async function read(provider: Data, id: string) {
    const record = await provider.readRecord(recordKey(id))
    if (record === undefined) return undefined
    if (record.kind !== 'api-key') throw new Fault('CREDENTIAL_UNAVAILABLE')
    return secret(record.key)
  }

  return {
    get(): unknown {
      let value: unknown
      try {
        if (closing) throw new Fault('STORAGE_UNAVAILABLE')
        value = domain.global.get()
      } catch {
        throw new Fault('STORAGE_UNAVAILABLE')
      }
      return value === undefined ? undefined : settings(value)
    },
    async put(data: Data): Promise<void> {
      const value = settings(data)
      if (closing) throw new Fault('STORAGE_UNAVAILABLE')
      try {
        await domain.global.set(value)
      } catch {
        throw new Fault('STORAGE_UNAVAILABLE')
      }
    },
    close(): Promise<void> {
      return (closing ??= (async () => {
        try {
          await domain.close()
        } catch {
          throw new Fault('STORAGE_UNAVAILABLE')
        }
      })())
    },
    describe(): Promise<{ configured: boolean; source?: string }> {
      return credential(async (provider) => {
        const { configured, source } = await provider.describe(sharedRef)
        if (typeof configured !== 'boolean') throw new Fault('CREDENTIAL_UNAVAILABLE')
        return configured && sources.has(source) ? { configured, source } : { configured }
      })
    },
    resolve(id?: string): Promise<string> {
      return credential(async (provider) =>
        id === undefined
          ? secret((await provider.resolve(sharedRef))?.value)
          : secret(await read(provider, id)),
      )
    },
    has(id: string): Promise<boolean> {
      return credential(async (provider) => (await read(provider, id)) !== undefined)
    },
    write(id: string, key: string): Promise<void> {
      return credential(async (provider) => {
        const value = secret(key)
        await provider.modifyRecord(recordKey(id), async () => ({ kind: 'api-key', key: value }))
      })
    },
    erase(id: string): Promise<void> {
      return credential(async (provider) => {
        await provider.deleteRecord(recordKey(id))
      })
    },
  }
}

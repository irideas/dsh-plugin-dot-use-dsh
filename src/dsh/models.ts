import { Fault, type Binding, type Data, type Job } from '../types.ts'
import { page } from './history.ts'
import { redact } from '../redact.ts'

type Route = { provider: string; model: string; reasoningEffort?: string }
function allowed(b: Binding, r: Route) {
  const models = b.allowedModels
  return !models || models.includes(r.model) || models.includes(r.provider + '/' + r.model)
}

async function catalog(ctx: Data, b: Binding) {
  const c = await ctx.sessionController.modelCatalog()
  const items: Data[] = []
  for (const group of c.groups)
    for (const m of group.models) {
      const route = { provider: group.id, model: m.id }
      if (!allowed(b, route)) continue
      const isDefault = c.default.provider === group.id && c.default.model === m.id
      items.push({
        provider: group.id,
        model_id: m.id,
        name: redact(m.name).slice(0, 100),
        efforts: m.reasoning?.efforts.map((effort: Data) => effort.id) ?? [],
        default: isDefault,
        default_effort: isDefault ? c.default.reasoningEffort : m.reasoning?.defaultEffort,
      })
    }
  return { items, partial: !!c.failures?.length }
}

export async function listModels(ctx: Data, b: Binding, args: Data) {
  const c = await catalog(ctx, b)
  return { ...page(c.items, args), partial: c.partial }
}

export async function selectRoute(ctx: Data, b: Binding, j: Job): Promise<Route> {
  const { items } = await catalog(ctx, b)
  const matches = items.filter((m) =>
    j.model_id ? j.model_id === m.provider + '/' + m.model_id || j.model_id === m.model_id : m.default,
  )
  if (matches.length !== 1) throw new Fault('MODEL_UNAVAILABLE')
  const m = matches[0]
  if (j.effort && !m.efforts.includes(j.effort)) throw new Fault('MODEL_UNAVAILABLE')
  const effort = j.effort ?? (m.default ? m.default_effort : undefined)
  const selected = { provider: m.provider, model: m.model_id, ...(effort ? { reasoningEffort: effort } : {}) }
  const resolved = await ctx.llm.resolveCallConfig(selected)
  if (
    resolved.provider !== selected.provider ||
    resolved.model !== selected.model ||
    (effort && effort !== resolved.reasoningEffort)
  )
    throw new Fault('MODEL_UNAVAILABLE')
  return selected
}

export function assertSelected(b: Binding, agent: Data, j: Job, expected?: Route) {
  const current = agent.model.current() as Route | undefined
  if (
    !current ||
    !allowed(b, current) ||
    (expected &&
      (current.provider !== expected.provider ||
        current.model !== expected.model ||
        current.reasoningEffort !== expected.reasoningEffort)) ||
    (j.model_id && current.model !== j.model_id && current.provider + '/' + current.model !== j.model_id) ||
    (j.effort && current.reasoningEffort !== j.effort)
  )
    throw new Fault('MODEL_UNAVAILABLE')
}

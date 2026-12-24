import type { AiProvider } from '../desktop/api'

export type ProviderModelOption = {
  id: string
  label: string
  detailZh: string
  detailEn: string
  provider: AiProvider
  vision?: boolean
}

export type ProviderSpec = {
  id: AiProvider
  nameZh: string
  nameEn: string
  origin: string
  defaultModel: string
  models: ProviderModelOption[]
}

export const officialProviders: ProviderSpec[] = [
  {
    id: 'deepseek',
    nameZh: 'DeepSeek',
    nameEn: 'DeepSeek',
    origin: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    models: [
      { id: 'deepseek-flash', label: 'deepseek-flash', detailZh: 'DeepSeek-V4.1-Flash · 快速响应 · 支持图文', detailEn: 'DeepSeek-V4.1-Flash · Fast · Vision', provider: 'deepseek', vision: true },
      { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro', detailZh: 'DeepSeek-V4-Pro · 旗舰深度推理 · 纯文本', detailEn: 'DeepSeek-V4-Pro · Flagship reasoning · Text', provider: 'deepseek', vision: false },
    ],
  },
  {
    id: 'openai',
    nameZh: 'OpenAI',
    nameEn: 'OpenAI',
    origin: 'https://api.openai.com',
    defaultModel: 'gpt-6.3-astra',
    models: [
      { id: 'gpt-6.3-astra', label: 'gpt-6.3-astra', detailZh: '旗舰深度推理 · 多模态', detailEn: 'Flagship deep reasoning · Multimodal', provider: 'openai', vision: true },
      { id: 'gpt-6.2-sol', label: 'gpt-6.2-sol', detailZh: '均衡主力 · 多模态', detailEn: 'Balanced flagship · Multimodal', provider: 'openai', vision: true },
      { id: 'gpt-6-luna', label: 'gpt-6-luna', detailZh: '轻量高速 · 多模态', detailEn: 'Lightweight & fast · Multimodal', provider: 'openai', vision: true },
    ],
  },
  {
    id: 'anthropic',
    nameZh: 'Anthropic',
    nameEn: 'Anthropic',
    origin: 'https://api.anthropic.com',
    defaultModel: 'claude-fable-5-2',
    models: [
      { id: 'claude-fable-5-2', label: 'claude-fable-5-2', detailZh: '旗舰深度推理 · 多模态', detailEn: 'Flagship deep reasoning · Multimodal', provider: 'anthropic', vision: true },
      { id: 'claude-opus-5-6', label: 'claude-opus-5-6', detailZh: '复杂知识与编码 · 多模态', detailEn: 'Complex knowledge & coding · Multimodal', provider: 'anthropic', vision: true },
      { id: 'claude-sonnet-5-6', label: 'claude-sonnet-5-6', detailZh: '速度与智能均衡 · 多模态', detailEn: 'Balanced speed & intelligence · Multimodal', provider: 'anthropic', vision: true },
      { id: 'claude-haiku-5-5', label: 'claude-haiku-5-5', detailZh: '极速轻量 · 多模态', detailEn: 'Ultra-fast lightweight · Multimodal', provider: 'anthropic', vision: true },
    ],
  },
  {
    id: 'google',
    nameZh: 'Google',
    nameEn: 'Google',
    origin: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-4-carbon',
    models: [
      { id: 'gemini-4-carbon', label: 'gemini-4-carbon', detailZh: '旗舰深度推理 · 多模态', detailEn: 'Flagship deep reasoning · Multimodal', provider: 'google', vision: true },
      { id: 'gemini-4-neon', label: 'gemini-4-neon', detailZh: '高性能均衡 · 多模态', detailEn: 'High-perf balanced · Multimodal', provider: 'google', vision: true },
      { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen', detailZh: '高速轻量执行 · 多模态', detailEn: 'Fast lightweight execution · Multimodal', provider: 'google', vision: true },
    ],
  },
]

export const allProviderTabs: { id: AiProvider; nameZh: string; nameEn: string }[] = [
  ...officialProviders.map(p => ({ id: p.id, nameZh: p.nameZh, nameEn: p.nameEn })),
  { id: 'compatible', nameZh: '兼容服务', nameEn: 'Compatible' },
]

export function getProviderSpec(provider: AiProvider): ProviderSpec | undefined {
  return officialProviders.find(item => item.id === provider)
}

export function providerLabel(provider: AiProvider, isEn: boolean): string {
  const entry = allProviderTabs.find(item => item.id === provider)
  return entry ? (isEn ? entry.nameEn : entry.nameZh) : provider
}

export function providerSupportsThinking(provider: AiProvider, model: string): boolean {
  if (provider === 'deepseek') return model === 'deepseek-flash' || model === 'deepseek-v4-pro'
  return provider === 'openai' || provider === 'anthropic' || provider === 'google'
}

export function providerForKnownModel(model: string): AiProvider | null {
  for (const spec of officialProviders) {
    if (spec.models.some(item => item.id === model)) return spec.id
  }
  return null
}

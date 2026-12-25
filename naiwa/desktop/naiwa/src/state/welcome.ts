import type { Locale } from '../design/i18n'
import type { MemoryEntry } from './memory'
import type { Project } from './workspace'
import type { Summary } from './history'

export type PromptCategory =
  | 'dev'
  | 'writing'
  | 'learning'
  | 'productivity'
  | 'data'
  | 'translation'
  | 'design'
  | 'ideas'

export type WelcomePromptItem = {
  id: string
  category: PromptCategory
  zh: string
  en: string
  keywords: string[]
}

const RECENT_KEY = 'askpane.welcome.recent.v1'
const MAX_RECENT = 32

export const PROMPT_CATALOG: WelcomePromptItem[] = [
  // Engineering & Dev
  { id: 'dev-arch', category: 'dev', zh: '帮我评估两种技术方案的取舍并给结论', en: 'Compare two architecture options and recommend one', keywords: ['代码', '架构', 'rust', 'ts', 'python', 'api', '开发', 'engineer'] },
  { id: 'dev-review', category: 'dev', zh: '审阅这段代码的边界条件与安全隐患', en: 'Review this snippet for edge cases and security risks', keywords: ['审阅', 'bug', '安全', 'review', 'code', '开发'] },
  { id: 'dev-debug', category: 'dev', zh: '按根因排查思路定位一个偶发故障', en: 'Walk through root-cause triage for an intermittent bug', keywords: ['调试', '报错', 'debug', 'error', 'log'] },
  { id: 'dev-sql', category: 'dev', zh: '帮我优化一条慢查询 SQL 并解释索引策略', en: 'Optimize a slow SQL query and explain the index strategy', keywords: ['sql', '数据库', '查询', 'db', '后端'] },
  { id: 'dev-test', category: 'dev', zh: '为核心模块设计高价值的单元测试用例', en: 'Design high-signal unit test cases for a core module', keywords: ['测试', 'test', 'vitest', '单测', 'qa'] },
  { id: 'dev-refactor', category: 'dev', zh: '帮我把这段冗长函数重构得更清晰易维护', en: 'Refactor a long function into clean, maintainable steps', keywords: ['重构', 'refactor', '函数', 'typescript', '开发'] },

  // Writing & Communication
  { id: 'write-polish', category: 'writing', zh: '把这段草稿润色得更自然简洁、有说服力', en: 'Polish my draft so it reads crisp and persuasive', keywords: ['写作', '润色', '文章', '文案', '内容', 'writing'] },
  { id: 'write-email', category: 'writing', zh: '帮我起草一封得体高效的项目同步邮件', en: 'Draft a clear, concise project status email', keywords: ['邮件', '汇报', '沟通', '同步', 'email'] },
  { id: 'write-summary', category: 'writing', zh: '将长段会议纪要提炼成结论与行动项', en: 'Distill meeting notes into decisions and action items', keywords: ['纪要', '总结', '会议', 'summary', '运营'] },
  { id: 'write-outline', category: 'writing', zh: '为一篇深度分享搭建引人入胜的大纲结构', en: 'Build an engaging outline for a deep-dive article', keywords: ['大纲', '结构', '演讲', '创作', 'blog'] },
  { id: 'write-title', category: 'writing', zh: '针对目标读者构思 5 个不标题党的标题', en: 'Brainstorm 5 crisp, non-clickbait titles for my piece', keywords: ['标题', '自媒体', '内容', '创作', '传播'] },
  { id: 'write-release', category: 'writing', zh: '整理一份清晰易读的版本更新日志', en: 'Turn raw commit notes into a clean release changelog', keywords: ['发版', '日志', 'changelog', '版本', '产品'] },

  // Learning & Research
  { id: 'learn-concept', category: 'learning', zh: '用生活中的类比讲透一个复杂概念', en: 'Explain a complex concept with a concrete analogy', keywords: ['学习', '概念', '原理', '研究', '科研', 'student'] },
  { id: 'learn-paper', category: 'learning', zh: '帮我快速梳理一篇论文的核心方法与局限', en: 'Break down a paper into method, evidence, and limits', keywords: ['论文', '文献', '科研', '学术', 'paper', 'research'] },
  { id: 'learn-path', category: 'learning', zh: '为我规划一份 4 周循序渐进的学习路线', en: 'Design a practical 4-week learning roadmap for me', keywords: ['路线', '自学', '计划', '入门', '学生'] },
  { id: 'learn-quiz', category: 'learning', zh: '围绕这个知识点出 3 道查漏补缺的思考题', en: 'Create 3 diagnostic questions to test my understanding', keywords: ['练习', '复习', '考试', '知识', 'quiz'] },
  { id: 'learn-compare', category: 'learning', zh: '用对比表格讲清几个容易混淆的术语', en: 'Compare easily confused concepts in a clear table', keywords: ['对比', '区别', '术语', '概念', '表格'] },
  { id: 'learn-cite', category: 'learning', zh: '整理文献要点并核对标准学术引用格式', en: 'Organize literature notes and format academic citations', keywords: ['引用', 'bibtex', 'apa', '文献', '科研'] },

  // Productivity & Planning
  { id: 'prod-week', category: 'productivity', zh: '帮我把本周零散待办按优先级排成清单', en: 'Prioritize my scattered weekly tasks into a clear plan', keywords: ['待办', '计划', '效率', '规划', '周报', '管理'] },
  { id: 'prod-retro', category: 'productivity', zh: '做一次结构化项目复盘：亮点、问题与改进', en: 'Run a structured retrospective: wins, gaps, next steps', keywords: ['复盘', '总结', '项目', '改进', '运营'] },
  { id: 'prod-checklist', category: 'productivity', zh: '生成一份上线前防遗漏的自查清单', en: 'Create a pre-launch checklist so nothing slips through', keywords: ['清单', '上线', '发布', '检查', 'checklist'] },
  { id: 'prod-decision', category: 'productivity', zh: '用利弊矩阵帮我权衡一个重要决定', en: 'Build a pros-and-cons matrix for a tough decision', keywords: ['决策', '权衡', '选择', '方案', '管理'] },
  { id: 'prod-okr', category: 'productivity', zh: '把模糊目标拆解成可衡量的阶段里程碑', en: 'Break a fuzzy goal into measurable milestones', keywords: ['目标', 'okr', '里程碑', '拆解', '规划'] },
  { id: 'prod-sop', category: 'productivity', zh: '把这套重复工作整理成可复用的 SOP 步骤', en: 'Turn a recurring workflow into a reusable SOP', keywords: ['流程', 'sop', '模板', '自动化', '运营'] },

  // Data & Spreadsheets
  { id: 'data-table', category: 'data', zh: '帮我设计一张字段清晰的项目进度跟踪表', en: 'Design a clean project progress tracking table', keywords: ['表格', '数据', 'excel', 'csv', '分析', 'data'] },
  { id: 'data-formula', category: 'data', zh: '写出这条复杂 Excel/表格公式并逐段解释', en: 'Write a spreadsheet formula and explain each part', keywords: ['公式', 'excel', '函数', '统计', '数据'] },
  { id: 'data-clean', category: 'data', zh: '给出这份脏数据的清洗规则与异常处理步骤', en: 'Outline cleaning rules and anomaly checks for messy data', keywords: ['清洗', '异常', '缺失', 'csv', '数据分析'] },
  { id: 'data-kpi', category: 'data', zh: '为当前业务设计核心指标与北极星口径', en: 'Define core KPIs and guardrail metrics for a product', keywords: ['指标', 'kpi', '转化', '留存', '数据分析'] },
  { id: 'data-chart', category: 'data', zh: '根据数据结构推荐最直观的可视化图表方案', en: 'Recommend the clearest chart types for my dataset', keywords: ['图表', '可视化', '报表', '看板', 'data'] },
  { id: 'data-insight', category: 'data', zh: '从这组趋势数字里提炼 3 条可执行洞察', en: 'Extract 3 actionable insights from these trend numbers', keywords: ['趋势', '洞察', '分析', '报告', '环比'] },

  // Translation & Language
  { id: 'trans-natural', category: 'translation', zh: '把这段中英文译得地道自然，不带翻译腔', en: 'Translate this passage naturally without awkward phrasing', keywords: ['翻译', '英文', '双语', '润色', 'english'] },
  { id: 'trans-tech', category: 'translation', zh: '将技术文档精准翻译并保留专有名词规范', en: 'Translate technical docs accurately keeping exact terms', keywords: ['文档', '术语', 'readme', '技术', '翻译'] },
  { id: 'trans-email', category: 'translation', zh: '把这封中文沟通改写成礼貌专业的英文邮件', en: 'Rewrite this message into a polished English email', keywords: ['英文邮件', '外企', '客户', '沟通', '翻译'] },
  { id: 'trans-tone', category: 'translation', zh: '对比这句表达在不同语境下的微妙语气差异', en: 'Compare subtle tone nuances across phrasing options', keywords: ['语气', '表达', '口语', '英语', '语言'] },
  { id: 'trans-ui', category: 'translation', zh: '审校这批界面双语文案，避免英文过长截断', en: 'Audit bilingual UI copy for clarity and concise length', keywords: ['文案', 'i18n', '界面', '英文', 'ui'] },
  { id: 'trans-pitch', category: 'translation', zh: '把这段产品介绍精炼成中英双语电梯演讲', en: 'Condense a product intro into a bilingual elevator pitch', keywords: ['产品介绍', '双语', '宣传', 'pitch'] },

  // Product & Design
  { id: 'design-prd', category: 'design', zh: '帮我梳理一份简洁聚焦的功能需求说明', en: 'Structure a focused feature spec with clear edge cases', keywords: ['需求', 'prd', '产品', '功能', '设计', 'design'] },
  { id: 'design-ux', category: 'design', zh: '从首屏引导到核心操作排查交互摩擦点', en: 'Audit a user flow from onboarding to core action for friction', keywords: ['交互', '体验', 'ux', '引导', '设计'] },
  { id: 'design-copy', category: 'design', zh: '为引导弹窗和空状态写出温和不打扰的文案', en: 'Write calm, helpful microcopy for empty states and dialogs', keywords: ['空状态', '弹窗', '文案', '设计', 'product'] },
  { id: 'design-interview', category: 'design', zh: '设计 6 个不诱导答案的用户访谈问题', en: 'Draft 6 non-leading user research interview questions', keywords: ['访谈', '调研', '用户', '产品', '研究'] },
  { id: 'design-hierarchy', category: 'design', zh: '帮我优化这个页面的信息层级与留白节奏', en: 'Improve visual hierarchy and spacing rhythm for this screen', keywords: ['排版', '层级', '界面', '留白', 'ui'] },
  { id: 'design-compete', category: 'design', zh: '按体验维度对比同类产品的差异与机会点', en: 'Compare competing products by UX strengths and gaps', keywords: ['竞品', '对比', '产品', '机会', '分析'] },

  // Ideas & Creativity
  { id: 'idea-brainstorm', category: 'ideas', zh: '围绕这个主题发散 6 个反常规的切入角度', en: 'Brainstorm 6 fresh, non-obvious angles on this topic', keywords: ['灵感', '头脑风暴', '创意', '点子', 'idea'] },
  { id: 'idea-name', category: 'ideas', zh: '为新项目起几个好记、有辨识度的名字', en: 'Suggest memorable, distinctive names for a new project', keywords: ['命名', '品牌', '项目', '名字', '创意'] },
  { id: 'idea-story', category: 'ideas', zh: '把这个枯燥案例改写成有画面感的开场故事', en: 'Turn a dry case study into a vivid opening story', keywords: ['故事', '演讲', '开场', '创作', '案例'] },
  { id: 'idea-workshop', category: 'ideas', zh: '设计一场 30 分钟高效团队共创讨论流程', en: 'Design a tight 30-minute team brainstorming session', keywords: ['讨论', '共创', '团队', '工作坊', '协作'] },
  { id: 'idea-mvp', category: 'ideas', zh: '把这个想法缩减成一周内能验证的最小原型', en: 'Trim this idea into a 1-week testable MVP', keywords: ['原型', 'mvp', '验证', '创业', '产品'] },
  { id: 'idea-explain', category: 'ideas', zh: '把一个专业话题写成外行一分钟读懂的科普', en: 'Turn a specialist topic into a 1-minute plain explainer', keywords: ['科普', '通俗', '解释', '分享', '创作'] },
]

const ROLE_CATEGORY_BOOST: Record<string, PromptCategory[]> = {
  engineer: ['dev', 'productivity', 'data'],
  product: ['design', 'productivity', 'writing'],
  student: ['learning', 'writing', 'translation'],
  creator: ['writing', 'ideas', 'translation'],
  analyst: ['data', 'productivity', 'learning'],
  manager: ['productivity', 'writing', 'ideas'],
}

export function buildWelcomeGreeting(locale: Locale, userName?: string | null, hour = new Date().getHours()): { heading: string; subline: string } {
  const cleanName = (userName ?? '').trim()
  const isEn = locale === 'en'
  const slot = hour >= 5 && hour < 8
    ? 'dawn'
    : hour >= 8 && hour < 11
      ? 'morning'
      : hour >= 11 && hour < 13
        ? 'noon'
        : hour >= 13 && hour < 18
          ? 'afternoon'
          : hour >= 18 && hour < 22
            ? 'evening'
            : 'night'

  if (isEn) {
    const greetings: Record<typeof slot, [string, string]> = {
      dawn: ['Early start', 'Ready to map out a calm, productive morning?'],
      morning: ['Good morning', 'What would you like to move forward first today?'],
      noon: ['Good midday', 'Need a quick summary, draft, or fresh angle?'],
      afternoon: ['Good afternoon', 'Pick up where you left off, or start something new.'],
      evening: ['Good evening', 'Let us wrap up key tasks or explore a new idea.'],
      night: ['Working late', 'Keep it light — ask anything and stay in flow.'],
    }
    const [lead, subline] = greetings[slot]
    return {
      heading: cleanName ? `${lead}, ${cleanName}` : `${lead} · AskPane`,
      subline,
    }
  }

  const greetings: Record<typeof slot, [string, string]> = {
    dawn: ['清晨好', '趁着安静的早晨，今天想先梳理哪件事？'],
    morning: ['上午好', '新的一天开始了，今天想先推进哪项工作？'],
    noon: ['中午好', '午间节奏正好，需要帮你整理思路还是润色内容？'],
    afternoon: ['下午好', '今天想先推进哪件事？随时提问，专注不断。'],
    evening: ['傍晚好', '忙完一阵了，来复盘收尾或聊聊新灵感吧。'],
    night: ['夜深了', '还在专注忙碌吗？把繁琐细节交给我来分担。'],
  }
  const [lead, subline] = greetings[slot]
  return {
    heading: cleanName ? `${lead}，${cleanName}` : `${lead}，欢迎回到 AskPane`,
    subline,
  }
}

export function readRecentPromptIds(storage?: Pick<Storage, 'getItem'>): string[] {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(RECENT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}

export function rememberPromptIds(ids: string[], storage?: Pick<Storage, 'getItem' | 'setItem'>): void {
  try {
    const store = storage ?? globalThis.localStorage
    if (!store) return
    const existing = readRecentPromptIds(store)
    const merged = [...ids, ...existing.filter(id => !ids.includes(id))].slice(0, MAX_RECENT)
    store.setItem(RECENT_KEY, JSON.stringify(merged))
  } catch {
    /* ignore storage quota failures */
  }
}

function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function pickWelcomePrompts(options: {
  locale: Locale
  role?: string | null
  memoryItems?: MemoryEntry[]
  projects?: Project[]
  sessions?: Summary[]
  count?: number
  nonce?: number
  remember?: boolean
  storage?: Pick<Storage, 'getItem' | 'setItem'>
}): { id: string; text: string }[] {
  const { locale, role, memoryItems = [], projects = [], sessions = [], count = 4, nonce = 0, remember = true, storage } = options
  const isEn = locale === 'en'
  const recent = readRecentPromptIds(storage)
  const recentSet = new Set(recent)

  const corpus = [
    ...memoryItems.map(m => m.content),
    ...projects.filter(p => p.status === 'active').map(p => `${p.name} ${p.summary}`),
    ...sessions.slice(0, 8).map(s => s.title),
  ].join(' ').toLowerCase()

  const boostedCategories = new Set(role ? (ROLE_CATEGORY_BOOST[role] ?? []) : [])

  // Dynamic fresh prompts derived from active projects (0 extra tokens)
  const dynamicPool: { id: string; text: string; score: number }[] = []
  for (const proj of projects.filter(p => p.status === 'active').slice(0, 3)) {
    const id = `dyn-proj-${proj.id}-${nonce % 3}`
    const variantsZh = [
      `帮我梳理「${proj.name}」接下来的关键行动清单`,
      `总结「${proj.name}」可能遗漏的风险与边界条件`,
      `为「${proj.name}」拟一份简短的阶段进展同步`,
    ]
    const variantsEn = [
      `Outline the next action checklist for "${proj.name}"`,
      `Check key risks and edge cases for "${proj.name}"`,
      `Draft a concise status update for "${proj.name}"`,
    ]
    const text = (isEn ? variantsEn : variantsZh)[nonce % 3]
    dynamicPool.push({ id, text, score: recentSet.has(id) ? 1 : 22 })
  }

  const scored = PROMPT_CATALOG.map(item => {
    let score = 10
    if (boostedCategories.has(item.category)) score += 8
    for (const kw of item.keywords) {
      if (corpus.includes(kw.toLowerCase())) score += 4
    }
    if (recentSet.has(item.id)) score -= 18
    // Deterministic jitter per refresh nonce so each batch feels genuinely fresh
    const jitter = (hashSeed(`${item.id}:${nonce}`) % 70) / 10
    return { id: item.id, text: isEn ? item.en : item.zh, category: item.category, score: score + jitter }
  }).sort((a, b) => b.score - a.score)

  const chosen: { id: string; text: string }[] = []
  const usedCategories = new Set<PromptCategory>()

  // Include at most 1 fresh dynamic project prompt if available & not recently shown
  const freshDyn = dynamicPool.find(d => !recentSet.has(d.id))
  if (freshDyn && chosen.length < count) {
    chosen.push({ id: freshDyn.id, text: freshDyn.text })
  }

  // Prefer distinct categories for variety
  for (const item of scored) {
    if (chosen.length >= count) break
    if (usedCategories.has(item.category)) continue
    chosen.push({ id: item.id, text: item.text })
    usedCategories.add(item.category)
  }
  for (const item of scored) {
    if (chosen.length >= count) break
    if (chosen.some(c => c.id === item.id)) continue
    chosen.push({ id: item.id, text: item.text })
  }

  if (remember) rememberPromptIds(chosen.map(c => c.id), storage)
  return chosen
}

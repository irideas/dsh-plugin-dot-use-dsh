import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = 'https://dot-use-dsh.irideas.pro/'
const repo = 'https://github.com/irideas/dsh-plugin-dot-use-dsh'
const { version, name } = JSON.parse(readFileSync('package.json'))
const out = 'artifacts/pages'
mkdirSync(join(out, 'en'), { recursive: true })
for (const file of ['style.css', 'icon.svg']) copyFileSync('site/' + file, join(out, file))
for (const en of [false, true]) {
  const ext = en ? '.en' : ''
  const lang = en ? 'en' : 'zh-CN'
  const prefix = en ? '../' : './'
  const url = root + (en ? 'en/' : '')
  const doc = (file) => repo + '/blob/main/' + file + ext + '.md'
  const t = (zh, eng) => (en ? eng : zh)
  const title = t('从 ChatGPT Dots 交办，在 DSH 执行', 'Delegate in ChatGPT Dots. Run in DSH.')
  const desc = t(
    '把工作交给自己的 DeepSeek Harness 工作区。并行执行，查看原始成果，随时接着做。',
    'Run tasks in parallel in your own DeepSeek Harness workspaces. Inspect the original results and pick up where you left off.',
  )
  const guide = doc('docs/getting-started')
  const release = repo + '/releases/tag/v' + version
  const image = 'work' + ext + '.png'
  const diagram = 'architecture' + ext + '.svg'
  copyFileSync('docs/screenshots/' + image, join(out, image))
  copyFileSync('docs/images/' + diagram, join(out, diagram))
  writeFileSync(
    join(out, en ? 'en' : '', 'index.html'),
    `<!doctype html>
<html lang="${lang}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name} · ${title}</title><meta name="description" content="${desc}">
<link rel="canonical" href="${url}"><link rel="alternate" hreflang="zh-CN" href="${root}"><link rel="alternate" hreflang="en" href="${root}en/">
<meta property="og:image" content="${root + image}"><meta property="og:title" content="${name} · ${title}"><meta property="og:description" content="${desc}">
<link rel="icon" href="${prefix}icon.svg"><link rel="stylesheet" href="${prefix}style.css"></head>
<body><header><a class="brand" href="${prefix}"><img alt="" width="30" height="30" src="${prefix}icon.svg">${name}</a>
<nav><a href="${en ? '../' : './en/'}" lang="${t('en', 'zh-CN')}">${t('English', '简体中文')}</a><a href="${repo}">GitHub ↗</a></nav></header>
<main>
<section class="hero">
<div><a class="version" href="${release}">DSH Web · v${version}</a>
<h1>${t('在 Dot 里交办，<br>在 DSH 里执行。', 'Delegate in Dot.<br>Run in DSH.')}</h1>
<p>${desc}</p>
<div class="actions"><a class="primary" href="#install">${t('安装插件', 'Install plugin')} ↓</a><a href="${guide}">${t('图文指南', 'Setup guide')} ↗</a></div></div>
<figure><a href="${prefix + image}"><img src="${prefix + image}" alt="${t('工作页中三个并行会话的执行结果', 'Three parallel tasks on the Work tab')}"></a>
<figcaption>${t('隔离环境实拍 · 点击查看原图', 'Isolated demo · Open full screenshot')}</figcaption></figure>
</section>
<section class="how"><h2>${t('一次交办，三个独立会话', 'One request, three sessions')}</h2>
<blockquote>${t('“帮我同时准备 Git、SQL 和接口测试三套题。每科 30 题，完成一科就告诉我。”', '“Prepare 30 exercises each for Git, SQL and API testing in parallel. Let me know as each set is ready.”')}</blockquote>
<div class="grid">${[
      [
        t('分头执行', 'Run in parallel'),
        t(
          'Dot 在选定工作区分派任务。每个 DSH 会话独立执行，进度归入同一项工作。',
          'Dot delegates to independent sessions in a selected workspace. Follow progress in a single work record.',
        ),
      ],
      [
        t('核对原文', 'Read the originals'),
        t(
          '打开成果查看完整答复和文件变化。让新会话引用指定版本，免去复制长文。',
          'Inspect full answers and file changes. Reference an exact revision in a new session without copying a long answer.',
        ),
      ],
      [
        t('接着做', 'Continue later'),
        t(
          '明天只改 SQL 这一组。沿用原会话，保留其他两组和第一版答案。',
          'Revise only the SQL exercises tomorrow. Keep the original answers and the other two sessions intact.',
        ),
      ],
    ]
      .map(([h, p]) => '<article><h3>' + h + '</h3><p>' + p + '</p></article>')
      .join('')}</div>
<img class="diagram" src="${prefix + diagram}" alt="${t('ChatGPT Dots 经私有隧道连接 DSH 内的插件和 Agent', 'ChatGPT Dots connects to the plugin and DSH agent over a private tunnel')}">
<p>${t('插件运行在 DSH Web，通过 OpenAI Tunnel 主动向外连接。无需公开 DSH 登录页。', 'The plugin runs inside DSH Web and connects outbound through OpenAI Tunnel. Keep the DSH sign-in page private.')}</p>
</section>
<section id="install"><h2>${t('安装到 DSH Web', 'Install on DSH Web')}</h2>
<p>DSH 0.2.2-rc.5 · Node.js ≥ 24.22.0 · pnpm · Linux / macOS</p>
<div class="shell"><code>dsh plugin --profile web add ${name}@${version}</code><button type="button" aria-live="polite">${t('复制命令', 'Copy')}</button></div>
<div class="actions"><a href="${release}">${t('下载 .tgz 和校验文件', 'Download .tgz and checksum')} ↗</a><a href="https://www.npmjs.com/package/${name}">npm ↗</a></div>
<ol>
<li>${t('准备 OpenAI Tunnel 和有 Tunnels Read、Use 权限的运行密钥。', 'Prepare an OpenAI tunnel and a runtime key with Tunnels Read and Use permissions.')}</li>
<li>${t('在「Dot 连接」中创建连接，先只选一个测试工作区。', 'Open Dot connections and create a connection scoped to a test workspace.')}</li>
<li>${t('在 ChatGPT 关联同一隧道，请 Dot 列出可访问的工作区。', 'Use the same tunnel in ChatGPT. Ask Dot to list the workspaces it can access.')}</li></ol>
<a href="${guide}">${t('逐步配置与验证', 'Configure and verify')} →</a>
</section>
<section><h2>${t('使用前要知道', 'Before you start')}</h2>
<details><summary>${t('哪些内容会被访问？', 'What can a connection access?')}</summary><p>${t('已授权工作区的文件、会话可能被读取，文件可通过委派修改。内容可能发往外部服务，模型调用可能计费。', 'Authorized files and sessions may be read. Tasks can modify files and send content to external services. Model usage may incur charges.')}</p><a href="${doc('SECURITY')}">${t('安全边界', 'Security')} ↗</a></details>
<details><summary>${t('工作结束后会主动通知吗？', 'Will I get a message when work finishes?')}</summary><p>${t('ChatGPT Dots 可以订阅事件。插件记录平台接收和客户端回执，实际汇报请在原对话确认。其他客户端可凭委派号查询。', 'ChatGPT Dots can subscribe to events. The plugin records platform acceptance and client receipts. Check the original chat for a reply. Other clients can request results by task ID.')}</p><a href="${doc('docs/openai/clients')}">${t('客户端差异', 'Client support')} ↗</a></details>
</section></main>
<footer><span>dot-use-dsh · MIT</span><a href="${doc('CHANGELOG')}">${t('更新日志', 'Changelog')}</a><a href="${repo}/issues">${t('反馈', 'Issues')} ↗</a></footer>
<script>
const b=document.querySelector('button'),code=document.querySelector('code')
b.onclick=async()=>{try{await navigator.clipboard.writeText(code.textContent);b.textContent='${t('已复制', 'Copied')}'}catch{window.getSelection().selectAllChildren(code);b.textContent='${t('请手动复制', 'Copy manually')}'}}
</script></body></html>`,
  )
}
writeFileSync(join(out, 'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: ' + root + 'sitemap.xml\n')
writeFileSync(
  join(out, 'sitemap.xml'),
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' +
    root +
    '</loc></url><url><loc>' +
    root +
    'en/</loc></url></urlset>',
)

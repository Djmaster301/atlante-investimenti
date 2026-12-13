import { cats, date, stamp, pct, price, name, download } from './base'
// Il rapporto esportato non dipende dal server. Testo di terzi inserito solo tramite textContent.
export function exportOffline({
  title,
  mode,
  weekly,
  range,
  period,
  lead,
  context,
  priorities,
  groups,
  upcoming,
  news,
  field,
  today,
  macro,
  riskRules,
  threshold,
}: any) {
  const doc = document.implementation.createHTMLDocument('Atlante · ' + title)
  doc.documentElement.lang = 'it'
  function add(parent: Element, tag: string, txt?: string, cls?: string) {
    const node = doc.createElement(tag)
    if (txt) node.textContent = txt
    if (cls) node.className = cls
    parent.appendChild(node)
    return node
  }
  const encoding = add(doc.head, 'meta')
  encoding.setAttribute('charset', 'UTF-8')
  const policy = add(doc.head, 'meta')
  policy.setAttribute('http-equiv', 'Content-Security-Policy')
  policy.setAttribute(
    'content',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  )
  const viewport = add(doc.head, 'meta')
  viewport.setAttribute('name', 'viewport')
  viewport.setAttribute('content', 'width=device-width, initial-scale=1')
  add(
    doc.head,
    'style',
    `
 *{box-sizing:border-box}body{margin:0;color:#153039;background:#f2f6f6;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;line-height:1.55;font-size:15px}
 main{max-width:820px;margin:auto;padding:20px}header{background:#102e35;color:white;border-radius:20px;padding:24px}header small{color:#c3e3df}
 header b{color:#96ebcd;font-size:20px}h1{font-size:clamp(23px,5vw,36px);line-height:1.14;letter-spacing:-.8px;margin:17px 0 7px}h2{font-size:18px;margin:0 0 12px}
 section{background:white;border-radius:16px;border:1px solid #dfe9ea;margin:15px 0;padding:20px}article{padding:13px 0;break-inside:avoid}
 article+article{border-top:1px solid #e8eded}article:last-child{padding-bottom:0}div{display:flex;gap:12px;justify-content:space-between;align-items:baseline}
 small,footer,p{color:#536874;font-size:13px;display:block;margin:4px 0}article p{color:#36515d}strong{white-space:nowrap}a{color:#096853;text-decoration:none;overflow-wrap:anywhere}
 .red{color:#ad412f}.green{color:#05765e}footer{margin:20px 4px}small a{text-decoration:underline}header p{font-size:16px;color:#e3f6f0;margin-top:12px}
 @media(max-width:500px){main{padding:11px}header,section{padding:17px}small,p{font-size:12px}body{font-size:14px}}
 @media print{body{background:white}header{color:#102e35;border:1px solid #ddd;background:white}header b,header p,header small{color:#102e35}section{border:0;border-bottom:1px solid #ddd;padding:8px}main{padding:0}h2{break-after:avoid}}
 `,
  )
  const main = add(doc.body, 'main'),
    head = add(main, 'header')
  add(head, 'b', 'Atlante')
  add(head, 'h1', title)
  add(head, 'small', mode + ' · ' + range + ' · ' + period)
  add(head, 'p', lead + ' ' + context + '.')
  function section(title: string) {
    const s = add(main, 'section')
    add(s, 'h2', title)
    return s
  }
  function line(section: Element, label: string, v: string, sign?: number) {
    const el = add(section, 'article'),
      row = add(el, 'div')
    add(row, 'b', label)
    add(row, 'strong', v, sign == null || sign === 0 ? '' : sign > 0 ? 'green' : 'red')
    return el
  }
  function source(el: Element, x: any) {
    const s = add(el, 'small')
    if (/^https:\/\//.test(x.url)) {
      const a = add(s, 'a', x.source || 'Fonte')
      a.setAttribute('href', x.url)
      a.setAttribute('rel', 'noreferrer noopener')
    } else add(s, 'span', x.source || 'Fonte non disponibile')
    if (x.knownAt) add(s, 'span', ' · ' + stamp(x.knownAt))
  }
  const priority = section('Strumenti da riesaminare')
  for (const v of priorities) {
    const a = v.a,
      change = v.fresh ? a[field] : null
    const item = line(priority, a.id + ' · ' + name(a), pct(change), change)
    add(item, 'small', price(a.price) + ' · ' + date(a.date, true) + (v.labels ? ' · ' + v.labels : ''))
    add(item, 'p', v.reasons.join(' · ') || 'Nessuna soglia raggiunta')
    source(item, a)
  }
  add(priority, 'p', 'Soglia di variazione assoluta ' + threshold + '%. ' + riskRules)
  const classes = section('Andamento mediano per classe')
  for (const g of groups) {
    const el = line(classes, cats[g.k], pct(g.median), g.median)
    add(el, 'small', g.up + ' in rialzo · ' + g.down + ' in ribasso · ' + g.flat + ' invariati')
    add(el, 'p', 'Variazione più ampia · ' + g.top.id + ' ' + pct(g.top[field]))
    source(el, g.top)
  }
  if (macro.length) {
    const s = section('Indicatori macro')
    for (const v of macro) {
      const el = line(s, v.name, v.value)
      add(el, 'small', (v.period || date(v.date, true)) + (v.provisional ? ' · provvisorio' : ''))
      source(el, v)
    }
  }
  if (upcoming.length) {
    const s = section('Trimestrali nei prossimi sette giorni')
    for (const v of upcoming) {
      const el = line(
        s,
        v.id + ' · ' + (v.status === 'estimated' ? 'Stimata' : 'Confermata'),
        date(v.date, true),
      )
      source(el, v)
    }
  }
  if (news.length) {
    const s = section('Notizie e comunicati')
    for (const v of news) {
      const el = add(s, 'article')
      add(el, 'b', v.title)
      add(el, 'small', date(v.date, true))
      source(el, v)
    }
  }
  add(
    main,
    'footer',
    'Generato il ' +
      stamp(new Date().toISOString()) +
      '. Riepilogo statico a regole per uso personale. Include i pesi delle posizioni. Le quotazioni sono differite. I collegamenti alle fonti richiedono internet.',
  )
  download(
    'atlante-' + (weekly ? 'settimana' : 'giorno') + '-' + today + '.html',
    new Blob(['<!doctype html>' + doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }),
  )
}

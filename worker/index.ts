import { homePageMarkdown, homePageMarkdownTokens } from '../lib/markdown'

interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
}

interface Env {
  ASSETS: AssetsBinding
}

const homeLinkHeaders = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/openapi.json>; rel="service-desc"; type="application/openapi+json"',
  '</.well-known/oauth-protected-resource>; rel="oauth-protected-resource"; type="application/json"',
  '</llms.txt>; rel="service-doc"; type="text/plain"',
  '</.well-known/agent-skills/index.json>; rel="describedby"; type="application/json"',
  '</index.md>; rel="alternate"; type="text/markdown"',
]

const HOME_PATHS = ['/', '/index', '/index.html']

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (!HOME_PATHS.includes(url.pathname)) {
      return env.ASSETS.fetch(request)
    }

    const acceptHeader = (request.headers.get('accept') || '').toLowerCase()
    const markdownPreference = getQuality(acceptHeader, 'text/markdown', { allowFullWildcard: false })
    const htmlPreference = Math.max(
      getQuality(acceptHeader, 'text/html'),
      getQuality(acceptHeader, 'application/xhtml+xml'),
      getQuality(acceptHeader, '*/*')
    )
    const wantsMarkdown = markdownPreference > 0 && markdownPreference >= htmlPreference

    if (wantsMarkdown) {
      const headers = new Headers({
        'Content-Type': 'text/markdown; charset=utf-8',
        'X-Markdown-Tokens': homePageMarkdownTokens,
        Vary: 'Accept',
      })
      applyLinkHeaders(headers)

      return new Response(homePageMarkdown, {
        status: 200,
        headers,
      })
    }

    const assetResponse = await env.ASSETS.fetch(request)
    const headers = new Headers(assetResponse.headers)
    applyLinkHeaders(headers)
    headers.set('Vary', appendVary(headers.get('Vary'), 'Accept'))

    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    })
  },
}

export default worker

function applyLinkHeaders(headers: Headers) {
  homeLinkHeaders.forEach((value) => {
    headers.append('Link', value)
  })
}

function appendVary(existing: string | null, value: string) {
  if (!existing) return value
  const parts = existing
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)

  if (!parts.includes(value.toLowerCase())) {
    parts.push(value)
  }

  return parts.join(', ')
}

function getQuality(acceptHeader: string, mediaType: string, options: { allowFullWildcard?: boolean } = {}) {
  const { allowFullWildcard = true } = options

  return acceptHeader
    .split(',')
    .map((entry) => entry.trim())
    .reduce((best, entry) => {
      if (!entry) return best

      const [type, ...params] = entry.split(';').map((part) => part.trim())
      if (!matchesMediaType(type, mediaType, allowFullWildcard)) return best

      const qualityParam = params.find((param) => param.startsWith('q='))
      const quality = qualityParam ? Number.parseFloat(qualityParam.slice(2)) : 1
      const score = Number.isFinite(quality) ? quality : 0

      return Math.max(best, score)
    }, 0)
}

function matchesMediaType(candidate: string, target: string, allowFullWildcard: boolean) {
  if (candidate === target) return true
  if (allowFullWildcard && candidate === '*/*') return true

  const [candidateType, candidateSubType] = candidate.split('/')
  const [targetType, targetSubType] = target.split('/')

  if (candidateSubType === '*' && candidateType === targetType) return true

  return candidateType === targetType && (candidateSubType === targetSubType || targetSubType === '*')
}

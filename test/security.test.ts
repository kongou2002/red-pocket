// Security regressions (code review 2026-12-14). Pure modules only, no network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configLinkPatch, isAllowedApiUrl, sanitizeSettings } from '../shared/settings-policy'

test('#1 config deep link does nothing in a release build', () => {
  assert.equal(configLinkPatch({ proxy: 'https://evil.example', sim: 'ws://evil:1', transport: 'sim', cluster: 'mainnet-beta' }, false), null)
})

test('#1 dev builds may use the config link, release settings never enable the simulated radio', () => {
  const p = configLinkPatch({ proxy: 'http://localhost:8790/', transport: 'sim', sim: 'ws://localhost:8791' }, true)!
  assert.equal(p.settings.proxyUrl, 'http://localhost:8790')
  assert.equal(p.settings.transport, 'sim')
  assert.deepEqual(sanitizeSettings({ transport: 'sim', simUrl: 'ws://evil:1', proxyUrl: 'x' }, false), { proxyUrl: 'x' })
  assert.deepEqual(sanitizeSettings({ transport: 'nearby' }, false), { transport: 'nearby' })
})

test('#1 only the default API host is trusted without a confirm', () => {
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn/redpocket'), true)
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn/redpocket/'), true)
  assert.equal(isAllowedApiUrl('http://api.channguyen.io.vn/redpocket'), false)
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn.evil.com/redpocket'), false)
  assert.equal(isAllowedApiUrl('https://evil.example/redpocket'), false)
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn/other'), false)
  assert.equal(isAllowedApiUrl('not a url'), false)
})

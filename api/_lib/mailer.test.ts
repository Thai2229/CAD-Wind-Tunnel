import { describe, expect, it } from 'vitest'
import { buildPasswordResetEmail, buildVerificationEmail, escapeHtml } from './mailer'

const RESET_URL = 'https://cad-wind-tunnel.vercel.app/reset-password?token=abc123'

// True when the text holds a control character, DEL or a Unicode line or paragraph separator
function hasControlChar(text: string): boolean {
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if (code < 32 || code === 127 || code === 0x2028 || code === 0x2029) {
      return true
    }
  }
  return false
}

describe('escapeHtml', () => {
  it('escapes & < > " and a single quote', () => {
    expect(escapeHtml('&<>"\'')).toBe('&amp;&lt;&gt;&quot;&#39;')
  })
  it('escapes ampersands first so its own output is not double-escaped in one pass', () => {
    expect(escapeHtml('<a>')).toBe('&lt;a&gt;')
    expect(escapeHtml('&lt;')).toBe('&amp;lt;')
  })
  it('leaves plain and unicode text alone and handles empty input', () => {
    expect(escapeHtml('')).toBe('')
    expect(escapeHtml('Zoë 田中 plain')).toBe('Zoë 田中 plain')
  })
})

describe('buildVerificationEmail', () => {
  it('contains the code and the 10 minute expiry in text and html', () => {
    const m = buildVerificationEmail('042917')
    expect(m.subject).toMatch(/CAD Wind Tunnel/)
    expect(m.text).toContain('042917')
    expect(m.html).toContain('042917')
    expect(m.text).toMatch(/10 minutes/)
    expect(m.html).toMatch(/10 minutes/)
  })
  it.each(['', '12345', '1234567', 'abcdef', '12 456', '12345a', '123456\n', ' 123456', '１２３４５６', '12.456', '<b>123'])(
    'throws a clear error for %j',
    (code) => {
      expect(() => buildVerificationEmail(code)).toThrow(/6 digits|six digits|code/i)
    },
  )
  it('copy has no bold and no em dashes', () => {
    const m = buildVerificationEmail('123456')
    for (const s of [m.subject, m.text, m.html]) {
      expect(s).not.toContain('—')
    }
    expect(m.html).not.toMatch(/<b[\s>]|<strong|font-weight\s*:\s*(bold|[6-9]00)/i)
  })
  it('has no CR or LF in the subject', () => {
    expect(buildVerificationEmail('123456').subject).not.toMatch(/[\r\n]/)
  })
})

describe('buildPasswordResetEmail', () => {
  it('contains the link in text and html and the app name', () => {
    const m = buildPasswordResetEmail('Ada', RESET_URL)
    expect(m.text).toContain(RESET_URL)
    expect(m.html).toContain(RESET_URL)
    expect(m.subject + m.text + m.html).toMatch(/CAD Wind Tunnel/)
  })
  it.each([
    'https://cad-wind-tunnel.vercel.app/x',
    'http://localhost:5173/reset?token=1',
    'http://localhost/reset',
    'http://127.0.0.1:3000/reset',
  ])('accepts %s', (url) => {
    expect(() => buildPasswordResetEmail('Ada', url)).not.toThrow()
  })
  it.each([
    '',
    'not a url',
    'http://example.com/reset',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://example.com/x',
    'https://',
    'http://localhost.evil.com/reset',
    'http://127.0.0.1.evil.com/reset',
    'http://localhost@evil.com/reset',
  ])('throws for the unsafe link %j', (url) => {
    expect(() => buildPasswordResetEmail('Ada', url)).toThrow(/url|link|https/i)
  })
  it('greets by trimmed name, or with Hi, when blank', () => {
    expect(buildPasswordResetEmail('  Ada  ', RESET_URL).text.startsWith('Hi Ada,')).toBe(true)
    for (const blank of ['', '   ', '\t\n']) {
      const m = buildPasswordResetEmail(blank, RESET_URL)
      expect(m.text.startsWith('Hi,')).toBe(true)
      expect(m.html).toContain('Hi,')
    }
  })
  it('escapes the name in html and never puts it in the subject', () => {
    const name = `<script>alert(1)</script> & "q" 'z'`
    const m = buildPasswordResetEmail(name, RESET_URL)
    expect(m.html).not.toContain('<script>')
    expect(m.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;q&quot; &#39;z&#39;')
    expect(m.subject).not.toContain('script')
    expect(m.subject).not.toContain('Ada')
  })
  it('keeps the name out of the subject and CR/LF out of the subject for hostile names', () => {
    for (const name of ['Ada\r\nBcc: evil@example.com', '\nSubject: x', 'a\rb', 'Zoë 田中', ' x']) {
      const m = buildPasswordResetEmail(name, RESET_URL)
      expect(m.subject).not.toMatch(/[\r\n]/)
      expect(m.subject).not.toContain('Bcc')
      expect(m.subject).not.toContain('evil')
    }
  })
  it('escapes quotes in the link inside the html attribute', () => {
    const m = buildPasswordResetEmail('Ada', 'https://a.example.com/r?x="><script>alert(1)</script>')
    expect(m.html).not.toContain('"><script>')
    expect(m.html).not.toContain('<script>')
  })
  it('has no bold and no em dashes', () => {
    const m = buildPasswordResetEmail('Ada', RESET_URL)
    for (const s of [m.subject, m.text, m.html]) {
      expect(s).not.toContain('—')
    }
    expect(m.html).not.toMatch(/<b[\s>]|<strong|font-weight\s*:\s*(bold|[6-9]00)/i)
  })
})

describe('buildPasswordResetEmail name sanitising', () => {
  const greetingOf = (name: string) => buildPasswordResetEmail(name, RESET_URL).text.split('\n')[0]!

  it.each([
    ['LF', 'Ada\nLovelace'],
    ['CR', 'Ada\rLovelace'],
    ['CRLF', 'Ada\r\nLovelace'],
    ['tab', 'Ada\tLovelace'],
    ['U+2028', 'Ada\u2028Lovelace'],
    ['U+2029', 'Ada\u2029Lovelace'],
    ['NUL', 'Ada\u0000Lovelace'],
    ['DEL', 'Ada\u007fLovelace'],
  ])('removes or replaces %s', (_n, name) => {
    const g = greetingOf(name)
    expect(g).toMatch(/^Hi Ada ?Lovelace,$/)
    const m = buildPasswordResetEmail(name, RESET_URL)
    expect(hasControlChar(m.text.split('\n')[0] ?? '')).toBe(false)
    expect(m.html).not.toMatch(/Ada[\r\n\u2028\u2029]/)
  })
  it('collapses whitespace runs and trims', () => {
    expect(greetingOf('  Ada   \t  \n  Lovelace  ')).toBe('Hi Ada Lovelace,')
  })
  it('cuts the name to 50 characters', () => {
    expect(greetingOf('a'.repeat(50))).toBe('Hi ' + 'a'.repeat(50) + ',')
    expect(greetingOf('a'.repeat(51))).toBe('Hi ' + 'a'.repeat(50) + ',')
    expect(greetingOf('a'.repeat(500))).toBe('Hi ' + 'a'.repeat(50) + ',')
  })
  it('trims again after cutting', () => {
    expect(greetingOf('a'.repeat(49) + ' bbb')).toBe('Hi ' + 'a'.repeat(49) + ',')
  })
  it('falls back to Hi, when only control characters or spaces remain', () => {
    expect(greetingOf('\n\t \u2028')).toBe('Hi,')
  })
  it.each(['see https://evil.example/phish', 'ftp://x', 'www.evil.example', 'visit www.evil.example now', 'ada@evil.example', '@evil'])(
    'falls back to Hi, for the link-like name %j',
    (name) => {
      const m = buildPasswordResetEmail(name, RESET_URL)
      expect(m.text.split('\n')[0]).toBe('Hi,')
      expect(m.text).not.toContain('evil')
      expect(m.html).not.toContain('evil')
      expect(m.text).toContain(RESET_URL)
    },
  )
  it('does not let an injected line carry a URL into the body', () => {
    const m = buildPasswordResetEmail('Ada\nClick https://evil.example/login to continue', RESET_URL)
    expect(m.text).not.toContain('evil.example')
    expect(m.html).not.toContain('evil.example')
    expect(m.text.split('\n')[0]).toBe('Hi,')
  })
  it('still greets an ordinary or unicode name and still escapes it in html', () => {
    expect(greetingOf('Zoë 田中')).toBe('Hi Zoë 田中,')
    expect(buildPasswordResetEmail('<b>A</b>', RESET_URL).html).not.toContain('<b>A')
  })
})


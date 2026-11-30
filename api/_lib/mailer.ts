export type BuiltEmail = { subject: string; text: string; html: string }

const APP = 'CAD Wind Tunnel'
const FONT = 'font-family: Arial, sans-serif; font-size: 15px; color: #16202a; max-width: 480px;'

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildVerificationEmail(code: string): BuiltEmail {
  if (!/^[0-9]{6}$/.test(code)) {
    throw new Error('The verification code must be 6 digits')
  }
  const text = [
    `Your ${APP} verification code is:`,
    '',
    code,
    '',
    'It expires in 10 minutes.',
    "If you didn't try to sign up or sign in, you can ignore this email.",
  ].join('\n')
  const html = `
    <div style="${FONT}">
      <p>Your ${APP} verification code is:</p>
      <p style="margin: 18px 0; font-size: 32px; letter-spacing: 8px;">${code}</p>
      <p style="color: #667382; font-size: 13px;">It expires in 10 minutes. If you didn't try to sign up or sign in, you can ignore this email.</p>
    </div>`
  return { subject: `Your ${APP} verification code`, text, html }
}

// The link comes from Better Auth, but it is checked again before it goes into an email.
function checkLink(url: string): void {
  let parsed: URL | null = null
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('The reset link is not a valid URL')
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) {
    throw new Error('The reset link must be an https URL')
  }
}

export function buildPasswordResetEmail(name: string, url: string): BuiltEmail {
  checkLink(url)
  let greeting = 'Hi,'
  if (name.trim() !== '') {
    greeting = `Hi ${name.trim()},`
  }
  const text = [
    greeting,
    '',
    `Someone asked to reset the password for your ${APP} account.`,
    'Open this link to choose a new password. It expires in 1 hour:',
    url,
    '',
    "If this wasn't you, you can ignore this email. Your password won't change.",
  ].join('\n')
  const html = `
    <div style="${FONT}">
      <p>${escapeHtml(greeting)}</p>
      <p>Someone asked to reset the password for your ${APP} account.</p>
      <p>
        <a href="${escapeHtml(url)}"
           style="display: inline-block; padding: 10px 18px; background: #2f5fd0; color: #ffffff; border-radius: 8px; text-decoration: none;">
          Choose a new password
        </a>
      </p>
      <p style="color: #667382; font-size: 13px;">This link expires in 1 hour. If this wasn't you, you can ignore this email and your password won't change.</p>
    </div>`
  return { subject: `Reset your ${APP} password`, text, html }
}

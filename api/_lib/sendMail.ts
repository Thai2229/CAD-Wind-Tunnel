import nodemailer from 'nodemailer'
import type { AuthConfig } from './authEnv.js'
import type { BuiltEmail } from './mailer.js'

export type SendMail = (to: string, email: BuiltEmail) => Promise<void>

// 'console' cannot exist in production (readAuthEnv only picks it outside production),
// so printing the code or link there is safe and makes local testing possible.
export function makeSendMail(mail: AuthConfig['mail']): SendMail {
  if (mail.mode === 'none') {
    return async () => {
      throw new Error('Email is not configured')
    }
  }
  if (mail.mode === 'console') {
    return async (to, email) => {
      console.log(`[DEV MAIL, not sent] to ${to}, subject: ${email.subject}\n${email.text}`)
    }
  }
  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: mail.user ?? '', pass: mail.password ?? '' },
  })
  return async (to, email) => {
    await transport.sendMail({
      from: { name: 'CAD Wind Tunnel', address: mail.user ?? '' },
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    })
  }
}

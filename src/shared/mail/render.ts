import 'server-only';

import { createTranslator } from 'next-intl';

import { SITE_URL } from '@/shared/config/site';
import adminMessages from '@/shared/i18n/messages/admin.en.json';
import en from '@/shared/i18n/messages/en.json';
import mk from '@/shared/i18n/messages/mk.json';

import type { Mail } from './mail';

type Texts = { subject: string; title: string; text: string; button?: string; note?: string };

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
const lines = (value: string) => escape(value).replace(/\r?\n/g, '<br>');

/**
 * The subject, the HTML and the plain text of an e-mail. Colours are the design tokens written out, because e-mail
 * programs know no CSS variables. Everything a person typed is escaped.
 */
export function renderMail({ kind, locale, name = '', values, link, quote }: Mail) {
  const board = kind in adminMessages.mail;
  const language = board ? 'en' : locale;
  const messages = language === 'mk' ? mk : en;
  const kinds = { ...messages.mail.kinds, ...adminMessages.mail } as Record<string, Texts>;
  const texts = kinds[kind]!;
  const translate = createTranslator({
    locale: language,
    messages: { ...texts, footer: messages.mail.footer },
    onError: (error) => {
      throw error;
    },
  }) as (key: string, values: Record<string, string | number>) => string;
  const all = { name: name.trim().split(/\s+/)[0]!, ...values };
  const say = (key: keyof Texts) => (texts[key] ? translate(key, all) : null);

  const subject = say('subject')!.replace(/\s+/g, ' ').trim();
  const title = say('title')!;
  const text = say('text')!;
  const button = link ? say('button') : null;
  const note = say('note');
  const url = link && button ? new URL(link, SITE_URL).href : null;
  const footer = translate('footer', { site: SITE_URL.host });

  const paragraph = (value: string, style = '') =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#3a3a3a;${style}">${lines(value)}</p>`;
  const html = [
    `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(subject)}</title></head>`,
    `<body style="margin:0;padding:24px 16px;background:#f5f5f5;font-family:Roboto,'Helvetica Neue',Arial,sans-serif">`,
    `<div style="max-width:560px;margin:0 auto;padding:32px 24px;background:#ffffff;border:1px solid #e3e3e3;border-radius:16px">`,
    `<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:#1a1a1a">${escape(title)}</h1>`,
    paragraph(text),
    quote
      ? `<blockquote style="margin:0 0 16px;padding:12px 16px;background:#fafafa;border-left:3px solid #c7c7c7;font-size:16px;line-height:1.6;color:#1a1a1a">${lines(quote)}</blockquote>`
      : '',
    url && button
      ? `<p style="margin:24px 0"><a href="${escape(url)}" style="display:inline-block;padding:13px 24px;background:#e52a30;border-radius:8px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">${escape(button)}</a></p>${paragraph(url, 'font-size:14px;color:#6b6b6b;word-break:break-all')}`
      : '',
    note ? paragraph(note, 'font-size:14px') : '',
    `</div><p style="max-width:560px;margin:16px auto 0;font-size:14px;line-height:1.5;color:#6b6b6b;text-align:center">${escape(footer)}</p></body></html>`,
  ].join('');
  const plain = [title, text, quote, url && button ? `${button}: ${url}` : null, note, footer]
    .filter(Boolean)
    .join('\n\n');
  return { subject, html, text: plain };
}

import { randomInt } from 'node:crypto';

/** Backup codes for the 2-step login: ten at a time, each works once. No letters that look like digits (l, o, i). */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const COUNT = 10;

const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Ten codes like "k7mp-2xqa-9tnd" (59 bits each, so a hash of one cannot be guessed back). */
export const newBackupCodes = (): string[] =>
  Array.from({ length: COUNT }, () => [group(), group(), group()].join('-'));

/** As typed: capitals, spaces and dashes do not matter. */
export const normalizeBackupCode = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');

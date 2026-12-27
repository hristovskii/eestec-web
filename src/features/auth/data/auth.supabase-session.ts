import 'server-only';

import { cookies } from 'next/headers';

import { REMEMBER_COOKIE, REMEMBER_MAX_AGE } from '@/shared/data/supabase/cookie-options';
import { publicClient, serviceClient, sessionClient } from '@/shared/data/supabase/clients';
import { sendMail } from '@/shared/mail/send';

import type { FlowDeps } from './auth.supabase-flows';

/** The sign-in's and the account flows' wiring in the app: the service role, a cookie client that knows the choice, and the marker cookie. */
export const appFlowDeps: FlowDeps = {
  mail: sendMail,
  service: serviceClient,
  signInClient: (remember) => sessionClient(remember),
  checkClient: publicClient,
  async rememberChoice(remember) {
    const jar = await cookies();
    if (remember === null) jar.delete(REMEMBER_COOKIE);
    else
      jar.set(REMEMBER_COOKIE, remember ? '1' : '0', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        ...(remember ? { maxAge: REMEMBER_MAX_AGE } : {}),
      });
  },
};

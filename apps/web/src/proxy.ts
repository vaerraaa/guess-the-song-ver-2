import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, isSupabaseConfigured } from '@/lib/env';

// Link-preview bots (WhatsApp, Discord, Slack…) fetch invite links too; they don't need a player.
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|embedly|discord|telegram|skype/i;

/** A page load or form submission by a person, as opposed to a prefetch or a link-preview bot. */
function wantsPlayer(request: NextRequest): boolean {
  if (BOTS.test(request.headers.get('user-agent') ?? '')) return false;
  if (request.headers.has('next-router-prefetch') || request.headers.get('purpose') === 'prefetch') return false;
  if (request.method === 'POST') return request.headers.has('next-action');
  return request.method === 'GET' && (request.headers.get('accept') ?? '').includes('text/html');
}

// Refreshes the Supabase session once per navigation, before pages render, so Server Components
// always see a valid token. There's no sign-in: a browser without a session gets an anonymous
// one here, on its first real visit, and that is the player from then on.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!isSupabaseConfigured()) return response;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub && wantsPlayer(request)) {
    // Sets the session cookies through setAll above. If it fails (say, Supabase's rate limit on
    // new anonymous users), pages send the visitor to /start, which explains and retries.
    const { error } = await supabase.auth.signInAnonymously();
    if (error) console.error('anonymous sign-in failed:', error.message);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};

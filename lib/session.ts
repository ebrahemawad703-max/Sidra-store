import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type Profile = {
  id: string;
  full_name: string;
  role: 'owner' | 'manager' | 'sales' | 'accountant';
  is_active: boolean;
  is_specialist: boolean;
};

// One lookup per request: user, profile and effective permissions.
export const getSession = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, full_name, role, is_active, is_specialist')
    .eq('id', user.id)
    .maybeSingle<Profile>();

  const { data: perms } = profile?.is_active
    ? await supabase.rpc('my_permissions')
    : { data: [] as string[] };

  return { supabase, user, profile, permissions: new Set<string>((perms as string[] | null) ?? []) };
});

export const can = (permissions: Set<string>, code: string) => permissions.has(code);

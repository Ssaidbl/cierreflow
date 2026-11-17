import { supabase } from '@/lib/supabase'

export type Profile = { id: string; email: string; fullName: string | null }

export async function fetchProfile(userId: string): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name')
    .eq('id', userId)
    .single()
  if (error) throw error
  return { id: data.id, email: data.email, fullName: data.full_name }
}

export async function updateProfileName(userId: string, fullName: string): Promise<void> {
  const { error } = await supabase.from('profiles').update({ full_name: fullName }).eq('id', userId)
  if (error) throw error
}

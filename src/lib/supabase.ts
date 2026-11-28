import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

if (!supabaseUrl || !supabaseKey) {
  console.warn('Supabase URL or Publishable Key missing from .env');
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// -------- AUTH --------
export async function signUpUser({
  fullName,
  email,
  phone,
  password,
}: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName, phone } },
  });
  if (error) return { success: false as const, error: error.message };
  return { success: true as const, user: data.user };
}

export async function signInUser({ email, password }: { email: string; password: string }) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { success: false as const, error: error.message };
  return { success: true as const, user: data.user };
}

export async function signOutUser() {
  const { error } = await supabase.auth.signOut();
  if (error) return { success: false as const, error: error.message };
  return { success: true as const };
}

// -------- PROFILE --------
export async function getMyProfile() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false as const, error: 'Not signed in' };

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error) return { success: false as const, error: error.message };
  return { success: true as const, profile: data };
}

export async function markAgeVerified() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false as const, error: 'Not signed in' };

  const { error } = await supabase
    .from('profiles')
    .update({ age_verified: true })
    .eq('id', user.id);

  if (error) return { success: false as const, error: error.message };
  return { success: true as const };
}

// ---------- WALLET ----------
export async function getWallet() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false as const, error: 'Not signed in' };

  const { data, error } = await supabase
    .from('profiles')
    .select('coins')
    .eq('id', user.id)
    .single();

  if (error) return { success: false as const, error: error.message };
  return { success: true as const, coins: data.coins || 0 };
}

export async function topUpWallet(amount: number) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false as const, error: 'Not signed in' };

  const { error } = await supabase.rpc('increment_coins', {
    user_id: user.id,
    amount: amount,
  });
  if (error) return { success: false as const, error: error.message };
  return { success: true as const };
}
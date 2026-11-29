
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
  ageConfirmed,
}: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  ageConfirmed: boolean;
}) {
  if (!ageConfirmed) {
    return {
      success: false as const,
      error: 'You must confirm that you are 18 years or older.',
    };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
        phone,
        age_verified: true,
      },
    },
  });

  if (error) {
    return {
      success: false as const,
      error: error.message,
    };
  }

  if (!data.user) {
    return {
      success: false as const,
      error: 'Supabase did not return a user after registration.',
    };
  }

  // Email confirmation is disabled for EntStream development.
  // The authenticated session allows the new user's own profile
  // to be updated immediately after the profile trigger runs.
  if (!data.session) {
    return {
      success: false as const,
      error:
        'Your account was created, but no authenticated session was returned. Please log in and contact support if age verification is not saved.',
    };
  }

  const { error: profileError } = await supabase
    .from('profiles')
    .update({ age_verified: true })
    .eq('id', data.user.id);

  if (profileError) {
    return {
      success: false as const,
      error:
        `Your account was created, but age verification could not be saved: ${profileError.message}. Please log in and try again.`,
    };
  }

  return {
    success: true as const,
    user: data.user,
  };
}

export async function signInUser({
  email,
  password,
}: {
  email: string;
  password: string;
}) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return {
      success: false as const,
      error: error.message,
    };
  }

  return {
    success: true as const,
    user: data.user,
  };
}

export async function signOutUser() {
  const { error } = await supabase.auth.signOut();

  if (error) {
    return {
      success: false as const,
      error: error.message,
    };
  }

  return {
    success: true as const,
  };
}

// -------- PROFILE --------
export async function getMyProfile() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false as const,
      error: 'Not signed in',
    };
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error) {
    return {
      success: false as const,
      error: error.message,
    };
  }

  return {
    success: true as const,
    profile: data,
  };
}

export async function markAgeVerified() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false as const,
      error: 'Not signed in',
    };
  }

  const { error } = await supabase
    .from('profiles')
    .update({ age_verified: true })
    .eq('id', user.id);

  if (error) {
    return {
      success: false as const,
      error: error.message,
    };
  }

  return {
    success: true as const,
  };
}

// ---------- WALLET ----------
export async function getWallet() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false as const,
      error: 'Not signed in',
    };
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('coins')
    .eq('id', user.id)
    .single();

  if (error) {
    return {
      success: false as const,
      error: error.message,
    };
  }

  return {
    success: true as const,
    coins: data.coins || 0,
  };
}

export async function topUpWallet(amount: number) {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false as const,
      error: 'Not signed in',
    };
  }

  const { error } = await supabase.rpc('increment_coins', {
    user_id: user.id,
    amount: amount,
  });

  if (error) {
    return {
      success: false as const,
      error: error.message,
    };
  }

  return {
    success: true as const,
  };
}


import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, SPACING } from '../theme';
import CustomButton from '../components/CustomButton';
import CustomInput from '../components/CustomInput';
import SocialButtons from '../components/SocialButtons';
import { signInUser } from '../lib/supabase';
import { useAlert } from '../lib/alert';

function isNetworkError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? '');

  const normalized = message.toLowerCase();

  return [
    'fetch failed',
    'failed to fetch',
    'network request failed',
    'networkerror',
    'network error',
    'load failed',
    'internet disconnected',
    'err_internet_disconnected',
    'enotfound',
    'econnrefused',
    'econnreset',
    'authretryablefetcherror',
    'timeout',
  ].some((term) => normalized.includes(term));
}

function getFriendlyLoginError(error: unknown): {
  title: string;
  message: string;
} {
  if (isNetworkError(error)) {
    return {
      title: 'No internet connection',
      message:
        'We cannot connect to EntStream right now. Please check your internet connection and try again.',
    };
  }

  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? '');

  const normalized = message.toLowerCase();

  if (
    normalized.includes('invalid login credentials') ||
    normalized.includes('invalid email or password') ||
    normalized.includes('wrong password')
  ) {
    return {
      title: 'Login unsuccessful',
      message:
        'The email or password you entered is incorrect. Please check your details and try again.',
    };
  }

  return {
    title: 'Login failed',
    message:
      message.trim() ||
      'Something went wrong while signing you in. Please try again.',
  };
}

export default function LoginScreen() {
  const router = useRouter();
  const { newUser } = useLocalSearchParams();
  const { showAlert } = useAlert();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleLogin = async () => {
    if (loading) return;

    const newErrors: Record<string, string> = {};

    if (!email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/\S+@\S+\.\S+/.test(email.trim())) {
      newErrors.email = 'Please enter a valid email';
    }

    if (!password) {
      newErrors.password = 'Password is required';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setLoading(true);

    try {
      const result = await signInUser({
        email: email.trim(),
        password,
      });

      if (result.success) {
        showAlert({
          type: 'success',
          title:
            newUser === 'true'
              ? 'Welcome to Ent Stream'
              : 'Welcome back',
          message:
            newUser === 'true'
              ? 'Your account is set up and ready to go.'
              : 'You have logged in successfully.',
          onClose: () => router.replace('/(tabs)'),
        });

        return;
      }

      const friendlyError = getFriendlyLoginError(result.error);

      showAlert({
        type: 'error',
        title: friendlyError.title,
        message: friendlyError.message,
      });
    } catch (error) {
      const friendlyError = getFriendlyLoginError(error);

      showAlert({
        type: 'error',
        title: friendlyError.title,
        message: friendlyError.message,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.logoContainer}>
            <Image
              source={require('../../assets/images/splash-icon.png')}
              style={styles.logo}
              resizeMode="cover"
            />

            <Text style={styles.title}>Welcome back</Text>

            <Text style={styles.subtitle}>
              Login to continue watching
            </Text>
          </View>

          <CustomInput
            label="Email or phone"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            error={errors.email}
          />

          <CustomInput
            label="Password"
            placeholder="Enter password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            error={errors.password}
          />

          <TouchableOpacity
            style={styles.forgotPassword}
            onPress={() => router.push('/forgot-password')}
          >
            <Text style={styles.forgotText}>
              Forgot password?
            </Text>
          </TouchableOpacity>

          {loading ? (
            <ActivityIndicator
              size="large"
              color="#FF7A00"
              style={{ marginVertical: 16 }}
            />
          ) : (
            <CustomButton
              title="Login"
              onPress={handleLogin}
            />
          )}

          <View style={styles.dividerContainer}>
            <View style={styles.line} />

            <Text style={styles.dividerText}>
              or continue with
            </Text>

            <View style={styles.line} />
          </View>

          <SocialButtons />

          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Don't have an account?{' '}
            </Text>

            <TouchableOpacity
              onPress={() => router.push('/register')}
            >
              <Text style={styles.linkText}>
                Sign up
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  scrollContent: {
    flexGrow: 1,
    padding: SPACING.lg,
    paddingTop: SPACING.xl,
    width: '100%',
  },

  logoContainer: {
    alignItems: 'center',
    marginBottom: SPACING.lg,
    marginTop: SPACING.lg,
  },

  logo: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: SPACING.sm,
    backgroundColor: '#1A1A1A',
  },

  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: COLORS.textPrimary,
    marginBottom: SPACING.xs,
  },

  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
  },

  forgotPassword: {
    alignSelf: 'flex-end',
    marginBottom: SPACING.lg,
  },

  forgotText: {
    color: COLORS.primary,
    fontSize: 12,
  },

  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: SPACING.lg,
  },

  line: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },

  dividerText: {
    color: COLORS.textSecondary,
    paddingHorizontal: SPACING.md,
    fontSize: 12,
  },

  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 'auto',
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.lg,
  },

  footerText: {
    color: COLORS.textSecondary,
  },

  linkText: {
    color: COLORS.primary,
    fontWeight: 'bold',
  },
});

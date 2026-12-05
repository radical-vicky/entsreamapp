import { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TextInput,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../theme';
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
  const insets = useSafeAreaInsets();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const passwordRef = useRef<TextInput>(null);
  const scrollRef = useRef<ScrollView>(null);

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
              ? 'Welcome to EntStream'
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

  const scrollToButton = () => {
    // After keyboard opens, nudge the scroll view down so the Log in button
    // sits above the keyboard.
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 200);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + SPACING.lg },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.header}>
            <Image
              source={require('../../assets/images/splash-icon.png')}
              style={styles.logo}
              resizeMode="cover"
            />

            <Text style={styles.title}>Welcome back</Text>
            <Text style={styles.subtitle}>Log in to continue</Text>
          </View>

          <CustomInput
            label="Email"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            error={errors.email}
          />

          <CustomInput
            ref={passwordRef}
            label="Password"
            placeholder="Enter password"
            value={password}
            onChangeText={setPassword}
            isPassword
            autoComplete="password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={handleLogin}
            onFocus={scrollToButton}
            error={errors.password}
          />

          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Forgot password"
            onPress={() => router.push('/forgot-password')}
            style={styles.forgotPassword}
            hitSlop={8}
          >
            <Text style={styles.forgotText}>Forgot password?</Text>
          </Pressable>

          <CustomButton
            title="Log in"
            onPress={handleLogin}
            variant="primary"
            size="lg"
            loading={loading}
            disabled={loading}
          />

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.dividerLine} />
          </View>

          <SocialButtons />

          <View style={styles.footer}>
            <Text style={styles.footerText}>Don't have an account? </Text>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Sign up for a new account"
              onPress={() => router.push('/register')}
              hitSlop={8}
            >
              <Text style={styles.footerLink}>Sign up</Text>
            </Pressable>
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
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.lg,
  },
  header: {
    alignItems: 'center',
    marginTop: SPACING.md,
    marginBottom: SPACING.lg,
  },
  logo: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.pill,
    marginBottom: SPACING.sm,
    backgroundColor: COLORS.surface,
  },
  title: {
    ...TYPOGRAPHY.h1,
    color: COLORS.textPrimary,
    marginBottom: SPACING.xs,
  },
  subtitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginTop: -SPACING.sm,
    marginBottom: SPACING.md,
  },
  forgotText: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: SPACING.lg,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.borderSubtle,
  },
  dividerText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textTertiary,
    paddingHorizontal: SPACING.md,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    marginTop: 'auto',
    paddingTop: SPACING.xl,
  },
  footerText: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textSecondary,
  },
  footerLink: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.primary,
    fontWeight: '700',
  },
});
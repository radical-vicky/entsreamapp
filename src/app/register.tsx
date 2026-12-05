import { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Image,
  KeyboardAvoidingView,
  Platform,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import {
  COLORS,
  RADIUS,
  SCREEN,
  SPACING,
  TYPOGRAPHY,
} from '../theme';
import CustomButton from '../components/CustomButton';
import CustomInput from '../components/CustomInput';
import SocialButtons from '../components/SocialButtons';
import { signUpUser } from '../lib/supabase';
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

function getFriendlySignupError(error: unknown): {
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
    normalized.includes('user already registered') ||
    normalized.includes('already registered') ||
    normalized.includes('already exists')
  ) {
    return {
      title: 'Account already exists',
      message:
        'An account with this email address may already exist. Please log in or use another email address.',
    };
  }

  if (
    normalized.includes('invalid email') ||
    normalized.includes('email address is invalid')
  ) {
    return {
      title: 'Invalid email address',
      message: 'Please enter a valid email address and try again.',
    };
  }

  if (
    normalized.includes('password should be at least') ||
    normalized.includes('password is too short')
  ) {
    return {
      title: 'Password too short',
      message:
        'Please choose a stronger password with at least 6 characters.',
    };
  }

  return {
    title: 'Registration failed',
    message:
      message.trim() ||
      'Something went wrong while creating your account. Please try again.',
  };
}

export default function RegisterScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const insets = useSafeAreaInsets();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const emailRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  const clearError = (key: string) => {
    if (!errors[key]) return;

    setErrors((previous) => {
      const updated = { ...previous };
      delete updated[key];
      return updated;
    });
  };

  const handleSignup = async () => {
    if (loading) return;

    const newErrors: Record<string, string> = {};

    if (!name.trim()) {
      newErrors.name = 'Full name is required';
    }

    if (!email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/\S+@\S+\.\S+/.test(email.trim())) {
      newErrors.email = 'Please enter a valid email';
    }

    if (!phone.trim()) {
      newErrors.phone = 'Phone number is required';
    }

    if (!password) {
      newErrors.password = 'Password is required';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }

    if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    if (!ageConfirmed) {
      newErrors.ageConfirmed =
        'You must confirm that you are 18 years or older to use EntStream.';
    }

    if (!agreed) {
      newErrors.agreed =
        'You must agree to the Terms and Privacy Policy';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setLoading(true);

    try {
      const result = await signUpUser({
        fullName: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        password,
        ageConfirmed,
      });

      if (result.success) {
        showAlert({
          type: 'success',
          title: 'Account created',
          message: 'Your EntStream account is ready. You can now log in.',
          onClose: () => router.replace('/login?newUser=true'),
        });

        return;
      }

      const friendlyError = getFriendlySignupError(result.error);

      showAlert({
        type: 'error',
        title: friendlyError.title,
        message: friendlyError.message,
      });
    } catch (error) {
      const friendlyError = getFriendlySignupError(error);

      showAlert({
        type: 'error',
        title: friendlyError.title,
        message: friendlyError.message,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleUnder18 = () => {
    showAlert({
      type: 'error',
      title: 'Access denied',
      message:
        'You must be 18 years or older to create an EntStream account.',
    });
  };

  const formInputSpacing = { marginBottom: SPACING.sm + 2 };
  const footerReservedHeight = 52 + SPACING.md + insets.bottom + SPACING.lg;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: footerReservedHeight + SPACING.xl },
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
            <Text style={styles.subtitle}>
              Join the community in a minute.
            </Text>
          </View>

          <CustomInput
            label="Full name"
            placeholder="e.g. John Mwangi"
            value={name}
            onChangeText={setName}
            autoComplete="name"
            textContentType="name"
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
            containerStyle={formInputSpacing}
            error={errors.name}
          />

          <CustomInput
            ref={emailRef}
            label="Email address"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            onSubmitEditing={() => phoneRef.current?.focus()}
            containerStyle={formInputSpacing}
            error={errors.email}
          />

          <CustomInput
            ref={phoneRef}
            label="Phone number"
            placeholder="+254 7XX XXX XXX"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            containerStyle={formInputSpacing}
            error={errors.phone}
          />

          <CustomInput
            ref={passwordRef}
            label="Password"
            placeholder="At least 6 characters"
            value={password}
            onChangeText={setPassword}
            isPassword
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            onSubmitEditing={() => confirmRef.current?.focus()}
            containerStyle={formInputSpacing}
            error={errors.password}
          />

          <CustomInput
            ref={confirmRef}
            label="Confirm password"
            placeholder="Re-enter password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            isPassword
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={handleSignup}
            containerStyle={formInputSpacing}
            error={errors.confirmPassword}
          />

          <View style={styles.card}>
            <Text style={styles.cardEyebrow}>AGE REQUIREMENT</Text>

            <Pressable
              style={styles.checkboxRow}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: ageConfirmed }}
              accessibilityLabel="Confirm I am 18 years old or older"
              onPress={() => {
                setAgeConfirmed((v) => !v);
                clearError('ageConfirmed');
              }}
            >
              <View
                style={[
                  styles.checkbox,
                  ageConfirmed && styles.checkboxChecked,
                  errors.ageConfirmed && styles.checkboxError,
                ]}
              >
                {ageConfirmed ? (
                  <Feather name="check" size={14} color={COLORS.textInverse} />
                ) : null}
              </View>

              <Text style={styles.checkboxLabel}>
                I confirm that I am 18 years old or older.
              </Text>
            </Pressable>

            {errors.ageConfirmed ? (
              <Text style={styles.errorText}>{errors.ageConfirmed}</Text>
            ) : null}

            <Pressable
              onPress={handleUnder18}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="I am under 18"
            >
              <Text style={styles.under18Text}>I am under 18</Text>
            </Pressable>
          </View>

          <Pressable
            style={styles.checkboxRow}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            accessibilityLabel="Agree to Terms and Privacy Policy"
            onPress={() => {
              setAgreed((v) => !v);
              clearError('agreed');
            }}
          >
            <View
              style={[
                styles.checkbox,
                agreed && styles.checkboxChecked,
                errors.agreed && styles.checkboxError,
              ]}
            >
              {agreed ? (
                <Feather name="check" size={14} color={COLORS.textInverse} />
              ) : null}
            </View>

            <Text style={styles.checkboxLabel}>
              I agree to the Terms and Privacy Policy
            </Text>
          </Pressable>

          {errors.agreed ? (
            <Text style={[styles.errorText, { marginLeft: 28 }]}>
              {errors.agreed}
            </Text>
          ) : null}

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.dividerLine} />
          </View>

          <SocialButtons />

          <View style={styles.loginFooter}>
            <Text style={styles.loginFooterText}>
              Already have an account?{' '}
            </Text>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Log in to existing account"
              hitSlop={8}
              onPress={() => router.push('/login')}
            >
              <Text style={styles.loginLink}>Login</Text>
            </Pressable>
          </View>
        </ScrollView>

        <View
          style={[
            styles.stickyFooter,
            { paddingBottom: insets.bottom + SPACING.md },
          ]}
          pointerEvents="box-none"
        >
          <LinearGradient
            colors={['transparent', COLORS.background]}
            style={styles.footerGradient}
            pointerEvents="none"
          />

          <CustomButton
            title="Create account"
            onPress={handleSignup}
            variant="primary"
            size="lg"
            loading={loading}
            disabled={loading}
          />
        </View>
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
    marginBottom: SPACING.xl,
  },
  logo: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.pill,
    marginBottom: SPACING.sm,
    backgroundColor: COLORS.surface,
  },
  subtitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    marginTop: SPACING.sm,
    marginBottom: SPACING.md,
  },
  cardEyebrow: {
    ...TYPOGRAPHY.label,
    color: COLORS.textTertiary,
    marginBottom: SPACING.sm,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: SPACING.xs,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.xs,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm,
  },
  checkboxChecked: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  checkboxError: {
    borderColor: COLORS.danger,
  },
  checkboxLabel: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textPrimary,
    flex: 1,
  },
  errorText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.danger,
    marginTop: SPACING.xs,
    marginLeft: 28,
  },
  under18Text: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textSecondary,
    textDecorationLine: 'underline',
    marginTop: SPACING.xs,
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
  loginFooter: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    marginTop: SPACING.lg,
  },
  loginFooterText: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textSecondary,
  },
  loginLink: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.primary,
    fontWeight: '700',
  },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.md,
    backgroundColor: COLORS.background,
  },
  footerGradient: {
    position: 'absolute',
    top: -24,
    left: 0,
    right: 0,
    height: 24,
  },
});
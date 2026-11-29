
import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, SPACING } from '../theme';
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
  ].some(term => normalized.includes(term));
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
      message:
        'Please enter a valid email address and try again.',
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

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const clearError = (key: string) => {
    if (!errors[key]) return;

    setErrors(previous => {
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
      newErrors.password =
        'Password must be at least 6 characters';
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
          message:
            'Your EntStream account is ready. You can now log in.',
          onClose: () =>
            router.replace('/login?newUser=true'),
        });

        return;
      }

      const friendlyError = getFriendlySignupError(
        result.error
      );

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

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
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

            <Text style={styles.subtitle}>
              Join the community in a minute.
            </Text>
          </View>

          <View style={styles.formContainer}>
            <CustomInput
              label="Full name"
              placeholder="e.g. John Mwangi"
              value={name}
              onChangeText={setName}
              error={errors.name}
            />

            <CustomInput
              label="Email address"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              error={errors.email}
            />

            <CustomInput
              label="Phone number"
              placeholder="+254 7XX XXX XXX"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              error={errors.phone}
            />

            <CustomInput
              label="Password"
              placeholder="At least 6 characters"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              error={errors.password}
            />

            <CustomInput
              label="Confirm password"
              placeholder="Re-enter password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              error={errors.confirmPassword}
            />

            {/* Age confirmation */}
            <View style={styles.confirmationSection}>
              <Text style={styles.sectionTitle}>
                Age requirement
              </Text>

              <TouchableOpacity
                style={styles.checkboxContainer}
                activeOpacity={0.8}
                onPress={() => {
                  setAgeConfirmed(!ageConfirmed);
                  clearError('ageConfirmed');
                }}
              >
                <View
                  style={[
                    styles.checkbox,
                    ageConfirmed && styles.checkboxActive,
                    errors.ageConfirmed && styles.checkboxError,
                  ]}
                >
                  {ageConfirmed && (
                    <Text style={styles.checkmark}>✓</Text>
                  )}
                </View>

                <Text style={styles.checkboxText}>
                  I confirm that I am 18 years old or older.
                </Text>
              </TouchableOpacity>

              {errors.ageConfirmed && (
                <Text style={styles.agreementError}>
                  {errors.ageConfirmed}
                </Text>
              )}

              <TouchableOpacity
                onPress={handleUnder18}
                activeOpacity={0.7}
                style={styles.under18Button}
              >
                <Text style={styles.under18Text}>
                  I am under 18
                </Text>
              </TouchableOpacity>
            </View>

            {/* Terms and Privacy Policy */}
            <View style={{ marginBottom: SPACING.md }}>
              <TouchableOpacity
                style={styles.checkboxContainer}
                activeOpacity={0.8}
                onPress={() => {
                  setAgreed(!agreed);
                  clearError('agreed');
                }}
              >
                <View
                  style={[
                    styles.checkbox,
                    agreed && styles.checkboxActive,
                    errors.agreed && styles.checkboxError,
                  ]}
                >
                  {agreed && (
                    <Text style={styles.checkmark}>✓</Text>
                  )}
                </View>

                <Text style={styles.checkboxText}>
                  I agree to the Terms and Privacy Policy
                </Text>
              </TouchableOpacity>

              {errors.agreed && (
                <Text style={styles.agreementError}>
                  {errors.agreed}
                </Text>
              )}
            </View>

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
                Already have an account?{' '}
              </Text>

              <TouchableOpacity
                onPress={() => router.push('/login')}
              >
                <Text style={styles.linkText}>Login</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>

        <View style={styles.footerContainer}>
          <LinearGradient
            colors={['transparent', COLORS.background]}
            style={styles.footerGradient}
            pointerEvents="none"
          />

          {loading ? (
            <ActivityIndicator
              size="large"
              color={COLORS.primary}
              style={{ marginVertical: 16 }}
            />
          ) : (
            <CustomButton
              title="Sign up"
              onPress={handleSignup}
            />
          )}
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

  keyboardView: {
    flex: 1,
  },

  scrollContent: {
    flexGrow: 1,
    padding: SPACING.lg,
    paddingBottom: 120,
    width: '100%',
  },

  logoContainer: {
    alignItems: 'center',
    marginBottom: SPACING.xl,
    marginTop: SPACING.lg,
  },

  logo: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: SPACING.sm,
    backgroundColor: '#1A1A1A',
  },

  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },

  formContainer: {
    width: '100%',
  },

  confirmationSection: {
    marginTop: SPACING.md,
    marginBottom: SPACING.md,
    padding: SPACING.md,
    borderRadius: 12,
    backgroundColor: '#151515',
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },

  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: SPACING.sm,
  },

  checkbox: {
    width: 20,
    height: 20,
    borderWidth: 1,
    borderColor: COLORS.primary,
    marginRight: SPACING.sm,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },

  checkboxActive: {
    backgroundColor: COLORS.primary,
  },

  checkboxError: {
    borderColor: COLORS.danger,
  },

  checkmark: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 17,
  },

  checkboxText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    flex: 1,
    lineHeight: 18,
  },

  under18Button: {
    alignSelf: 'flex-start',
    marginTop: SPACING.sm,
    paddingVertical: 4,
  },

  under18Text: {
    color: COLORS.danger,
    fontSize: 12,
    fontWeight: '600',
  },

  agreementError: {
    color: COLORS.danger,
    fontSize: 12,
    marginLeft: 4,
    marginTop: 4,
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
    marginTop: SPACING.xl,
    paddingBottom: SPACING.lg,
  },

  footerText: {
    color: COLORS.textSecondary,
  },

  linkText: {
    color: COLORS.primary,
    fontWeight: 'bold',
  },

  footerContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.xl,
    backgroundColor: COLORS.background,
  },

  footerGradient: {
    position: 'absolute',
    top: -40,
    left: 0,
    right: 0,
    height: 40,
  },
});

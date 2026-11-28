import { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, SPACING } from '../theme';
import CustomButton from '../components/CustomButton';
import CustomInput from '../components/CustomInput';
import { useAlert } from '../lib/alert';
import { supabase } from '../lib/supabase';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleReset = async () => {
    const newErrors: Record<string, string> = {};
    if (!email.trim()) newErrors.email = "Email is required";
    else if (!/\S+@\S+\.\S+/.test(email)) newErrors.email = "Please enter a valid email";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setLoading(true);

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: 'livechat://reset-password', // Deep link back into app (we'll build the reset screen later)
    });

    setLoading(false);

    if (error) {
      showAlert({
        type: 'error',
        title: 'Error',
        message: error.message,
      });
    } else {
      showAlert({
        type: 'success',
        title: 'Check your email',
        message: `We sent a password reset link to ${email}. Tap the link to reset your password.`,
        onClose: () => router.back(),
      });
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">


          <View style={styles.header}>
            <Image source={require('../../assets/images/splash-icon.png')} style={styles.logo} resizeMode="cover" />
            <Text style={styles.title}>Forgot Password?</Text>
            <Text style={styles.subtitle}>
              Enter the email address you signed up with and we'll send you a reset link.
            </Text>
          </View>

          <View style={styles.form}>
            <CustomInput
              label="Email address"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              error={errors.email}
            />

            {loading ? (
              <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 16 }} />
            ) : (
              <CustomButton title="Send Reset Link" onPress={handleReset} />
            )}
          </View>

          <TouchableOpacity style={styles.footer} onPress={() => router.replace('/login')}>
            <Text style={styles.footerText}>Remember your password? </Text>
            <Text style={styles.footerLink}>Back to Login</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: SPACING.lg, paddingTop: SPACING.md, width: '100%' },
  header: { alignItems: 'center', marginBottom: SPACING.xl, marginTop: SPACING.lg },
  logo: { width: 80, height: 80, borderRadius: 40, marginBottom: SPACING.md, backgroundColor: '#1A1A1A' },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.textPrimary, marginBottom: SPACING.sm },
  subtitle: { fontSize: 14, color: COLORS.textSecondary, textAlign: 'center', lineHeight: 20, paddingHorizontal: SPACING.md },
  form: { width: '100%' },
  footer: { flexDirection: 'row', justifyContent: 'center', marginTop: 'auto', paddingTop: SPACING.xl },
  footerText: { color: COLORS.textSecondary },
  footerLink: { color: COLORS.primary, fontWeight: 'bold' },
});



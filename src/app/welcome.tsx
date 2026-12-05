import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, Pressable, StyleSheet, Text, View, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../theme';

const { height } = Dimensions.get('window');
const HERO_HEIGHT = height * 0.72;

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <View style={styles.container}>
      <Image
        source={require('../../assets/images/welcome.jpg')}
        style={styles.backgroundImage}
        resizeMode="cover"
      />

      <LinearGradient
        colors={[
          'rgba(11,12,14,0)',
          'rgba(11,12,14,0.55)',
          COLORS.background,
        ]}
        locations={[0, 0.55, 1]}
        style={styles.gradientOverlay}
      />

      <SafeAreaView style={styles.contentWrapper} edges={['bottom']}>
        <View style={styles.contentContainer}>
          <Text style={styles.eyebrow}>ENTSTREAM</Text>

          <Text style={styles.title}>Go live.{'\n'}Find your people.</Text>

          <Text style={styles.subtitle}>
            Discover live streams, connect with creators, and earn from your audience — all in one place.
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create a new account"
            onPress={() => router.push('/register')}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>Create account</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Log in to an existing account"
            onPress={() => router.push('/login')}
            style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}
          >
            <Text style={styles.ghostButtonText}>I already have an account</Text>
          </Pressable>

          <Text style={styles.termsText}>
            By continuing you agree to our{' '}
            <Text style={styles.termsLink}>Terms</Text> and{' '}
            <Text style={styles.termsLink}>Privacy Policy</Text>
          </Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  backgroundImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: HERO_HEIGHT,
  },
  gradientOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: HERO_HEIGHT,
  },
  contentWrapper: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  contentContainer: {
    paddingHorizontal: SCREEN.paddingX,
    paddingBottom: SPACING.lg,
  },
  eyebrow: {
    ...TYPOGRAPHY.label,
    color: COLORS.primary,
    marginBottom: SPACING.sm,
  },
  title: {
    ...TYPOGRAPHY.display,
    color: COLORS.textPrimary,
    marginBottom: SPACING.md,
  },
  subtitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xl,
  },
  primaryButton: {
    height: 52,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  primaryButtonText: {
    ...TYPOGRAPHY.button,
    color: COLORS.textInverse,
  },
  ghostButton: {
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  ghostButtonText: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.85,
  },
  termsText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textTertiary,
    textAlign: 'center',
  },
  termsLink: {
    color: COLORS.textSecondary,
    textDecorationLine: 'underline',
  },
});
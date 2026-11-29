import { View, Text, StyleSheet, TouchableOpacity, Image, Dimensions } from "react-native";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { COLORS, SPACING } from "../theme";

const { height } = Dimensions.get("window");

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <View style={styles.container}>
      {/* Background Image */}
      <Image
        source={require("../../assets/images/welcome.jpg")}
        style={styles.backgroundImage}
        resizeMode="cover"
      />

      {/* Gradient to blend image into the dark background */}
      <LinearGradient
        colors={["rgba(0,0,0,0.1)", "rgba(18,18,18,0.8)", "#121212"]}
        locations={[0, 0.6, 1]}
        style={styles.gradientOverlay}
      />

      {/* Foreground Content */}
      <SafeAreaView style={styles.contentWrapper} edges={['bottom']}>
        <View style={styles.contentContainer}>
          <Text style={styles.title}>Welcome to{"\n"}Ent Stream Live</Text>
          <Text style={styles.subtitle}>
            Connect with people, discover live experiences, share your moments and earn through your audience on EntStream.
          </Text>

          <TouchableOpacity 
            style={styles.primaryButton}
            onPress={() => router.push("/register")}
          >
            <Text style={styles.primaryButtonText}>Create account</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={styles.outlineButton}
            onPress={() => router.push("/login")}
          >
            <Text style={styles.outlineButtonText}>Login</Text>
          </TouchableOpacity>

          <Text style={styles.termsText}>
            By continuing you agree to our Terms and Privacy Policy
          </Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000000",
  },
  backgroundImage: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: height * 0.75, // Image takes top 75%
  },
  gradientOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: height * 0.75,
  },
  contentWrapper: {
    flex: 1,
    justifyContent: "flex-end",
  },
  contentContainer: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xl,
  },
  title: {
    fontSize: 32,
    fontWeight: "800",
    color: COLORS.textPrimary,
    marginBottom: SPACING.md,
    lineHeight: 40,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xl,
    lineHeight: 22,
  },
  primaryButton: {
    backgroundColor: COLORS.primary,
    paddingVertical: SPACING.md,
    alignItems: "center",
    marginBottom: SPACING.md,
    borderRadius: 12, // Rounded corners
  },
  primaryButtonText: {
    color: "#000",
    fontWeight: "bold",
    fontSize: 16,
  },
  outlineButton: {
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.md,
    alignItems: "center",
    marginBottom: SPACING.lg,
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderRadius: 12, // Rounded corners
  },
  outlineButtonText: {
    color: COLORS.textPrimary,
    fontWeight: "bold",
    fontSize: 16,
  },
  termsText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    textAlign: "center",
  }
});

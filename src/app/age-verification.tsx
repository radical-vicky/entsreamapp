import { useState } from 'react';
import { View, Text, StyleSheet, Image, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { COLORS, SPACING } from "../theme";
import CustomButton from "../components/CustomButton";
import { useAlert } from "../lib/alert";
import { supabase } from "../lib/supabase";

export default function AgeVerificationScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const [loading, setLoading] = useState(false);

  const handleVerify = async () => {
    setLoading(true);
    
    // Update database
    const { data: { user } } = await supabase.auth.getUser();
    
    if (user) {
      await supabase
        .from('profiles')
        .update({ age_verified: true })
        .eq('id', user.id);
    }
    
    setLoading(false);
    router.replace('/welcome');
  };

  const handleUnder18 = () => {
    showAlert({
      type: 'error',
      title: 'Access Denied',
      message: 'You must be 18 or older to use Ent Stream.',
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.content}>
        {/* 18+ Badge */}
        <View style={styles.badgeContainer}>
          <Image
            source={require("../../assets/images/18.jpg")}
            style={styles.badgeImage}
            resizeMode="cover"
          />
        </View>

        <Text style={styles.title}>Age Verification</Text>
        <Text style={styles.subtitle}>
          You must be 18 years or older to use Entstream
        </Text>

        {/* Spacer pushes buttons to the bottom */}
        <View style={{ flex: 1 }} />

        {/* Action Buttons */}
        <View style={styles.buttonContainer}>
          {loading ? (
            <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 12 }} />
          ) : (
            <CustomButton
              title="I am 18+"
              onPress={handleVerify}
            />
          )}
          <CustomButton
            title="I am under 18"
            type="outline"
            onPress={handleUnder18}
            style={{ marginTop: SPACING.sm }}
          />
        </View>

        <Text style={styles.footerText}>Your safety matters</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    flex: 1,
    padding: SPACING.lg,
    alignItems: "center",
    paddingTop: 80, // Pushes the badge down from the top edge
  },
  badgeContainer: {
    marginBottom: SPACING.xl,
  },
  badgeImage: {
    width: 140,
    height: 140,
    borderRadius: 70, // Half of width/height = perfect circle
    backgroundColor: COLORS.background, // Matches screen background to blend edges
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    paddingHorizontal: SPACING.lg,
  },
  buttonContainer: {
    width: "100%",
    marginBottom: SPACING.lg,
  },
  footerText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: SPACING.md,
  },
});





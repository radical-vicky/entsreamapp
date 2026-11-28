import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Switch,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, SPACING } from '../../theme';
import { useAlert } from '../../lib/alert';
import { supabase } from '../../lib/supabase';
import { setLiveSession } from '../../lib/liveSession';

const SUGGESTED = ['Chatting', 'Music', 'Gaming', 'Q&A', 'Dance'];

type VerificationStatus = 'pending' | 'approved' | 'rejected' | null;

export default function GoLiveScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [thumbnailAsset, setThumbnailAsset] =
    useState<ImagePicker.ImagePickerAsset | null>(null);
  const [allowRecording, setAllowRecording] = useState(true);
  const [allowGifts, setAllowGifts] = useState(true);
  const [allowChat, setAllowChat] = useState(true);

  const [checkingEligibility, setCheckingEligibility] = useState(true);
  const [ageVerified, setAgeVerified] = useState(false);
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>(null);
  const [eligibilityError, setEligibilityError] = useState('');

  const [activeSession, setActiveSession] = useState<{
    id: string;
    title: string;
    room_name: string;
  } | null>(null);

  const loadEligibility = useCallback(async () => {
    setCheckingEligibility(true);
    setEligibilityError('');

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        throw new Error('Please sign in before starting a live stream.');
      }

      const userId = authData.user.id;

      const { data: activeLiveSession, error: activeLiveError } =
        await supabase
          .from('live_sessions')
          .select('id, title, room_name')
          .eq('creator_id', userId)
          .eq('status', 'live')
          .maybeSingle();

      if (activeLiveError) throw activeLiveError;

      setActiveSession(activeLiveSession || null);

      if (activeLiveSession?.title) {
        setTitle(activeLiveSession.title);
      }

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('age_verified')
        .eq('id', userId)
        .maybeSingle();

      if (profileError) throw profileError;

      const { data: verification, error: verificationError } = await supabase
        .from('creator_verifications')
        .select('status')
        .eq('user_id', userId)
        .maybeSingle();

      if (verificationError) throw verificationError;

      setAgeVerified(profile?.age_verified === true);
      const currentAgeVerified = profile?.age_verified === true;
      const currentVerificationStatus =
        (verification?.status as VerificationStatus) ?? null;

      setAgeVerified(currentAgeVerified);
      setVerificationStatus(currentVerificationStatus);

      return {
        ageVerified: currentAgeVerified,
        verificationStatus: currentVerificationStatus,
        error: '',
      };
    } catch (error: any) {
      const message =
        error?.message || 'Could not check your creator eligibility.';

      setEligibilityError(message);

      return {
        ageVerified: false,
        verificationStatus: null as VerificationStatus,
        error: message,
      };
    } finally {
      setCheckingEligibility(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadEligibility();
    }, [loadEligibility])
  );

  const pickThumbnail = async () => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          'Photo permission required',
          'Allow EntStream to access your photos to select a live thumbnail.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
          quality: 0.85,
      });

      if (result.canceled || !result.assets?.length) return;

      const selected = result.assets[0];

      if (selected.fileSize && selected.fileSize > 5 * 1024 * 1024) {
        Alert.alert('Image too large', 'Choose an image smaller than 5 MB.');
        return;
      }

      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
      if (selected.mimeType && !allowedTypes.includes(selected.mimeType)) {
        Alert.alert(
          'Unsupported image',
          'Please choose a JPG, PNG, or WebP image.'
        );
        return;
      }

      setThumbnailAsset(selected);
    } catch (error: any) {
      Alert.alert(
        'Unable to select image',
        error?.message || 'Please try again.'
      );
    }
  };

  const removeThumbnail = () => {
    setThumbnailAsset(null);
  };
  const handleResumeLive = async () => {
    if (!activeSession) return;

    setCheckingEligibility(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        'livekit-token',
        {
          body: {
            action: 'resume',
            sessionId: activeSession.id,
          },
        }
      );

      if (error) {
        let message = error.message;

        try {
          const details = await error.context?.json?.();
          if (details?.error) message = details.error;
        } catch {
          // Keep the original function error.
        }

        throw new Error(message);
      }

      if (
        !data?.token ||
        !data?.serverUrl ||
        !data?.sessionId ||
        !data?.roomName ||
        data?.role !== 'creator'
      ) {
        throw new Error(
          data?.error || 'The existing broadcast could not be resumed.'
        );
      }

      setLiveSession({
        token: data.token,
        serverUrl: data.serverUrl,
        sessionId: data.sessionId,
        roomName: data.roomName,
        role: 'creator',
      });

      router.push({
        pathname: '/broadcast',
        params: {
          title: data.title || activeSession.title,
          category: category.trim() || 'Live',
          allowRecording: String(allowRecording),
          allowGifts: String(allowGifts),
          allowChat: String(allowChat),
        },
      });
    } catch (error: any) {
      showAlert({
        type: 'error',
        title: 'Unable to Resume Live',
        message:
          error?.message || 'Could not reconnect to your existing broadcast.',
      });
    } finally {
      setCheckingEligibility(false);
    }
  };

  const handleStartLive = async () => {
    if (title.trim().length < 3) {
      showAlert({
        type: 'error',
        title: 'Invalid Title',
        message: 'Your stream title must contain at least 3 characters.',
      });
      return;
    }

    if (!category.trim()) {
      showAlert({
        type: 'error',
        title: 'Missing Category',
        message: 'Type a category or pick a suggestion.',
      });
      return;
    }

    const eligibility = await loadEligibility();

    if (eligibility.error) {
      showAlert({
        type: 'error',
        title: 'Eligibility Check Failed',
        message: eligibility.error,
      });
      return;
    }

    if (!eligibility.ageVerified) {
      router.push('/age-verification');
      return;
    }

    if (eligibility.verificationStatus !== 'approved') {
      router.push('/creator-verification');
      return;
    }

    setCheckingEligibility(true);

    try {
      let thumbnailUrl: string | null = null;

      if (thumbnailAsset) {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          throw new Error('Please sign in again before starting your live.');
        }

        const imageResponse = await fetch(thumbnailAsset.uri);

        if (!imageResponse.ok) {
          throw new Error('Could not read the selected thumbnail.');
        }

        // Determine the image format from the picker metadata or filename.
        const fileName = (thumbnailAsset.fileName || thumbnailAsset.uri)
          .split('?')[0]
          .toLowerCase();

        const extensionMatch = fileName.match(/\.(jpe?g|png|webp)$/);

        let mimeType = thumbnailAsset.mimeType?.toLowerCase() || '';

        if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
          const extension = extensionMatch?.[1];

          mimeType =
            extension === 'png'
              ? 'image/png'
              : extension === 'webp'
                ? 'image/webp'
                : 'image/jpeg';
        }

        const extension =
          mimeType === 'image/png'
            ? 'png'
            : mimeType === 'image/webp'
              ? 'webp'
              : 'jpg';

        // Use ArrayBuffer instead of Blob to avoid React Native's
        // incorrect text/plain Blob MIME type.
        const imageBuffer = await imageResponse.arrayBuffer();

        if (!imageBuffer.byteLength) {
          throw new Error('The selected thumbnail is empty.');
        }

        const thumbnailPath =
          `${authData.user.id}/${Date.now()}.${extension}`;

        const { error: uploadError } = await supabase.storage
          .from('stream-thumbnails')
          .upload(thumbnailPath, imageBuffer, {
            contentType: mimeType,
            upsert: true,
          });

        if (uploadError) {
          console.error('Thumbnail upload failed:', uploadError);
          throw new Error(`Thumbnail upload failed: ${uploadError.message}`);
        }

        const { data: publicImage } = supabase.storage
          .from('stream-thumbnails')
          .getPublicUrl(thumbnailPath);

        thumbnailUrl = publicImage.publicUrl;
      }

      const { data, error } = await supabase.functions.invoke(
        'livekit-token',
        {
          body: {
            action: 'start',
            title: title.trim(),
            thumbnailUrl,
          },
        }
      );

      if (error) {
        let functionMessage = error.message || 'The live session could not be started.';

        try {
          const response = error.context;
          if (response) {
            const responseCopy =
              typeof response.clone === 'function' ? response.clone() : response;

            const responseBody = await responseCopy.json();

            functionMessage =
              responseBody.error ||
              responseBody.message ||
              JSON.stringify(responseBody);
          }
        } catch {
          // Keep the original Supabase error if the response is not JSON.
        }

        console.error('LIVEKIT START FUNCTION ERROR:', {
          message: error.message,
          details: functionMessage,
          context: error.context,
        });

        throw new Error(functionMessage);
      }

      if (error) {
        throw new Error(
          data?.error || error.message || 'Could not initialize your live session.'
        );
      }

      if (
        !data?.token ||
        !data?.serverUrl ||
        !data?.sessionId ||
        !data?.roomName ||
        data?.role !== 'creator'
      ) {
        throw new Error(
          data?.error || 'The server returned incomplete live session details.'
        );
      }

      setLiveSession({
        token: data.token,
        serverUrl: data.serverUrl,
        sessionId: data.sessionId,
        roomName: data.roomName,
        role: 'creator',
      });

      router.push({
        pathname: '/broadcast',
        params: {
          title: title.trim(),
          category: category.trim(),
          allowRecording: String(allowRecording),
          allowGifts: String(allowGifts),
          allowChat: String(allowChat),
        },
      });
    } catch (error: any) {
      showAlert({
        type: 'error',
        title: 'Unable to Start Live',
        message:
          error?.message || 'Please check your connection and try again.',
      });
    } finally {
      setCheckingEligibility(false);
    }
  };

  const eligibilityMessage = () => {
    if (checkingEligibility) return 'Checking your creator eligibility...';
    if (eligibilityError) return eligibilityError;
    if (!ageVerified) return 'Complete the age confirmation before broadcasting.';
    if (verificationStatus === 'pending') return 'Your creator verification is waiting for review.';
    if (verificationStatus === 'rejected') return 'Your creator verification was not approved.';
    if (verificationStatus !== 'approved') return 'Creator verification is required before broadcasting.';
    return 'Your account is eligible to start a live session.';
  };

  const eligible = ageVerified && verificationStatus === 'approved';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Go Live</Text>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.closeBtn}
          accessibilityLabel="Close Go Live"
        >
          <Feather name="x" size={18} color={COLORS.textSecondary} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.previewBox}>
            {thumbnailAsset ? (
              <Image
                source={{ uri: thumbnailAsset.uri }}
                style={styles.thumbnailPreviewImage}
                resizeMode="contain"
              />
            ) : (
              <View style={styles.previewIcon}>
                <Feather name="image" size={28} color={COLORS.primary} />
              </View>
            )}

            <View style={styles.thumbnailPreviewOverlay}>
              <Text style={styles.previewTitle}>
                {thumbnailAsset ? 'Live thumbnail selected' : 'Choose a live thumbnail'}
              </Text>
              <Text style={styles.previewSubtitle}>
                {thumbnailAsset
                  ? 'Viewers see this image until your camera connects.'
                  : 'Add a 16:9 image to represent your live before your camera connects.'}
              </Text>

              <View style={styles.thumbnailActions}>
                <TouchableOpacity
                  style={styles.thumbnailActionButton}
                  onPress={pickThumbnail}
                  activeOpacity={0.85}
                >
                  <Feather
                    name={thumbnailAsset ? 'edit-2' : 'upload'}
                    size={15}
                    color="#FFFFFF"
                  />
                  <Text style={styles.thumbnailActionText}>
                    {thumbnailAsset ? 'Change image' : 'Upload thumbnail'}
                  </Text>
                </TouchableOpacity>

                {thumbnailAsset && (
                  <TouchableOpacity
                    style={styles.thumbnailRemoveButton}
                    onPress={removeThumbnail}
                    activeOpacity={0.85}
                  >
                    <Feather name="trash-2" size={15} color="#FFFFFF" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          <Text style={styles.label}>STREAM TITLE</Text>
          <TextInput
            style={styles.input}
            placeholder="What's your stream about?"
            placeholderTextColor="rgba(255,255,255,0.25)"
            value={title}
            onChangeText={setTitle}
            maxLength={60}
          />
          <Text style={styles.hint}>{title.length}/60 characters</Text>

          <Text style={styles.label}>CATEGORY</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter a category"
            placeholderTextColor="rgba(255,255,255,0.25)"
            value={category}
            onChangeText={setCategory}
            maxLength={30}
          />

          <Text style={styles.suggestLabel}>SUGGESTED CATEGORIES</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            {SUGGESTED.map((item) => (
              <TouchableOpacity
                key={item}
                style={[styles.chip, category === item && styles.chipActive]}
                onPress={() => setCategory(item)}
              >
                <Text style={[styles.chipText, category === item && styles.chipTextActive]}>
                  {item}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.freeCard}>
            <View style={styles.freeIcon}>
              <Feather name="check-circle" size={19} color={COLORS.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.freeTitle}>Going live is free</Text>
              <Text style={styles.freeSubtitle}>
                Viewers purchase viewing minutes from EntStream. You do not set an entry price.
              </Text>
            </View>
          </View>

          <Text style={[styles.label, { marginTop: SPACING.lg }]}>
            STREAM SETTINGS
          </Text>

          <View style={styles.settingsCard}>
            <View style={styles.toggleRow}>
              <View style={styles.toggleIcon}>
                <Feather name="hard-drive" size={16} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleTitle}>Allow Recording</Text>
                <Text style={styles.toggleSubtitle}>Allow this session to be recorded</Text>
              </View>
              <Switch
                value={allowRecording}
                onValueChange={setAllowRecording}
                trackColor={{ false: '#333', true: COLORS.primary }}
                thumbColor="#FFF"
              />
            </View>

            <View style={styles.toggleDivider} />

            <View style={styles.toggleRow}>
              <View style={styles.toggleIcon}>
                <Feather name="gift" size={16} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleTitle}>Allow Gifts & Tips</Text>
                <Text style={styles.toggleSubtitle}>Let viewers support your session</Text>
              </View>
              <Switch
                value={allowGifts}
                onValueChange={setAllowGifts}
                trackColor={{ false: '#333', true: COLORS.primary }}
                thumbColor="#FFF"
              />
            </View>

            <View style={styles.toggleDivider} />

            <View style={styles.toggleRow}>
              <View style={styles.toggleIcon}>
                <Feather name="message-circle" size={16} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleTitle}>Allow Chat</Text>
                <Text style={styles.toggleSubtitle}>Let viewers participate in chat</Text>
              </View>
              <Switch
                value={allowChat}
                onValueChange={setAllowChat}
                trackColor={{ false: '#333', true: COLORS.primary }}
                thumbColor="#FFF"
              />
            </View>
          </View>

          <View style={styles.eligibilityCard}>
            <View style={styles.eligibilityHeader}>
              <Feather
                name={eligible ? 'shield' : 'shield-off'}
                size={17}
                color={eligible ? '#39C982' : COLORS.primary}
              />
              <Text style={styles.eligibilityTitle}>CREATOR ELIGIBILITY</Text>
              <TouchableOpacity onPress={loadEligibility} style={styles.refreshButton}>
                <Feather name="refresh-cw" size={15} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            {checkingEligibility ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <>
                <Text style={styles.eligibilityMessage}>{eligibilityMessage()}</Text>
                {eligibilityError ? (
                  <TouchableOpacity onPress={loadEligibility}>
                    <Text style={styles.actionLink}>Try again</Text>
                  </TouchableOpacity>
                ) : !ageVerified ? (
                  <TouchableOpacity onPress={() => router.push('/age-verification')}>
                    <Text style={styles.actionLink}>Complete age confirmation</Text>
                  </TouchableOpacity>
                ) : verificationStatus !== 'approved' ? (
                  <TouchableOpacity onPress={() => router.push('/creator-verification')}>
                    <Text style={styles.actionLink}>
                      {verificationStatus === 'pending'
                        ? 'View verification request'
                        : 'Open creator verification'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}
          </View>

          <View style={{ height: 120 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={[
            styles.startBtn,
            ((!activeSession && !eligible) || checkingEligibility) &&
              styles.disabledButton,
          ]}
          onPress={activeSession ? handleResumeLive : handleStartLive}
          disabled={checkingEligibility || (!activeSession && !eligible)}
        >
          <LinearGradient
            colors={['#FF9A2E', '#FF7A00']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.startBtnGradient}
          >
            <Feather
              name={activeSession ? 'radio' : 'video'}
              size={16}
              color="#000"
              style={{ marginRight: 8 }}
            />
            <Text style={styles.startBtnText}>
              {checkingEligibility
                ? 'PLEASE WAIT...'
                : activeSession
                  ? 'RESUME LIVE'
                  : eligible
                    ? 'START LIVE'
                    : 'VERIFICATION REQUIRED'}
            </Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.textPrimary },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: { paddingHorizontal: SPACING.lg },
  thumbnailPreviewImage: {
    width: '100%',
    height: 190,
    position: 'absolute',
    top: 0,
    left: 0,
  },
  thumbnailPreviewOverlay: {
    width: '100%',
    minHeight: 190,
    justifyContent: 'flex-end',
    alignItems: 'flex-start',
    padding: 16,
    backgroundColor: 'rgba(0,0,0,0.48)',
  },
  thumbnailActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  thumbnailActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  thumbnailActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  thumbnailRemoveButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 10,
  },  previewBox: {
    minHeight: 170,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    marginBottom: SPACING.md,
  },
  previewIcon: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: 'rgba(255,138,32,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  previewTitle: { color: COLORS.textPrimary, fontSize: 14, fontWeight: '800' },
  previewSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 17,
    marginTop: 6,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 7,
    marginTop: SPACING.sm,
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    paddingHorizontal: SPACING.md,
    paddingVertical: 13,
    color: COLORS.textPrimary,
    fontSize: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  hint: { color: COLORS.textSecondary, fontSize: 10, marginTop: 5, marginBottom: 8 },
  suggestLabel: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    marginTop: 12,
    marginBottom: 7,
    letterSpacing: 0.6,
  },
  chipsRow: { gap: 7, paddingBottom: 8 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  chipActive: { backgroundColor: 'rgba(255,122,0,0.15)', borderColor: COLORS.primary },
  chipText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '600' },
  chipTextActive: { color: COLORS.primary, fontWeight: '800' },
  freeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    marginTop: 16,
    borderRadius: 10,
    backgroundColor: 'rgba(255,138,32,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,138,32,0.2)',
  },
  freeIcon: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: 'rgba(255,138,32,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  freeTitle: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '800' },
  freeSubtitle: { color: COLORS.textSecondary, fontSize: 11, lineHeight: 16, marginTop: 4 },
  settingsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.04)',
  },
  toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, gap: 10 },
  toggleIcon: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: 'rgba(255,122,0,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleTitle: { color: COLORS.textPrimary, fontSize: 12, fontWeight: '700' },
  toggleSubtitle: { color: COLORS.textSecondary, fontSize: 10, marginTop: 3 },
  toggleDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginLeft: 44 },
  eligibilityCard: {
    marginTop: 18,
    padding: 14,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  eligibilityHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eligibilityTitle: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  refreshButton: { padding: 4 },
  eligibilityMessage: {
    color: COLORS.textPrimary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 10,
  },
  actionLink: { color: COLORS.primary, fontSize: 12, fontWeight: '800', marginTop: 10 },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    paddingBottom: SPACING.lg,
    backgroundColor: COLORS.background,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  startBtn: { borderRadius: 10, overflow: 'hidden' },
  disabledButton: { opacity: 0.65 },
  startBtnGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
  },
  startBtnText: { color: '#000', fontSize: 12, fontWeight: '900', letterSpacing: 0.8 },
});






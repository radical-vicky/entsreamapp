import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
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
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../../theme';
import { useAlert } from '../../lib/alert';
import { supabase } from '../../lib/supabase';
import { setLiveSession } from '../../lib/liveSession';

const SUGGESTED = ['Chatting', 'Music', 'Gaming', 'Q&A', 'Dance'];

type FunctionErrorInfo = {
  message: string;
  code?: string;
  status?: number;
};

type ActiveSession = {
  id: string;
  title: string;
  room_name: string;
};

type WalletBalance = {
  free_seconds: number;
  paid_seconds: number;
};

type EligibilityResult = {
  ageVerified: boolean;
  error: string;
  activeSession: ActiveSession | null;
};

async function readFunctionError(error: any): Promise<FunctionErrorInfo> {
  let message = error?.message || '';
  let code: string | undefined;
  let status: number | undefined;

  try {
    const response = error?.context;
    status = response?.status;

    if (response) {
      const responseCopy =
        typeof response.clone === 'function' ? response.clone() : response;

      if (typeof responseCopy.json === 'function') {
        const body = await responseCopy.json();
        code = body?.code || body?.error_code;
        message = body?.error || body?.message || body?.details || message;
      }
    }
  } catch {
    // Keep the original function error.
  }

  return {
    message: String(message || 'Unknown function error'),
    code,
    status,
  };
}

function getFriendlyLiveError(error: any, fallback: string): string {
  const message = String(error?.message || error || '').toLowerCase();
  const code = String(error?.code || '').toLowerCase();
  const status = Number(error?.status || 0);

  if (
    code.includes('insufficient') ||
    message.includes('insufficient_minutes') ||
    message.includes('not enough minutes') ||
    message.includes('insufficient minute') ||
    message.includes('minute balance is insufficient') ||
    status === 402
  ) {
    return "You don't have enough minutes to start broadcasting. Add minutes to your EntStream wallet and try again.";
  }

  if (
    message.includes('minute wallet does not exist') ||
    message.includes('minute wallet not found') ||
    message.includes('could not prepare your minute billing') ||
    message.includes('prepare_live_minute_usage') ||
    message.includes('minute billing session')
  ) {
    return "We couldn't prepare your broadcast right now. Your minutes haven't been charged. Please try again shortly.";
  }

  if (
    message.includes('not authenticated') ||
    message.includes('unauthorized') ||
    message.includes('invalid jwt') ||
    message.includes('session expired') ||
    status === 401
  ) {
    return 'Your sign-in session may have expired. Please sign in again and try starting your broadcast.';
  }

  if (
    message.includes('failed to fetch') ||
    message.includes('network request failed') ||
    message.includes('network error') ||
    message.includes('timeout') ||
    message.includes('socket')
  ) {
    return 'Unable to connect to EntStream. Please check your internet connection and try again.';
  }

  if (
    message.includes('thumbnail upload failed') ||
    message.includes('could not read the selected thumbnail') ||
    message.includes('selected thumbnail is empty')
  ) {
    return "We couldn't upload your live thumbnail. Please choose another image or try again.";
  }

  if (
    message.includes('could not reconnect') ||
    message.includes('existing broadcast could not be resumed')
  ) {
    return "We couldn't reconnect you to your existing broadcast. Please try again.";
  }

  if (
    message.includes('edge function') ||
    message.includes('non-2xx') ||
    message.includes('postgres') ||
    message.includes('postgrest') ||
    message.includes('rpc') ||
    message.includes('database') ||
    message.includes('internal server error') ||
    message.includes('minute usage preparation failed')
  ) {
    return fallback;
  }

  const originalMessage = String(error?.message || '');
  const safeMessages = [
    'please sign in again before starting your live.',
    'please sign in before starting a live stream.',
    'your stream title must contain at least 3 characters.',
    'type a category or pick a suggestion.',
  ];

  if (
    safeMessages.some((item) =>
      originalMessage.toLowerCase().startsWith(item)
    )
  ) {
    return originalMessage;
  }

  return fallback;
}

export default function GoLiveScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showAlert } = useAlert();

  const actionInProgressRef = useRef(false);

  const [cameraPermission, requestCameraPermission] =
    useCameraPermissions();

  const [cameraFacing, setCameraFacing] = useState<'front' | 'back'>('front');
  const [cameraKey, setCameraKey] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [screenFocused, setScreenFocused] = useState(true);
  const [cameraError, setCameraError] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [thumbnailAsset, setThumbnailAsset] =
    useState<ImagePicker.ImagePickerAsset | null>(null);

  const [allowRecording, setAllowRecording] = useState(true);
  const [allowGifts, setAllowGifts] = useState(true);
  const [allowChat, setAllowChat] = useState(true);

  const [checkingEligibility, setCheckingEligibility] = useState(true);
  const [ageVerified, setAgeVerified] = useState(false);
  const [eligibilityError, setEligibilityError] = useState('');

  const [activeSession, setActiveSession] =
    useState<ActiveSession | null>(null);

  const [wallet, setWallet] = useState<WalletBalance | null>(null);
  const [walletLoading, setWalletLoading] = useState(true);

  const totalSeconds =
    Number(wallet?.free_seconds || 0) + Number(wallet?.paid_seconds || 0);
  const availableMinutes = Math.floor(totalSeconds / 60);

  useEffect(() => {
    if (!screenFocused || !cameraPermission?.granted) {
      setCameraReady(false);
      setCameraStarting(false);
      return;
    }

    setCameraReady(false);
    setCameraError(false);
    setCameraStarting(true);

    const timeout = setTimeout(() => {
      setCameraStarting((current) => {
        if (!current) return false;
        return true;
      });
    }, 10000);

    return () => clearTimeout(timeout);
  }, [screenFocused, cameraPermission?.granted, cameraFacing, cameraKey]);

  const handleCameraReady = useCallback(() => {
    setCameraReady(true);
    setCameraStarting(false);
    setCameraError(false);
  }, []);

  const handleCameraMountError = useCallback((event: any) => {
    console.warn('ENTSTREAM CAMERA MOUNT ERROR:', event);

    setCameraReady(false);
    setCameraStarting(false);
    setCameraError(true);
  }, []);

  const retryCamera = useCallback(async () => {
    try {
      setCameraReady(false);
      setCameraError(false);
      setCameraStarting(true);

      if (!cameraPermission?.granted) {
        const permission = await requestCameraPermission();

        if (!permission.granted) {
          setCameraStarting(false);
          showAlert({
            type: 'error',
            title: 'Camera Permission Required',
            message:
              'Allow EntStream to use your camera in your phone settings, then try again.',
          });
          return;
        }
      }

      setCameraKey((current) => current + 1);
    } catch (error) {
      console.warn('CAMERA RETRY FAILED:', error);
      setCameraStarting(false);
      setCameraError(true);
    }
  }, [cameraPermission?.granted, requestCameraPermission, showAlert]);

  const findActiveSession = useCallback(
    async (userId: string): Promise<ActiveSession | null> => {
      const { data, error } = await supabase
        .from('live_sessions')
        .select('id, title, room_name')
        .eq('creator_id', userId)
        .eq('status', 'live')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;

      return (data as ActiveSession | null) || null;
    },
    []
  );

  const loadWallet = useCallback(async (userId: string) => {
    setWalletLoading(true);

    try {
      const { data, error } = await supabase
        .from('minute_wallets')
        .select('free_seconds, paid_seconds')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) throw error;

      setWallet(
        data
          ? {
              free_seconds: Number(data.free_seconds || 0),
              paid_seconds: Number(data.paid_seconds || 0),
            }
          : null
      );
    } catch (error) {
      console.warn('WALLET BALANCE CHECK FAILED:', error);
      setWallet(null);
    } finally {
      setWalletLoading(false);
    }
  }, []);

  const loadEligibility = useCallback(
    async (isCurrent: () => boolean = () => true): Promise<EligibilityResult> => {
      if (isCurrent()) {
        setCheckingEligibility(true);
        setEligibilityError('');
      }

      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          throw new Error('Please sign in before starting a live stream.');
        }

        const userId = authData.user.id;

        const [existingLive, profileResult] = await Promise.all([
          findActiveSession(userId),
          supabase
            .from('profiles')
            .select('age_verified')
            .eq('id', userId)
            .maybeSingle(),
        ]);

        if (profileResult.error) throw profileResult.error;

        const currentAgeVerified =
          profileResult.data?.age_verified === true;

        if (isCurrent()) {
          setActiveSession(existingLive);
          if (existingLive?.title) {
            setTitle(existingLive.title);
          }
          setAgeVerified(currentAgeVerified);
          setEligibilityError('');
        }

        void loadWallet(userId);

        return {
          ageVerified: currentAgeVerified,
          error: '',
          activeSession: existingLive,
        };
      } catch (error) {
        console.error('BROADCAST ELIGIBILITY CHECK FAILED:', error);

        const message =
          'We could not check your account right now. Please check your internet connection and try again.';

        if (isCurrent()) {
          setEligibilityError(message);
          setAgeVerified(false);
          setActiveSession(null);
        }

        return {
          ageVerified: false,
          error: message,
          activeSession: null,
        };
      } finally {
        if (isCurrent()) {
          setCheckingEligibility(false);
        }
      }
    },
    [findActiveSession, loadWallet]
  );

  useFocusEffect(
    useCallback(() => {
      let isFocused = true;

      setScreenFocused(true);
      setCameraError(false);
      setCameraReady(false);

      void loadEligibility(() => isFocused);

      return () => {
        isFocused = false;
        setScreenFocused(false);
        setCameraReady(false);
      };
    }, [loadEligibility])
  );

  const ensureCameraPermission = async (): Promise<boolean> => {
    try {
      if (cameraPermission?.granted) return true;

      const permission = await requestCameraPermission();

      if (!permission.granted) {
        showAlert({
          type: 'error',
          title: 'Camera Permission Required',
          message:
            'Allow EntStream to use your camera before starting a broadcast. You can enable camera access in your phone settings.',
        });
        return false;
      }

      setCameraError(false);
      return true;
    } catch (error) {
      console.error('CAMERA PERMISSION ERROR:', error);
      showAlert({
        type: 'error',
        title: 'Camera Unavailable',
        message:
          'We could not access your camera. Please check your phone permissions and try again.',
      });
      return false;
    }
  };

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
    } catch (error) {
      console.error('THUMBNAIL PICKER ERROR:', error);
      Alert.alert(
        'Unable to select image',
        'We could not open your photos. Please try again.'
      );
    }
  };

  const uploadThumbnail = async (): Promise<string | null> => {
    if (!thumbnailAsset) return null;

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      throw new Error('Please sign in again before starting your live.');
    }

    const imageResponse = await fetch(thumbnailAsset.uri);

    if (!imageResponse.ok) {
      throw new Error('Could not read the selected thumbnail.');
    }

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

    const imageBuffer = await imageResponse.arrayBuffer();

    if (!imageBuffer.byteLength) {
      throw new Error('The selected thumbnail is empty.');
    }

    const thumbnailPath = `${authData.user.id}/${Date.now()}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from('stream-thumbnails')
      .upload(thumbnailPath, imageBuffer, {
        contentType: mimeType,
        upsert: true,
      });

    if (uploadError) {
      console.error('THUMBNAIL UPLOAD FAILED:', uploadError);
      throw new Error('Thumbnail upload failed.');
    }

    const { data: publicImage } = supabase.storage
      .from('stream-thumbnails')
      .getPublicUrl(thumbnailPath);

    return publicImage.publicUrl;
  };

  const validateLiveResponse = (data: any) => {
    if (
      !data?.token ||
      !data?.serverUrl ||
      !data?.sessionId ||
      !data?.roomName ||
      !data?.usageId ||
      data?.role !== 'creator'
    ) {
      console.error('LIVEKIT RETURNED INCOMPLETE DATA:', data);
      throw new Error(
        "We couldn't prepare your broadcast. Please try again shortly."
      );
    }
  };

  const handleResumeLive = async () => {
    if (
      !activeSession ||
      checkingEligibility ||
      actionInProgressRef.current
    ) {
      return;
    }

    actionInProgressRef.current = true;
    setCheckingEligibility(true);

    try {
      const cameraReadyForBroadcast = await ensureCameraPermission();
      if (!cameraReadyForBroadcast) return;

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
        const details = await readFunctionError(error);

        console.error('LIVEKIT RESUME FUNCTION ERROR:', {
          message: error.message,
          response: details,
        });

        throw new Error(
          getFriendlyLiveError(
            details,
            "We couldn't reconnect you to your broadcast. Please try again shortly."
          )
        );
      }

      validateLiveResponse(data);

      setLiveSession({
        token: data.token,
        serverUrl: data.serverUrl,
        sessionId: data.sessionId,
        roomName: data.roomName,
        role: 'creator',
        usageId: data.usageId,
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
      console.error('RESUME BROADCAST FAILED:', error);

      showAlert({
        type: 'error',
        title: 'Unable to Resume Live',
        message: getFriendlyLiveError(
          error,
          "We couldn't reconnect you to your existing broadcast. Please try again."
        ),
      });
    } finally {
      actionInProgressRef.current = false;
      setCheckingEligibility(false);
    }
  };

  const handleStartLive = async () => {
    if (checkingEligibility || actionInProgressRef.current) return;

    actionInProgressRef.current = true;
    setCheckingEligibility(true);

    try {
      const cameraReadyForBroadcast = await ensureCameraPermission();
      if (!cameraReadyForBroadcast) return;

      const eligibility = await loadEligibility();

      if (eligibility.error) {
        showAlert({
          type: 'error',
          title: 'Account Check Failed',
          message: eligibility.error,
        });
        return;
      }

      if (eligibility.activeSession) {
        setActiveSession(eligibility.activeSession);
        setTitle(eligibility.activeSession.title || '');

        showAlert({
          type: 'info',
          title: 'You Already Have a Live',
          message:
            'Your broadcast is still active. Resume your existing live session instead of starting another one.',
        });
        return;
      }

      if (!eligibility.ageVerified) {
        router.push('/age-verification');
        return;
      }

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

      const thumbnailUrl = await uploadThumbnail();

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        throw new Error('Please sign in again before starting your live.');
      }

      const latestLive = await findActiveSession(authData.user.id);

      if (latestLive) {
        setActiveSession(latestLive);
        setTitle(latestLive.title || '');

        showAlert({
          type: 'info',
          title: 'You Already Have a Live',
          message:
            'Your existing broadcast is still active. Choose RESUME LIVE to reconnect to it.',
        });
        return;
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
        const details = await readFunctionError(error);

        console.error('LIVEKIT START FUNCTION ERROR:', {
          message: error.message,
          response: details,
        });

        throw new Error(
          getFriendlyLiveError(
            details,
            "We couldn't start your broadcast right now. Your minutes haven't been charged. Please try again shortly."
          )
        );
      }

      validateLiveResponse(data);

      setLiveSession({
        token: data.token,
        serverUrl: data.serverUrl,
        sessionId: data.sessionId,
        roomName: data.roomName,
        role: 'creator',
        usageId: data.usageId,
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
      console.error('START BROADCAST FAILED:', error);

      showAlert({
        type: 'error',
        title: 'Unable to Start Live',
        message: getFriendlyLiveError(
          error,
          "We couldn't start your broadcast right now. Your minutes haven't been charged. Please try again shortly."
        ),
      });
    } finally {
      actionInProgressRef.current = false;
      setCheckingEligibility(false);
    }
  };

  const eligibilityMessage = () => {
    if (checkingEligibility) return 'Checking your account...';
    if (eligibilityError) return eligibilityError;

    if (activeSession) {
      return 'Your broadcast is already active. Resume it to continue.';
    }

    if (!ageVerified) {
      return 'Complete age confirmation before broadcasting.';
    }

    return 'Your account is eligible to broadcast.';
  };

  const eligible = ageVerified && !eligibilityError;

  const requestCamera = async () => {
    await retryCamera();
  };

  const switchCamera = () => {
    setCameraReady(false);
    setCameraStarting(true);
    setCameraError(false);
    setCameraFacing((current) => (current === 'front' ? 'back' : 'front'));
    setCameraKey((current) => current + 1);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* HEADER (matches profile / settings) */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Go Live</Text>

        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.closeBtn}
          accessibilityLabel="Close Go Live"
          hitSlop={12}
        >
          <Feather name="x" size={22} color={COLORS.textPrimary} />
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
          {activeSession && (
            <View style={styles.existingLiveCard}>
              <View style={styles.existingLiveHeader}>
                <View style={styles.liveIndicator}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveIndicatorText}>LIVE NOW</Text>
                </View>
                <Feather name="radio" size={20} color={COLORS.primary} />
              </View>

              <Text style={styles.existingLiveTitle}>
                You already have an active broadcast
              </Text>

              <Text style={styles.existingLiveSubtitle}>
                {activeSession.title || 'Your live broadcast'} is still active.
                Resume this session instead of creating another one.
              </Text>

              <TouchableOpacity
                style={styles.existingResumeButton}
                onPress={handleResumeLive}
                disabled={checkingEligibility}
              >
                <Feather name="play" size={16} color={COLORS.textInverse} />
                <Text style={styles.existingResumeText}>
                  RESUME EXISTING LIVE
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.previewHeader}>
            <View>
              <Text style={styles.sectionTitle}>CAMERA PREVIEW</Text>
              <Text style={styles.sectionSubtitle}>
                Check your camera before going live
              </Text>
            </View>

            <View style={styles.previewStatus}>
              <View
                style={[
                  styles.previewStatusDot,
                  !cameraReady && styles.previewStatusDotWaiting,
                ]}
              />
              <Text
                style={[
                  styles.previewStatusText,
                  !cameraReady && styles.previewStatusTextWaiting,
                ]}
              >
                {cameraReady ? 'READY' : 'PREVIEW'}
              </Text>
            </View>
          </View>

          <View style={styles.cameraBox}>
            {screenFocused && cameraPermission?.granted && !cameraError ? (
              <>
                <CameraView
                  key={`entstream-camera-${cameraKey}`}
                  style={styles.cameraPreview}
                  facing={cameraFacing}
                  onCameraReady={handleCameraReady}
                  onMountError={handleCameraMountError}
                />

                {!cameraReady && (
                  <View style={styles.cameraLoadingOverlay}>
                    <ActivityIndicator
                      size="large"
                      color={COLORS.primary}
                    />
                    <Text style={styles.cameraLoadingTitle}>
                      Starting your camera
                    </Text>
                    <Text style={styles.cameraLoadingText}>
                      Please wait while we connect to your camera.
                    </Text>

                    {cameraStarting && (
                      <TouchableOpacity
                        style={styles.cameraRetryButton}
                        onPress={requestCamera}
                      >
                        <Text style={styles.cameraRetryText}>
                          RESTART CAMERA
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </>
            ) : thumbnailAsset && !cameraError ? (
              <Image
                source={{ uri: thumbnailAsset.uri }}
                style={styles.cameraPreview}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.cameraPlaceholder}>
                <View style={styles.cameraPlaceholderIcon}>
                  <Feather name="video" size={28} color={COLORS.primary} />
                </View>

                <Text style={styles.cameraPlaceholderTitle}>
                  {cameraError ? 'Camera unavailable' : 'Enable your camera'}
                </Text>

                <Text style={styles.cameraPlaceholderText}>
                  {cameraError
                    ? 'The camera could not start. Try restarting the preview.'
                    : 'Allow camera access to see yourself before broadcasting.'}
                </Text>

                <TouchableOpacity
                  style={styles.permissionButton}
                  onPress={requestCamera}
                >
                  <Text style={styles.permissionButtonText}>
                    {cameraError ? 'RETRY CAMERA' : 'ENABLE CAMERA'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {cameraReady && screenFocused && (
              <View style={styles.cameraTopLabel}>
                <View style={styles.cameraLiveDot} />
                <Text style={styles.cameraTopLabelText}>CAMERA READY</Text>
              </View>
            )}

            {cameraReady && screenFocused && (
              <TouchableOpacity
                style={styles.flipButton}
                onPress={switchCamera}
                accessibilityLabel="Switch camera"
              >
                <Feather name="refresh-cw" size={18} color={COLORS.textPrimary} />
              </TouchableOpacity>
            )}

            <View pointerEvents="none" style={styles.cameraBottom}>
              <Text style={styles.cameraBottomTitle}>
                {title.trim() || 'Your live broadcast'}
              </Text>
              <Text style={styles.cameraBottomSubtitle}>
                {category.trim() || 'Choose a category'}
              </Text>
            </View>
          </View>

          <View style={styles.thumbnailRow}>
            <View style={styles.thumbnailInfo}>
              {thumbnailAsset ? (
                <Image
                  source={{ uri: thumbnailAsset.uri }}
                  style={styles.thumbnailSmall}
                />
              ) : (
                <View style={styles.thumbnailSmallPlaceholder}>
                  <Feather name="image" size={17} color={COLORS.primary} />
                </View>
              )}

              <View style={{ flex: 1 }}>
                <Text style={styles.thumbnailTitle}>Live thumbnail</Text>
                <Text style={styles.thumbnailSubtitle}>
                  Optional image shown to viewers
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.thumbnailButton}
              onPress={pickThumbnail}
            >
              <Text style={styles.thumbnailButtonText}>
                {thumbnailAsset ? 'CHANGE' : 'ADD'}
              </Text>
            </TouchableOpacity>
          </View>

          {thumbnailAsset && (
            <TouchableOpacity
              onPress={() => setThumbnailAsset(null)}
              style={styles.removeThumbnail}
            >
              <Feather name="trash-2" size={13} color={COLORS.textTertiary} />
              <Text style={styles.removeThumbnailText}>
                Remove thumbnail
              </Text>
            </TouchableOpacity>
          )}

          <Text style={styles.label}>STREAM TITLE</Text>

          <TextInput
            style={styles.input}
            placeholder="What's your stream about?"
            placeholderTextColor={COLORS.textTertiary}
            value={title}
            onChangeText={setTitle}
            maxLength={60}
          />

          <Text style={styles.hint}>{title.length}/60 characters</Text>

          <Text style={styles.label}>CATEGORY</Text>

          <TextInput
            style={styles.input}
            placeholder="Enter a category"
            placeholderTextColor={COLORS.textTertiary}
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
                <Text
                  style={[
                    styles.chipText,
                    category === item && styles.chipTextActive,
                  ]}
                >
                  {item}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.balanceCard}>
            <View style={styles.balanceIcon}>
              <Feather name="clock" size={19} color={COLORS.primary} />
            </View>

            <View style={{ flex: 1 }}>
              <Text style={styles.balanceLabel}>YOUR AVAILABLE MINUTES</Text>

              {walletLoading ? (
                <ActivityIndicator
                  size="small"
                  color={COLORS.primary}
                  style={{
                    alignSelf: 'flex-start',
                    marginTop: 6,
                  }}
                />
              ) : wallet ? (
                <>
                  <Text style={styles.balanceValue}>
                    {availableMinutes}
                    <Text style={styles.balanceUnit}> min</Text>
                  </Text>
                  <Text style={styles.balanceDescription}>
                    Shared balance for watching and broadcasting
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.balanceUnavailable}>
                    Balance unavailable
                  </Text>
                  <Text style={styles.balanceDescription}>
                    Your balance will be checked when you start broadcasting.
                  </Text>
                </>
              )}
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
                <Text style={styles.toggleSubtitle}>
                  Allow this session to be recorded
                </Text>
              </View>
              <Switch
                value={allowRecording}
                onValueChange={setAllowRecording}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor={COLORS.textPrimary}
              />
            </View>

            <View style={styles.toggleDivider} />

            <View style={styles.toggleRow}>
              <View style={styles.toggleIcon}>
                <Feather name="gift" size={16} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleTitle}>Allow Gifts & Tips</Text>
                <Text style={styles.toggleSubtitle}>
                  Let viewers support your session
                </Text>
              </View>
              <Switch
                value={allowGifts}
                onValueChange={setAllowGifts}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor={COLORS.textPrimary}
              />
            </View>

            <View style={styles.toggleDivider} />

            <View style={styles.toggleRow}>
              <View style={styles.toggleIcon}>
                <Feather name="message-circle" size={16} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleTitle}>Allow Chat</Text>
                <Text style={styles.toggleSubtitle}>
                  Let viewers participate in chat
                </Text>
              </View>
              <Switch
                value={allowChat}
                onValueChange={setAllowChat}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor={COLORS.textPrimary}
              />
            </View>
          </View>

          <View style={styles.eligibilityCard}>
            <View style={styles.eligibilityHeader}>
              <Feather
                name={eligible ? 'shield' : 'shield-off'}
                size={17}
                color={eligible ? COLORS.success || '#35C98A' : COLORS.primary}
              />

              <Text style={styles.eligibilityTitle}>
                BROADCAST ELIGIBILITY
              </Text>

              <TouchableOpacity
                onPress={() => void loadEligibility()}
                style={styles.refreshButton}
                disabled={checkingEligibility}
              >
                <Feather
                  name="refresh-cw"
                  size={15}
                  color={COLORS.textTertiary}
                />
              </TouchableOpacity>
            </View>

            {checkingEligibility ? (
              <ActivityIndicator
                color={COLORS.primary}
                style={{
                  marginTop: 12,
                  alignSelf: 'flex-start',
                }}
              />
            ) : (
              <>
                <Text style={styles.eligibilityMessage}>
                  {eligibilityMessage()}
                </Text>

                {eligibilityError ? (
                  <TouchableOpacity onPress={() => void loadEligibility()}>
                    <Text style={styles.actionLink}>Try again</Text>
                  </TouchableOpacity>
                ) : !ageVerified && !activeSession ? (
                  <TouchableOpacity
                    onPress={() => router.push('/age-verification')}
                  >
                    <Text style={styles.actionLink}>
                      Complete age confirmation
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}
          </View>

          <View style={{ height: 115 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, 18) },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.startBtn,
            ((!activeSession && !eligible) || checkingEligibility) &&
              styles.disabledButton,
          ]}
          onPress={activeSession ? handleResumeLive : handleStartLive}
          disabled={checkingEligibility || (!activeSession && !eligible)}
          activeOpacity={0.85}
        >
          <LinearGradient
            colors={[COLORS.primary, COLORS.primary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.startBtnGradient}
          >
            {checkingEligibility ? (
              <ActivityIndicator color={COLORS.textInverse} />
            ) : (
              <>
                <Feather
                  name={activeSession ? 'radio' : 'video'}
                  size={17}
                  color={COLORS.textInverse}
                />
                <Text style={styles.startBtnText}>
                  {activeSession
                    ? 'RESUME LIVE'
                    : eligible
                      ? 'START LIVE'
                      : 'AGE VERIFICATION REQUIRED'}
                </Text>
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>

        <Text style={styles.footerHint}>
          {activeSession
            ? 'Continue your existing broadcast'
            : 'Your broadcast starts when you connect'}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.md,
  },
  headerTitle: {
    ...TYPOGRAPHY.h2,
    fontSize: 22,
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  scrollContent: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.xs,
  },

  existingLiveCard: {
    padding: SPACING.md,
    marginBottom: SPACING.lg,
    borderRadius: RADIUS.lg,
    backgroundColor: `${COLORS.primary}12`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}38`,
  },
  existingLiveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: `${COLORS.danger}18`,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: 20,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.danger,
  },
  liveIndicatorText: {
    color: COLORS.danger,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  existingLiveTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '900',
  },
  existingLiveSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 17,
    marginTop: 7,
  },
  existingResumeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: SPACING.sm,
    marginTop: SPACING.md,
  },
  existingResumeText: {
    color: COLORS.textInverse,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.7,
  },

  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  sectionSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 4,
  },
  previewStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: `${COLORS.success || '#35C98A'}18`,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 6,
    borderRadius: 20,
  },
  previewStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 4,
    backgroundColor: COLORS.success || '#35C98A',
  },
  previewStatusDotWaiting: {
    backgroundColor: COLORS.primary,
  },
  previewStatusText: {
    color: COLORS.success || '#35C98A',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  previewStatusTextWaiting: {
    color: COLORS.primary,
  },

  cameraBox: {
    width: '100%',
    aspectRatio: 16 / 10,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.sm,
    position: 'relative',
  },
  cameraPreview: {
    width: '100%',
    height: '100%',
  },
  cameraLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    backgroundColor: 'rgba(8,9,11,0.88)',
  },
  cameraLoadingTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '800',
    marginTop: SPACING.sm,
  },
  cameraLoadingText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 230,
  },
  cameraRetryButton: {
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
    backgroundColor: `${COLORS.primary}28`,
  },
  cameraRetryText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '900',
  },
  cameraPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  cameraPlaceholderIcon: {
    width: 54,
    height: 54,
    borderRadius: RADIUS.lg,
    backgroundColor: `${COLORS.primary}22`,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  cameraPlaceholderTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  cameraPlaceholderText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 230,
  },
  permissionButton: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
  },
  permissionButtonText: {
    color: COLORS.textInverse,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  cameraTopLabel: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: SPACING.xs,
    paddingVertical: 7,
    borderRadius: 20,
  },
  cameraLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 4,
    backgroundColor: COLORS.success || '#35C98A',
  },
  cameraTopLabelText: {
    color: COLORS.textPrimary,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  flipButton: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 38,
    height: 38,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.sm,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  cameraBottomTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '800',
  },
  cameraBottomSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 3,
  },

  thumbnailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 5,
  },
  thumbnailInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flex: 1,
  },
  thumbnailSmall: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.sm,
  },
  thumbnailSmallPlaceholder: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.sm,
    backgroundColor: `${COLORS.primary}22`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnailTitle: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '800',
  },
  thumbnailSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 9,
    marginTop: 4,
  },
  thumbnailButton: {
    backgroundColor: `${COLORS.primary}22`,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
  },
  thumbnailButtonText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '900',
  },
  removeThumbnail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-end',
    paddingVertical: 7,
    marginBottom: 3,
  },
  removeThumbnailText: {
    color: COLORS.textTertiary,
    fontSize: 10,
  },

  label: {
    color: COLORS.textTertiary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 7,
    marginTop: SPACING.md,
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    color: COLORS.textPrimary,
    fontSize: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hint: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 5,
  },
  suggestLabel: {
    color: COLORS.textTertiary,
    fontSize: 10,
    fontWeight: '700',
    marginTop: SPACING.sm,
    marginBottom: SPACING.xs,
    letterSpacing: 0.6,
  },
  chipsRow: {
    gap: 7,
    paddingBottom: 5,
  },
  chip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: {
    backgroundColor: `${COLORS.primary}22`,
    borderColor: COLORS.primary,
  },
  chipText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  chipTextActive: {
    color: COLORS.primary,
    fontWeight: '800',
  },

  balanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    marginTop: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}14`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}38`,
  },
  balanceIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}22`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  balanceValue: {
    color: COLORS.primary,
    fontSize: 25,
    fontWeight: '900',
    marginTop: 2,
  },
  balanceUnit: {
    fontSize: 13,
    fontWeight: '700',
  },
  balanceDescription: {
    color: COLORS.textSecondary,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 3,
  },
  balanceUnavailable: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 6,
  },

  settingsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
  },
  toggleIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    backgroundColor: `${COLORS.primary}22`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleTitle: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  toggleSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 3,
  },
  toggleDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: 44,
  },

  eligibilityCard: {
    marginTop: SPACING.lg,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  eligibilityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  eligibilityTitle: {
    flex: 1,
    color: COLORS.textTertiary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  refreshButton: {
    padding: 5,
  },
  eligibilityMessage: {
    color: COLORS.textPrimary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: SPACING.sm,
  },
  actionLink: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '800',
    marginTop: SPACING.sm,
  },

  footer: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.sm,
    paddingBottom: 18,
    backgroundColor: COLORS.background,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  startBtn: {
    borderRadius: RADIUS.md,
    overflow: 'hidden',
  },
  disabledButton: {
    opacity: 0.55,
  },
  startBtnGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.md,
  },
  startBtnText: {
    color: COLORS.textInverse,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  footerHint: {
    color: COLORS.textTertiary,
    textAlign: 'center',
    fontSize: 9,
    marginTop: SPACING.xs,
  },
});
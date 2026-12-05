import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useMemo,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
  Dimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { VideoView, useVideoPlayer } from 'expo-video';
import { supabase } from '../../lib/supabase';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../../theme';
import ScreenState from '../../components/ui/ScreenState';
import Avatar from '../../components/ui/Avatar';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

type Conversation = {
  conversation_id: string;
  other_user_id: string;
  display_name: string;
  username: string;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
};

type Person = {
  user_id: string;
  display_name: string;
  username: string;
};

type DirectMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  media_url?: string | null;
  created_at: string;
  read_at: string | null;
};

function formatTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  if (date.toDateString() === new Date().toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function getParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value || '';
}

function getExtensionAndType(mimeType?: string | null, uri?: string) {
  const mime = mimeType?.toLowerCase();
  if (mime === 'image/png') return { ext: 'png', type: 'image', mime: 'image/png' };
  if (mime === 'image/webp') return { ext: 'webp', type: 'image', mime: 'image/webp' };
  if (mime === 'image/heic' || mime === 'image/heif') return { ext: 'heic', type: 'image', mime: 'image/heic' };
  if (mime?.includes('video')) return { ext: 'mp4', type: 'video', mime: 'video/mp4' };

  const name = uri || '';
  if (name.match(/\.(mp4|mov|webm|mkv)(?:\?|$)/i)) {
    const match = name.match(/\.(mp4|mov|webm|mkv)(?:\?|$)/i);
    return { ext: match ? match[1] : 'mp4', type: 'video', mime: 'video/mp4' };
  }
  if (name.match(/\.png(?:\?|$)/i)) return { ext: 'png', type: 'image', mime: 'image/png' };
  if (name.match(/\.webp(?:\?|$)/i)) return { ext: 'webp', type: 'image', mime: 'image/webp' };

  return { ext: 'jpg', type: 'image', mime: 'image/jpeg' };
}

function FullScreenVideo({ url, isActive }: { url: string; isActive: boolean }) {
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.muted = false;
    if (isActive) p.play();
  });

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="contain"
      nativeControls
    />
  );
}

// MEDIA VIEWER SLIDER
function MediaViewer({
  mediaList,
  initialIndex,
  onClose,
  insetsTop,
}: {
  mediaList: DirectMessage[];
  initialIndex: number;
  onClose: () => void;
  insetsTop: number;
}) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  return (
    <View style={styles.fullscreenViewerRoot}>
      <FlatList
        data={mediaList}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={initialIndex}
        getItemLayout={(_, index) => ({
          length: SCREEN_WIDTH,
          offset: SCREEN_WIDTH * index,
          index,
        })}
        onMomentumScrollEnd={(e) => {
          const newIndex = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
          setCurrentIndex(newIndex);
        }}
        renderItem={({ item, index }) => {
          const isVideo =
            item.body === '🎥 Video' ||
            item.media_url?.match(/\.(mp4|mov|webm|mkv)/i);
          
          return (
            <View style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}>
              {isVideo ? (
                <FullScreenVideo url={item.media_url!} isActive={index === currentIndex} />
              ) : (
                <Image
                  source={{ uri: item.media_url! }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="contain"
                />
              )}
            </View>
          );
        }}
      />

      {/* Header overlay with counter and close button */}
      <View style={[styles.viewerHeaderOverlay, { top: insetsTop + 12 }]}>
        <Pressable
          style={styles.fullscreenCloseBtn}
          onPress={onClose}
          hitSlop={20}
        >
          <Feather name="x" size={24} color="#FFF" />
        </Pressable>
        
        {mediaList.length > 1 && (
          <View style={styles.viewerCounter}>
            <Text style={styles.viewerCounterText}>
              {currentIndex + 1} / {mediaList.length}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

export default function MessagesScreen() {
  const params = useLocalSearchParams<{
    recipientId?: string | string[];
    recipientName?: string | string[];
    recipientUsername?: string | string[];
  }>();
  const insets = useSafeAreaInsets();

  const recipientId = getParam(params.recipientId);
  const recipientName = getParam(params.recipientName);
  const recipientUsername = getParam(params.recipientUsername);

  const [userId, setUserId] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [messageText, setMessageText] = useState('');
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [error, setError] = useState('');

  // Full-screen viewer state
  const [viewingMedia, setViewingMedia] = useState<{ initialIndex: number } | null>(null);

  // Extract only media messages for the gallery
  const mediaList = useMemo(() => {
    return messages.filter((m) => !!m.media_url);
  }, [messages]);

  const listRef = useRef<FlatList<DirectMessage>>(null);
  const handledRecipientRef = useRef('');
  const selectedConversationIdRef = useRef<string | null>(null);

  const loadInboxRef = useRef<() => Promise<void>>(async () => {});
  const loadMessagesRef = useRef<(conversationId: string) => Promise<void>>(async () => {});

  selectedConversationIdRef.current = selected?.conversation_id ?? null;

  const loadInbox = useCallback(async () => {
    const { data, error: requestError } = await supabase.rpc('list_direct_conversations');
    if (requestError) {
      setError('Unable to load your conversations. Please try again.');
      return;
    }
    setError('');
    setConversations((data || []) as Conversation[]);
  }, []);

  const loadMessages = useCallback(
    async (conversationId: string) => {
      const { data, error: requestError } = await supabase
        .from('direct_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
        .limit(200);

      if (requestError) {
        setError('Unable to load messages. Please try again.');
        return;
      }

      setMessages((data || []) as DirectMessage[]);

      await supabase.rpc('mark_direct_messages_read', {
        target_conversation_id: conversationId,
      });

      await loadInbox();
    },
    [loadInbox]
  );

  loadInboxRef.current = loadInbox;
  loadMessagesRef.current = loadMessages;

  const startDirectConversation = useCallback(
    async (person: Person) => {
      if (!person.user_id || person.user_id === userId) return;

      setSearching(true);
      setError('');

      const { data, error: createError } = await supabase.rpc('create_direct_conversation', {
        other_user_id: person.user_id,
      });

      setSearching(false);

      if (createError || !data) {
        setError('Could not open this conversation. Please try again.');
        return;
      }

      const conversationId =
        typeof data === 'string' ? data : (data as any).conversation_id || (data as any).id || '';

      if (!conversationId) {
        setError('Could not open this conversation. Please try again.');
        return;
      }

      const conversation: Conversation = {
        conversation_id: String(conversationId),
        other_user_id: person.user_id,
        display_name: person.display_name || 'EntStream member',
        username: person.username || '',
        last_message: null,
        last_message_at: null,
        unread_count: 0,
      };

      setSelected(conversation);
      setMessages([]);
      setMessageText('');
      setSearch('');
      setPeople([]);
      setError('');

      await loadMessages(conversation.conversation_id);
      await loadInbox();
    },
    [userId, loadMessages, loadInbox]
  );

  useEffect(() => {
    let active = true;
    const initialise = async () => {
      const { data, error: authError } = await supabase.auth.getUser();
      if (!active) return;

      if (authError || !data.user) {
        setError('Sign in to use EntStream messages.');
        setLoading(false);
        return;
      }

      setUserId(data.user.id);
      await loadInbox();
      if (active) setLoading(false);
    };

    void initialise();
    return () => {
      active = false;
    };
  }, [loadInbox]);

  useEffect(() => {
    if (!userId || !recipientId || loading) return;
    if (recipientId === userId) return;

    const requestKey = `${recipientId}`;
    if (handledRecipientRef.current === requestKey) return;

    handledRecipientRef.current = requestKey;

    void startDirectConversation({
      user_id: recipientId,
      display_name: recipientName || 'EntStream member',
      username: recipientUsername || '',
    });
  }, [userId, recipientId, recipientName, recipientUsername, loading, startDirectConversation]);

  useFocusEffect(
    useCallback(() => {
      if (userId) void loadInbox();
    }, [userId, loadInbox])
  );

  useEffect(() => {
    if (!userId) return;
    let active = true;

    const channelName = `entstream-inbox-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, () => {
        if (!active) return;
        void loadInboxRef.current();
        const conversationId = selectedConversationIdRef.current;
        if (conversationId) void loadMessagesRef.current(conversationId);
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) {
      setPeople([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);

    const timer = setTimeout(async () => {
      const { data, error: searchError } = await supabase.rpc('search_entstream_users', {
        search_text: term,
      });

      if (cancelled) return;

      if (searchError) {
        setError('Unable to search members. Please try again.');
        setPeople([]);
      } else {
        setError('');
        setPeople((data || []) as Person[]);
      }
      setSearching(false);
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search]);

  const openConversation = async (conversation: Conversation) => {
    setSelected(conversation);
    setMessages([]);
    setSearch('');
    setPeople([]);
    setError('');
    await loadMessages(conversation.conversation_id);
  };

  const sendMessage = async () => {
    const body = messageText.trim();
    if (!body || !selected || !userId || sending) return;

    if (body.length > 4000) {
      setError('Messages cannot exceed 4,000 characters.');
      return;
    }

    setSending(true);
    setError('');

    const { error: sendError } = await supabase.from('direct_messages').insert({
      conversation_id: selected.conversation_id,
      sender_id: userId,
      body,
    });

    setSending(false);

    if (sendError) {
      setError('Your message could not be sent. Please try again.');
      return;
    }

    setMessageText('');
    await loadMessages(selected.conversation_id);
    await loadInbox();

    setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const pickAndSendMedia = async () => {
    if (!selected || !userId || uploadingMedia) return;

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Permission required',
        'Allow EntStream to access your photos and videos to send media.'
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsEditing: false,
      quality: 1,
      videoMaxDuration: 0,
    });

    if (result.canceled || !result.assets?.length) return;

    const asset = result.assets[0];

    setUploadingMedia(true);
    setError('');

    const { ext, type, mime } = getExtensionAndType(asset.mimeType, asset.uri);
    const filePath = `${userId}/chat-${Date.now()}.${ext}`;
    const displayBody = type === 'video' ? '🎥 Video' : '📷 Photo';

    try {
      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();

      if (!arrayBuffer.byteLength) {
        throw new Error('The selected file could not be read.');
      }

      const { error: uploadError } = await supabase.storage
        .from('profile-media')
        .upload(filePath, arrayBuffer, {
          contentType: mime,
          upsert: false,
          cacheControl: '3600',
        });

      if (uploadError) {
        throw new Error('Could not upload the file. Please try again.');
      }

      const { data: publicData } = supabase.storage
        .from('profile-media')
        .getPublicUrl(filePath);

      const mediaUrl = publicData?.publicUrl;

      if (!mediaUrl) {
        throw new Error('Could not generate a public URL for the file.');
      }

      const { error: sendError } = await supabase.from('direct_messages').insert({
        conversation_id: selected.conversation_id,
        sender_id: userId,
        body: displayBody,
        media_url: mediaUrl,
      });

      if (sendError) {
        throw new Error('Your file uploaded but could not be sent. Please try again.');
      }

      await loadMessages(selected.conversation_id);
      await loadInbox();

      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 100);
    } catch (err: any) {
      console.error('[EntStream Chat] Media send failed:', err);
      setError(err?.message || 'Could not send media. Please try again.');

      void supabase.storage.from('profile-media').remove([filePath]).catch(() => {});
    } finally {
      setUploadingMedia(false);
    }
  };

  const goBack = () => {
    setSelected(null);
    setMessages([]);
    setMessageText('');
    setError('');
    void loadInbox();
  };

  const renderConversation = ({ item }: { item: Conversation }) => {
    const previewText =
      item.last_message === '📷 Photo' || item.last_message === '🎥 Video'
        ? item.last_message
        : item.last_message || 'Start a conversation';

    return (
      <Pressable
        style={({ pressed }) => [styles.conversationRow, pressed && styles.pressed]}
        onPress={() => openConversation(item)}
      >
        <Avatar name={item.display_name} size={50} />
        <View style={styles.conversationInfo}>
          <View style={styles.nameLine}>
            <Text style={styles.personName} numberOfLines={1}>
              {item.display_name}
            </Text>
            <Text style={styles.timeText}>{formatTime(item.last_message_at)}</Text>
          </View>
          <View style={styles.previewLine}>
            <Text style={styles.messagePreview} numberOfLines={1}>
              {previewText}
            </Text>
            {Number(item.unread_count) > 0 && (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadText}>
                  {Number(item.unread_count) > 99 ? '99+' : item.unread_count}
                </Text>
              </View>
            )}
          </View>
          {item.username ? (
            <Text style={styles.usernameText} numberOfLines={1}>
              @{item.username}
            </Text>
          ) : null}
        </View>
        <Feather name="chevron-right" size={17} color={COLORS.textTertiary} />
      </Pressable>
    );
  };

  const renderPerson = ({ item }: { item: Person }) => (
    <Pressable
      style={({ pressed }) => [styles.personRow, pressed && styles.pressed]}
      onPress={() => void startDirectConversation(item)}
    >
      <Avatar name={item.display_name} size={50} />
      <View style={styles.conversationInfo}>
        <Text style={styles.personName} numberOfLines={1}>
          {item.display_name}
        </Text>
        <Text style={styles.usernameText} numberOfLines={1}>
          {item.username ? `@${item.username}` : 'EntStream member'}
        </Text>
      </View>
      <View style={styles.messageAction}>
        <Feather name="message-circle" size={16} color={COLORS.primary} />
      </View>
    </Pressable>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingScreen} edges={['top']}>
        <ActivityIndicator color={COLORS.primary} size="large" />
        <Text style={styles.loadingText}>Opening your messages...</Text>
      </SafeAreaView>
    );
  }

  // CHAT THREAD VIEW
  if (selected) {
    if (viewingMedia) {
      return (
        <MediaViewer
          mediaList={mediaList}
          initialIndex={viewingMedia.initialIndex}
          onClose={() => setViewingMedia(null)}
          insetsTop={insets.top}
        />
      );
    }

    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
        >
          <View style={styles.threadHeader}>
            <Pressable onPress={goBack} style={styles.backButton} hitSlop={8}>
              <Feather name="arrow-left" size={20} color={COLORS.textPrimary} />
            </Pressable>
            <Avatar name={selected.display_name} size={38} />
            <View style={styles.threadIdentity}>
              <Text style={styles.threadName} numberOfLines={1}>
                {selected.display_name}
              </Text>
              <Text style={styles.threadStatus}>EntStream member</Text>
            </View>
            <View style={styles.secureIcon}>
              <Feather name="lock" size={14} color={COLORS.success} />
            </View>
          </View>

          {error ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.messageList}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            ListEmptyComponent={
              <ScreenState
                icon="message-circle"
                title="Start the conversation"
                message={`Send a message to ${selected.display_name}.`}
              />
            }
            renderItem={({ item }) => {
              const mine = item.sender_id === userId;
              const hasMedia = !!item.media_url;
              const isVideo =
                item.body === '🎥 Video' ||
                item.media_url?.match(/\.(mp4|mov|webm|mkv)/i);
              
              const hasText =
                item.body &&
                item.body.trim().length > 0 &&
                !(hasMedia && (item.body === '📷 Photo' || item.body === '🎥 Video'));

              // Find this message's index in the media-only list
              const mediaIndex = mediaList.findIndex((m) => m.id === item.id);

              return (
                <View style={[styles.messageLine, mine ? styles.myLine : styles.theirLine]}>
                  <View style={[styles.bubble, mine ? styles.myBubble : styles.theirBubble, hasMedia && styles.mediaBubble]}>
                    
                    {hasMedia && (
                      <Pressable
                        onPress={() => {
                          if (mediaIndex >= 0) {
                            setViewingMedia({ initialIndex: mediaIndex });
                          }
                        }}
                        style={styles.mediaWrapper}
                      >
                        {isVideo ? (
                          <View style={styles.videoThumbnail}>
                            <Feather name="play-circle" size={44} color="#FFF" />
                          </View>
                        ) : (
                          <Image
                            source={{ uri: item.media_url! }}
                            style={styles.chatMedia}
                            resizeMode="cover"
                          />
                        )}
                      </Pressable>
                    )}

                    {(hasText || !hasMedia) && (
                      <Text
                        style={[
                          styles.bubbleText,
                          mine && styles.myBubbleText,
                          hasMedia && { marginTop: SPACING.xs, paddingHorizontal: SPACING.xs },
                        ]}
                      >
                        {item.body}
                      </Text>
                    )}
                    
                    <View style={[styles.bubbleFooter, hasMedia && { paddingHorizontal: SPACING.xs }]}>
                      <Text style={[styles.bubbleTime, mine && styles.myBubbleTime]}>
                        {formatTime(item.created_at)}
                      </Text>
                      {mine && (
                        <Feather
                          name={item.read_at ? 'check-circle' : 'check'}
                          size={10}
                          color="rgba(255,255,255,0.7)"
                        />
                      )}
                    </View>
                  </View>
                </View>
              );
            }}
          />

          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, SPACING.sm) }]}>
            <Pressable
              onPress={pickAndSendMedia}
              disabled={uploadingMedia || sending}
              style={styles.attachButton}
            >
              {uploadingMedia ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Feather name="camera" size={20} color={COLORS.textSecondary} />
              )}
            </Pressable>

            <TextInput
              value={messageText}
              onChangeText={setMessageText}
              placeholder="Message..."
              placeholderTextColor={COLORS.textTertiary}
              style={styles.composerInput}
              multiline
              maxLength={4000}
            />

            <Pressable
              onPress={sendMessage}
              disabled={!messageText.trim() || sending}
              style={[styles.sendButton, (!messageText.trim() || sending) && styles.sendDisabled]}
            >
              {sending ? (
                <ActivityIndicator color={COLORS.textInverse} size="small" />
              ) : (
                <Feather name="send" size={17} color={COLORS.textInverse} />
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  const searchingPeople = search.trim().length >= 2;
  const visibleConversations =
    inboxFilter === 'unread'
      ? conversations.filter((item) => Number(item.unread_count) > 0)
      : conversations;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.heading}>Messages</Text>
        <Text style={styles.headerSubtitle}>Your private conversations</Text>
      </View>

      <View style={styles.searchBox}>
        <Feather name="search" size={18} color={COLORS.textTertiary} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Find people by name or username"
          placeholderTextColor={COLORS.textTertiary}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} hitSlop={10}>
            <Feather name="x-circle" size={17} color={COLORS.textTertiary} />
          </Pressable>
        )}
      </View>

      {!searchingPeople && (
        <View style={styles.filterRow}>
          <Pressable
            onPress={() => setInboxFilter('all')}
            style={[styles.filterChip, inboxFilter === 'all' && styles.filterChipActive]}
          >
            <Text style={[styles.filterText, inboxFilter === 'all' && styles.filterTextActive]}>
              All messages
            </Text>
            <Text style={[styles.filterCount, inboxFilter === 'all' && styles.filterCountActive]}>
              {conversations.length}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setInboxFilter('unread')}
            style={[styles.filterChip, inboxFilter === 'unread' && styles.filterChipActive]}
          >
            <Text style={[styles.filterText, inboxFilter === 'unread' && styles.filterTextActive]}>
              Unread
            </Text>
            <Text style={[styles.filterCount, inboxFilter === 'unread' && styles.filterCountActive]}>
              {conversations.reduce((total, item) => total + Number(item.unread_count || 0), 0)}
            </Text>
          </Pressable>
        </View>
      )}

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {searchingPeople ? (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Find members</Text>
          </View>
          {searching ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginTop: 25 }} />
          ) : (
            <FlatList
              data={people}
              keyExtractor={(item) => item.user_id}
              renderItem={renderPerson}
              contentContainerStyle={styles.peopleList}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <ScreenState
                  icon="users"
                  title="No members found"
                  message="Try another name or username."
                />
              }
            />
          )}
        </>
      ) : (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {inboxFilter === 'unread' ? 'Unread messages' : 'Your conversations'}
            </Text>
            <Pressable onPress={() => void loadInbox()} style={styles.refreshButton}>
              <Feather name="refresh-cw" size={15} color={COLORS.primary} />
            </Pressable>
          </View>

          <FlatList
            data={visibleConversations}
            keyExtractor={(item) => item.conversation_id}
            renderItem={renderConversation}
            contentContainerStyle={styles.inboxList}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await loadInbox();
                  setRefreshing(false);
                }}
                tintColor={COLORS.primary}
                colors={[COLORS.primary]}
              />
            }
            ListEmptyComponent={
              <ScreenState
                icon={inboxFilter === 'unread' ? 'check-circle' : 'message-square'}
                title={inboxFilter === 'unread' ? "You're all caught up" : 'Your inbox is waiting'}
                message={
                  inboxFilter === 'unread'
                    ? "You don't have any unread conversations."
                    : 'Search for someone by name or username to start a private conversation.'
                }
              />
            }
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: COLORS.background },
  loadingScreen: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: { ...TYPOGRAPHY.caption, color: COLORS.textSecondary, marginTop: SPACING.sm },
  header: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
  },
  heading: {
    ...TYPOGRAPHY.h2,
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    marginTop: 4,
  },
  searchBox: {
    height: 48,
    marginHorizontal: SCREEN.paddingX,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  searchInput: { flex: 1, ...TYPOGRAPHY.bodySm, color: COLORS.textPrimary, height: '100%' },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.md,
    gap: SPACING.sm,
  },
  filterChip: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  filterChipActive: {
    backgroundColor: COLORS.primaryMuted,
    borderColor: COLORS.primaryBorder,
  },
  filterText: { ...TYPOGRAPHY.label, color: COLORS.textSecondary },
  filterTextActive: { color: COLORS.textPrimary },
  filterCount: { ...TYPOGRAPHY.caption, color: COLORS.textTertiary },
  filterCountActive: { color: COLORS.primary },
  sectionHeader: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { ...TYPOGRAPHY.h3, color: COLORS.textPrimary },
  refreshButton: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inboxList: { paddingHorizontal: SCREEN.paddingX, paddingBottom: SPACING.xl, flexGrow: 1 },
  peopleList: { paddingHorizontal: SCREEN.paddingX, paddingBottom: SPACING.xl },
  conversationRow: {
    minHeight: 82,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  personRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  conversationInfo: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  personName: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textPrimary,
    fontWeight: '700',
    flexShrink: 1,
  },
  timeText: { ...TYPOGRAPHY.caption, color: COLORS.textTertiary, marginLeft: SPACING.xs, flexShrink: 0 },
  previewLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  messagePreview: { ...TYPOGRAPHY.caption, color: COLORS.textSecondary, flex: 1 },
  usernameText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textTertiary,
    marginTop: 2,
    flexShrink: 1,
  },
  unreadBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 5,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: SPACING.xs,
    flexShrink: 0,
  },
  unreadText: { ...TYPOGRAPHY.caption, color: COLORS.textPrimary, fontWeight: '900' },
  messageAction: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  errorBanner: {
    marginHorizontal: SCREEN.paddingX,
    marginTop: SPACING.sm,
    backgroundColor: COLORS.dangerMuted,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
  },
  errorText: { ...TYPOGRAPHY.caption, color: COLORS.danger, lineHeight: 16 },
  pressed: { opacity: 0.7 },
  threadHeader: {
    minHeight: 64,
    paddingHorizontal: SCREEN.paddingX,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    backgroundColor: COLORS.background,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -8,
  },
  threadIdentity: { flex: 1, minWidth: 0 },
  threadName: { ...TYPOGRAPHY.h3, color: COLORS.textPrimary, fontWeight: '700' },
  threadStatus: { ...TYPOGRAPHY.caption, color: COLORS.success, marginTop: 2 },
  secureIcon: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.successMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageList: {
    padding: SPACING.md,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  messageLine: { width: '100%', marginVertical: 3, flexDirection: 'row' },
  myLine: { justifyContent: 'flex-end' },
  theirLine: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: SPACING.sm,
    paddingTop: 8,
    paddingBottom: 6,
    borderRadius: 20,
  },
  myBubble: {
    backgroundColor: COLORS.surfaceRaised,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderBottomRightRadius: 4,
  },
  theirBubble: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderBottomLeftRadius: 4,
  },
  mediaBubble: {
    paddingHorizontal: 4,
    paddingTop: 4,
    paddingBottom: 6,
    overflow: 'hidden',
  },
  bubbleText: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    lineHeight: 20,
    paddingHorizontal: 4,
  },
  myBubbleText: {
    color: '#FFFFFF',
    fontWeight: '500',
  },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  bubbleTime: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textTertiary,
    fontSize: 9,
    fontWeight: '500',
  },
  myBubbleTime: {
    color: COLORS.textTertiary,
  },
  mediaWrapper: {
    width: 240,
    height: 240,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  chatMedia: {
    width: '100%',
    height: '100%',
  },
  videoThumbnail: {
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composer: {
    minHeight: 60,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.background,
  },
  attachButton: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACING.md,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textPrimary,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.4 },

  // Fullscreen Viewer Styles
  fullscreenViewerRoot: {
    flex: 1,
    backgroundColor: '#000',
  },
  viewerHeaderOverlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 9999,
    elevation: 9999,
  },
  fullscreenCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerCounter: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  viewerCounterText: {
    ...TYPOGRAPHY.bodySm,
    color: '#FFF',
    fontWeight: '700',
  },
});
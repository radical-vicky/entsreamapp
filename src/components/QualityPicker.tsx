import { View, Text, StyleSheet, Modal, TouchableOpacity, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, SPACING } from '../theme';

const { height } = Dimensions.get('window');

const OPTIONS = [
  { id: 'auto', label: 'Auto', description: 'Adjusts based on connection' },
  { id: '1080', label: '1080p', description: 'Full HD - Best quality' },
  { id: '720', label: '720p', description: 'HD - Good balance' },
  { id: '480', label: '480p', description: 'SD - Saves data' },
];

type Props = {
  visible: boolean;
  selected: string;
  onClose: () => void;
  onSelect: (id: string) => void;
};

export default function QualityPicker({ visible, selected, onClose, onSelect }: Props) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        
        <View style={styles.panel}>
          <View style={styles.handle} />
          
          <Text style={styles.title}>Video Quality</Text>
          <Text style={styles.subtitle}>Choose your preferred stream quality</Text>

          <View style={styles.list}>
            {OPTIONS.map((opt) => (
              <TouchableOpacity 
                key={opt.id} 
                style={[styles.option, selected === opt.id && styles.optionActive]}
                onPress={() => { onSelect(opt.id); onClose(); }}
              >
                <View style={styles.optionTextContainer}>
                  <Text style={[styles.optionLabel, selected === opt.id && styles.optionLabelActive]}>
                    {opt.label}
                  </Text>
                  <Text style={styles.optionDesc}>{opt.description}</Text>
                </View>
                {selected === opt.id && (
                  <Feather name="check-circle" size={22} color={COLORS.primary} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  panel: { 
    backgroundColor: COLORS.surface, 
    borderTopLeftRadius: 24, 
    borderTopRightRadius: 24, 
    padding: SPACING.lg,
    paddingBottom: SPACING.xl,
  },
  handle: { width: 40, height: 4, backgroundColor: COLORS.border, borderRadius: 2, alignSelf: 'center', marginBottom: SPACING.lg },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 4 },
  subtitle: { fontSize: 13, color: COLORS.textSecondary, marginBottom: SPACING.lg },
  list: { gap: SPACING.sm },
  option: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between',
    backgroundColor: COLORS.background, 
    padding: SPACING.md, 
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  optionActive: { borderColor: COLORS.primary },
  optionTextContainer: { flex: 1 },
  optionLabel: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '700' },
  optionLabelActive: { color: COLORS.primary },
  optionDesc: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
});


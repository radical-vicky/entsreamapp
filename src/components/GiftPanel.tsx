import { useState } from 'react';
import { 
  View, Text, StyleSheet, Modal, TouchableOpacity, 
  TextInput, ScrollView, Dimensions 
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, SPACING } from '../theme';
import { useAlert } from '../lib/alert';

const { height } = Dimensions.get('window');

const GIFTS = [
  { id: '1', name: 'Rose', icon: 'ðŸŒ¹', coins: 10 },
  { id: '2', name: 'Heart', icon: 'â¤ï¸', coins: 50 },
  { id: '3', name: 'Diamond', icon: 'ðŸ’Ž', coins: 100 },
  { id: '4', name: 'Crown', icon: 'ðŸ‘‘', coins: 500 },
  { id: '5', name: 'Rocket', icon: 'ðŸš€', coins: 1000 },
  { id: '6', name: 'Castle', icon: 'ðŸ°', coins: 5000 },
];

const BOXES = [
  { id: '1', name: 'Bronze Box', icon: 'ðŸ“¦', coins: 200, reward: 'Random gift (10-50 coins)' },
  { id: '2', name: 'Silver Box', icon: 'ðŸŽ', coins: 500, reward: 'Random gift (50-200 coins)' },
  { id: '3', name: 'Gold Box', icon: 'âœ¨', coins: 1000, reward: 'Random gift (200-500 coins)' },
];

type Props = {
  visible: boolean;
  onClose: () => void;
  onSendGift?: (giftName: string, coins: number) => void;
};

export default function GiftPanel({ visible, onClose, onSendGift }: Props) {
  const { showAlert } = useAlert();
  const [activeTab, setActiveTab] = useState<'gifts' | 'boxes' | 'tips'>('gifts');
  const [selectedGift, setSelectedGift] = useState<string | null>(null);
  const [tipAmount, setTipAmount] = useState('');
  const [coinBalance] = useState(1250);

  const handleSend = () => {
    if (activeTab === 'tips') {
      const amount = parseInt(tipAmount, 10);
      if (isNaN(amount) || amount <= 0) {
        showAlert({ type: 'error', title: 'Error', message: 'Please enter a valid tip amount.' });
        return;
      }
      if (amount > coinBalance) {
        showAlert({ type: 'error', title: 'Insufficient Coins', message: 'Not enough coins for this tip.' });
        return;
      }
      onSendGift?.('Tip', amount);
      setTipAmount('');
      onClose();
    } else {
      if (!selectedGift) {
        showAlert({ type: 'error', title: 'Error', message: 'Please select a gift or box first.' });
        return;
      }
      const item = activeTab === 'gifts' 
        ? GIFTS.find((g) => g.id === selectedGift) 
        : BOXES.find((b) => b.id === selectedGift);
      
      if (!item) return;
      
      if (item.coins > coinBalance) {
        showAlert({ type: 'error', title: 'Insufficient Coins', message: 'Not enough coins. Top up your wallet.' });
        return;
      }

      onSendGift?.(item.name, item.coins);
      setSelectedGift(null);
      onClose();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={styles.panel}>
          <View style={styles.header}>
            <Text style={styles.title}>Send a Gift</Text>
            <View style={styles.balanceContainer}>
              <Text style={styles.balanceText}>ðŸª™ {coinBalance}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Feather name="x" size={20} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.tabsContainer}>
            <TouchableOpacity style={[styles.tab, activeTab === 'gifts' && styles.activeTab]} onPress={() => { setActiveTab('gifts'); setSelectedGift(null); }}>
              <Text style={[styles.tabText, activeTab === 'gifts' && styles.activeTabText]}>Gifts</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.tab, activeTab === 'boxes' && styles.activeTab]} onPress={() => { setActiveTab('boxes'); setSelectedGift(null); }}>
              <Text style={[styles.tabText, activeTab === 'boxes' && styles.activeTabText]}>Boxes</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.tab, activeTab === 'tips' && styles.activeTab]} onPress={() => { setActiveTab('tips'); setSelectedGift(null); }}>
              <Text style={[styles.tabText, activeTab === 'tips' && styles.activeTabText]}>Tips</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
            {activeTab === 'gifts' && (
              <View style={styles.grid}>
                {GIFTS.map((gift) => (
                  <TouchableOpacity key={gift.id} style={[styles.gridItem, selectedGift === gift.id && styles.selectedItem]} onPress={() => setSelectedGift(gift.id)}>
                    <Text style={styles.icon}>{gift.icon}</Text>
                    <Text style={styles.itemName}>{gift.name}</Text>
                    <Text style={styles.itemCoins}>ðŸª™ {gift.coins}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {activeTab === 'boxes' && (
              <View style={styles.list}>
                {BOXES.map((box) => (
                  <TouchableOpacity key={box.id} style={[styles.listItem, selectedGift === box.id && styles.selectedItem]} onPress={() => setSelectedGift(box.id)}>
                    <Text style={styles.icon}>{box.icon}</Text>
                    <View style={styles.listTextContainer}>
                      <Text style={styles.itemName}>{box.name}</Text>
                      <Text style={styles.itemReward}>{box.reward}</Text>
                    </View>
                    <Text style={styles.itemCoins}>ðŸª™ {box.coins}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {activeTab === 'tips' && (
              <View style={styles.tipContainer}>
                <Text style={styles.tipLabel}>Enter Tip Amount (Coins)</Text>
                <TextInput style={styles.tipInput} placeholder="e.g. 100" placeholderTextColor={COLORS.textSecondary} keyboardType="numeric" value={tipAmount} onChangeText={setTipAmount} />
                <View style={styles.tipPresets}>
                  {[50, 100, 500, 1000].map((amt) => (
                    <TouchableOpacity key={amt} style={styles.presetBtn} onPress={() => setTipAmount(amt.toString())}>
                      <Text style={styles.presetText}>{amt}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.sendBtn} onPress={handleSend}>
              <Text style={styles.sendText}>{activeTab === 'tips' ? 'Send Tip' : 'Send Gift'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  panel: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, height: height * 0.6, padding: SPACING.lg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.lg },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.textPrimary },
  balanceContainer: { backgroundColor: 'rgba(255,122,0,0.15)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  balanceText: { color: COLORS.primary, fontSize: 12, fontWeight: '700' },
  closeBtn: { padding: 4 },
  tabsContainer: { flexDirection: 'row', backgroundColor: COLORS.background, borderRadius: 12, padding: 4, marginBottom: SPACING.lg },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8 },
  activeTab: { backgroundColor: COLORS.surface },
  tabText: { color: COLORS.textSecondary, fontSize: 13, fontWeight: '600' },
  activeTabText: { color: COLORS.primary, fontWeight: '800' },
  content: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  gridItem: { width: '31%', backgroundColor: COLORS.background, borderRadius: 12, alignItems: 'center', paddingVertical: SPACING.md, borderWidth: 2, borderColor: 'transparent' },
  selectedItem: { borderColor: COLORS.primary },
  icon: { fontSize: 28, marginBottom: 4 },
  itemName: { color: COLORS.textPrimary, fontSize: 12, fontWeight: '600' },
  itemCoins: { color: COLORS.textSecondary, fontSize: 10, marginTop: 2 },
  list: { gap: SPACING.sm },
  listItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.background, borderRadius: 12, padding: SPACING.md, borderWidth: 2, borderColor: 'transparent', gap: SPACING.md },
  listTextContainer: { flex: 1 },
  itemReward: { color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },
  tipContainer: { paddingTop: SPACING.md },
  tipLabel: { color: COLORS.textSecondary, fontSize: 13, marginBottom: SPACING.sm },
  tipInput: { backgroundColor: COLORS.background, borderRadius: 12, padding: SPACING.md, color: COLORS.textPrimary, fontSize: 16, fontWeight: '700' },
  tipPresets: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  presetBtn: { flex: 1, backgroundColor: COLORS.background, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  presetText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
  footer: { marginTop: SPACING.md },
  sendBtn: { backgroundColor: COLORS.primary, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  sendText: { color: '#000', fontSize: 16, fontWeight: '800' },
});


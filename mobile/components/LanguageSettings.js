import React, { useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { useLanguage } from "../context/LanguageContext";
import LanguageSwitcher from "./LanguageSwitcher";
import StudentTextAction from "./StudentTextAction";

export default function LanguageSettings() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <StudentTextAction label={t("language.label")} onPress={() => setOpen(true)} />
      {open && (
        <Modal transparent animationType="fade" onRequestClose={close}>
          <View style={styles.overlay}>
            <View style={styles.panel} accessibilityViewIsModal>
              <ScrollView bounces={false} contentContainerStyle={styles.content}>
                <LanguageSwitcher />
                <StudentTextAction label={t("language.done")} onPress={close} />
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, backgroundColor: "#173B6466" },
  panel: { width: "100%", maxWidth: 420, maxHeight: "100%", borderRadius: 18, backgroundColor: "#FFFFFF" },
  content: { padding: 20, gap: 8 },
});

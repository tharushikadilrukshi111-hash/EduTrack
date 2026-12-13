
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
} from "react-native";

import { approveStudent, getStudents } from "../../api/teacherStudents";
import { useLanguage } from "../../context/LanguageContext";
import { LocalizedText } from "../../components/LocalizedTypography";
import StudentTextAction from "../../components/StudentTextAction";

export default function StudentListScreen({ onAddStudent, onBack }) {
  const { t } = useLanguage();
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [approval, setApproval] = useState(null);
  const [approvalError, setApprovalError] = useState(false);
  const [approvingId, setApprovingId] = useState(null);
  const approvalRequest = useRef(false);

  async function issueCode(student) {
    if (approvalRequest.current) return;
    approvalRequest.current = true;
    setApprovingId(student.id);
    setApprovalError(false);

    try {
      const result = await approveStudent(student.id);

      if (
        typeof result?.code !== "string" ||
        !/^[A-Za-z0-9_-]{22}$/.test(result.code)
      ) {
        throw new Error();
      }

      setStudents((previous) =>
        previous.map((row) =>
          row.id === student.id
            ? { ...row, activationStatus: "approved" }
            : row
        )
      );

      setApproval({
        registration: student.registrationNumber,
        code: result.code,
      });
    } catch {
      setApprovalError(true);
    } finally {
      approvalRequest.current = false;
      setApprovingId(null);
    }
  }

  async function loadStudents(query = "") {
    setLoading(true);
    setError("");

    try {
      const data = await getStudents(query);

      if (!Array.isArray(data)) {
        throw new Error("Unexpected student list response.");
      }

      setStudents(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStudents();
  }, []);

  return (
    <View style={styles.container}>

      <TouchableOpacity
        style={styles.backButton}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t("dashboard.back")}
      >
        <Text style={styles.backText}>‹</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Student Management</Text>

      <Text style={styles.subtitle}>
        Manage your registered students
      </Text>

      <TextInput
        style={styles.input}
        placeholder="Search registration number"
        value={search}
        onChangeText={setSearch}
        autoCapitalize="characters"
      />

      <TouchableOpacity
        style={styles.button}
        disabled={loading}
        onPress={() => loadStudents(search)}
      >
        <Text style={styles.buttonText}>Search</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.button}
        onPress={() => {
          setSearch("");
          loadStudents();
        }}
        disabled={loading}
      >
        <Text style={styles.buttonText}>Show All Students</Text>
      </TouchableOpacity>

      {loading && <ActivityIndicator color="#078692" />}

      {!!error && (
        <Text style={styles.error}>{error}</Text>
      )}

      {approvalError && (
        <LocalizedText
          accessibilityLiveRegion="polite"
          style={styles.error}
        >
          {t("activation.approvalFailed")}
        </LocalizedText>
      )}

      <FlatList
        style={{ flex: 1 }}
        data={students}
        keyExtractor={(item) =>
          String(item.id || item._id || item.registrationNumber)
        }
        refreshing={loading}
        onRefresh={() => loadStudents(search)}
        ListEmptyComponent={
          !loading && !error ? (
            <Text style={styles.subtitle}>No students found.</Text>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.name}>
              {item.name || item.user?.name || "Student"}
            </Text>

            <Text style={styles.subtitle}>
              {item.registrationNumber}
            </Text>

            <Text style={styles.subtitle}>
              {item.email || item.user?.email || "No email"}
            </Text>

            <Text style={styles.subtitle}>
              {item.phone || "No phone"}
            </Text>

            {["pending", "approved", "activated"].includes(
              item.activationStatus
            ) && (
              <LocalizedText style={styles.subtitle}>
                {t(`activation.${item.activationStatus}`)}
              </LocalizedText>
            )}

            {item.canApprove && (
              <StudentTextAction
                label={t(
                  approvingId === item.id
                    ? "common.loading"
                    : item.activationStatus === "approved"
                    ? "activation.reissue"
                    : "activation.approve"
                )}
                disabled={Boolean(approvingId)}
                onPress={() => issueCode(item)}
              />
            )}
          </View>
        )}
      />

      <TouchableOpacity
        style={styles.button}
        onPress={onAddStudent}
      >
        <Text style={styles.buttonText}>
          + Add New Student
        </Text>
      </TouchableOpacity>

      {approval && (
        <Modal
          transparent
          onRequestClose={() => setApproval(null)}
        >
          <View style={styles.overlay}>
            <ScrollView
              style={styles.codePanel}
              contentContainerStyle={styles.codeContent}
              bounces={false}
            >
              <LocalizedText
                accessibilityRole="header"
                style={styles.name}
              >
                {t("activation.code")}
              </LocalizedText>

              <LocalizedText>
                {t("activation.share", {
                  number: approval.registration,
                })}
              </LocalizedText>

              <Text selectable style={styles.name}>
                {approval.code}
              </Text>

              <StudentTextAction
                label={t("language.done")}
                onPress={() => setApproval(null)}
              />
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: "#173B6466",
  },
  codePanel: {
    flexGrow: 0,
    width: "100%",
    maxWidth: 420,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
  },
  codeContent: {
    padding: 20,
    gap: 12,
  },
  container: {
    flex: 1,
    padding: 20,
    backgroundColor: "#F4F7FB",
  },
  backButton: {
    width: 42,
    height: 42,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  backText: {
    fontSize: 36,
    color: "#078692",
    fontWeight: "400",
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#173B64",
    marginBottom: 10,
  },

  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#DEE7EF",
    borderRadius: 10,
    padding: 14,
    marginTop: 15,
  },

  card: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#DEE7EF",
    borderRadius: 12,
    padding: 16,
    marginVertical: 6,
  },

  name: {
    fontSize: 17,
    fontWeight: "bold",
    color: "#173B64",
  },

  subtitle: {
    color: "#718198",
    marginTop: 5,
  },

  button: {
    backgroundColor: "#078692",
    padding: 15,
    borderRadius: 10,
    alignItems: "center",
    marginVertical: 8,
  },

  buttonText: {
    color: "#FFFFFF",
    fontWeight: "bold",
  },

  error: {
    color: "#B52C40",
    marginVertical: 10,
  },
});

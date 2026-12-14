
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from "react-native";

import { getClasses } from "../../api/teacherClasses";

import {
  getTeacherQuizzes,
  createTeacherQuiz,
  publishTeacherQuiz,
  getTeacherQuizResults,
  approveTeacherResult,
} from "../../api/teacherQuizzes";

const BLUE = "#173B64";
const TEAL = "#078692";

export default function TeacherQuizScreen({ onBack }) {
  const [tab, setTab] = useState("list");
  const [classes, setClasses] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [selectedClass, setSelectedClass] = useState(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [maxAttempts, setMaxAttempts] = useState("1");

  const [questions, setQuestions] = useState([
    {
      questionText: "",
      optionsText: "",
      correctAnswer: "",
      marks: "1",
    },
  ]);

  const [results, setResults] = useState([]);
  const [selectedQuiz, setSelectedQuiz] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");

    try {
      const [classData, quizData] = await Promise.all([
        getClasses(),
        getTeacherQuizzes(),
      ]);

      setClasses(classData || []);
      setQuizzes(quizData || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function updateQuestion(index, field, value) {
    setQuestions((previous) =>
      previous.map((question, i) =>
        i === index ? { ...question, [field]: value } : question
      )
    );
  }

  function addQuestion() {
    setQuestions((previous) => [
      ...previous,
      {
        questionText: "",
        optionsText: "",
        correctAnswer: "",
        marks: "1",
      },
    ]);
  }

  async function handleCreate() {
    if (!title.trim() || !selectedClass) {
      Alert.alert("Missing details", "Enter a title and select a class.");
      return;
    }

    const formattedQuestions = questions.map((question) => ({
      questionText: question.questionText.trim(),
      options: question.optionsText
        .split("\n")
        .map((option) => option.trim())
        .filter(Boolean),
      correctAnswer: question.correctAnswer.trim(),
      marks: Number(question.marks),
    }));

    if (
      formattedQuestions.some(
        (question) =>
          !question.questionText ||
          question.options.length < 2 ||
          !question.correctAnswer ||
          !Number.isFinite(question.marks) ||
          question.marks < 1
      )
    ) {
      Alert.alert(
        "Invalid questions",
        "Complete every question, its options, correct answer and marks."
      );
      return;
    }

    const attempts = Number(maxAttempts);

    if (!Number.isInteger(attempts) || attempts < 1) {
      Alert.alert("Invalid attempts", "Maximum attempts must be at least 1.");
      return;
    }

    setLoading(true);

    try {
      await createTeacherQuiz({
        title: title.trim(),
        description: description.trim(),
        classId: selectedClass,
        questions: formattedQuestions,
        dueDate: dueDate.trim() || null,
        maxAttempts: attempts,
      });

      Alert.alert("Success", "Quiz saved as draft.");

      setTitle("");
      setDescription("");
      setDueDate("");
      setMaxAttempts("1");
      setQuestions([
        {
          questionText: "",
          optionsText: "",
          correctAnswer: "",
          marks: "1",
        },
      ]);

      setTab("list");
      await loadData();
    } catch (err) {
      Alert.alert("Create Quiz Failed", err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handlePublish(quizId) {
    Alert.alert(
      "Publish Quiz",
      "Are you sure you want to publish this quiz?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Publish",
          onPress: async () => {
            setLoading(true);

            try {
              await publishTeacherQuiz(quizId);
              Alert.alert("Success", "Quiz published.");
              await loadData();
            } catch (err) {
              Alert.alert("Error", err.message);
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  }

  async function handleViewResults(quiz) {
    setLoading(true);

    try {
      const data = await getTeacherQuizResults(
        quiz._id || quiz.id
      );

      setResults(data.results || []);
      setSelectedQuiz(data.quiz || quiz);
      setTab("results");
    } catch (err) {
      Alert.alert("Error", err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleApprove(resultId) {
    setLoading(true);

    try {
      await approveTeacherResult(resultId);

      Alert.alert("Success", "Student result approved.");

      const data = await getTeacherQuizResults(
        selectedQuiz.id || selectedQuiz._id
      );

      setResults(data.results || []);
    } catch (err) {
      Alert.alert("Approval Failed", err.message);
    } finally {
      setLoading(false);
    }
  }

  function Button({ label, onPress, danger = false }) {
    return (
      <TouchableOpacity
        style={[styles.button, danger && styles.danger]}
        onPress={onPress}
        disabled={loading}
      >
        <Text style={styles.buttonText}>{label}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.container}>
      <TouchableOpacity onPress={onBack} style={styles.back}>
        <Text style={styles.backText}>‹ Back</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Quiz Management</Text>

      <View style={styles.tabs}>
        <TouchableOpacity
          style={styles.tab}
          onPress={() => setTab("list")}
        >
          <Text style={styles.tabText}>Quizzes</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.tab}
          onPress={() => setTab("create")}
        >
          <Text style={styles.tabText}>+ Create Quiz</Text>
        </TouchableOpacity>
      </View>

      {loading && <ActivityIndicator color={TEAL} />}

      {!!error && <Text style={styles.error}>{error}</Text>}

      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        {tab === "list" && (
          <>
            <Button label="Refresh Quizzes" onPress={loadData} />

            {quizzes.length === 0 && (
              <Text style={styles.muted}>No quizzes created yet.</Text>
            )}

            {quizzes.map((quiz) => (
              <View style={styles.card} key={String(quiz._id || quiz.id)}>
                <Text style={styles.cardTitle}>{quiz.title}</Text>

                <Text style={styles.muted}>
                  Class: {quiz.classId?.name || "Class"}
                </Text>

                <Text style={styles.muted}>
                  Total Marks: {quiz.totalMarks}
                </Text>

                <Text style={styles.muted}>
                  Status: {quiz.isPublished ? "Published" : "Draft"}
                </Text>

                {!quiz.isPublished && (
                  <Button
                    label="Publish Quiz"
                    onPress={() => handlePublish(quiz._id || quiz.id)}
                  />
                )}

                <Button
                  label="View Student Results"
                  onPress={() => handleViewResults(quiz)}
                />
              </View>
            ))}
          </>
        )}

        {tab === "create" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Create New Quiz</Text>

            <Text style={styles.label}>Quiz Title</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="Enter quiz title"
            />

            <Text style={styles.label}>Description</Text>
            <TextInput
              style={styles.input}
              value={description}
              onChangeText={setDescription}
              placeholder="Quiz description"
              multiline
            />

            <Text style={styles.label}>Select Class</Text>

            {classes.map((item) => (
              <TouchableOpacity
                key={String(item.id)}
                style={[
                  styles.classOption,
                  selectedClass === item.id && styles.selectedClass,
                ]}
                onPress={() => setSelectedClass(item.id)}
              >
                <Text style={styles.classText}>
                  {item.name} - {item.subject}
                  {selectedClass === item.id ? " ✓" : ""}
                </Text>
              </TouchableOpacity>
            ))}

            <Text style={styles.label}>
              Due Date (Optional)
            </Text>
            <TextInput
              style={styles.input}
              value={dueDate}
              onChangeText={setDueDate}
              placeholder="2027-01-30T23:59:00.000Z"
              autoCapitalize="none"
            />

            <Text style={styles.label}>Maximum Attempts</Text>
            <TextInput
              style={styles.input}
              value={maxAttempts}
              onChangeText={setMaxAttempts}
              keyboardType="numeric"
            />

            {questions.map((question, index) => (
              <View style={styles.questionCard} key={index}>
                <Text style={styles.cardTitle}>
                  Question {index + 1}
                </Text>

                <TextInput
                  style={styles.input}
                  value={question.questionText}
                  onChangeText={(value) =>
                    updateQuestion(index, "questionText", value)
                  }
                  placeholder="Enter question"
                  multiline
                />

                <Text style={styles.label}>
                  Options (one option per line)
                </Text>

                <TextInput
                  style={[styles.input, styles.multiline]}
                  value={question.optionsText}
                  onChangeText={(value) =>
                    updateQuestion(index, "optionsText", value)
                  }
                  placeholder={"Option A\nOption B\nOption C\nOption D"}
                  multiline
                />

                <Text style={styles.label}>Correct Answer</Text>
                <TextInput
                  style={styles.input}
                  value={question.correctAnswer}
                  onChangeText={(value) =>
                    updateQuestion(index, "correctAnswer", value)
                  }
                  placeholder="Enter exact correct option"
                />

                <Text style={styles.label}>Marks</Text>
                <TextInput
                  style={styles.input}
                  value={question.marks}
                  onChangeText={(value) =>
                    updateQuestion(index, "marks", value)
                  }
                  keyboardType="numeric"
                />
              </View>
            ))}

            <Button
              label="+ Add Another Question"
              onPress={addQuestion}
            />

            <Button
              label="Save Quiz as Draft"
              onPress={handleCreate}
            />
          </View>
        )}

        {tab === "results" && (
          <View>
            <Text style={styles.cardTitle}>
              Results: {selectedQuiz?.title}
            </Text>

            <Button
              label="Back to Quizzes"
              onPress={() => setTab("list")}
            />

            {results.length === 0 && (
              <Text style={styles.muted}>No student submissions yet.</Text>
            )}

            {results.map((result) => (
              <View
                key={String(result.resultId)}
                style={styles.card}
              >
                <Text style={styles.cardTitle}>
                  {result.studentName}
                </Text>

                <Text style={styles.muted}>
                  Registration: {result.registrationNumber}
                </Text>

                <Text style={styles.muted}>
                  Score: {result.score}/{result.totalMarks}
                </Text>

                <Text style={styles.muted}>
                  Percentage: {result.percentage}%
                </Text>

                <Text style={styles.muted}>
                  Attempt: {result.attemptNumber}
                </Text>

                <Text style={styles.status}>
                  Approval: {result.approvalStatus}
                </Text>

                {result.approvalStatus !== "approved" && (
                  <Button
                    label="Approve Result"
                    onPress={() => handleApprove(result.resultId)}
                  />
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 18,
    backgroundColor: "#F4F7FB",
  },
  back: {
    paddingVertical: 8,
  },
  backText: {
    fontSize: 17,
    color: TEAL,
    fontWeight: "bold",
  },
  title: {
    fontSize: 25,
    color: BLUE,
    fontWeight: "bold",
    marginBottom: 12,
  },
  tabs: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 12,
  },
  tab: {
    flex: 1,
    padding: 13,
    backgroundColor: "#E3F3F4",
    borderRadius: 10,
    alignItems: "center",
  },
  tabText: {
    color: BLUE,
    fontWeight: "bold",
  },
  card: {
    backgroundColor: "#FFFFFF",
    padding: 15,
    borderRadius: 13,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: "#DEE7EF",
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: BLUE,
    marginBottom: 8,
  },
  label: {
    color: BLUE,
    fontWeight: "bold",
    marginTop: 12,
    marginBottom: 5,
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD7E3",
    borderRadius: 9,
    padding: 12,
    color: BLUE,
    marginVertical: 5,
  },
  multiline: {
    minHeight: 100,
    textAlignVertical: "top",
  },
  questionCard: {
    backgroundColor: "#F4F7FB",
    padding: 12,
    borderRadius: 10,
    marginTop: 15,
  },
  classOption: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#DEE7EF",
    marginVertical: 4,
  },
  selectedClass: {
    borderColor: TEAL,
    backgroundColor: "#E3F3F4",
  },
  classText: {
    color: BLUE,
    fontWeight: "600",
  },
  button: {
    backgroundColor: TEAL,
    padding: 13,
    borderRadius: 9,
    alignItems: "center",
    marginTop: 10,
  },
  danger: {
    backgroundColor: "#B52C40",
  },
  buttonText: {
    color: "#FFFFFF",
    fontWeight: "bold",
  },
  muted: {
    color: "#718198",
    marginVertical: 4,
  },
  error: {
    color: "#B52C40",
    marginVertical: 8,
  },
  status: {
    color: TEAL,
    fontWeight: "bold",
    marginTop: 5,
  },
});

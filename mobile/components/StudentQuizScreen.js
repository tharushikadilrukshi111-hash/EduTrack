
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import {
  fetchStudentQuizzes,
  submitStudentQuiz,
  fetchStudentQuizReview,
  fetchStudentQuizResults,
} from "../api/studentQuizzes";

export default function StudentQuizScreen() {
  const [quizzes, setQuizzes] = useState([]);
  const [selectedQuiz, setSelectedQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [review, setReview] = useState(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [history, setHistory] = useState([]);

const loadQuizzes = async () => {
  try {
    setLoading(true);

    const [quizData, resultData] = await Promise.all([
      fetchStudentQuizzes(),
      fetchStudentQuizResults(),
    ]);

    setQuizzes(quizData.quizzes || []);
    setHistory(resultData.results || []);

  } catch (error) {
    Alert.alert("Error", error.message || "Unable to load quizzes.");
  } finally {
    setLoading(false);
  }
};

  useEffect(() => {
    loadQuizzes();
  }, []);

  const submitQuiz = async () => {
    if (!selectedQuiz || submitting) return;

    const unanswered = selectedQuiz.questions.some(
      question => !answers[question.id]
    );

    if (unanswered) {
      Alert.alert("Incomplete Quiz", "Please answer all questions.");
      return;
    }

    try {
      setSubmitting(true);

      const payload = selectedQuiz.questions.map(question => ({
        questionId: question.id,
        selectedAnswer: answers[question.id],
      }));

      const data = await submitStudentQuiz(selectedQuiz.id, payload);

      setResult(data.result);
      setSelectedQuiz(null);
      setAnswers({});

      Alert.alert(
        "Quiz Submitted",
        `Your score: ${data.result.score}/${data.result.totalMarks}\nApproval: ${data.result.approvalStatus}`
      );

      await loadQuizzes();
    } catch (error) {
      Alert.alert("Submission Failed", error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const loadReview = async () => {
    if (!result?.id) return;

    try {
      setReviewLoading(true);
      const data = await fetchStudentQuizReview(result.id);
      setReview(data);
    } catch (error) {
      Alert.alert("Answer Review", error.message);
    } finally {
      setReviewLoading(false);
    }
  };

  if (loading) {
    return <ActivityIndicator size="large" color="#067580" />;
  }

  if (review) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.heading}>{review.quizTitle}</Text>
        <Text style={styles.score}>
          Score: {review.score}/{review.totalMarks}
        </Text>

        {review.answers.map((answer, index) => (
          <View key={answer.questionId} style={styles.card}>
            <Text style={styles.question}>
              {index + 1}. {answer.questionText}
            </Text>
            <Text>Your answer: {answer.selectedAnswer || "Not answered"}</Text>
            <Text>Correct answer: {answer.correctAnswer}</Text>
            <Text>
              Marks: {answer.marksAwarded}/{answer.totalQuestionMarks}
            </Text>
          </View>
        ))}

        <TouchableOpacity style={styles.button} onPress={() => setReview(null)}>
          <Text style={styles.buttonText}>Back to Quiz</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  if (selectedQuiz) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.heading}>{selectedQuiz.title}</Text>
        <Text style={styles.description}>{selectedQuiz.description}</Text>

        {selectedQuiz.questions.map((question, index) => (
          <View key={question.id} style={styles.card}>
            <Text style={styles.question}>
              {index + 1}. {question.questionText}
            </Text>

            <Text style={styles.marks}>{question.marks} marks</Text>

            {question.options.map(option => {
              const selected = answers[question.id] === option;

              return (
                <TouchableOpacity
                  key={option}
                  style={[
                    styles.option,
                    selected && styles.selectedOption,
                  ]}
                  onPress={() =>
                    setAnswers(current => ({
                      ...current,
                      [question.id]: option,
                    }))
                  }
                >
                  <Text style={selected ? styles.selectedText : styles.optionText}>
                    {selected ? "● " : "○ "}{option}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}

        <TouchableOpacity
          style={[styles.button, submitting && { opacity: 0.6 }]}
          onPress={submitQuiz}
          disabled={submitting}
        >
          <Text style={styles.buttonText}>
            {submitting ? "Submitting..." : "Submit Quiz"}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={() => {
            setSelectedQuiz(null);
            setAnswers({});
          }}
        >
          <Text style={styles.secondaryText}>Cancel</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>My Quizzes</Text>


<Text style={styles.heading}>My Quiz Activity</Text>

{history.length === 0 ? (
  <Text style={styles.empty}>
    No previous quiz activities.
  </Text>
) : (
  history.map(item => (
    <View key={item.id} style={styles.card}>
      <Text style={styles.question}>
        {item.quizTitle}
      </Text>

      <Text>
        Class: {item.className}
      </Text>

      <Text style={styles.score}>
        {item.score}/{item.totalMarks}
      </Text>

      <Text>
        Percentage: {item.percentage}%
      </Text>

      <Text>
        Attempt: {item.attemptNumber}
      </Text>

      <Text>
        Approval: {item.approvalStatus === "approved"
          ? "Approved"
          : "Pending"}
      </Text>

      <TouchableOpacity
        style={styles.button}
        onPress={async () => {
          try {
            const data = await fetchStudentQuizReview(item.id);
            setResult(item);
            setReview(data);
          } catch (error) {
            Alert.alert("Answer Review", error.message);
          }
        }}
        disabled={item.approvalStatus !== "approved"}
      >
        <Text style={styles.buttonText}>
          {item.approvalStatus === "approved"
            ? "Review Answers"
            : "Waiting for Teacher Approval"}
        </Text>
      </TouchableOpacity>
    </View>
  ))
)}


      <TouchableOpacity style={styles.secondaryButton} onPress={loadQuizzes}>
        <Text style={styles.secondaryText}>Refresh Quizzes</Text>
      </TouchableOpacity>

      {quizzes.length === 0 ? (
        <Text style={styles.empty}>No published quizzes available.</Text>
      ) : (
        quizzes.map(quiz => (
          <View key={quiz.id} style={styles.card}>
            <Text style={styles.question}>{quiz.title}</Text>
            <Text>{quiz.description}</Text>
            <Text style={styles.marks}>
              Total Marks: {quiz.totalMarks}
            </Text>
            <Text style={styles.description}>
              Class: {quiz.class?.name || "Class"}
            </Text>

            <TouchableOpacity
              style={styles.button}
              onPress={() => {
                setAnswers({});
                setResult(null);
                setSelectedQuiz(quiz);
              }}
            >
              <Text style={styles.buttonText}>Start Quiz</Text>
            </TouchableOpacity>
          </View>
        ))
      )}

      {result && (
        <View style={styles.card}>
          <Text style={styles.question}>Latest Quiz Result</Text>
          <Text style={styles.score}>
            {result.score}/{result.totalMarks}
          </Text>
          <Text>Attempt: {result.attemptNumber}</Text>
          <Text>Approval: {result.approvalStatus}</Text>

          {result.approvalStatus === "approved" && (
            <TouchableOpacity
              style={styles.button}
              onPress={loadReview}
              disabled={reviewLoading}
            >
              <Text style={styles.buttonText}>
                {reviewLoading ? "Loading..." : "Review Answers"}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 18,
    gap: 14,
    paddingBottom: 35,
  },
  heading: {
    fontSize: 25,
    fontWeight: "800",
    color: "#173B64",
  },
  description: {
    color: "#536781",
    marginTop: 5,
  },
  card: {
    backgroundColor: "#FFFFFF",
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#DEE7EF",
    gap: 10,
  },
  question: {
    fontSize: 17,
    fontWeight: "700",
    color: "#173B64",
  },
  marks: {
    color: "#078692",
    fontWeight: "700",
  },
  option: {
    borderWidth: 1,
    borderColor: "#DEE7EF",
    borderRadius: 10,
    padding: 13,
  },
  selectedOption: {
    borderColor: "#078692",
    backgroundColor: "#E3F3F4",
  },
  optionText: {
    color: "#173B64",
  },
  selectedText: {
    color: "#067580",
    fontWeight: "700",
  },
  button: {
    backgroundColor: "#173B64",
    padding: 15,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 8,
  },
  buttonText: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  secondaryButton: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#078692",
    alignItems: "center",
  },
  secondaryText: {
    color: "#067580",
    fontWeight: "700",
  },
  empty: {
    color: "#536781",
    padding: 20,
    textAlign: "center",
  },
  score: {
    fontSize: 22,
    fontWeight: "800",
    color: "#078692",
  },
});

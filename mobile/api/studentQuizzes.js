
import { apiRequest } from "./apiRequest";

// Get published quizzes for the logged-in student
export async function fetchStudentQuizzes() {
  return apiRequest("/api/quizzes/student", {
    method: "GET",
  });
}

// Submit student's answers
export async function submitStudentQuiz(quizId, answers) {
  if (!quizId || !Array.isArray(answers)) {
    throw new Error("Invalid quiz submission.");
  }

  return apiRequest(
    `/api/quizzes/${encodeURIComponent(quizId)}/submit`,
    {
      method: "POST",
      body: JSON.stringify({ answers }),
    }
  );
}

// Get answer review after teacher approval
export async function fetchStudentQuizReview(resultId) {
  if (!resultId) {
    throw new Error("Invalid result ID.");
  }

  return apiRequest(
    `/api/quizzes/results/${encodeURIComponent(resultId)}/review`,
    {
      method: "GET",
    }
  );
}

// Get all previous quiz results of the logged-in student
export async function fetchStudentQuizResults() {
  return apiRequest("/api/quizzes/student/results", {
    method: "GET",
  });
}

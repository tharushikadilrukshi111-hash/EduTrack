
import * as SecureStore from "expo-secure-store";

const API_URL = process.env.EXPO_PUBLIC_API_URL;

async function request(path, options = {}) {
  const token = await SecureStore.getItemAsync("edutrack_token");

  if (!API_URL || !token) {
    throw new Error("API configuration or login session is missing.");
  }

  const response = await fetch(
    `${API_URL.replace(/\/+$/, "")}/api/quizzes${path}`,
    {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    }
  );

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || "Quiz request failed.");
  }

  return data;
}

export async function getTeacherQuizzes() {
  const data = await request("/");
  return data.quizzes || [];
}

export async function createTeacherQuiz(quiz) {
  return request("/", {
    method: "POST",
    body: JSON.stringify(quiz),
  });
}

export async function publishTeacherQuiz(quizId) {
  return request(`/${quizId}/publish`, {
    method: "POST",
  });
}

export async function getTeacherQuizResults(quizId) {
  return request(`/${quizId}/results`);
}

export async function approveTeacherResult(resultId) {
  return request(`/results/${resultId}/approve`, {
    method: "PATCH",
  });
}

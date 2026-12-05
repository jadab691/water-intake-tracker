import { API_BASE_URL } from "@/utils/constants";

export type AISuggestion = {
  waterIntake: string;
  recommendations: string[];
  additionalTips: string;
};

export async function generateAISuggestion(input: {
  weight: number;
  dailyGoal: number;
  activityLevel: "low" | "moderate" | "high";
}): Promise<AISuggestion> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(`${API_BASE_URL}/api/ai/generate-goal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    const result: unknown = await response.json();

    if (!response.ok) {
      throw new Error(`AI service request failed (${response.status}).`);
    }

    if (!result || typeof result !== "object") {
      throw new Error("AI service returned an invalid response.");
    }

    const envelope = result as {
      success?: unknown;
      message?: unknown;
      data?: unknown;
    };
    if (envelope.success === false) {
      throw new Error(
        typeof envelope.message === "string"
          ? envelope.message
          : "AI service could not generate a suggestion.",
      );
    }

    const suggestion = (envelope.data ?? result) as Partial<AISuggestion>;
    if (
      typeof suggestion.waterIntake !== "string" ||
      typeof suggestion.additionalTips !== "string" ||
      !Array.isArray(suggestion.recommendations) ||
      !suggestion.recommendations.every((item) => typeof item === "string")
    ) {
      throw new Error("AI service returned an invalid suggestion.");
    }

    return suggestion as AISuggestion;
  } finally {
    clearTimeout(timeoutId);
  }
}

export type AIMessageContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type AIMessage = {
  role: "system" | "user" | "assistant";
  content: string | AIMessageContentPart[];
};

export type AICallInput = {
  messages: AIMessage[];
  json?: boolean;
  temperature?: number;
  model?: string;
};

export type AICallOutput = {
  configured: boolean;
  text: string;
  raw?: unknown;
};

/**
 * Provider-neutral entry point for server-side AI requests.
 * Currently returns a stub response indicating that AI features are not configured.
 * When ready, plug in Gemini, Claude, OpenAI, or any other provider here.
 */
export async function callAI(_input: AICallInput): Promise<AICallOutput> {
  const apiKey = process.env["AI_API_KEY"];

  if (!apiKey) {
    return {
      configured: false,
      text: "AI features are not configured yet.",
    };
  }

  // Future provider integration can be added here using apiKey and process.env.AI_MODEL.
  return {
    configured: false,
    text: "AI features are not configured yet.",
  };
}

/** The same request options, filtered per model: what is sent and what is left out. */
import { acceptedSettings, MODELS } from "../../labs/07/solution/chatkit.ts";

const options = {
  temperature: 0.2,
  topP: 0.9,
  reasoningEffort: "high" as const,
};
for (const model of Object.keys(MODELS)) {
  const { dropped, ...sent } = acceptedSettings(model, options);
  const shown = Object.entries(sent)
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  console.log(
    `${model.padEnd(18)} sent: ${(shown || "-").padEnd(36)} dropped: ${dropped.join(", ") || "-"}`,
  );
}

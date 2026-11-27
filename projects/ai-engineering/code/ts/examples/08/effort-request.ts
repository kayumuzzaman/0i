// One effort setting, three request shapes. These fragments are merged into
// a full request body; no request is sent. Field names were checked against
// each provider's documentation (see the chapter's Sources).

type Effort = "none" | "low" | "medium" | "high";
type Provider = "anthropic" | "openai" | "gemini";

type RequestFields =
  | { body: object; refusal?: undefined }
  | { body?: undefined; refusal: string };

// #region map
function reasoningFields(provider: Provider, effort: Effort): RequestFields {
  switch (provider) {
    case "anthropic":
      // Effort sits in output_config; switching thinking off is a thinking setting.
      if (effort === "none") {
        // There is no Anthropic body that turns thinking off on every model.
        // Claude Opus 5.5 rejects {type: "disabled"} with HTTP 400, and
        // Sonnet 5.5 rejects it too; Haiku 5.5 accepts it at high effort or
        // below, and Sonnet 5.5 accepts {type: "between_tools"} there. So the
        // "off" body depends on the model, and this helper does not know which
        // model will receive the request. It refuses instead of guessing.
        return {
          refusal:
            'refused: no model-independent "off" body; Opus 5.5 rejects {"type":"disabled"} (HTTP 400). Pick the model first, then send {"type":"disabled"} on Haiku 5.5 (high effort or below) or {"type":"between_tools"} on Sonnet 5.5 (high effort or below).',
        };
      }
      return { body: { output_config: { effort } } };
    case "openai":
      return { body: { reasoning: { effort } } };
    case "gemini":
      // Gemini has no "none" level; "minimal" is its near-off setting.
      return {
        body: {
          generation_config: {
            thinking_level: effort === "none" ? "minimal" : effort,
          },
        },
      };
  }
}
// #endregion map

const providers: Provider[] = ["anthropic", "openai", "gemini"];
for (const effort of ["none", "low", "high"] as Effort[]) {
  console.log(`effort=${effort}`);
  for (const provider of providers) {
    const fields = reasoningFields(provider, effort);
    if (fields.refusal !== undefined) {
      console.log(`  ${provider.padEnd(10)} ${fields.refusal}`);
      continue;
    }
    console.log(`  ${provider.padEnd(10)} ${JSON.stringify(fields.body)}`);
  }
}

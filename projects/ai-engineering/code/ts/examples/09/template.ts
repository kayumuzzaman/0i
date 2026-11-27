// EXAMPLE: one chat under three chat templates. The strings match the ones Transformers' chat-template
// guide shows; the format here (one string per role) is a simplification of the real Jinja templates.
type Role = "system" | "user" | "assistant";
type Template = {
  bos: string;
  roles: Record<Role, string>;
  generation: string;
};

const templates: Record<string, Template> = {
  "im_start blocks": {
    bos: "",
    roles: {
      system: "<|im_start|>system\n{content}<|im_end|>\n",
      user: "<|im_start|>user\n{content}<|im_end|>\n",
      assistant: "<|im_start|>assistant\n{content}<|im_end|>\n",
    },
    generation: "<|im_start|>assistant\n",
  },
  "Zephyr-7B-beta": {
    bos: "",
    roles: {
      system: "<|system|>\n{content}</s>\n",
      user: "<|user|>\n{content}</s>\n",
      assistant: "<|assistant|>\n{content}</s>\n",
    },
    generation: "<|assistant|>\n",
  },
  "Mistral-7B-Instruct-v0.1": {
    bos: "<s>",
    roles: {
      system: "[INST] {content} [/INST]",
      user: "[INST] {content} [/INST]",
      assistant: "{content}</s> ",
    },
    generation: "",
  },
};

const messages: { role: Role; content: string }[] = [
  { role: "user", content: "Hello, how are you?" },
  { role: "assistant", content: "I'm doing great." },
  { role: "user", content: "Say hi." },
];

// #region render
function render(t: Template, chat: { role: Role; content: string }[]): string {
  // split/join, not replace(): replace() would read "$&" in a message as a pattern.
  const body = chat.map((m) =>
    t.roles[m.role].split("{content}").join(m.content),
  );
  return t.bos + body.join("") + t.generation;
}
// #endregion render

for (const [name, template] of Object.entries(templates)) {
  console.log(`${name}:`);
  console.log(`  ${JSON.stringify(render(template, messages))}`);
}

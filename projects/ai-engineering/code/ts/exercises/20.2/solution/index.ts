export interface ScratchpadEntry {
  author: string;
  note: string;
}

export class SharedScratchpad {
  private entries: ScratchpadEntry[] = [];
  private kv = new Map<string, string>();

  appendNote(author: string, note: string): void {
    this.entries.push({ author, note });
  }

  getNotes(): ScratchpadEntry[] {
    return [...this.entries];
  }

  setKey(key: string, value: string): void {
    this.kv.set(key, value);
  }

  getKey(key: string): string | undefined {
    return this.kv.get(key);
  }

  formatTranscript(): string {
    return this.entries.map((e) => `[${e.author}] ${e.note}`).join("\n");
  }
}

export interface ScratchpadEntry {
  author: string;
  note: string;
}

export class SharedScratchpad {
  appendNote(_author: string, _note: string): void {
    // TODO: Append note to scratchpad
  }

  getNotes(): ScratchpadEntry[] {
    // TODO: Return notes
    return [];
  }

  setKey(_key: string, _value: string): void {
    // TODO: Store key value
  }

  getKey(_key: string): string | undefined {
    // TODO: Retrieve key value
    return undefined;
  }

  formatTranscript(): string {
    // TODO: Format all entries as "[author] note"
    return "";
  }
}

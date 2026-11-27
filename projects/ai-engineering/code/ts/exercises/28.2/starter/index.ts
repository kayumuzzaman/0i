/**
 * Exercise 28.2: PagedAttention Block Table Mapper
 * Starter template.
 */

export interface BlockCoordinate {
  physicalBlockId: number;
  blockOffset: number;
}

export class PagedBlockMapper {
  readonly blockSize: number;

  constructor(blockSize: number = 16, _totalBlocks: number = 32) {
    this.blockSize = blockSize;
  }

  getFreeBlockCount(): number {
    return 0;
  }

  allocateSequence(_seqId: string, _initialTokens: number): number[] {
    return [];
  }

  appendToken(_seqId: string, _currentTokenCount: number): BlockCoordinate {
    return { physicalBlockId: -1, blockOffset: -1 };
  }

  mapTokenToPhysical(_seqId: string, _tokenIndex: number): BlockCoordinate {
    return { physicalBlockId: -1, blockOffset: -1 };
  }

  releaseSequence(_seqId: string): number {
    return 0;
  }
}

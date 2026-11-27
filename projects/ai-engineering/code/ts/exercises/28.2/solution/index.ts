/**
 * Exercise 28.2: PagedAttention Block Table Mapper
 * Manages logical-to-physical block allocations and maps token indices to block coordinates.
 */

export interface BlockCoordinate {
  physicalBlockId: number;
  blockOffset: number;
}

export class PagedBlockMapper {
  readonly blockSize: number;
  private freeBlocks: number[];
  private seqBlockTables: Map<string, number[]>;

  constructor(blockSize: number = 16, totalBlocks: number = 32) {
    if (blockSize <= 0 || totalBlocks <= 0) {
      throw new Error("blockSize and totalBlocks must be positive");
    }
    this.blockSize = blockSize;
    this.freeBlocks = Array.from({ length: totalBlocks }, (_, i) => i);
    this.seqBlockTables = new Map();
  }

  getFreeBlockCount(): number {
    return this.freeBlocks.length;
  }

  allocateSequence(seqId: string, initialTokens: number): number[] {
    if (this.seqBlockTables.has(seqId)) {
      throw new Error(`Sequence ${seqId} already exists`);
    }
    const blocksNeeded = Math.ceil(initialTokens / this.blockSize) || 1;
    if (this.freeBlocks.length < blocksNeeded) {
      throw new Error("Out of physical memory blocks (KV cache full)");
    }
    const allocated: number[] = [];
    for (let i = 0; i < blocksNeeded; i++) {
      const block = this.freeBlocks.shift();
      if (block === undefined) {
        throw new Error("Out of physical memory blocks (KV cache full)");
      }
      allocated.push(block);
    }
    this.seqBlockTables.set(seqId, allocated);
    return allocated;
  }

  appendToken(seqId: string, currentTokenCount: number): BlockCoordinate {
    const table = this.seqBlockTables.get(seqId);
    if (!table) {
      throw new Error(`Sequence ${seqId} not found`);
    }
    const logicalBlockIdx = Math.floor(currentTokenCount / this.blockSize);
    const blockOffset = currentTokenCount % this.blockSize;

    // Allocate new block if moving to next block boundary
    if (logicalBlockIdx >= table.length) {
      if (this.freeBlocks.length === 0) {
        throw new Error("Out of physical memory blocks (KV cache full)");
      }
      const block = this.freeBlocks.shift();
      if (block === undefined) {
        throw new Error("Out of physical memory blocks (KV cache full)");
      }
      table.push(block);
    }

    const physicalBlockId = table[logicalBlockIdx];
    return { physicalBlockId, blockOffset };
  }

  mapTokenToPhysical(seqId: string, tokenIndex: number): BlockCoordinate {
    const table = this.seqBlockTables.get(seqId);
    if (!table) {
      throw new Error(`Sequence ${seqId} not found`);
    }
    const logicalBlockIdx = Math.floor(tokenIndex / this.blockSize);
    const blockOffset = tokenIndex % this.blockSize;

    if (logicalBlockIdx >= table.length) {
      throw new Error(`Token index ${tokenIndex} exceeds allocated blocks`);
    }

    return {
      physicalBlockId: table[logicalBlockIdx],
      blockOffset,
    };
  }

  releaseSequence(seqId: string): number {
    const table = this.seqBlockTables.get(seqId);
    if (!table) return 0;
    const count = table.length;
    this.freeBlocks.push(...table);
    this.seqBlockTables.delete(seqId);
    return count;
  }
}

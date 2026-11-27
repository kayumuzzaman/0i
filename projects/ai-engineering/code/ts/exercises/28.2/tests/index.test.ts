import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 28.2: PagedAttention Block Table Mapper", () => {
  it("allocates initial blocks and maps logical indices to physical coords", () => {
    const mapper = new exMod.PagedBlockMapper(16, 8);
    expect(mapper.getFreeBlockCount()).toBe(8);

    // Sequence with 30 tokens needs ceil(30 / 16) = 2 blocks
    const blocks = mapper.allocateSequence("seq_1", 30);
    expect(blocks.length).toBe(2);
    expect(mapper.getFreeBlockCount()).toBe(6);

    // Token 0 -> Block 0, offset 0
    const coord0 = mapper.mapTokenToPhysical("seq_1", 0);
    expect(coord0.physicalBlockId).toBe(blocks[0]);
    expect(coord0.blockOffset).toBe(0);

    // Token 17 -> Block 1, offset 1
    const coord17 = mapper.mapTokenToPhysical("seq_1", 17);
    expect(coord17.physicalBlockId).toBe(blocks[1]);
    expect(coord17.blockOffset).toBe(1);
  });

  it("appends new tokens across block boundary allocating new block dynamically", () => {
    const mapper = new exMod.PagedBlockMapper(16, 4);
    mapper.allocateSequence("seq_2", 16); // 1 block allocated: [0]
    expect(mapper.getFreeBlockCount()).toBe(3);

    // Token 16 is at the boundary: requires second block allocation!
    const coord16 = mapper.appendToken("seq_2", 16);
    expect(coord16.physicalBlockId).toBe(1);
    expect(coord16.blockOffset).toBe(0);
    expect(mapper.getFreeBlockCount()).toBe(2);
  });

  it("releases sequence and returns blocks to free pool", () => {
    const mapper = new exMod.PagedBlockMapper(16, 4);
    mapper.allocateSequence("seq_3", 32); // 2 blocks
    expect(mapper.getFreeBlockCount()).toBe(2);

    const released = mapper.releaseSequence("seq_3");
    expect(released).toBe(2);
    expect(mapper.getFreeBlockCount()).toBe(4);
  });

  it("throws when physical blocks are exhausted", () => {
    const mapper = new exMod.PagedBlockMapper(16, 1);
    expect(() => {
      mapper.allocateSequence("overflow", 32); // needs 2 blocks
    }).toThrow(/Out of physical memory blocks/);
  });
});

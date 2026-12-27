import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 37.1: SSE Protocol Encoder and Parser", () => {
  it("encodes structured messages into standard SSE format", () => {
    const codec = new exMod.SseCodec();
    const encoded = codec.encode({
      id: "42",
      event: "text-delta",
      data: '{"text":"Hello"}',
    });
    expect(encoded).toBe(
      'id: 42\nevent: text-delta\ndata: {"text":"Hello"}\n\n',
    );
  });

  it("handles multi-line data payloads during encoding", () => {
    const codec = new exMod.SseCodec();
    const encoded = codec.encode({
      event: "log",
      data: "line 1\nline 2",
    });
    expect(encoded).toBe("event: log\ndata: line 1\ndata: line 2\n\n");
  });

  it("parses raw SSE chunks into structured message objects", () => {
    const codec = new exMod.SseCodec();
    const raw = `id: 1
event: start
data: {"ready":true}

id: 2
event: text-delta
data: {"text":"Welcome"}

`;
    const parsed = codec.parse(raw);
    expect(parsed).toHaveLength(2);

    expect(parsed[0].id).toBe("1");
    expect(parsed[0].event).toBe("start");
    expect(parsed[0].data).toBe('{"ready":true}');

    expect(parsed[1].id).toBe("2");
    expect(parsed[1].event).toBe("text-delta");
    expect(parsed[1].data).toBe('{"text":"Welcome"}');
  });

  it("keeps spaces in data and skips comment lines", () => {
    const codec = new exMod.SseCodec();
    const parsed = codec.parse(": keep-alive\n\ndata:  two\ndata: end \n\n");
    expect(parsed).toHaveLength(1);
    expect(parsed[0].data).toBe(" two\nend ");
  });
});

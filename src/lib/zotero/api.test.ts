import { afterEach, describe, expect, it, vi } from "vitest";
import { zoteroClient } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("attachPdf", () => {
  it("creates the attachment, uploads the bytes and registers them", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const replies = [
      new Response(JSON.stringify({ successful: { "0": { key: "ATT12345" } } }), { status: 200 }),
      new Response(
        JSON.stringify({ url: "https://storage.example/up", contentType: "multipart/form-data; b=x", prefix: "P", suffix: "S", uploadKey: "UK" }),
        { status: 200 }
      ),
      new Response("", { status: 201 }),
      new Response(null, { status: 204 }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return replies.shift()!;
      })
    );
    const z = zoteroClient("KEY", "groups/1");
    const key = await z.attachPdf("PARENT01", new TextEncoder().encode("%PDF-1").buffer, "Paper.pdf");
    expect(key).toBe("ATT12345");
    expect(calls.map((c) => c.url)).toEqual([
      "https://api.zotero.org/groups/1/items",
      "https://api.zotero.org/groups/1/items/ATT12345/file",
      "https://storage.example/up",
      "https://api.zotero.org/groups/1/items/ATT12345/file",
    ]);
    const created = JSON.parse(String(calls[0].init.body));
    expect(created[0]).toMatchObject({ itemType: "attachment", parentItem: "PARENT01", linkMode: "imported_file" });
    expect(String(calls[1].init.body)).toContain("filename=Paper.pdf");
    expect(String(calls[1].init.body)).toContain("filesize=6");
    // The API key never goes to the storage host.
    expect(JSON.stringify(calls[2].init.headers)).not.toContain("KEY");
    expect(Buffer.from(calls[2].init.body as Buffer).toString()).toBe("P%PDF-1S");
    expect(String(calls[3].init.body)).toBe("upload=UK");
  });

  it("stops at the upload slot when Zotero already has the file", async () => {
    const replies = [
      new Response(JSON.stringify({ successful: { "0": "ATT2" } }), { status: 200 }),
      new Response(JSON.stringify({ exists: 1 }), { status: 200 }),
    ];
    const f = vi.fn(async () => replies.shift()!);
    vi.stubGlobal("fetch", f);
    expect(await zoteroClient("K", "users/9").attachPdf("P", new ArrayBuffer(3), "a.pdf")).toBe("ATT2");
    expect(f).toHaveBeenCalledTimes(2);
  });
});

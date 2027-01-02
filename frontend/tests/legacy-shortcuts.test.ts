import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrateLegacyShortcuts, type ShortcutWriter } from "../electron/legacy-shortcuts";

const ID = "cmabcdefghijklmnopqrstuvw";
const legacy = (target = "C:\\Users\\me\\AppData\\Local\\Programs\\flu\\flu.exe", id = ID) =>
  `[InternetShortcut]\nURL=${target}#/instances/${id}\n`;

let dir: string;
const at = (name: string) => path.join(dir, name);
const writer: ShortcutWriter = {
  write: (file, id) => { fs.writeFileSync(file, `lnk:${id}`); return true; },
  read: (file) => { const text = fs.readFileSync(file, "utf8"); return text.startsWith("lnk:") ? text.slice(4) : null; },
};
const run = (w = writer) => migrateLegacyShortcuts(dir, "flu.exe", w);

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "flu-lnk-")); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("legacy shortcut migration", () => {
  it("converts a legacy shortcut and removes the old file afterwards", () => {
    fs.writeFileSync(at("生存 1.21.url"), legacy());
    const checked: ShortcutWriter = {
      ...writer,
      write: (file, id) => { expect(fs.existsSync(at("生存 1.21.url"))).toBe(true); return writer.write(file, id); },
    };
    expect(run(checked)).toBe(1);
    expect(fs.readdirSync(dir)).toEqual(["生存 1.21.lnk"]);
    expect(writer.read(at("生存 1.21.lnk"))).toBe(ID);
    expect(run()).toBe(0);
  });

  it("leaves unrelated shortcuts untouched", () => {
    const others: Record<string, string> = {
      "web.url": "[InternetShortcut]\nURL=https://example.com/\n",
      "webroute.url": legacy("https://example.com"),
      "dev.url": legacy("http://127.0.0.1:5173"),
      "other.url": legacy("C:\\Games\\other.exe"),
      "prefix.url": legacy("C:\\Games\\notflu.exe"),
      "badid.url": legacy(undefined, "abc"),
      "extra.url": `${legacy()}IconIndex=0\n`,
      "crlf.url": legacy().replace(/\n/g, "\r\n"),
      "blank.url": `${legacy()}\n`,
      "copy.txt": legacy(),
    };
    for (const [name, body] of Object.entries(others)) fs.writeFileSync(at(name), body);
    expect(run()).toBe(0);
    for (const [name, body] of Object.entries(others)) expect(fs.readFileSync(at(name), "utf8")).toBe(body);
    expect(fs.readdirSync(dir)).toHaveLength(Object.keys(others).length);
  });

  it("keeps the old file when writing fails", () => {
    fs.writeFileSync(at("a.url"), legacy());
    expect(run({ ...writer, write: () => false })).toBe(0);
    expect(run({ ...writer, write: () => true })).toBe(0);
    expect(run({ ...writer, write: (file) => { fs.writeFileSync(file, "broken"); throw new Error("x"); } })).toBe(0);
    expect(fs.readdirSync(dir)).toEqual(["a.url"]);
  });

  it("never overwrites an existing shortcut and reuses a matching one", () => {
    fs.writeFileSync(at("a.url"), legacy());
    fs.writeFileSync(at("a.lnk"), "someone else");
    expect(run()).toBe(1);
    expect(fs.readFileSync(at("a.lnk"), "utf8")).toBe("someone else");
    expect(writer.read(at("a (2).lnk"))).toBe(ID);
    fs.writeFileSync(at("a.url"), legacy());
    expect(run()).toBe(1);
    expect(fs.readdirSync(dir).sort()).toEqual(["a (2).lnk", "a.lnk"]);
  });

  it("ignores a missing desktop", () => {
    expect(migrateLegacyShortcuts(at("missing"), "flu.exe", writer)).toBe(0);
  });
});

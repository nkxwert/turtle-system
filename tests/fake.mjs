import { readFileSync } from "node:fs";
import vm from "node:vm";
import { randomUUID } from "node:crypto";
export const tabs = [];
export const book = {
  getSheets: () => tabs,
  getSheetByName: (name) => tabs.find((t) => t.name === name),
  getId: () => "sample",
  insertSheet(name) {
    const id = tabs.length;
    const t = {
      name,
      values: [],
      notes: [],
      insertRowsBefore(n, count) {
        this.values.splice(
          n - 1,
          0,
          ...Array.from({ length: count }, () => []),
        );
        this.notes.splice(n - 1, 0, ...Array(count).fill(""));
      },
      deleteRows(n, count) {
        this.values.splice(n - 1, count);
        this.notes.splice(n - 1, count);
      },
      getLastRow() {
        return this.values.length;
      },
      hideColumns() {},
      appendRow(row) {
        this.values.push(row);
      },
      deleteRow(n) {
        this.deleteRows(n, 1);
      },
      getSheetId: () => id,
      getName() {
        return this.name;
      },
      setName(v) {
        this.name = v;
      },
      getDataRange() {
        return { getValues: () => structuredClone(this.values) };
      },
      capacity: 1000,
      getMaxRows() {
        return Math.max(this.capacity, this.values.length);
      },
      insertRowsAfter(n, count) {
        if (n !== this.getMaxRows()) throw Error("expect append to grid");
        this.capacity = n + count;
      },
      setFrozenRows() {},
      getRange(n, col, count, width) {
        return {
          getValue: () => t.values[n - 1]?.[col - 1] ?? "",
          setNote: (v) => (t.notes[n - 1] = v),
          getNote: () => t.notes[n - 1] || "",
          setFontColor() {},
          setBorder() {},
          createTextFinder(op) {
            return {
              matchEntireCell() {
                return this;
              },
              findAll() {
                return t.values.flatMap((r, i) =>
                  r[0] === op ? [{ getRow: () => i + 1 }] : [],
                );
              },
              findNext() {
                return t.values.some((row) => row[0] === op);
              },
            };
          },
          setFontColors() {},
          setFontWeight() {},
          setNumberFormat() {},
          setBackground() {
            return { setFontColor() {} };
          },
          getValues() {
            return t.values
              .slice(n - 1, n - 1 + count)
              .map((v) => v.slice(col - 1, col - 1 + width));
          },
          setValues(arr) {
            arr.forEach((r, i) => {
              if (r.length !== width) throw Error("width");
              t.values[n + i - 1] ??= [];
              t.values[n + i - 1].splice(col - 1, width, ...r);
            });
          },
        };
      },
    };
    tabs.push(t);
    return t;
  },
};
const props = { key: "test" };
const ctx = {
  Utilities: { getUuid: randomUUID },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (k) => props[k],
      setProperty(k, v) {
        props[k] = v;
      },
    }),
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  SpreadsheetApp: {
    BorderStyle: { SOLID_THICK: 1 },
    getActiveSpreadsheet: () => book,
    openById: () => book,
    flush() {},
  },
  ContentService: {
    createTextOutput: (s) => ({ setMimeType: () => s }),
    MimeType: {},
  },
};
vm.runInNewContext(readFileSync("Sheet.gs", "utf8"), ctx);
ctx.setup();
export const gas = (body) =>
  JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }));
export const setup = ctx.setup;

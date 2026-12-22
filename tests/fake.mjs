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
      getLastRow() {
        return this.values.length;
      },
      hideColumns() {},
      appendRow(row) {
        this.values.push(row);
      },
      deleteRow(n) {
        this.values.splice(n - 1, 1);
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
      getMaxRows: () => 1000,
      setFrozenRows() {},
      getRange(n, col, count, width) {
        return {
          createTextFinder(op) {
            return {
              matchEntireCell() {
                return this;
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

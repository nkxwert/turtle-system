function setup() {
  const p = PropertiesService.getScriptProperties();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    p.setProperty("id", book.getId());
    if (!p.getProperty("key"))
      p.setProperty("key", Utilities.getUuid() + Utilities.getUuid());
    const current = book.getSheetByName("점수");
    if (!current) {
      if (book.getSheetByName("팀 합계")) throw Error("점수 탭을 확인하세요.");
      startRound_(book, ["미션 01", "미션 02", "미션 03"], []);
      return;
    }
    const [head, ...rows] = current.getDataRange().getValues();
    if (head.length === 8) return;
    if (head.length < 8 || head.slice(-2).join() !== "합계,버전")
      throw Error("점수 열을 확인하세요.");
    // Keep the full original pair and carry forward the first three scores.
    const carry = rows
      .filter((r) => r[0] !== "")
      .map((r) => {
        const scores = r.slice(3, 6);
        return [
          ...r.slice(0, 6),
          scores.reduce((sum, x) => sum + Number(x), 0),
          Date.now(),
        ];
      });
    startRound_(book, head.slice(3, 6), carry);
  } finally {
    lock.releaseLock();
  }
}

function startRound_(book, missions, rows) {
  const old = book.getSheetByName("점수"),
    totals = book.getSheetByName("팀 합계");
  if (old && !totals) throw Error("팀 합계 탭을 확인하세요.");
  const next =
    1 +
    book.getSheets().reduce((max, s) => {
      const match = s.getName().match(/^(?:점수|팀 합계) (\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
  // Stage both tabs before touching the live pair. Formula references track renames.
  const tag = Utilities.getUuid();
  const s = book.insertSheet("new_" + tag),
    t = book.insertSheet("sum_" + tag);
  if (rows.length + 1 > s.getMaxRows())
    s.insertRowsAfter(s.getMaxRows(), rows.length + 1 - s.getMaxRows());
  s.setFrozenRows(1);
  s.getRange("A:A").setNumberFormat("@");
  s.getRange(1, 1, rows.length + 1, 8).setValues([
    ["학번", "이름", "팀", ...missions, "합계", "버전"],
    ...rows,
  ]);
  s.getRange("A1:H1").setBackground("#2455dd").setFontColor("white");
  const ref = "'" + s.getName() + "'!";
  t.getRange(1, 1, 3, 2).setValues([
    ["팀", "점수"],
    ...["토끼팀", "거북이팀"].map((name, i) => [
      name,
      "=SUMIF(" + ref + "C:C,A" + (i + 2) + "," + ref + "G:G)",
    ]),
  ]);
  SpreadsheetApp.flush();
  const moves = [];
  function rename(sheet, name) {
    const before = sheet.getName();
    sheet.setName(name);
    moves.push([sheet, before]);
  }
  try {
    if (old) {
      rename(old, "점수 " + next);
      rename(totals, "팀 합계 " + next);
    }
    rename(s, "점수");
    rename(t, "팀 합계");
    SpreadsheetApp.flush();
  } catch (err) {
    for (const [sheet, before] of moves.reverse()) sheet.setName(before);
    SpreadsheetApp.flush();
    throw err;
  }
  return s.getSheetId();
}
function doPost(e) {
  const json = (x) =>
    ContentService.createTextOutput(JSON.stringify(x)).setMimeType(
      ContentService.MimeType.JSON,
    );
  const p = PropertiesService.getScriptProperties(),
    { key, row, compact, remove, reset, round } = JSON.parse(
      e.postData.contents,
    );
  if (!key || key !== p.getProperty("key")) return json({});
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const book = SpreadsheetApp.openById(p.getProperty("id"));
    const sheetUrl =
      "https://docs.google.com/spreadsheets/d/" +
      book.getId() +
      "/edit?usp=drivesdk";
    const s = book.getSheetByName("점수");
    const [head, ...values] = s.getDataRange().getValues();
    const missions = head.slice(3, -2),
      teams = ["토끼팀", "거북이팀"];
    if (
      head.slice(-2).join() !== "합계,버전" ||
      !missions.length ||
      missions.some((x) => !x)
    )
      return json({});
    const current = s.getSheetId();
    if ((row || remove || reset) && round !== current)
      return json({ conflict: true });
    if (reset === true) {
      const fresh = startRound_(book, missions.slice(0, 3), []);
      return json({
        round: fresh,
        missions: missions.slice(0, 3),
        rows: [],
        sheetUrl,
        archived: true,
      });
    }
    if (remove) {
      const i = values.findIndex((v) => String(v[0]) === remove.id);
      if (i < 0 || Number(values[i][head.length - 1]) !== remove.version)
        return json({ conflict: true });
      s.deleteRow(i + 2);
      SpreadsheetApp.flush();
      return json({ deleted: remove.id });
    }
    if (row) {
      const i = values.findIndex((v) => String(v[0]) === row.id);
      if (
        JSON.stringify(missions) !== JSON.stringify(row.missions) ||
        (i < 0 ? 0 : Number(values[i][head.length - 1])) !== row.version
      )
        return json({ conflict: true });
      const n = i < 0 ? values.length : i;
      const v = [
        row.id,
        row.name,
        teams[row.team],
        ...row.scores.map((x) => (x === null ? "" : x)),
        row.scores.reduce((a, b) => a + b, 0),
        Math.max(Date.now(), row.version + 1),
      ];
      s.getRange(n + 2, 1, 1, head.length).setValues([v]);
      SpreadsheetApp.flush();
      if (compact)
        return json({
          saved: {
            id: row.id,
            name: row.name,
            team: row.team,
            scores: row.scores,
            version: v[v.length - 1],
          },
        });
      values[n] = v;
    }
    return json({
      round: current,
      sheetUrl,
      missions,
      rows: values
        .filter((v) => v[0] !== "")
        .map((v) => ({
          id: String(v[0]),
          name: v[1],
          team: teams.indexOf(v[2]),
          scores: v.slice(3, -2).map((x) => (x === "" ? null : x)),
          version: Number(v[v.length - 1]),
        })),
    });
  } finally {
    lock.releaseLock();
  }
}

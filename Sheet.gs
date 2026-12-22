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
      if (totals) rename(totals, "팀 합계 " + next);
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
    const req = JSON.parse(e.postData.contents);
    if (req.bridge)
      return json(bridge_(book, s, req, missions, values, sheetUrl, p));
    if (p.getProperty("replica") && (row || remove || reset))
      return json({ conflict: true });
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

// All bridge calls run inside doPost's script lock. The journal is append-only.
function bridge_(book, s, req, missions, values, sheetUrl, p) {
  const action = req.bridge;
  if (action === "ping") return { protocol: 2, ok: true };
  if (missions.length !== 3)
    return { error: "setup을 실행해 미션 3개로 전환하세요." };
  const state = JSON.parse(p.getProperty("replica") || "null");
  const current = state ? state.round : s.getSheetId();
  const teams = ["토끼팀", "거북이팀"];
  const rows = values
    .filter((v) => v[0] !== "")
    .map((v) => ({
      id: String(v[0]),
      name: v[1],
      team: teams.indexOf(v[2]),
      scores: v.slice(3, 6).map((x) => (x === "" ? null : x)),
      version: Number(v[7]),
    }));
  let journal = book.getSheetByName("비상 기록");
  const cursor = journal ? journal.getLastRow() : 0;
  const common = {
    protocol: 2,
    sheetUrl,
    missions,
    round: current,
    cursor,
    rev: state ? state.rev : 0,
  };
  if (action === "pull") {
    const ack = state ? state.cursor : 0;
    if (ack > cursor) return { error: "비상 기록 탭을 복구하세요." };
    const count = cursor - Math.max(1, ack);
    const events =
      count > 0
        ? journal
            .getRange(cursor - count + 1, 3, count, 1)
            .getValues()
            .map((v) => JSON.parse(v[0]))
        : [];
    return Object.assign(common, { events, rows: req.seed ? rows : undefined });
  }
  if (action === "apply") {
    const d = req.snapshot;
    if (cursor !== req.cursor || d.rev < common.rev || d.round < current)
      return { conflict: true };
    if (!state && req.seed && JSON.stringify(rows) !== JSON.stringify(req.seed))
      return { conflict: true };
    if (d.round !== current) s = startRoundSheet_(book, d.missions);
    if (
      !state ||
      common.rev !== d.rev ||
      state.cursor !== cursor ||
      req.force
    ) {
      const grid = d.rows.map((r) => sheetRow_(r, teams));
      s.getRange(1, 4, 1, 3).setValues([d.missions]);
      const n = Math.max(grid.length, s.getLastRow() - 1);
      while (grid.length < n) grid.push(["", "", "", "", "", "", "", ""]);
      if (n + 1 > s.getMaxRows())
        s.insertRowsAfter(s.getMaxRows(), n + 1 - s.getMaxRows());
      if (n) s.getRange(2, 1, n, 8).setValues(grid);
      s.getRange("A1:H1").setBackground("#2455dd").setFontColor("white");
      s.hideColumns(8);
      if (n) {
        s.getRange(2, 3, n, 1).setFontColors(
          grid.map((v) => [v[2] === teams[0] ? "#be2020" : "#147542"]),
        );
        s.getRange(2, 7, n, 1).setFontWeight("bold");
      }
      let summary =
        book.getSheetByName("팀 합계") || book.insertSheet("팀 합계");
      summary
        .getRange(1, 1, 3, 4)
        .setValues([
          ["팀", "인원", "총점", "순위"],
          ...teams.map((name, i) => [
            name,
            "=COUNTIF('점수'!C:C,A" + (i + 2) + ")",
            "=SUMIF('점수'!C:C,A" + (i + 2) + ",'점수'!G:G)",
            "=RANK(C" + (i + 2) + ",C2:C3,0)",
          ]),
        ]);
      summary.setFrozenRows(1);
      SpreadsheetApp.flush();
    }
    p.setProperty(
      "replica",
      JSON.stringify({
        cursor,
        round: d.round,
        prefs: d.prefs,
        rev: d.rev,
        lastSync: Date.now(),
      }),
    );
    return { protocol: 2, ok: true };
  }
  if (!state) return { error: "먼저 Supabase 연결을 완료하세요." };
  if (state.cursor > cursor) return { error: "비상 기록 탭을 복구하세요." };
  if (req.emergency && !state.prefs.auto && state.prefs.mode !== "apps")
    return { error: "자동 전환이 꺼져 있습니다." };
  if (!req.emergency && state.prefs.mode !== "apps") return { conflict: true };
  const event = req.event;
  const result = Object.assign(common, {
    prefs: state.prefs,
    lastSync: state.lastSync,
    pending: Math.max(0, cursor - Math.max(1, state.cursor)),
    emergency: state.prefs.mode !== "apps",
  });
  if (action === "save" || action === "delete") {
    if (event.round !== current) return { conflict: true };
    if (
      action === "save" &&
      (event.row.scores.length !== 3 ||
        JSON.stringify(event.row.missions) !== JSON.stringify(missions))
    )
      return { conflict: true };
    const r = event.row;
    const saved = {
      id: r.id,
      name: r.name,
      team: r.team,
      scores: r.scores,
      version: event.stamp,
    };
    const answer = action === "save" ? { saved } : { deleted: r.id };
    if (
      journal &&
      journal
        .getRange("A:A")
        .createTextFinder(event.op)
        .matchEntireCell(true)
        .findNext()
    )
      return Object.assign(result, answer);
    const i = values.findIndex((v) => String(v[0]) === r.id);
    if (!result.emergency && (i < 0 ? 0 : Number(values[i][7])) !== r.version)
      return { conflict: true };
    if (!journal) {
      journal = book.insertSheet("비상 기록");
      journal.appendRow(["요청 ID", "기록 시각", "변경 내역"]);
    }
    journal.appendRow([event.op, new Date(), JSON.stringify(event)]);
    SpreadsheetApp.flush();
    if (action === "delete") {
      if (i >= 0) s.deleteRow(i + 2);
    } else {
      s.getRange(i < 0 ? s.getLastRow() + 1 : i + 2, 1, 1, 8).setValues([
        sheetRow_(saved, teams),
      ]);
    }
    SpreadsheetApp.flush();
    result.pending =
      journal.getLastRow() - state.cursor - (state.cursor === 0 ? 1 : 0);
    return Object.assign(result, answer);
  }
  result.totals = teams.map((_, i) =>
    rows
      .filter((r) => r.team === i)
      .reduce((n, r) => n + r.scores.reduce((a, b) => a + Number(b), 0), 0),
  );
  if (action === "lookup")
    result.student = rows.find((r) => r.id === event.id) || null;
  if (action === "list") result.rows = rows;
  return result;
}
function sheetRow_(r, teams) {
  return [
    r.id,
    r.name,
    teams[r.team],
    ...r.scores.map((x) => (x === null ? "" : x)),
    r.scores.reduce((a, b) => a + Number(b), 0),
    r.version,
  ];
}
function startRoundSheet_(book, missions) {
  startRound_(book, missions, []);
  return book.getSheetByName("점수");
}

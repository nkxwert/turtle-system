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
      return prepare_(book, book.getSheetByName("점수"));
    }
    const [head, ...rows] = current.getDataRange().getValues();
    if (head.length === 8 || head[7] === "버전") return prepare_(book, current);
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
    prepare_(book, book.getSheetByName("점수"));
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
// I contains the display number. The sheet ID no longer changes on reset.
function labels_(s) {
  return s
    .getRange("A:A")
    .createTextFinder("학번")
    .matchEntireCell(true)
    .findAll()
    .map((r) => r.getRow())
    .sort((a, b) => a - b);
}
function header_(s, n, active) {
  const band = s.getRange(n, 1, 1, 9);
  band.setBackground(active ? "#2455dd" : "#344760");
  band.setFontColor("white");
  band.setFontWeight("bold");
  band.setBorder(
    true,
    null,
    null,
    null,
    null,
    null,
    "#172a4a",
    SpreadsheetApp.BorderStyle.SOLID_THICK,
  );
}
function summary_(book, s) {
  const t = book.getSheetByName("팀 합계") || book.insertSheet("팀 합계");
  const table = [["팀", "인원", "총점", "순위", "회차"]];
  for (const n of labels_(s)) {
    const label = s.getRange(n, 9).getValue();
    const first = table.length + 1;
    for (const team of ["토끼팀", "거북이팀"]) {
      const i = table.length + 1;
      const criteria = "'점수'!C:C,A" + i + ",'점수'!I:I,E" + i;
      table.push([
        team,
        "=COUNTIFS(" + criteria + ")",
        "=SUMIFS('점수'!G:G," + criteria + ")",
        "=RANK(C" + i + ",C" + first + ":C" + (first + 1) + ",0)",
        label,
      ]);
    }
  }
  capacity_(t, table.length);
  t.getRange(1, 1, table.length, 5).setValues(table);
  t.setFrozenRows(1);
}
function capacity_(s, n) {
  if (n > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), n - s.getMaxRows());
}
function prepare_(book, s) {
  const first = s.getRange(1, 1, 1, 9).getValues()[0];
  if (first.slice(6, 8).join() !== "합계,버전")
    throw Error("미션 3개와 합계, 버전 열을 확인하세요.");
  if (/^\d+번$/.test(first[8])) return;
  const previous = book
    .getSheets()
    .map((tab) => ({
      tab,
      num: Number((/^점수 (\d+)$/.exec(tab.getName()) || [])[1]),
    }))
    .filter((x) => x.num)
    .sort((a, b) => b.num - a.num);
  const num = (previous[0]?.num || 0) + 1;
  const end = s.getLastRow();
  if (
    s
      .getRange(1, 9, end, 1)
      .getValues()
      .some((v) => v[0])
  )
    throw Error("점수 탭 I열을 비워 주세요.");
  s.getRange(1, 9, end, 1).setValues(
    Array.from({ length: end }, () => [num + "번"]),
  );
  for (const { tab, num } of previous) {
    const rows = tab.getDataRange().getValues();
    if (rows[0].length !== 8 || rows[0][0] !== "학번" || rows[0][7] !== "버전")
      continue;
    const at = s.getLastRow() + 1;
    capacity_(s, at + rows.length - 1);
    s.getRange(at, 1, rows.length, 9).setValues(
      rows.map((row) => [...row, num + "번"]),
    );
    header_(s, at, false);
  }
  header_(s, 1, true);
  s.hideColumns(8);
  summary_(book, s);
}
function roundId_(s) {
  const note = s.getRange(1, 9).getNote();
  return /^round=\d+$/.test(note) ? Number(note.slice(6)) : s.getSheetId();
}
function advance_(book, s, missions, id) {
  if (roundId_(s) === id) {
    summary_(book, s);
    return false;
  }
  const num = parseInt(s.getRange(1, 9).getValue(), 10) + 1;
  s.insertRowsBefore(1, 1);
  s.getRange(1, 1, 1, 9).setValues([
    ["학번", "이름", "팀", ...missions, "합계", "버전", num + "번"],
  ]);
  s.getRange(1, 9).setNote("round=" + id);
  s.setFrozenRows(1);
  header_(s, 1, true);
  header_(s, 2, false);
  summary_(book, s);
  SpreadsheetApp.flush();
  return true;
}
function writeRows_(s, first, rows, liveCount) {
  if (!rows.length) return;
  const extra = first + rows.length - 2 - liveCount;
  if (extra > 0) {
    const boundary = liveCount + 2;
    if (s.getLastRow() >= boundary) s.insertRowsBefore(boundary, extra);
    else capacity_(s, first + rows.length - 1);
  }
  const label = s.getRange(1, 9).getValue();
  const block = s.getRange(first, 1, rows.length, 9);
  s.getRange(first, 1, rows.length, 1).setNumberFormat("@");
  block.setValues(rows.map((row) => [...row, label]));
  block.setBackground("#ffffff");
  block.setFontColor("#18253e");
  block.setFontWeight("normal");
  block.setBorder(false, null, null, null, null, false);
  s.getRange(first, 3, rows.length, 1).setFontColors(
    rows.map((v) => [v[2] === "토끼팀" ? "#be2020" : "#147542"]),
  );
  s.getRange(first, 7, rows.length, 1).setFontWeight("bold");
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
    prepare_(book, s);
    const [first, archive] = labels_(s);
    if (first !== 1) throw Error("점수 머리글을 확인하세요.");
    const [head, ...values] = s
      .getRange(1, 1, archive ? archive - 1 : s.getLastRow(), 8)
      .getValues();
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
    const current = roundId_(s);
    if ((row || remove || reset) && round !== current)
      return json({ conflict: true });
    if (reset === true) {
      const fresh = current + 1;
      advance_(book, s, missions, fresh);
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
      writeRows_(s, n + 2, [v], values.length);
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
  const current = state ? state.round : roundId_(s);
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
    const advanced =
      d.round !== current && advance_(book, s, d.missions, d.round);
    if (
      !state ||
      common.rev !== d.rev ||
      state.cursor !== cursor ||
      req.force
    ) {
      const grid = d.rows.map((r) => sheetRow_(r, teams));
      s.getRange(1, 4, 1, 3).setValues([d.missions]);
      const liveCount = advanced ? 0 : values.length;
      writeRows_(s, 2, grid, liveCount);
      if (grid.length < liveCount)
        s.deleteRows(2 + grid.length, liveCount - grid.length);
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
    const currentVersion = i < 0 ? 0 : Number(values[i][7]);
    if (currentVersion !== r.version) {
      if (!result.emergency) return { conflict: true };
      // The primary may have a newer version than its last sheet export.
      // Never replace a pending change for this student with a stale draft.
      if (result.pending) {
        const pending = journal
          .getRange(cursor - result.pending + 1, 3, result.pending, 1)
          .getValues();
        if (pending.some(([raw]) => JSON.parse(raw).row.id === r.id))
          return { conflict: true };
      }
    }
    if (!journal) {
      journal = book.insertSheet("비상 기록");
      journal.appendRow(["요청 ID", "기록 시각", "변경 내역"]);
    }
    journal.appendRow([event.op, new Date(), JSON.stringify(event)]);
    SpreadsheetApp.flush();
    if (action === "delete") {
      if (i >= 0) s.deleteRow(i + 2);
    } else {
      writeRows_(
        s,
        i < 0 ? values.length + 2 : i + 2,
        [sheetRow_(saved, teams)],
        values.length,
      );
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

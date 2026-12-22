function setup() {
  const p = PropertiesService.getScriptProperties();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  p.setProperty("id", book.getId());
  if (!p.getProperty("key"))
    p.setProperty("key", Utilities.getUuid() + Utilities.getUuid());
  if (!book.getSheetByName("점수")) {
    const s = book.insertSheet("점수");
    s.appendRow([
      "학번",
      "이름",
      "팀",
      "미션 01",
      "미션 02",
      "미션 03",
      "미션 04",
      "미션 05",
      "합계",
      "버전",
    ]);
    s.setFrozenRows(1);
    s.getRange("A:A").setNumberFormat("@");
    s.getRange("A1:J1").setBackground("#2455dd").setFontColor("white");
    const t = book.insertSheet("팀 합계");
    t.appendRow(["팀", "점수"]);
    ["토끼팀", "거북이팀"].forEach((name, i) =>
      t.appendRow([
        name,
        "=SUMIF(점수!C:C,A" +
          (i + 2) +
          ',INDEX(점수!A:ZZ,0,MATCH("합계",점수!1:1,0)))',
      ]),
    );
  }
}
function doPost(e) {
  const json = (x) =>
    ContentService.createTextOutput(JSON.stringify(x)).setMimeType(
      ContentService.MimeType.JSON,
    );
  const p = PropertiesService.getScriptProperties(),
    { key, row, compact, remove } = JSON.parse(e.postData.contents);
  if (!key || key !== p.getProperty("key")) return json({});
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const s = SpreadsheetApp.openById(p.getProperty("id")).getSheetByName(
      "점수",
    );
    const [head, ...values] = s.getDataRange().getValues();
    const missions = head.slice(3, -2),
      teams = ["토끼팀", "거북이팀"];
    if (
      head.slice(-2).join() !== "합계,버전" ||
      !missions.length ||
      missions.some((x) => !x)
    )
      return json({});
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

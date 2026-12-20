// ============================================================
// 채널별 "예약 소진일 · 다음 준비물" 계산 (화면 맨 위 한 장)
// ------------------------------------------------------------
// 사람이 따로 숫자를 넣지 않아도 되도록, 루틴들이 일별데이터 탭에
// 남기는 행(상태·비고·예약발행일)만 보고 계산합니다.
// 순수 함수만 있어서 브라우저와 node 양쪽에서 쓸 수 있습니다.
// ============================================================

// "2026. 8. 20", "2026-08-20", "2026-8-2", "Date(2026,7,20)" → "2026-08-20"
function parseDateStr(v) {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  if (!s) return "";
  let m = s.match(/^Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})/);
  if (m) return ymd(+m[1], +m[2] + 1, +m[3]);
  m = s.match(/^(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  return "";
}

function ymd(y, mo, d) {
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// 기기 시간대 기준 오늘 (UTC로 바꾸면 한국 오전에 하루 전 날짜가 나옴)
function localTodayStr(now) {
  const d = now ? new Date(now) : new Date();
  return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

function daysBetween(fromStr, toStr) {
  const a = Date.UTC(+fromStr.slice(0, 4), +fromStr.slice(5, 7) - 1, +fromStr.slice(8, 10));
  const b = Date.UTC(+toStr.slice(0, 4), +toStr.slice(5, 7) - 1, +toStr.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

function addDays(dateStr, n) {
  const d = new Date(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)));
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// weekday: 0=일 ... 6=토. today 포함 그 이후 첫 해당 요일
function nextWeekday(todayStr, weekday) {
  const d = new Date(Date.UTC(+todayStr.slice(0, 4), +todayStr.slice(5, 7) - 1, +todayStr.slice(8, 10)));
  const diff = (weekday - d.getUTCDay() + 7) % 7;
  return addDays(todayStr, diff);
}

function shortDate(dateStr) {
  if (!dateStr) return "";
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const d = new Date(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)));
  return `${+dateStr.slice(5, 7)}/${+dateStr.slice(8, 10)}(${DOW[d.getUTCDay()]})`;
}

function linkOf(note) {
  const m = String(note || "").match(/https?:\/\/\S+/);
  return m ? m[0] : "";
}

const _rank = { critical: 0, warning: 1, good: 2 };

// rows: normalizeDaily() 결과 (date, channel, status, note, reserveDate)
// tracked: config.js 의 TRACKED_CHANNELS
function buildChannelStatus(rows, tracked, todayStr) {
  const today = todayStr || localTodayStr();
  const list = tracked.map((ch) => {
    const mine = rows.filter((r) => r.channel === ch.name);
    const fn = { "daily-auto": statusDailyAuto, queue: statusQueue, weekly: statusWeekly }[ch.mode];
    const s = fn ? fn(mine, ch, today) : { role: "warning", badge: "?", until: "", next: "설정 확인" };
    return { ...ch, ...s };
  });
  return list.sort((a, b) => _rank[a.role] - _rank[b.role] || (a.daysLeft ?? -99) - (b.daysLeft ?? -99));
}

// 매일 루틴이 당일 예약을 거는 채널 (스레드·인스타)
function statusDailyAuto(rows, ch, today) {
  let cover = "";
  rows.forEach((r) => {
    if (r.status !== "예약발행완료" && r.status !== "발행완료") return;
    const d = r.reserveDate || r.date;
    if (d > cover) cover = d;
  });
  if (!cover) {
    return { role: "critical", badge: "기록 없음", daysLeft: null, until: "기록 없음", next: `${ch.routine || "루틴"} 확인` };
  }
  const left = daysBetween(today, cover);
  const until = `${shortDate(cover)}까지 예약`;
  if (left >= 0) return { role: "good", badge: left === 0 ? "오늘 분 OK" : `${left + 1}일분`, daysLeft: left, until, next: "없음 (자동)" };
  // 어제까지 예약됨 = 오늘 분은 저녁 루틴이 걸 예정이라 정상으로 봅니다. 이틀째 비면 빨간불.
  if (left === -1) return { role: "good", badge: "오늘 분 예정", daysLeft: left, until, next: `없음 (오늘 ${ch.routineTime || "루틴"}이 예약)` };
  return { role: "critical", badge: `${-left}일 비어 있음`, daysLeft: left, until, next: `${ch.routine || "루틴"}이 멈췄는지 확인` };
}

// 글을 여러 편 미리 예약해 두는 채널 (티스토리)
function statusQueue(rows, ch, today) {
  const usedLinks = new Set();
  let last = "";
  let count = 0;
  rows.forEach((r) => {
    if (r.status === "예약발행완료" || r.status === "발행완료") {
      const l = linkOf(r.note);
      if (l) usedLinks.add(l);
    }
    if (r.status === "예약발행완료" && r.reserveDate && r.reserveDate >= today) {
      count += 1;
      if (r.reserveDate > last) last = r.reserveDate;
    }
  });

  const seen = new Set();
  let ready = 0, waiting = 0;
  rows.forEach((r) => {
    if (r.status !== "초안대기") return;
    if (/통합됨|발행 안 함/.test(r.note)) return;
    const l = linkOf(r.note);
    if (l && (usedLinks.has(l) || seen.has(l))) return;
    if (l) seen.add(l);
    if (r.note.includes("썸네일완료")) ready += 1;
    else waiting += 1;
  });

  let next;
  if (ready > 0) next = `썸네일 끝난 초안 ${ready}편 예약 걸기`;
  else if (waiting > 0) next = `초안 ${waiting}편 썸네일 넣기`;
  else next = "새 글 쓰기";
  if (ready > 0 && waiting > 0) next += ` (썸네일 대기 ${waiting}편)`;

  if (!last) return { role: "critical", badge: "예약 0편", daysLeft: null, until: "예약된 글 없음", next, ready, waiting };
  const left = daysBetween(today, last);
  const role = left <= (ch.urgentDays ?? 3) ? "critical" : left <= (ch.warnDays ?? 7) ? "warning" : "good";
  return { role, badge: `${count}편 · D-${left}`, daysLeft: left, until: `${shortDate(last)} 소진`, next, ready, waiting };
}

// 주 1회 정해진 요일에 나가는 채널 (카카오 소식지)
function statusWeekly(rows, ch, today) {
  const due = nextWeekday(today, ch.weekday);
  const dueLabel = shortDate(due);
  let lastReserved = "";
  let draftForDue = null;
  rows.forEach((r) => {
    if ((r.status === "예약발행완료" || r.status === "발행완료") && r.reserveDate > lastReserved) lastReserved = r.reserveDate;
    if (r.status === "초안대기" && r.reserveDate === due) draftForDue = r;
  });
  const left = daysBetween(today, due);
  if (lastReserved && lastReserved >= due) {
    const coverLeft = daysBetween(today, lastReserved);
    return { role: coverLeft <= 3 ? "warning" : "good", badge: `D-${coverLeft}`, daysLeft: coverLeft, until: `${shortDate(lastReserved)}분까지 예약`, next: coverLeft <= 3 ? `${ch.draftRoutine || "다음 호 초안"} 확인` : "없음" };
  }
  const until = lastReserved ? `마지막 ${shortDate(lastReserved)}` : "예약 기록 없음";
  if (draftForDue) {
    return { role: left <= 3 ? "critical" : "warning", badge: `초안 있음 · D-${left}`, daysLeft: left, until, next: `${dueLabel} 발행분 예약 걸기 (${draftForDue.note || "초안"})` };
  }
  return { role: left <= 3 ? "critical" : "warning", badge: `D-${left}`, daysLeft: left, until, next: `${dueLabel} 발행분 초안 준비 (${ch.draftRoutine || "초안 루틴"})` };
}

if (typeof module !== "undefined") {
  module.exports = { parseDateStr, localTodayStr, buildChannelStatus, nextWeekday, daysBetween };
}

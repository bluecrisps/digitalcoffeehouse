"use strict";

/*
 * 디지털 커피하우스 MVP (서버 API 연동 버전, DEV-FE-001)
 * 상태 관리(가입·로그인·사색·대댓글·신고·신청)는 전부 서버 API가 담당합니다.
 * 베일 규칙은 서버가 강제합니다: GET /api/agendas/:key는 잠긴 상태에서는
 * posts 필드 자체를 반환하지 않으며, 이 클라이언트는 응답 구조 그대로 렌더링합니다.
 */

var AGENDA_KEYS = ["part1", "part2", "part3"];

// 서버 응답의 날짜 필드(createdAt)를 표시용으로 포맷합니다.
function formatDate(value) {
  var date = new Date(value);
  if (isNaN(date.getTime())) return "";
  return date.toLocaleString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function $(selector, root) {
  return (root || document).querySelector(selector);
}

// 시드 샘플 글 배지: posts/replies의 isExample이 true일 때만 표시합니다(하위호환).
function exampleBadge(item) {
  return item && item.isExample === true
    ? '<span class="example-badge">예시 글</span>'
    : "";
}

function $$(selector, root) {
  return Array.prototype.slice.call((root || document).querySelectorAll(selector));
}

// --------------------------------------------------------------------------
// API 클라이언트
// 모든 요청에 credentials: "same-origin"을 사용합니다 (HttpOnly 세션 쿠키).
// 에러 응답 {error}는 ApiError.message로 전달되며, 각 폼의 오류 영역에 표시합니다.
// 네트워크 오류(서버 미실행 등)는 인라인 오류로 변환합니다.
// --------------------------------------------------------------------------
function ApiError(status, message) {
  this.name = "ApiError";
  this.status = status;
  this.message = message;
}
ApiError.prototype = Object.create(Error.prototype);
ApiError.prototype.constructor = ApiError;

function isAuthExpired(err) {
  return err && err.status === 401;
}

function api(path, options) {
  var opts = options || {};
  var init = {
    method: opts.method || "GET",
    credentials: "same-origin",
    headers: {}
  };
  // 서버 멱등성 키를 실을 수 있습니다 (모의 신청 이중 제출 방지).
  if (opts.headers) {
    Object.keys(opts.headers).forEach(function (k) {
      init.headers[k] = opts.headers[k];
    });
  }
  var body = opts.body;
  if (body !== undefined && body !== null) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  } else if (init.method === "POST") {
    init.headers["Content-Type"] = "application/json";
    init.body = "{}";
  }

  return fetch(path, init)
    .then(function (res) {
      // C-01: 서버가 Content-Type에 charset을 주지 않아도 한글이 깨지지 않도록
      // 바이트를 UTF-8로 직접 디코딩합니다 (res.json()은 인코딩을 존중해 깨질 수 있음).
      return res
        .arrayBuffer()
        .then(function (buf) {
          var text = "";
          try {
            text = new TextDecoder("utf-8").decode(buf);
          } catch (e) {
            text = String.fromCharCode.apply(null, new Uint8Array(buf));
          }
          var data = null;
          if (text) {
            try {
              data = JSON.parse(text);
            } catch (e) {
              data = null;
            }
          }
          if (!res.ok) {
            var message =
              data && typeof data.error === "string" && data.error
                ? data.error
                : "요청 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.";
            throw new ApiError(res.status, message);
          }
          return data || {};
        });
    },
    function () {
      throw new ApiError(
        0,
        "서버에 연결하지 못했습니다. 서버가 실행 중인지 확인한 뒤 다시 시도해 주세요."
      );
    }
  );
}

// --------------------------------------------------------------------------
// 전역 상태 (메모리만 사용합니다. 브라우저 저장소에는 아무것도 저장하지 않습니다.)
// --------------------------------------------------------------------------
var currentUser = null; // GET /api/auth/me | 로그인·가입 응답의 user
var agendas = []; // GET /api/agendas 목록 [{key,title,question}]
var agendaViews = {}; // key -> GET /api/agendas/:key 마지막 응답
var currentAgendaKey = "part1";
var agendaLoadToken = 0; // 늦게 도착한 아젠다 응답의 화면 덮어쓰기 방지
var pendingPostFocusId = null; // MY 댓글 목록에서 클릭한 뒤 스크롤할 글 id
var currentCategory = "all"; // 현재 선택된 아젠다 카테고리

// 아젠다 카테고리 필터 적용
function applyAgendaCategoryFilter() {
  var rows = $$(".agenda-row[data-category]");
  var emptyMsg = $("#agenda-empty-message");
  var visible = 0;
  rows.forEach(function (row) {
    var cat = row.getAttribute("data-category");
    var show = currentCategory === "all" || cat === currentCategory;
    row.classList.toggle("is-hidden", !show);
    if (show) visible++;
  });
  if (emptyMsg) emptyMsg.hidden = visible > 0;
}

// 카테고리 탭 바인딩
function bindAgendaCategories() {
  var bar = $("#agenda-categories");
  if (!bar) return;
  $$("[data-category]", bar).forEach(function (btn) {
    btn.addEventListener("click", function () {
      var next = btn.getAttribute("data-category");
      if (next === currentCategory) return;
      currentCategory = next;
      $$("[data-category]", bar).forEach(function (b) {
        b.classList.toggle("active", b === btn);
      });
      applyAgendaCategoryFilter();
    });
  });
}

// 닉네임 표시 정규화 (C-01 재수정, DEV-FE-005)
// 가입 당시 비정상 인코딩으로 저장된 닉네임(예: '??????'처럼 물음표만으로 구성된 값)이
// 그대로 화면에 노출되지 않도록, 표시용 닉네임을 한 곳에서 정규화합니다.
// - 물음표만으로 구성된 닉네임은 표시용으로 '회원'으로 대체합니다.
// - 그 외에는 그대로(정규화·중복 제거 없이) 표시합니다.
// 이 함수는 저장된 값을 바꾸지 않으며, 화면 표시만 담당합니다.
function displayNickname(raw) {
  var nick = typeof raw === "string" ? raw.trim() : "";
  if (!nick) return "";
  if (/^\?+$/.test(nick)) return "회원";
  return nick;
}

function userNickname() {
  return displayNickname(currentUser && currentUser.nickname ? currentUser.nickname : "");
}

// 닉네임 규칙 UI (DEV-FE-006): 프론트는 안내와 20자 표시만 담당하고,
// 금지어 치환 안내는 서버 notice 문구를 그대로 표시합니다.
function adjustedNotice(data) {
  if (!data || data.nicknameAdjusted !== true) return "";
  return typeof data.notice === "string" ? data.notice.trim() : "";
}

function nicknameLengthMessage(value) {
  var text = typeof value === "string" ? value.trim() : "";
  if (text.length < 2) return "닉네임은 최소 2자 이상 입력해 주세요.";
  if (text.length > 20) return "닉네임은 20자 이하로 입력해 주세요.";
  return "";
}

function isValidEmailFormat(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function membershipLabel(user) {
  if (!user) return "";
  if (user.membershipLabel) return user.membershipLabel;
  if (user.membershipStatus === "paid") return "유료회원";
  if (user.membershipStatus === "trial") return "체험중";
  return "무료회원";
}

function trialPeriodText(user) {
  if (!user || !user.trialEndsAt) return "체험 신청 전입니다.";
  var end = new Date(user.trialEndsAt);
  if (isNaN(end.getTime())) return "체험 신청 전입니다.";
  if (end.getTime() <= Date.now()) return "체험이 종료됐습니다.";
  if (user.trialStartedAt) {
    return formatDate(user.trialStartedAt) + " ~ " + formatDate(user.trialEndsAt);
  }
  return formatDate(user.trialEndsAt) + "까지";
}

function setLandingStatus(message) {
  var el = $("#landing-status");
  if (el) el.textContent = message || "";
}

function bindNicknameCounter(inputId, countId, errorId) {
  var input = document.getElementById(inputId);
  if (!input) return;
  var count = document.getElementById(countId);
  var error = document.getElementById(errorId);
  function update() {
    var length = input.value.trim().length;
    if (count) count.textContent = length + "/20자";
    if (error) {
      var message = nicknameLengthMessage(input.value);
      error.textContent = message;
      if (message) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
  }
  input.addEventListener("input", update);
  update();
}

function nicknameNextChangeText(user) {
  if (!user) return "";
  // N-02 (DEV-FE-007): 서버 user 응답에 nickname_changed_at(변경 시각)이 있으면
  // '다음 변경 가능일: YYYY년 M월 D일'을 계산해 표시합니다. 필드가 없으면 빈 문자열을
  // 반환해 기존 정적 안내(#profile-cooldown-hint)가 그대로 유지됩니다.
  var candidates = [
    user.nicknameChangedAt,
    user.nickname_changed_at,
    user.nextNicknameChangeAt,
    user.nextNicknameChange,
    user.nicknameNextChangeAt,
    user.nicknameChangeAvailableAt
  ];
  for (var i = 0; i < candidates.length; i++) {
    var raw = candidates[i];
    if (!raw) continue;
    var parsed = new Date(raw);
    if (isNaN(parsed.getTime())) continue;
    var isChangedAt = i < 2;
    if (isChangedAt) {
      var nextDate = new Date(parsed.getTime() + 30 * 24 * 60 * 60 * 1000);
      if (nextDate.getTime() <= Date.now()) continue;
      return (
        "닉네임은 마지막 변경 후 30일이 지나야 다시 바꿀 수 있습니다. (다음 변경 가능일: " +
        nextDate.toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" }) +
        ")"
      );
    }
    return (
      "닉네임은 마지막 변경 후 30일이 지나야 다시 바꿀 수 있습니다. (다음 변경 가능일: " +
      parsed.toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" }) +
      ")"
    );
  }
  return "";
}

// 닉네임 변경 폼 상태 초기화 (DEV-FE-007, N-01)
// 계정 전환·로그아웃·프로필 재진입 시 이전 계정의 입력값/글자수/오류/성공 메시지가
// 남아 보이지 않도록 현재 계정 기준으로 깨끗하게 렌더링합니다.
function resetNicknameForm() {
  var input = document.getElementById("nickname-change-input");
  var count = document.getElementById("nickname-change-count");
  var error = document.getElementById("nickname-change-error");
  var status = document.getElementById("profile-status");
  if (input) {
    input.value = "";
    input.removeAttribute("aria-invalid");
  }
  if (count) count.textContent = "0/20자";
  if (error) error.textContent = "";
  if (status) status.textContent = "";
  var editRow = document.getElementById("my-nickname-edit-row");
  var myNickBtn = document.getElementById("my-nickname-change-btn");
  if (editRow) editRow.hidden = true;
  if (myNickBtn) myNickBtn.style.display = "";
}

// 아젠다 연령 제한 문구: 서버가 내려준 제한 정보로 표시합니다.
// 성인 제한은 한국 청소년보호법 기준입니다: 만 19세가 되는 해의 1월 1일부터 성인입니다.
function ageRestrictionText(agenda) {
  if (!agenda) return "";
  if (agenda.restriction === "adult") return "성인만 · 만 19세가 되는 해의 1월 1일부터";
  if (typeof agenda.minAge === "number" && agenda.minAge > 14) {
    return "만 " + agenda.minAge + "세 이상";
  }
  return "";
}

function ageRestrictedStatusText(agendaMeta, cached) {
  var restriction =
    (cached && cached.restriction) || (agendaMeta && agendaMeta.restriction) || null;
  if (restriction === "adult") {
    var cutoff =
      (cached && cached.adultEligibleBirthYear) ||
      (agendaMeta && agendaMeta.adultEligibleBirthYear);
    return cutoff
      ? "성인 전용 아젠다입니다. " + cutoff + "년생까지 성인으로 봅니다 (만 19세가 되는 해의 1월 1일부터)."
      : "성인 전용 아젠다입니다. 만 19세가 되는 해의 1월 1일부터 참여할 수 있습니다.";
  }
  var minAge = (agendaMeta && agendaMeta.minAge) || (cached && cached.minAge) || 14;
  return "이 아젠다는 만 " + minAge + "세 이상만 참여할 수 있습니다.";
}

function renderProfile() {
  var current = $("#profile-current-nickname");
  var next = $("#profile-next-change");
  if (current) current.textContent = currentUser ? userNickname() : "";
  if (next) next.textContent = nicknameNextChangeText(currentUser);
  renderMySummary();
  renderBirthdateFixWell();
  resetNicknameForm();
  loadNontongConsentState();
  loadWithdrawalPosts();
  loadMyCommentedAgendas("preview");
  if (currentUser && currentUser.isMaster) { loadMasterMembers(); loadMasterProposals(); loadAdminReports(); loadMasterMetrics(); }
}

function loadMyCommentedAgendas(mode) {
  var preview = $("#my-commented-preview");
  var allBox = $("#my-comments-all");
  var moreBtn = $("#my-comments-more-btn");
  if (!currentUser) {
    if (preview) preview.innerHTML = '<p class="field-hint">로그인 후 확인할 수 있습니다.</p>';
    if (moreBtn) moreBtn.hidden = true;
    return;
  }
  var target = mode === "all" ? allBox : preview;
  if (!target) return;
  target.innerHTML = '<p class="field-hint">내 댓글 목록을 불러오는 중입니다…</p>';
  api("/api/users/me/commented-agendas")
    .then(function (data) {
      var groups = data && Array.isArray(data.agendas) ? data.agendas : [];
      if (mode === "preview") renderMyCommentsPreview(groups);
      else renderMyCommentsAll(groups);
    })
    .catch(function (err) {
      if (isAuthExpired(err)) { handleSessionExpired(); return; }
      target.innerHTML = '<p class="form-error" role="alert">' + esc(errorMessage(err)) + "</p>";
    });
}

function myCommentItemHtml(group, item) {
  var html = '<li class="my-comment-item">';
  html += '<button type="button" class="btn btn--ghost btn--small my-comment-jump" data-jump-agenda="' + esc(group.agendaKey) + '" data-jump-post="' + esc(item.postId) + '" data-jump-reply="' + esc(item.replyId) + '">';
  html += '<span class="my-comment-item__body">' + esc(String(item.replyBody || "").slice(0, 80)) + "</span>";
  html += ' <span class="my-comment-item__count">원글 대댓글 ' + esc(item.replyCount) + "개</span>";
  html += "</button></li>";
  return html;
}

function renderMyCommentsPreview(groups) {
  var box = $("#my-commented-preview");
  var moreBtn = $("#my-comments-more-btn");
  if (!box) return;
  if (!groups.length) {
    box.innerHTML = '<p class="field-hint">아직 댓글을 단 아젠다가 없습니다.</p>';
    if (moreBtn) moreBtn.hidden = true;
    return;
  }
  var shown = groups.slice(0, 3);
  var html = '<ul class="my-comments-list">';
  shown.forEach(function (group) {
    html += '<li class="my-comment-group">';
    html += '<div class="my-comment-group__title">' + esc(group.title) + ' <span class="field-hint">내 댓글 ' + esc(group.totalReplies) + "개</span></div>";
    html += '<ul class="my-comment-items">';
    (group.items || []).slice(0, 2).forEach(function (item) { html += myCommentItemHtml(group, item); });
    html += "</ul></li>";
  });
  html += "</ul>";
  box.innerHTML = html;
  if (moreBtn) moreBtn.hidden = groups.length <= 3;
  bindMyCommentJumps(box);
}

function renderMyCommentsAll(groups) {
  var box = $("#my-comments-all");
  if (!box) return;
  if (!groups.length) {
    box.innerHTML = '<p class="field-hint">아직 댓글을 단 아젠다가 없습니다.</p>';
    return;
  }
  var html = '<ol class="my-comments-all-list">';
  groups.forEach(function (group) {
    html += '<li class="my-comment-group my-comment-group--all">';
    html += '<h3 class="my-comment-group__title">' + esc(group.title) + "</h3>";
    html += '<p class="agenda-detail__question">' + esc(group.question) + "</p>";
    html += '<ul class="my-comment-items">';
    (group.items || []).forEach(function (item) {
      html += '<li class="my-comment-item">';
      html += '<button type="button" class="btn btn--ghost btn--small my-comment-jump" data-jump-agenda="' + esc(group.agendaKey) + '" data-jump-post="' + esc(item.postId) + '" data-jump-reply="' + esc(item.replyId) + '">';
      html += '<span class="my-comment-item__post">원래 글: ' + esc(String(item.postBody || "").slice(0, 80)) + "</span>";
      html += '<span class="my-comment-item__body">내 댓글: ' + esc(String(item.replyBody || "").slice(0, 120)) + "</span>";
      html += ' <span class="my-comment-item__count">원글 대댓글 ' + esc(item.replyCount) + "개</span>";
      html += "</button></li>";
    });
    html += "</ul></li>";
  });
  html += "</ol>";
  box.innerHTML = html;
  bindMyCommentJumps(box);
}

function bindMyCommentJumps(root) {
  $$("[data-jump-agenda]", root || document).forEach(function (btn) {
    btn.addEventListener("click", function () {
      var agendaKey = btn.getAttribute("data-jump-agenda");
      var postId = btn.getAttribute("data-jump-post");
      if (AGENDA_KEYS.indexOf(agendaKey) < 0) return;
      pendingPostFocusId = postId;
      currentAgendaKey = agendaKey;
      showView("agenda");
    });
  });
}

function focusPendingPost() {
  if (!pendingPostFocusId) return;
  var targetId = pendingPostFocusId;
  pendingPostFocusId = null;
  var article = document.querySelector('[data-post-id="' + targetId + '"]');
  if (!article) return;
  article.classList.add("is-focused");
  setTimeout(function () {
    article.scrollIntoView({ behavior: "smooth", block: "center" });
    article.focus && article.setAttribute("tabindex", "-1");
    if (article.focus) { try { article.focus({ preventScroll: true }); } catch (e) {} }
  }, 60);
  setTimeout(function () { article.classList.remove("is-focused"); }, 2600);
}

function renderMySummary() {
  var nick = $("#my-nickname");
  var email = $("#my-email");
  var birthEl = $("#my-birth-date");
  var statusEl = $("#my-membership-status");
  var trialEl = $("#my-trial-period");
  var paidEl = $("#my-paid-period");
  var trialText = $("#trial-status-text");
  var trialBtn = $("#trial-apply-btn");
  var masterWell = $("#master-well");
  var verifyEmailWell = $("#verify-email-well");
  var nickChangeBtn = $("#my-nickname-change-btn");
  if (!currentUser) {
    if (nick) nick.textContent = "";
    if (email) email.textContent = "";
    if (birthEl) birthEl.textContent = "";
    if (statusEl) statusEl.textContent = "";
    if (trialEl) trialEl.textContent = "";
    if (paidEl) paidEl.textContent = "";
    if (trialText) trialText.textContent = "로그인 후 MY 페이지에서 무료체험을 신청할 수 있습니다.";
    if (trialBtn) trialBtn.disabled = true;
    if (masterWell) masterWell.hidden = true;
    if (verifyEmailWell) verifyEmailWell.hidden = true;
    renderNavMembership();
    return;
  }
  if (nick) nick.textContent = userNickname();
  if (email) email.textContent = currentUser.email || "";
  if (birthEl) birthEl.textContent = currentUser.birthDate || "미등록";
  if (nickChangeBtn) {
    var cooldownText = nicknameNextChangeText(currentUser);
    nickChangeBtn.disabled = !!cooldownText;
    nickChangeBtn.title = cooldownText || "닉네임 변경하기";
  }
  if (statusEl) statusEl.textContent = membershipLabel(currentUser);
  if (trialEl) trialEl.textContent = trialPeriodText(currentUser);
  if (paidEl) paidEl.textContent = currentUser.paidUntil ? formatDate(currentUser.paidUntil) + "까지" : "멤버십 기간 없음";
  if (trialText) {
    if (currentUser.membershipStatus === "trial") {
      trialText.textContent = "현재 체험중입니다. " + trialPeriodText(currentUser);
    } else if (currentUser.membershipStatus === "paid") {
      trialText.textContent = "현재 유료회원입니다. " + (currentUser.paidUntil ? formatDate(currentUser.paidUntil) + "까지 이용할 수 있습니다." : "");
    } else {
      trialText.textContent = "아직 무료체험을 신청하지 않았습니다. 신청하면 168시간 동안 이용할 수 있습니다.";
    }
  }
  if (trialBtn) trialBtn.disabled = currentUser.membershipStatus === "trial" || currentUser.membershipStatus === "paid";
  if (masterWell) masterWell.hidden = !currentUser.isMaster;
  if (verifyEmailWell) verifyEmailWell.hidden = !currentUser.masterVerificationPending;
  renderNavMembership();
}

function renderNavMembership() {
  var el = $("#nav-membership");
  if (!el) return;
  if (!currentUser) { el.textContent = ""; return; }
  el.textContent = membershipLabel(currentUser);
}

// 첫 화면 히어로 CTA를 로그인 상태에 맞게 바꿉니다 (C-02).
// 로그아웃: '무료로 시작하기'(가입 화면) / 로그인: '공론장 보기'(아젠다 목록으로 스크롤).
function renderHeroCta() {
  var cta = document.getElementById("hero-cta");
  var note = document.getElementById("hero-note");
  if (!cta) return;
  if (currentUser) {
    cta.textContent = "공론장 보기";
    cta.removeAttribute("data-show-view");
    cta.removeAttribute("data-scroll-to");
    cta.setAttribute("data-scroll-to", "agenda-index");
    if (note) note.textContent = userNickname() + "님, 준비한 아젠다에서 먼저 내 사색을 남겨 보세요.";
  } else {
    cta.textContent = "무료로 시작하기";
    cta.removeAttribute("data-scroll-to");
    cta.setAttribute("data-show-view", "signup");
    if (note) note.textContent = "가입하지 않은 분은 발제질문까지만 볼 수 있습니다.";
  }
}

// 로그인 상태에서 아젠다 행의 상태 문구와 버튼 문구를 갱신합니다.
// 해제 여부는 서버 상세 응답(unlocked)을 캐시해 판정합니다.
function renderLandingStatuses() {
  renderHeroCta();
  var landingError = $("#landing-error");
  AGENDA_KEYS.forEach(function (key) {
    var status = document.querySelector('[data-status-for="' + key + '"]');
    var button = document.querySelector('[data-open-agenda="' + key + '"]');
    if (!status || !button) return;

    if (!currentUser) {
      status.textContent = "가입 후 내 사색을 쓰면 공론장이 열립니다.";
      button.textContent = "들어가기";
      return;
    }

    var cached = agendaViews[key];
    if (cached && cached.reason === "age_restricted") {
      var agendaMeta = null;
      for (var i = 0; i < agendas.length; i++) {
        if (agendas[i] && agendas[i].key === key) agendaMeta = agendas[i];
      }
      status.textContent = ageRestrictedStatusText(agendaMeta, cached);
      button.textContent = "들어가기";
    } else if (cached && cached.unlocked) {
      status.textContent = "내 사색을 제출했습니다. 공론장이 열려 있습니다.";
      button.textContent = "공론장 보기";
    } else {
      status.textContent = "아직 내 사색을 쓰지 않았습니다. 베일이 닫혀 있습니다.";
      button.textContent = "들어가기";
    }
  });
  if (landingError) landingError.textContent = "";
}

function setLandingError(message) {
  var el = $("#landing-error");
  if (el) el.textContent = message || "";
}

// --------------------------------------------------------------------------
// 화면 전환
// --------------------------------------------------------------------------
function showView(name) {
  ["landing", "agenda", "signup", "login", "reset-request", "reset-confirm", "verify-email", "my-comments", "propose", "withdraw", "profile", "guide"].forEach(function (viewName) {
    var el = $("#view-" + viewName);
    if (el) el.hidden = viewName !== name;
  });

  if (name === "agenda") {
    var title = $("#agenda-detail-title");
    if (title) title.focus({ preventScroll: true });
    loadAgenda(currentAgendaKey);
  }
  if (name === "profile") {
    if (!currentUser) {
      showAuthView("login");
      return;
    }
    renderProfile();
    var profileTitle = $("#profile-title");
    if (profileTitle) profileTitle.focus({ preventScroll: true });
  }
  if (name === "login") {
    var loginTitle = $("#login-title");
    if (loginTitle) loginTitle.focus({ preventScroll: true });
  }
  if (name === "reset-request") {
    var resetTitle = $("#reset-request-title");
    if (resetTitle) resetTitle.focus({ preventScroll: true });
  }
  if (name === "reset-confirm") {
    var confirmTitle = $("#reset-confirm-title");
    if (confirmTitle) confirmTitle.focus({ preventScroll: true });
  }
  if (name === "verify-email") {
    var verifyTitle = $("#verify-email-title");
    if (verifyTitle) verifyTitle.focus({ preventScroll: true });
  }
  if (name === "withdraw") {
    if (!currentUser) { showAuthView("login"); return; }
    loadWithdrawalPosts();
    var withdrawTitle = $("#withdraw-title");
    if (withdrawTitle) withdrawTitle.focus({ preventScroll: true });
  }
  if (name === "propose") {
    if (!currentUser) { showAuthView("login"); return; }
    loadMyProposals();
    var proposeTitle = $("#propose-title");
    if (proposeTitle) proposeTitle.focus({ preventScroll: true });
  }
  if (name === "my-comments") {
    if (!currentUser) { showAuthView("login"); return; }
    loadMyCommentedAgendas("all");
    var commentsTitle = $("#my-comments-title");
    if (commentsTitle) commentsTitle.focus({ preventScroll: true });
  }
  if (name === "signup") {
    var signupTitle = $("#signup-title");
    if (signupTitle) signupTitle.focus({ preventScroll: true });
  }
  if (name === "landing") {
    refreshAgendas().then(renderLandingStatuses).catch(function (err) {
      if (isAuthExpired(err)) handleSessionExpired();
      else setLandingError(errorMessage(err));
    });
  }
  if (name === "guide") {
    var guideTitle = $("#guide-title");
    if (guideTitle) guideTitle.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0, behavior: "auto" });
}

function errorMessage(err) {
  if (err && err.message) return err.message;
  return "요청 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.";
}

// 401(로그인 만료 등) 처리: 로그인 상태를 비우고 안내합니다.
function handleSessionExpired() {
  currentUser = null;
  agendaViews = {};
  renderNavUser();
  resetNicknameForm();
  renderProfile();
  renderLandingStatuses();
  setAuthMessage("로그인이 만료됐습니다. 다시 로그인해 주세요.");
  showAuthView("login");
}

// --------------------------------------------------------------------------
// 이용 안내 및 회원가입 네비게이션 바인딩
// --------------------------------------------------------------------------
function bindGuideNav() {
  var guideBtn = $("#nav-guide-btn");
  if (guideBtn) {
    guideBtn.addEventListener("click", function () {
      showView("guide");
    });
  }

  var landingGuideBtn = $("#landing-guide-btn");
  if (landingGuideBtn) {
    landingGuideBtn.addEventListener("click", function () {
      showView("guide");
    });
  }

  var signupNavBtn = $("#signup-nav-btn");
  if (signupNavBtn) {
    signupNavBtn.addEventListener("click", function () {
      showView("signup");
    });
  }
}

// --------------------------------------------------------------------------
// 헤더 로그인 상태와 로그아웃
// --------------------------------------------------------------------------
function renderNavUser() {
  var target = $("#nav-user");
  if (!target) return;

  if (!currentUser) {
    target.innerHTML =
      '<button type="button" class="btn btn--secondary btn--small" id="login-nav-btn">로그인</button>' +
      '<button type="button" class="btn btn--primary btn--small" id="signup-nav-btn">회원가입</button>';
    var loginBtn = $("#login-nav-btn");
    if (loginBtn) {
      loginBtn.addEventListener("click", function () {
        showAuthView("login");
      });
    }
    var signupNavBtn = $("#signup-nav-btn");
    if (signupNavBtn) {
      signupNavBtn.addEventListener("click", function () {
        showView("signup");
      });
    }
    return;
  }

  target.innerHTML =
    '<span class="nav-user__label">' + esc(userNickname()) + "님</span>" +
    '<span class="nav-user__membership" id="nav-membership">' + esc(membershipLabel(currentUser)) + "</span>" +
    '<button type="button" class="btn btn--secondary btn--small" id="my-nav-btn">MY</button>' +
    '<button type="button" class="btn btn--secondary btn--small" id="logout-btn">로그아웃</button>';

  var myBtn = $("#my-nav-btn");
  if (myBtn) {
    myBtn.addEventListener("click", function () {
      showView("profile");
    });
  }

  var logout = $("#logout-btn");
  if (logout) {
    logout.addEventListener("click", function () {
      logout.disabled = true;
      api("/api/auth/logout", { method: "POST" })
        .catch(function () {
          // 로그아웃 요청이 실패해도 클라이언트 상태는 정리합니다.
        })
        .then(function () {
          currentUser = null;
          agendaViews = {};
          renderNavUser();
          resetNicknameForm();
          renderProfile();
          setLandingStatus("");
          showView("landing");
        });
    });
  }
}

// --------------------------------------------------------------------------
// 아젠다 목록/상세 (서버 응답 구조 그대로 렌더링)
// --------------------------------------------------------------------------
function refreshAgendas() {
  return api("/api/agendas").then(function (data) {
    if (data && Array.isArray(data.agendas)) {
      agendas = data.agendas;
      agendas.forEach(function (agenda) { ensureAgendaRow(agenda); });
      // 서버가 내려준 제목·발제질문으로 랜딩 행을 갱신합니다.
      agendas.forEach(function (agenda) {
        var button = document.querySelector('[data-open-agenda="' + agenda.key + '"]');
        if (!button) return;
        var row = button.closest(".agenda-row");
        if (!row) return;
        var titleEl = row.querySelector(".agenda-row__title");
        var questionEl = row.querySelector(".agenda-row__question");
        if (titleEl && agenda.title) titleEl.textContent = agenda.title;
        if (questionEl && agenda.question) questionEl.textContent = agenda.question;
        row.setAttribute("data-category", agenda.category || "daily");
        var catEl = row.querySelector(".agenda-row__category");
        if (catEl && agenda.categoryLabel) catEl.textContent = agenda.categoryLabel;
        var ageText = ageRestrictionText(agenda);
        var contextEl = row.querySelector(".agenda-row__context");
        if (contextEl && ageText) {
          var baseContext = contextEl.getAttribute("data-base-context") || contextEl.textContent;
          contextEl.setAttribute("data-base-context", baseContext);
          contextEl.textContent = baseContext + " · " + ageText;
        }
      });
    }
    applyAgendaCategoryFilter();
    return agendas;
  });
}

function ensureAgendaRow(agenda) {
  var list = document.querySelector(".agenda-list");
  if (!list) return;
  if (document.querySelector('[data-open-agenda="' + agenda.key + '"]')) return;
  var li = document.createElement("li");
  li.className = "agenda-row";
  li.setAttribute("data-category", agenda.category || "daily");
  li.innerHTML =
    '<div class="agenda-row__main">' +
    '<p class="agenda-row__category">' + esc(agenda.categoryLabel || "일상 논쟁") + "</p>" +
    '<h3 class="agenda-row__title">' + esc(agenda.title) + "</h3>" +
    '<p class="agenda-row__question">' + esc(agenda.question) + "</p>" +
    '<p class="agenda-row__context">회원 제안</p>' +
    "</div>" +
    '<div class="agenda-row__side">' +
    '<p class="agenda-row__status" data-status-for="' + esc(agenda.key) + '">가입 후 내 사색을 쓰면 공론장이 열립니다.</p>' +
    '<button type="button" class="btn btn--secondary" data-open-agenda="' + esc(agenda.key) + '" data-label-for="' + esc(agenda.key) + '">들어가기</button>' +
    "</div>";
  list.appendChild(li);
  var btn = li.querySelector('[data-open-agenda="' + agenda.key + '"]');
  if (btn) btn.addEventListener("click", function () { openAgenda(agenda.key); });
  if (AGENDA_KEYS.indexOf(agenda.key) < 0) AGENDA_KEYS.push(agenda.key);
}

function shuffleAgendaRows() {
  var list = document.querySelector(".agenda-list");
  if (!list) return;
  var rows = Array.prototype.slice.call(list.querySelectorAll(".agenda-row"));
  for (var i = rows.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = rows[i]; rows[i] = rows[j]; rows[j] = tmp;
  }
  rows.forEach(function (row) { list.appendChild(row); });
}

function openAgenda(key) {
  if (AGENDA_KEYS.indexOf(key) < 0 && !(agendas || []).some(function (a) { return a.key === key; })) return;
  currentAgendaKey = key;
  showView("agenda");
}

function loadAgenda(key) {
  var container = $("#agenda-detail");
  var title = $("#agenda-detail-title");
  if (!container) return;
  var token = ++agendaLoadToken;
  container.innerHTML = '<p class="veil-panel__text">서버에서 아젠다 상태를 불러오는 중입니다…</p>';

  api("/api/agendas/" + encodeURIComponent(key))
    .then(function (data) {
      if (token !== agendaLoadToken) return; // 다른 아젠다로 이동한 뒤 도착한 응답은 버립니다.
      agendaViews[key] = data;
      if (title) title.textContent = data.agenda ? data.agenda.title : "아젠다";
      renderAgendaDetail(key, data);
      renderLandingStatuses();
      focusPendingPost();
    })
    .catch(function (err) {
      if (token !== agendaLoadToken) return;
      if (title) title.textContent = "아젠다";
      container.innerHTML =
        '<div class="veil-panel"><p class="form-error" role="alert">' +
        esc(errorMessage(err)) +
        "</p></div>";
      bindDynamicActions(container);
    });
}

function renderAgendaDetail(key, data) {
  var container = $("#agenda-detail");
  if (!container || !data || !data.agenda) return;

  var html = "";
  html += '<p class="agenda-detail__question">' + esc(data.agenda.question) + "</p>";

  // 베일이 닫힌 상태에서는 서버가 posts를 내려주지 않으므로,
  // 여기서도 범위 밖 데이터가 무엇인지 알지 못한 채 발제질문과 폼만 그립니다.
  // 연령 제한 아젠다: 베일 안내 대신 제한 사유를 먼저 보여줍니다.
  if (!data.unlocked && data.reason === "age_restricted") {
    html += '<div class="veil-panel">';
    html += '<h3 class="veil-panel__title">연령 제한 아젠다입니다</h3>';
    html +=
      '<p class="veil-panel__text">' +
      esc(ageRestrictedStatusText(data.agenda, data)) +
      " 연령 제한에 걸리면 사색 제출과 공론장 열람이 모두 차단됩니다.</p>";
    html += "</div>";
    container.innerHTML = html;
    bindDynamicActions(container);
    return;
  }

  if (!data.unlocked) {
    if (data.reason === "login_required") {
      html += '<div class="veil-panel">';
      html += '<h3 class="veil-panel__title">가입한 분부터 공론장을 엽니다</h3>';
      html += '<p class="veil-panel__text">미가입자는 발제질문까지만 볼 수 있습니다. 가입하고 내 사색을 먼저 쓰면, 그때부터 공론장이 열립니다.</p>';
      html += '<button type="button" class="btn btn--primary" id="veil-signup-btn">가입하러 가기</button>';
      html += "</div>";
      container.innerHTML = html;
      bindDynamicActions(container);
      return;
    }

    // reflection_required (로그인했지만 아직 내 사색이 없음)
    html += '<section class="veil-panel" aria-labelledby="veil-title">';
    html += '<h3 class="veil-panel__title" id="veil-title">아직 베일이 닫혀 있습니다</h3>';
    html += '<p class="veil-panel__text">이 아젠다의 다른 글은 아직 보이지 않습니다. 내 생각을 먼저 적어 제출하면 공론장이 열립니다. 제출한 글은 수정할 수 없으니 천천히 정리해 주세요.</p>';
    html += '<form id="post-form" class="form" novalidate>';
    html += '<div class="form-field">';
    html += '<label for="post-body">내 사색</label>';
    html += '<textarea id="post-body" name="body" rows="8" maxlength="2000" required aria-describedby="post-count post-error"></textarea>';
    html += '<p class="field-hint" id="post-count">10자 이상, 최대 2,000자까지 쓸 수 있습니다. 앞뒤 공백을 제외하고 셉니다.</p>';
    html += "</div>";
    html += '<p class="form-error" id="post-error" role="alert"></p>';
    html += '<button type="submit" class="btn btn--primary form-submit">사색 제출하고 공론장 열기</button>';
    html += "</form>";
    html += "</section>";
    container.innerHTML = html;
    bindDynamicActions(container);
    bindPostForm(key);
    return;
  }

  // 해제됨: 내 사색은 공론장 목록에서 한 번만 표시합니다(중복 섹션 제거). 서버가 정렬해 반환합니다.
  var posts = Array.isArray(data.posts) ? data.posts : [];
  var myReflectionId = data.myReflection ? data.myReflection.id : null;
  var forumPosts = posts.filter(function (post) { return !post.mine; });

  html += '<section class="forum-section" aria-labelledby="my-post-title">';
  html += '<h3 class="forum-section__title" id="my-post-title">내 사색</h3>';
  if (data.myReflection) {
    html += renderPostArticle(
      normalizePost(data.myReflection, userNickname(), posts),
      true
    );
  }
  html += "</section>";

  html += '<section class="forum-section" aria-labelledby="forum-title">';
  html += '<h3 class="forum-section__title" id="forum-title">공론장</h3>';
  if (!forumPosts.length) {
    html += "<p>아직 읽을 글이 없습니다. 첫 글을 기다리는 중입니다.</p>";
  } else {
    forumPosts.forEach(function (post) {
      html += renderPostArticle(post, false);
    });
  }
  html += "</section>";

  container.innerHTML = html;
  bindDynamicActions(container);
  bindReplyForms(key);
}

// myReflection({id,body,createdAt})와 posts 원소 모양을 맞춥니다.
function normalizePost(reflection, nickname, posts) {
  var matched = null;
  if (Array.isArray(posts)) {
    for (var i = 0; i < posts.length; i++) {
      if (posts[i] && posts[i].id === reflection.id) {
        matched = posts[i];
        break;
      }
    }
  }
  var base = matched || {};
  var matchedNickname = nickname || base.nickname || "나";
  return {
    id: reflection.id,
    body: reflection.body,
    nickname: displayNickname(matchedNickname) || "나",
    createdAt: reflection.createdAt || base.createdAt || "",
    isExample: base.isExample === true || reflection.isExample === true,
    replies: Array.isArray(base.replies) ? base.replies : []
  };
}

function renderPostArticle(post, isMine) {
  var replies = Array.isArray(post.replies) ? post.replies : [];
  var html = '<article class="forum-post" data-post-id="' + esc(post.id) + '">';
  html +=
    '<div class="post-meta"><span>' +
    esc(displayNickname(post.nickname) || "알 수 없음") +
    '</span><time datetime="' +
    esc(post.createdAt || "") +
    '">' +
    esc(formatDate(post.createdAt)) +
    "</time>" +
    exampleBadge(post);
  if (!isMine) {
    html +=
      '<button type="button" class="btn btn--ghost btn--small post-meta__report" data-report-post="' +
      esc(post.id) +
      '">신고하기</button>';
  }
  html += "</div>";
  html += '<p class="post-body">' + esc(post.body) + "</p>";

  html += '<div class="reply-area" data-reply-area="' + esc(post.id) + '">';
  html += '<div class="post-actions post-actions--reply-toggle">';
  if (!isMine) {
    html +=
      '<button type="button" class="btn btn--secondary btn--small" data-reply-toggle="' +
      esc(post.id) +
      '" aria-expanded="false" aria-controls="reply-form-' +
      esc(post.id) +
      '">댓글 달기</button>';
  }
  html +=
    '<span class="reply-count">원글 대댓글 ' +
    esc(replies.length) +
    "개</span>";
  html += "</div>";
  if (replies.length) {
    html += '<ul class="reply-list">';
    replies.forEach(function (reply) {
      html += '<li class="reply-item">';
      html +=
        '<div class="post-meta"><span>' +
        esc(displayNickname(reply.nickname) || "알 수 없음") +
        '</span><time datetime="' +
        esc(reply.createdAt || "") +
        '">' +
        esc(formatDate(reply.createdAt)) +
        "</time>" +
        exampleBadge(reply) +
        "</div>";
      html += '<p class="post-body">' + esc(reply.body) + "</p>";
      // 본인 대댓글(mine:true)에는 신고 버튼을 렌더링하지 않습니다.
      // 서버가 mine을 주지 않는 경우(undefined)에는 기존처럼 버튼을 표시합니다.
      if (reply.mine !== true) {
        html +=
          '<div class="post-actions"><button type="button" class="btn btn--ghost btn--small" data-report-reply="' +
          esc(reply.id) +
          '">신고하기</button></div>';
      }
      html += "</li>";
    });
    html += "</ul>";
  }

  html += '<form class="reply-form" id="reply-form-' + esc(post.id) + '" data-reply-form="' + esc(post.id) + '" novalidate hidden>';
  html += '<div class="form-field">';
  if (isMine) {
    html += '<p class="field-hint">내 사색에는 대댓글을 달 수 없습니다.</p>';
  } else {
    html += '<label for="reply-' + esc(post.id) + '">대댓글</label>';
    html +=
      '<textarea id="reply-' +
      esc(post.id) +
      '" name="body" rows="3" maxlength="1000" aria-describedby="reply-hint-' +
      esc(post.id) +
      ' reply-error-' +
      esc(post.id) +
      '"></textarea>';
    html += '<p class="field-hint" id="reply-hint-' + esc(post.id) + '">2자 이상, 최대 1,000자까지 쓸 수 있습니다.</p>';
  }
  html += "</div>";
  html += '<p class="form-error" id="reply-error-' + esc(post.id) + '" role="alert"></p>';
  if (!isMine) {
    html += '<button type="submit" class="btn btn--secondary form-submit">원글 대댓글 남기기</button>';
  }
  html += "</form>";
  html += "</div>";
  html += "</article>";
  return html;
}

// --------------------------------------------------------------------------
// 검증 (클라이언트 1차 검증 + 서버 최종 검증)
// --------------------------------------------------------------------------
function validatePostBody(body) {
  var text = (body || "").trim();
  if (text.length < 10) return "10자 이상으로 적어 주세요.";
  if (text.length > 2000) return "최대 2,000자까지 쓸 수 있습니다.";
  return "";
}

function validateReplyBody(body) {
  var text = (body || "").trim();
  if (text.length < 2) return "대댓글은 2자 이상으로 입력해 주세요.";
  if (text.length > 1000) return "최대 1,000자까지 쓸 수 있습니다.";
  return "";
}

function setBusy(button, busy) {
  if (!button) return;
  button.disabled = !!busy;
  if (busy) button.setAttribute("data-busy", "true");
  else button.removeAttribute("data-busy");
}

// --------------------------------------------------------------------------
// 사색 제출
// --------------------------------------------------------------------------
function bindPostForm(agendaKey) {
  var form = $("#post-form");
  var textarea = $("#post-body");
  var error = $("#post-error");
  if (!form || !textarea) return;

  function updateCount() {
    var count = $("#post-count");
    if (count) {
      count.textContent =
        textarea.value.trim().length +
        "자 입력했습니다. 10자 이상, 최대 2,000자까지 쓸 수 있습니다.";
    }
  }
  textarea.addEventListener("input", updateCount);
  updateCount();

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var body = textarea.value.trim();
    var message = validatePostBody(body);
    var submitBtn = form.querySelector('button[type="submit"]');
    if (message) {
      if (error) error.textContent = message;
      textarea.focus();
      return;
    }
    if (error) error.textContent = "";
    setBusy(submitBtn, true);

    api("/api/agendas/" + encodeURIComponent(agendaKey) + "/reflections", {
      method: "POST",
      body: { body: body }
    })
      .then(function () {
        // 성공 후 서버 응답으로 다시 렌더링합니다 (해제 + 공론장 목록).
        return loadAgendaFresh(agendaKey);
      })
      .catch(function (err) {
        setBusy(submitBtn, false);
        if (isAuthExpired(err)) {
          handleSessionExpired();
          return;
        }
        if (error) error.textContent = errorMessage(err);
      });
  });
}

// 제출/작성 후 강제 재조회 (캐시된 agendaViews를 새 응답으로 교체)
function loadAgendaFresh(key) {
  return api("/api/agendas/" + encodeURIComponent(key))
    .then(function (data) {
      agendaViews[key] = data;
      var title = $("#agenda-detail-title");
      if (title && data.agenda) title.textContent = data.agenda.title;
      renderAgendaDetail(key, data);
      renderLandingStatuses();
    })
    .catch(function (err) {
      if (isAuthExpired(err)) handleSessionExpired();
      else throw err;
    });
}

// --------------------------------------------------------------------------
// 대댓글
// --------------------------------------------------------------------------
function bindReplyForms(agendaKey) {
  $$("[data-reply-toggle]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var postId = btn.getAttribute("data-reply-toggle");
      var form = document.getElementById("reply-form-" + postId);
      if (!form) return;
      var willOpen = form.hidden;
      form.hidden = !willOpen;
      btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      btn.textContent = willOpen ? "댓글 닫기" : "댓글 달기";
      if (willOpen) {
        var textarea = form.querySelector("textarea[name='body']");
        if (textarea) textarea.focus();
      }
    });
  });
  $$("[data-reply-form]").forEach(function (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var postId = form.getAttribute("data-reply-form");
      var textarea = form.querySelector("textarea[name='body']");
      var error = document.getElementById("reply-error-" + postId);
      var submitBtn = form.querySelector('button[type="submit"]');
      if (!textarea) return;

      var body = textarea.value.trim();
      var message = validateReplyBody(body);
      if (message) {
        if (error) error.textContent = message;
        textarea.focus();
        return;
      }
      if (error) error.textContent = "";
      setBusy(submitBtn, true);

      api("/api/posts/" + encodeURIComponent(postId) + "/replies", {
        method: "POST",
        body: { body: body }
      })
        .then(function () {
          return loadAgendaFresh(agendaKey);
        })
        .catch(function (err) {
          setBusy(submitBtn, false);
          if (isAuthExpired(err)) {
            handleSessionExpired();
            return;
          }
          if (error) error.textContent = errorMessage(err);
        });
    });
  });
}

// --------------------------------------------------------------------------
// 신고 (신고 수는 어디에도 표시하지 않습니다)
// C-04: 클릭 즉시 접수하지 않고 사유 확인 절차를 거친 뒤 접수합니다.
var REPORT_REASONS = [
  "부적절한 표현이 있어요",
  "스팸·홍보 글이에요",
  "혐오·차별적인 표현이 있어요",
  "개인정보가 포함됐어요",
  "기타"
];

function reportNote(sourceButton, message, isError) {
  var note = document.createElement("p");
  note.className = isError ? "form-error" : "field-hint";
  note.setAttribute("role","status");
  note.textContent = message;
  if (sourceButton && sourceButton.parentNode) sourceButton.parentNode.appendChild(note);
  return note;
}

function showReportConfirm(sourceContainer, targetType, targetId, sourceButton) {
  if (!sourceContainer) return;
  var old = sourceContainer.querySelector(".report-confirm");
  if (old) old.remove();

  var box = document.createElement("div");
  box.className = "report-confirm";
  var title = document.createElement("p");
  title.className = "field-hint";
  title.textContent = "신고하시겠습니까? 사유를 골라 주세요. 접수 후에는 취소할 수 없습니다.";
  box.appendChild(title);

  var select = document.createElement("select");
  select.className = "report-reason-select";
  REPORT_REASONS.forEach(function (reason) {
    var opt = document.createElement("option");
    opt.value = reason;
    opt.textContent = reason;
    select.appendChild(opt);
  });
  box.appendChild(select);

  var actions = document.createElement("div");
  actions.className = "post-actions";
  var confirmBtn = document.createElement("button");
  confirmBtn.type = "button";
  confirmBtn.className = "btn btn--secondary btn--small";
  confirmBtn.textContent = "신고 접수하기";
  var cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn btn--ghost btn--small";
  cancelBtn.textContent = "취소";
  actions.appendChild(confirmBtn);
  actions.appendChild(cancelBtn);
  box.appendChild(actions);
  sourceContainer.appendChild(box);

  cancelBtn.addEventListener("click", function () {
    box.remove();
    if (sourceButton) sourceButton.disabled = false;
  });
  confirmBtn.addEventListener("click", function () {
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    submitReport(targetType, targetId, sourceButton, select.value, box);
  });
}

function submitReport(targetType, targetId, sourceButton, reason, confirmBox) {
  if (!currentUser) {
    showAuthView("login");
    return;
  }
  if (sourceButton) sourceButton.disabled = true;

  api("/api/reports", {
    method: "POST",
    body: { targetType: targetType, targetId: targetId, reason: reason || "회원 신고" }
  })
    .then(function () {
      if (confirmBox) confirmBox.remove();
      reportNote(
        sourceButton,
        "신고가 접수됐습니다. 운영자가 확인한 뒤 필요하면 글을 숨깁니다. 접수된 신고는 취소할 수 없습니다.",
        false
      );
      if (sourceButton) sourceButton.hidden = true;
    })
    .catch(function (err) {
      if (sourceButton) sourceButton.disabled = false;
      if (confirmBox) confirmBox.remove();
      if (isAuthExpired(err)) {
        handleSessionExpired();
        return;
      }
      reportNote(sourceButton, errorMessage(err), true);
    });
}

function bindDynamicActions(root) {
  $$("[data-show-view]", root).forEach(function (button) {
    button.addEventListener("click", function () {
      showView(button.getAttribute("data-show-view"));
    });
  });

  var veilBtn = $("#veil-signup-btn", root);
  if (veilBtn) {
    veilBtn.addEventListener("click", function () {
      showAuthView("signup");
    });
  }

  $$("[data-report-post]", root).forEach(function (button) {
    button.addEventListener("click", function () {
      button.disabled = true;
      showReportConfirm(button.parentNode, "post", button.getAttribute("data-report-post"), button);
    });
  });

  $$("[data-report-reply]", root).forEach(function (button) {
    button.addEventListener("click", function () {
      button.disabled = true;
      showReportConfirm(button.parentNode, "reply", button.getAttribute("data-report-reply"), button);
    });
  });
}

// --------------------------------------------------------------------------
// 인증 (가입/로그인)
// --------------------------------------------------------------------------
function setAuthMessage(message) {
  var el = $("#auth-status");
  if (el) el.textContent = message || "";
}

// 인증 화면 (가입/로그인 분리). switchAuthMode는 하위호환용으로 남겨 두지만 탭이 없습니다.
function switchAuthMode(mode) {
  showAuthView(mode === "login" ? "login" : "signup");
}

// 가입 화면과 로그인 화면은 완전히 분리되어 있습니다.
function showAuthView(mode) {
  showView(mode === "login" ? "login" : "signup");
}

// --------------------------------------------------------------------------
// 비밀번호 재설정: 요청 페이지 -> (메일 링크) -> 새 비밀번호 페이지
// --------------------------------------------------------------------------
function bindPasswordReset() {
  var back1 = $("#reset-request-to-login-btn");
  if (back1) back1.addEventListener("click", function () { showAuthView("login"); });
  var back2 = $("#reset-confirm-to-login-btn");
  if (back2) back2.addEventListener("click", function () { showAuthView("login"); });

  var requestForm = $("#reset-request-form");
  if (requestForm) {
    requestForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var email = $("#reset-email").value.trim();
      var error = $("#reset-request-error");
      var status = $("#reset-request-status");
      var submitBtn = requestForm.querySelector('button[type="submit"]');
      if (!isValidEmailFormat(email)) {
        if (error) error.textContent = "이메일 형식으로 입력해 주세요.";
        if (status) status.textContent = "";
        return;
      }
      if (error) error.textContent = "";
      setBusy(submitBtn, true);
      api("/api/auth/password-reset/request", { method: "POST", body: { email: email } })
        .then(function (data) {
          setBusy(submitBtn, false);
          if (status) status.textContent = (data && data.message) || "비밀번호 재설정 링크를 보냈습니다.";
          var well = $("#reset-link-well");
          var anchor = $("#reset-link-anchor");
          var expires = $("#reset-link-expires");
          if (well && data && data.resetPath) {
            well.hidden = false;
            if (anchor) { anchor.href = data.resetPath; anchor.textContent = "비밀번호 재설정 링크 열기"; }
            if (expires && data.expiresAt) expires.textContent = "링크 만료: " + formatDate(data.expiresAt);
          }
        })
        .catch(function (err) {
          setBusy(submitBtn, false);
          if (error) error.textContent = errorMessage(err);
          if (status) status.textContent = "";
        });
    });
  }

  var confirmForm = $("#reset-confirm-form");
  if (confirmForm) {
    confirmForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var tokenEl = $("#reset-token");
      var token = tokenEl ? tokenEl.value : "";
      var newPassword = $("#reset-new-password").value;
      var confirmPassword = $("#reset-confirm-password").value;
      var error = $("#reset-confirm-error");
      var status = $("#reset-confirm-status");
      var submitBtn = confirmForm.querySelector('button[type="submit"]');
      function fail(message) { if (error) error.textContent = message; if (status) status.textContent = ""; }
      if (!token) return fail("재설정 링크가 올바르지 않습니다. 메일 링크를 다시 열어 주세요.");
      if (newPassword.length < 6) return fail("새 비밀번호는 6자 이상으로 입력해 주세요.");
      if (newPassword !== confirmPassword) return fail("새 비밀번호와 확인 비밀번호가 일치하지 않습니다.");
      if (error) error.textContent = "";
      setBusy(submitBtn, true);
      api("/api/auth/password-reset/confirm", { method: "POST", body: { token: token, newPassword: newPassword, confirmPassword: confirmPassword } })
        .then(function (data) {
          setBusy(submitBtn, false);
          confirmForm.reset();
          if (status) status.textContent = (data && data.message) || "비밀번호가 변경됐습니다.";
          setAuthMessage((data && data.message) || "비밀번호가 변경됐습니다.");
        })
        .catch(function (err) {
          setBusy(submitBtn, false);
          fail(errorMessage(err));
        });
    });
  }
}

function openResetConfirmFromUrl() {
  var params = new URLSearchParams(window.location.search);
  var token = params.get("token") || "";
  if (!token) return false;
  var tokenEl = $("#reset-token");
  if (tokenEl) tokenEl.value = token;
  showView("reset-confirm");
  return true;
}

// --------------------------------------------------------------------------
// 이메일 인증(마스터 승격): 메일 링크 #verify-email=<토큰>
// 토큰은 URL 조각(해시)에만 있고 서버 요청·Referer에 남지 않습니다.
// 페이지가 읽은 뒤 POST 본문으로 /api/auth/verify-email/confirm 에 보내고, 주소창에서 지웁니다.
// --------------------------------------------------------------------------
function bindVerifyEmail() {
  var homeBtn = $("#verify-email-to-home-btn");
  if (homeBtn) {
    homeBtn.addEventListener("click", function () {
      if (window.history && window.history.replaceState) window.history.replaceState(null, "", "/");
      else window.location.hash = "";
      window.location.reload();
    });
  }
  var resendBtn = $("#verify-email-resend-btn");
  if (resendBtn) {
    resendBtn.addEventListener("click", function () {
      var error = $("#verify-email-resend-error");
      var status = $("#verify-email-resend-status");
      if (error) error.textContent = "";
      if (status) status.textContent = "";
      setBusy(resendBtn, true);
      api("/api/auth/verify-email/request", { method: "POST", body: {} })
        .then(function (data) {
          setBusy(resendBtn, false);
          if (status) status.textContent = (data && data.message) || "이메일 인증 메일을 보냈습니다.";
        })
        .catch(function (err) {
          setBusy(resendBtn, false);
          if (isAuthExpired(err)) { handleSessionExpired(); return; }
          if (error) error.textContent = errorMessage(err);
        });
    });
  }
}

function openVerifyEmailFromHash() {
  var hash = String(window.location.hash || "");
  var prefix = "#verify-email=";
  if (hash.indexOf(prefix) !== 0) return false;
  var token = hash.slice(prefix.length);
  try { token = decodeURIComponent(token); } catch (e) { /* 원문 유지 */ }
  // 토큰을 주소창·방문 기록에 남기지 않습니다.
  try {
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  } catch (e) { /* 무시 */ }
  var status = $("#verify-email-status");
  var error = $("#verify-email-error");
  showView("verify-email");
  if (!token) {
    if (error) error.textContent = "인증 링크가 올바르지 않습니다. 다시 요청해 주세요.";
    return true;
  }
  if (status) status.textContent = "이메일 인증을 확인하는 중입니다…";
  api("/api/auth/verify-email/confirm", { method: "POST", body: { token: token } })
    .then(function (data) {
      if (status) status.textContent = (data && data.message) || "이메일 인증이 완료됐습니다.";
      // 로그인 상태라면 승격된 사용자 정보를 다시 불러옵니다.
      return api("/api/auth/me")
        .then(function (me) {
          if (me && me.user) currentUser = me.user;
          renderNavUser();
          renderProfile();
        })
        .catch(function () {});
    })
    .catch(function (err) {
      if (status) status.textContent = "";
      if (error) error.textContent = errorMessage(err);
    });
  return true;
}

function renderBirthdateFixWell() {
  var well = $("#birthdate-fix-well");
  if (!well) return;
  var needsFix = !!(currentUser && !currentUser.birthDate);
  well.hidden = !needsFix;
}

function bindBirthdateFix() {
  var form = $("#birthdate-fix-form");
  if (!form) return;
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var year = $("#birthdate-fix-year").value.trim();
    var month = $("#birthdate-fix-month").value.trim();
    var day = $("#birthdate-fix-day").value.trim();
    var error = $("#birthdate-fix-error");
    var status = $("#birthdate-fix-status");
    var submitBtn = form.querySelector('button[type="submit"]');
    function fail(message) { if (error) error.textContent = message; if (status) status.textContent = ""; }
    if (!year || !month || !day) return fail("생년월일을 연·월·일로 빠짐없이 입력해 주세요.");
    if (error) error.textContent = "";
    setBusy(submitBtn, true);
    api("/api/users/me/birth-date", { method: "PATCH", body: { birthYear: year, birthMonth: month, birthDay: day } })
      .then(function (data) {
        setBusy(submitBtn, false);
        if (data && data.user) currentUser = data.user;
        renderBirthdateFixWell();
        renderNavUser();
        if (status) status.textContent = "생년월일이 저장됐습니다. 이제 아젠다에 참여할 수 있습니다.";
      })
      .catch(function (err) {
        setBusy(submitBtn, false);
        if (isAuthExpired(err)) { handleSessionExpired(); return; }
        fail(errorMessage(err));
      });
  });
}

// 로그인 사용자의 아젠다별 해제 여부를 서버 상세 응답으로 확인해 행 상태 캐시를 맞춥니다.
function refreshAgendaViews() {
  if (!currentUser) {
    agendaViews = {};
    return Promise.resolve();
  }
  return Promise.all(
    AGENDA_KEYS.map(function (key) {
      return api("/api/agendas/" + encodeURIComponent(key))
        .then(function (data) {
          agendaViews[key] = data;
        })
        .catch(function () {
          // 행 상태 갱신 실패는 치명적이지 않습니다.
        });
    })
  );
}

function afterAuthSuccess(message) {
  renderNavUser();
  showView("landing");
  refreshAgendas()
    .then(refreshAgendaViews)
    .then(renderLandingStatuses)
    .catch(function () {
      renderLandingStatuses();
    });
  setAuthMessage(message);
}

function bindAuth() {
  var toLogin = $("#signup-to-login-btn");
  if (toLogin) toLogin.addEventListener("click", function () { showAuthView("login"); });
  var toSignup = $("#login-to-signup-btn");
  if (toSignup) toSignup.addEventListener("click", function () { showAuthView("signup"); });
  var toReset = $("#login-to-reset-btn");
  if (toReset) toReset.addEventListener("click", function () { showView("reset-request"); });
  bindNicknameCheck();
  bindPasswordReset();

  var signupForm = $("#signup-form");
  if (signupForm) {
    signupForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var nickname = $("#signup-nickname").value.trim();
      var email = $("#signup-email").value.trim();
      var password = $("#signup-password").value;
      var birthYear = $("#signup-birth-year") ? $("#signup-birth-year").value.trim() : "";
      var birthMonth = $("#signup-birth-month") ? $("#signup-birth-month").value.trim() : "";
      var birthDay = $("#signup-birth-day") ? $("#signup-birth-day").value.trim() : "";
      var birthDate = "";
      if (birthYear && birthMonth && birthDay) {
        birthDate = birthYear + "-" + String(Number(birthMonth)).padStart(2, "0") + "-" + String(Number(birthDay)).padStart(2, "0");
      }
      var terms = $("#signup-terms").checked;
      var privacy = $("#signup-privacy").checked;
      var nontong = $("#signup-nontong").checked;
      var error = $("#signup-error");
      var submitBtn = signupForm.querySelector('button[type="submit"]');

      function fail(message) {
        if (error) error.textContent = message;
        setAuthMessage("");
      }

      // 화면 입력 순서대로 오류를 알려 줍니다: 닉네임 -> 이메일 -> 비밀번호 -> 생년월일 -> 필수 약관 -> 필수 개인정보 동의.
      // 닉네임 길이는 입력 즉시 표시되므로 제출 시에는 서버와 같은 최종 닉네임으로 한 번 더 확인합니다.
      if (!nickname) return fail("닉네임을 입력해 주세요.");
      if (nickname.length < 2) return fail("닉네임은 최소 2자 이상 입력해 주세요.");
      if (nickname.length > 20) return fail("닉네임은 20자 이하로 입력해 주세요.");
      if (!isValidEmailFormat(email)) return fail("이메일 형식으로 입력해 주세요.");
      if (password.length < 6) return fail("비밀번호는 6자 이상으로 입력해 주세요.");
      if (!birthYear || !birthMonth || !birthDay) return fail("생년월일을 연·월·일로 빠짐없이 입력해 주세요. 만 14세 생일부터 가입할 수 있습니다.");
      if (!terms) return fail("(필수) 이용약관에 동의해야 가입할 수 있습니다.");
      if (!privacy) return fail("(필수) 개인정보 수집·이용에 동의해야 가입할 수 있습니다.");
      if (error) error.textContent = "";
      setBusy(submitBtn, true);

      api("/api/auth/register", {
        method: "POST",
        body: {
          email: email,
          password: password,
          nickname: nickname,
          birthDate: birthDate,
          termsConsent: true,
          privacyConsent: true,
          nontongConsent: !!nontong
        }
      })
        .then(function (data) {
          currentUser = data.user || null;
          var notice = adjustedNotice(data);
          setBusy(submitBtn, false);
          signupForm.reset();
          var nicknameInput = $("#signup-nickname");
          if (nicknameInput) nicknameInput.dispatchEvent(new Event("input"));
          var signupMessage = "가입이 완료됐습니다. 첫 아젠다에 들어가 내 사색을 먼저 적어 보세요.";
          // 마스터 승격 대상 계정이면 이메일 인증 안내를 함께 보여 줍니다.
          if (data && data.emailVerification && data.emailVerification.requested) {
            signupMessage = data.emailVerification.sent
              ? "가입이 완료됐습니다. 마스터 이메일 인증 메일을 보냈으니 메일의 링크를 열어 인증을 완료해 주세요."
              : "가입이 완료됐습니다. 마스터 이메일 인증이 아직 남아 있습니다. MY 페이지에서 인증 메일을 다시 요청해 주세요.";
          }
          afterAuthSuccess(signupMessage);
          if (notice) {
            setLandingStatus(notice);
            setAuthMessage(notice);
          }
        })
        .catch(function (err) {
          setBusy(submitBtn, false);
          fail(errorMessage(err));
        });
    });
  }

  var loginForm = $("#login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var email = $("#login-email").value.trim();
      var password = $("#login-password").value;
      var error = $("#login-error");
      var submitBtn = loginForm.querySelector('button[type="submit"]');

      if (!isValidEmailFormat(email)) {
        if (error) error.textContent = "이메일 형식으로 입력해 주세요.";
        setAuthMessage("");
        return;
      }
      if (!password) {
        if (error) error.textContent = "비밀번호를 입력해 주세요.";
        setAuthMessage("");
        return;
      }
      if (error) error.textContent = "";
      setBusy(submitBtn, true);

      api("/api/auth/login", {
        method: "POST",
        body: { email: email, password: password }
      })
        .then(function (data) {
          currentUser = data.user || null;
          setBusy(submitBtn, false);
          loginForm.reset();
          afterAuthSuccess(
            displayNickname(currentUser ? currentUser.nickname : "") +
              "님, 로그인됐습니다. 아젠다 목록에서 첫 사색을 시작해 보세요."
          );
        })
        .catch(function (err) {
          setBusy(submitBtn, false);
          if (error) error.textContent = errorMessage(err);
          setAuthMessage("");
        });
    });
  }
}

// --------------------------------------------------------------------------
// 닉네임 중복조회 (가입 화면): 실제 DB와 비교해 사용 가능 여부를 알려줍니다.
// --------------------------------------------------------------------------
function bindNicknameCheck() {
  var btn = $("#signup-nickname-check-btn");
  var input = $("#signup-nickname");
  var result = $("#signup-nickname-check-result");
  if (!btn || !input || !result) return;
  function show(message, available) {
    result.textContent = message;
    result.className = "nickname-check-result " + (available ? "is-available" : "is-taken");
  }
  btn.addEventListener("click", function () {
    var nickname = input.value.trim();
    if (!nickname) { show("닉네임을 입력한 뒤 중복조회를 눌러 주세요.", false); input.focus(); return; }
    var lengthMessage = nicknameLengthMessage(nickname);
    if (lengthMessage) { show(lengthMessage, false); input.focus(); return; }
    show("확인하는 중입니다…", true);
    api("/api/auth/nickname/check", { method: "POST", body: { nickname: nickname } })
      .then(function (data) {
        // 중복조회 통과는 최종 닉네임 기준입니다. 금지어 치환이 있으면 제출 시 이름이 바뀔 수 있음을 함께 안내합니다.
        if (data && data.taken) show("현재 사용중인 닉네임입니다.", false);
        else if (data && data.nickname && data.nickname !== nickname) show("사용 가능한 닉네임입니다. 단, 일부 표현이 커피하우스 표현으로 바뀌어 저장됩니다.", true);
        else show("사용 가능한 닉네임입니다.", true);
      })
      .catch(function (err) { show(errorMessage(err), false); });
  });
  input.addEventListener("input", function () {
    result.textContent = "";
    result.className = "nickname-check-result";
  });
}

// --------------------------------------------------------------------------
// MY 무료체험 신청 (로그인 후에만)
// --------------------------------------------------------------------------
function bindTrial() {
  var form = $("#trial-form");
  var pricingBtn = $("#pricing-trial-btn");
  if (pricingBtn) {
    pricingBtn.addEventListener("click", function () {
      if (!currentUser) { showAuthView("login"); return; }
      showView("profile");
    });
  }
  if (!form) return;
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var error = $("#trial-error");
    var status = $("#trial-status");
    var submitBtn = form.querySelector('button[type="submit"]');
    if (!currentUser) { showAuthView("login"); return; }
    if (error) error.textContent = "";
    if (status) status.textContent = "";
    setBusy(submitBtn, true);
    var idempotencyKey = "trial-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    api("/api/applications", { method: "POST", body: {}, headers: { "Idempotency-Key": idempotencyKey } })
      .then(function (data) {
        setBusy(submitBtn, false);
        if (data && data.user) currentUser = data.user;
        renderNavUser();
        renderMySummary();
        if (status) status.textContent = "무료체험이 시작됐습니다. 168시간 동안 이용할 수 있습니다.";
      })
      .catch(function (err) {
        setBusy(submitBtn, false);
        if (isAuthExpired(err)) { handleSessionExpired(); return; }
        if (error) error.textContent = errorMessage(err);
      });
  });
}

// --------------------------------------------------------------------------
// 어젠다 제안: 제출 폼 + 내 제안 상태 목록
// --------------------------------------------------------------------------
function proposalStatusText(p) {
  if (p.status === "approved") return "운영진 검토 후 게시됐습니다.";
  if (p.status === "rejected") return "어젠다가 게시 거절되었습니다." + (p.rejectReason ? " 사유: " + p.rejectReason : "");
  return "운영진 검토 대기 중입니다.";
}

function loadMyProposals() {
  var box = $("#my-proposals");
  if (!box || !currentUser) return;
  box.innerHTML = '<p class="field-hint">내 제안 목록을 불러오는 중입니다…</p>';
  api("/api/users/me/agenda-proposals")
    .then(function (data) {
      var proposals = data && Array.isArray(data.proposals) ? data.proposals : [];
      if (!proposals.length) { box.innerHTML = '<p class="field-hint">아직 제안한 어젠다가 없습니다.</p>'; return; }
      var html = '<ul class="my-proposals-list">';
      proposals.forEach(function (p) {
        html += '<li class="my-proposal"><strong>' + esc(p.title) + "</strong>";
        html += '<div class="field-hint">' + esc(p.question) + "</div>";
        html += '<div class="field-hint">' + esc(proposalStatusText(p)) + "</div></li>";
      });
      html += "</ul>";
      box.innerHTML = html;
    })
    .catch(function (err) {
      if (isAuthExpired(err)) { handleSessionExpired(); return; }
      box.innerHTML = '<p class="form-error" role="alert">' + esc(errorMessage(err)) + "</p>";
    });
}

function bindPropose() {
  var form = $("#propose-form");
  if (!form) return;
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var title = $("#propose-title-input").value.trim();
    var question = $("#propose-question-input").value.trim();
    var context = $("#propose-context-input").value.trim();
    var restriction = $("#propose-adult-only") && $("#propose-adult-only").checked ? "adult" : "all";
    var error = $("#propose-error");
    var status = $("#propose-status");
    var submitBtn = form.querySelector('button[type="submit"]');
    function fail(message) { if (error) error.textContent = message; if (status) status.textContent = ""; }
    if (!currentUser) { showAuthView("login"); return; }
    if (!title) return fail("제목을 입력해 주세요.");
    if (!question) return fail("발제질문을 입력해 주세요.");
    if (error) error.textContent = "";
    setBusy(submitBtn, true);
    api("/api/users/me/agenda-proposals", { method: "POST", body: { title: title, question: question, context: context, restriction: restriction } })
      .then(function (data) {
        setBusy(submitBtn, false);
        form.reset();
        if (status) status.textContent = (data && data.message) || "어젠다 제안이 접수됐습니다. 운영진 검토 후 게시됩니다.";
      })
      .catch(function (err) {
        setBusy(submitBtn, false);
        if (isAuthExpired(err)) { handleSessionExpired(); return; }
        fail(errorMessage(err));
      });
  });
}

// --------------------------------------------------------------------------
// 마스터 회원 관리: 목록 로드, 멤버십 시간 조정, 비밀번호 리셋
// --------------------------------------------------------------------------
function loadMasterMembers() {
  var box = $("#master-members");
  var error = $("#master-error");
  var status = $("#master-status");
  if (!box || !currentUser || !currentUser.isMaster) return;
  box.innerHTML = '<p class="field-hint">회원 목록을 불러오는 중입니다…</p>';
  api("/api/master/members")
    .then(function (data) {
      var members = data && Array.isArray(data.members) ? data.members : [];
      if (!members.length) { box.innerHTML = '<p class="field-hint">회원이 없습니다.</p>'; return; }
      var html = '<ul class="master-member-list">';
      members.forEach(function (m) {
        var isMaster = m.role === "master" || m.isMaster;
        html += '<li class="master-member" data-member-id="' + esc(m.id) + '">';
        html += '<div class="master-member__info"><strong>' + esc(m.nickname || "") + '</strong> <span>(' + esc(m.email || "") + ')</span>';
        html += '<div class="field-hint">상태: ' + esc(m.membershipLabel || m.membershipStatus || "무료회원") + (m.withdrawn ? " · 탈퇴함" : "") + (isMaster ? " · 마스터" : "") + '</div></div>';
        if (!isMaster && !m.withdrawn) {
          html += '<div class="master-member__actions">';
          html += '<label>시간 <input type="number" min="0" step="1" value="168" data-membership-hours="' + esc(m.id) + '" style="width:6em"> 시간 뒤까지</label>';
          html += '<button type="button" class="btn btn--secondary btn--small" data-master-trial="' + esc(m.id) + '">체험으로 설정</button>';
          html += '<button type="button" class="btn btn--secondary btn--small" data-master-paid="' + esc(m.id) + '">유료로 설정</button>';
          html += '<button type="button" class="btn btn--ghost btn--small" data-master-free="' + esc(m.id) + '">무료로 되돌리기</button>';
          html += '<input type="password" placeholder="새 비밀번호 (6자 이상)" data-master-newpw="' + esc(m.id) + '">';
          html += '<button type="button" class="btn btn--secondary btn--small" data-master-reset="' + esc(m.id) + '">비밀번호 리셋</button>';
          html += '</div>';
        }
        html += '</li>';
      });
      html += '</ul>';
      box.innerHTML = html;
      bindMasterActions();
    })
    .catch(function (err) {
      if (isAuthExpired(err)) { handleSessionExpired(); return; }
      if (error) error.textContent = errorMessage(err);
      box.innerHTML = "";
    });
}

function bindMasterActions() {
  var error = $("#master-error");
  var status = $("#master-status");
  function fail(message) { if (error) error.textContent = message; if (status) status.textContent = ""; }
  function done(message) { if (error) error.textContent = ""; if (status) status.textContent = message; }
  $$("[data-master-trial], [data-master-paid], [data-master-free]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-master-trial") || btn.getAttribute("data-master-paid") || btn.getAttribute("data-master-free");
      var hoursInput = document.querySelector('[data-membership-hours="' + id + '"]');
      var hours = hoursInput ? Number(hoursInput.value) : 168;
      var body = { hours: hours };
      if (btn.hasAttribute("data-master-paid")) { body.status = "paid"; body.paidHours = hours; }
      if (btn.hasAttribute("data-master-free")) { body = { status: "free" }; }
      api("/api/master/members/" + encodeURIComponent(id) + "/membership", { method: "PATCH", body: body })
        .then(function () { done("멤버십이 조정됐습니다."); loadMasterMembers(); })
        .catch(function (err) { fail(errorMessage(err)); });
    });
  });
  $$("[data-master-reset]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-master-reset");
      var pwInput = document.querySelector('[data-master-newpw="' + id + '"]');
      var newPassword = pwInput ? pwInput.value : "";
      if (newPassword.length < 6) { fail("새 비밀번호를 6자 이상 입력해 주세요."); return; }
      if (!window.confirm("이 계정의 비밀번호를 리셋하시겠습니까? 기존 로그인은 모두 해제됩니다.")) return;
      api("/api/master/members/" + encodeURIComponent(id) + "/reset-password", { method: "POST", body: { newPassword: newPassword } })
        .then(function () { done("비밀번호가 리셋됐습니다."); if (pwInput) pwInput.value = ""; loadMasterMembers(); })
        .catch(function (err) { fail(errorMessage(err)); });
    });
  });
}

function loadMasterProposals() {
  var box = $("#master-proposals");
  if (!box || !currentUser || !currentUser.isMaster) return;
  box.innerHTML = '<p class="field-hint">제안 목록을 불러오는 중입니다…</p>';
  api("/api/master/agenda-proposals")
    .then(function (data) {
      var proposals = data && Array.isArray(data.proposals) ? data.proposals : [];
      if (!proposals.length) { box.innerHTML = '<p class="field-hint">제안된 어젠다가 없습니다.</p>'; return; }
      var html = '<ul class="master-proposal-list">';
      proposals.forEach(function (p) {
        html += '<li class="master-proposal" data-proposal-id="' + esc(p.id) + '">';
        html += '<div class="master-proposal__info"><strong>' + esc(p.title) + "</strong> <span class=\"field-hint\">제안자: " + esc(p.proposerNickname || "") + " · " + esc(proposalStatusText(p)) + "</span></div>";
        html += '<p class="field-hint">' + esc(p.question) + "</p>";
        if (p.context) html += '<p class="field-hint">맥락: ' + esc(p.context) + "</p>";
        if (p.status === "pending") {
          html += '<div class="master-proposal__actions">';
          html += '<input type="text" placeholder="거절 사유 (선택)" data-proposal-reason="' + esc(p.id) + '">';
          html += '<button type="button" class="btn btn--primary btn--small" data-proposal-approve="' + esc(p.id) + '">승인</button>';
          html += '<button type="button" class="btn btn--secondary btn--small" data-proposal-reject="' + esc(p.id) + '">거절</button>';
          html += "</div>";
        }
        html += "</li>";
      });
      html += "</ul>";
      box.innerHTML = html;
      bindMasterProposalActions();
    })
    .catch(function (err) {
      var error = $("#master-error");
      if (error) error.textContent = errorMessage(err);
      box.innerHTML = "";
    });
}

function bindMasterProposalActions() {
  var error = $("#master-error");
  var status = $("#master-status");
  function fail(message) { if (error) error.textContent = message; if (status) status.textContent = ""; }
  function done(message) { if (error) error.textContent = ""; if (status) status.textContent = message; }
  $$("[data-proposal-approve], [data-proposal-reject]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-proposal-approve") || btn.getAttribute("data-proposal-reject");
      var action = btn.hasAttribute("data-proposal-approve") ? "approve" : "reject";
      var reasonInput = document.querySelector('[data-proposal-reason="' + id + '"]');
      var reason = reasonInput ? reasonInput.value.trim() : "";
      api("/api/master/agenda-proposals/" + encodeURIComponent(id) + "/review", { method: "POST", body: { action: action, reason: reason } })
        .then(function () {
          done(action === "approve" ? "어젠다가 게시됐습니다." : "제안을 거절했습니다. 제안자에게 안내됩니다.");
          loadMasterProposals();
          if (action === "approve") refreshAgendas().then(function () { shuffleAgendaRows(); });
        })
        .catch(function (err) { fail(errorMessage(err)); });
    });
  });
}

function bindMaster() {
  var refresh = $("#master-refresh-btn");
  if (refresh) refresh.addEventListener("click", function () { loadMasterMembers(); loadMasterProposals(); loadAdminReports(); loadMasterMetrics(); });
  var metricsRefresh = $("#master-metrics-refresh");
  if (metricsRefresh) metricsRefresh.addEventListener("click", loadMasterMetrics);
  bindAdminReports();
}

// --------------------------------------------------------------------------
// 마스터: 신고·모더레이션 관리 (2027-01-02 PR #7)
// - 서버 상태값(received/hidden/dismissed)을 그대로 쓰고, 화면 라벨만 한국어로 표시합니다.
// - 신고자 정보·이메일은 서버가 내려주지 않으며 이 화면도 표시하지 않습니다.
// - 숨김·복원 후에는 아젠다 행 상태 캐시를 다시 불러옵니다.
// --------------------------------------------------------------------------
var adminReportsState = { limit: 20, offset: 0, total: 0, items: [], hasMore: false };

var ADMIN_REPORT_STATUS_LABELS = {
  received: "접수",
  hidden: "임시조치(숨김)",
  dismissed: "종결(기각·복원)"
};

var ADMIN_REPORT_TARGET_LABELS = { post: "사색 글", reply: "대댓글" };

function adminReportStatusLabel(status) {
  return ADMIN_REPORT_STATUS_LABELS[status] || status || "";
}

function loadAdminReports() {
  var box = $("#admin-reports");
  var error = $("#admin-reports-error");
  if (!box || !currentUser || !currentUser.isMaster) return;
  if (error) error.textContent = "";
  var params = ["limit=" + encodeURIComponent(adminReportsState.limit), "offset=" + encodeURIComponent(adminReportsState.offset)];
  var statusSel = $("#admin-report-status");
  var reasonSel = $("#admin-report-reason");
  if (statusSel && statusSel.value) params.push("status=" + encodeURIComponent(statusSel.value));
  if (reasonSel && reasonSel.value) params.push("reason=" + encodeURIComponent(reasonSel.value));
  box.innerHTML = '<p class="field-hint">신고 목록을 불러오는 중입니다…</p>';
  api("/api/master/reports?" + params.join("&"))
    .then(function (data) {
      var items = data && Array.isArray(data.reports) ? data.reports : [];
      adminReportsState.items = items;
      adminReportsState.total = data && typeof data.total === "number" ? data.total : items.length;
      adminReportsState.hasMore = !!(data && data.hasMore);
      renderAdminReports(items);
      renderAdminReportsPager();
    })
    .catch(function (err) {
      if (isAuthExpired(err)) { handleSessionExpired(); return; }
      box.innerHTML = '<p class="field-hint">신고 목록을 불러오지 못했습니다.</p>';
      if (error) error.textContent = errorMessage(err);
    });
}

function renderAdminReports(items) {
  var box = $("#admin-reports");
  if (!box) return;
  if (!items.length) {
    box.innerHTML = '<p class="field-hint">조건에 맞는 신고가 없습니다.</p>';
    return;
  }
  var html = '<div class="admin-table-wrap"><table class="admin-table"><thead><tr>' +
    "<th>접수 시각</th><th>사유</th><th>대상</th><th>상태</th><th>조치</th>" +
    "</tr></thead><tbody>";
  items.forEach(function (r) {
    var t = r.target || {};
    var targetLabel = ADMIN_REPORT_TARGET_LABELS[r.targetType] || r.targetType || "대상";
    if (t.hidden) targetLabel += " · 숨김";
    var bodyText = t.exists ? String(t.body == null ? "" : t.body) : "(대상이 삭제되었습니다)";
    var snippet = bodyText.length > 140 ? bodyText.slice(0, 140) + "…" : bodyText;
    html += '<tr data-report-row="' + esc(r.id) + '">';
    html += "<td>" + esc(formatDate(r.createdAt)) + "</td>";
    html += "<td>" + esc(r.reason || "(사유 없음)") + "</td>";
    html += '<td><div class="admin-report-target">' + esc(targetLabel) + "</div>";
    if (t.exists) {
      html += '<div class="field-hint">' + esc(t.authorNickname || "") + (t.agendaTitle ? " · " + esc(t.agendaTitle) : "") + "</div>";
      html += '<div class="admin-report-body">' + esc(snippet) + "</div>";
      if (r.targetType === "reply" && t.parentHidden) html += '<div class="field-hint">원글도 숨김 상태입니다.</div>';
    }
    html += "</td>";
    html += '<td><span class="admin-badge admin-badge--' + esc(r.status) + '">' + esc(adminReportStatusLabel(r.status)) + "</span></td>";
    html += '<td><div class="admin-report-actions">';
    if (r.status === "received") {
      html += '<button type="button" class="btn btn--secondary btn--small" data-report-action="hide" data-action-report-id="' + esc(r.id) + '">숨김</button>';
      html += '<button type="button" class="btn btn--ghost btn--small" data-report-action="dismiss" data-action-report-id="' + esc(r.id) + '">기각</button>';
    } else if (r.status === "hidden") {
      html += '<button type="button" class="btn btn--secondary btn--small" data-report-action="restore" data-action-report-id="' + esc(r.id) + '">복원</button>';
    } else {
      html += '<span class="field-hint">처리 완료</span>';
    }
    html += "</div></td></tr>";
  });
  html += "</tbody></table></div>";
  box.innerHTML = html;
  bindAdminReportActions();
}

function renderAdminReportsPager() {
  var page = $("#admin-reports-page");
  var prev = $("#admin-reports-prev");
  var next = $("#admin-reports-next");
  var start = adminReportsState.total === 0 ? 0 : adminReportsState.offset + 1;
  var end = adminReportsState.offset + adminReportsState.items.length;
  if (page) {
    page.textContent = adminReportsState.total === 0
      ? "신고 0건"
      : start + "–" + end + " / 전체 " + adminReportsState.total + "건";
  }
  if (prev) prev.hidden = adminReportsState.offset <= 0;
  if (next) next.hidden = !adminReportsState.hasMore;
}

function bindAdminReportActions() {
  var error = $("#admin-reports-error");
  var status = $("#admin-reports-status");
  function fail(message) { if (error) error.textContent = message; if (status) status.textContent = ""; }
  function done(message) { if (error) error.textContent = ""; if (status) status.textContent = message; }
  $$("[data-report-action]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var action = btn.getAttribute("data-report-action");
      var id = btn.getAttribute("data-action-report-id");
      if (!id || !action) return;
      var confirmText = action === "hide"
        ? "이 신고의 대상을 숨김(임시조치) 처리하시겠습니까? 같은 대상의 접수된 신고도 함께 처리됩니다."
        : action === "dismiss"
          ? "이 신고를 기각(조치 없음) 처리하시겠습니까?"
          : "숨김을 해제하고 대상을 복원하시겠습니까? 숨김 처리된 신고는 종결됩니다.";
      if (!window.confirm(confirmText)) return;
      btn.disabled = true;
      api("/api/master/reports/" + encodeURIComponent(id) + "/action", { method: "POST", body: { action: action } })
        .then(function () {
          done(action === "hide" ? "임시조치(숨김)로 처리했습니다." : action === "dismiss" ? "신고를 기각했습니다." : "숨김을 해제하고 복원했습니다.");
          loadAdminReports();
          if (action === "hide" || action === "restore") refreshAgendaViews();
        })
        .catch(function (err) {
          btn.disabled = false;
          if (isAuthExpired(err)) { handleSessionExpired(); return; }
          fail(errorMessage(err));
          // 409(이미 처리된 신고 등)면 최신 상태를 다시 그립니다.
          loadAdminReports();
        });
    });
  });
}

function bindAdminReports() {
  var refresh = $("#admin-reports-refresh");
  if (refresh) refresh.addEventListener("click", function () { adminReportsState.offset = 0; loadAdminReports(); });
  var statusSel = $("#admin-report-status");
  if (statusSel) statusSel.addEventListener("change", function () { adminReportsState.offset = 0; loadAdminReports(); });
  var reasonSel = $("#admin-report-reason");
  if (reasonSel) reasonSel.addEventListener("change", function () { adminReportsState.offset = 0; loadAdminReports(); });
  var prev = $("#admin-reports-prev");
  if (prev) {
    prev.addEventListener("click", function () {
      adminReportsState.offset = Math.max(0, adminReportsState.offset - adminReportsState.limit);
      loadAdminReports();
    });
  }
  var next = $("#admin-reports-next");
  if (next) {
    next.addEventListener("click", function () {
      if (!adminReportsState.hasMore) return;
      adminReportsState.offset += adminReportsState.limit;
      loadAdminReports();
    });
  }
}

// 마스터: Phase T 핵심 지표 요약 (GET /api/master/metrics, 최근 28일)
function loadMasterMetrics() {
  var box = $("#master-metrics");
  if (!box || !currentUser || !currentUser.isMaster) return;
  box.innerHTML = '<p class="field-hint">지표를 불러오는 중입니다…</p>';
  api("/api/master/metrics")
    .then(function (data) {
      var w = (data && data.window) || {};
      var s = (data && data.signup) || {};
      var a = (data && data.agenda_post) || {};
      var rv = (data && data.revisit) || {};
      var p = (data && data.preorder_interest) || {};
      var wd = (data && data.withdrawal) || {};
      var rows = [
        ["기간", "최근 " + esc(w.days || 28) + "일"],
        ["가입", esc(s.events || 0) + "건"],
        ["아젠다 글·댓글", esc(a.total || 0) + "건 (사색 " + esc(a.reflections || 0) + " · 대댓글 " + esc(a.replies || 0) + ", 작성자 " + esc(a.authors || 0) + "명)"],
        ["재참여 (revisit)", esc(rv.users || 0) + "명"],
        ["유료 전환 관심 (무료체험 신청)", esc(p.applications || 0) + "건"],
        ["탈퇴", esc(wd.events || 0) + "건"],
        ["활동 회원", esc((data && data.active_users) || 0) + "명"]
      ];
      var html = '<table class="ledger"><tbody>';
      rows.forEach(function (row) {
        html += '<tr><th scope="row">' + row[0] + "</th><td>" + row[1] + "</td></tr>";
      });
      html += "</tbody></table>";
      box.innerHTML = html;
    })
    .catch(function (err) {
      if (isAuthExpired(err)) { handleSessionExpired(); return; }
      box.innerHTML = '<p class="form-error" role="alert">' + esc(errorMessage(err)) + "</p>";
    });
}

// --------------------------------------------------------------------------
// 닉네임 변경 (DEV-FE-006, C안)
// PATCH /api/users/me/nickname {nickname} -> {user} 또는
// {user, nicknameAdjusted:true, notice:string}. 서버 에러 문구는 그대로 표시합니다.
// --------------------------------------------------------------------------
function bindNicknameForm() {
  bindNicknameCounter("signup-nickname", "signup-nickname-count", "signup-nickname-error");
  bindNicknameCounter("nickname-change-input", "nickname-change-count", "nickname-change-error");

  var nickCheckState = { nickname: "", taken: false, checked: false };
  function setNickCheck(message, taken, nickname) {
    nickCheckState = { nickname: nickname || "", taken: !!taken, checked: !!nickname };
    var result = $("#nickname-change-check-result");
    if (result) {
      result.textContent = message || "";
      result.className = "nickname-check-result " + (taken ? "is-taken" : nickname ? "is-available" : "");
    }
    var saveBtn = $("#nickname-save-btn");
    if (saveBtn) saveBtn.disabled = !!taken;
  }

  var myNickBtn = $("#my-nickname-change-btn");
  var editRow = $("#my-nickname-edit-row");
  var form = $("#nickname-form");

  function showEditRow() {
    if (myNickBtn) myNickBtn.style.display = "none";
    if (editRow) editRow.hidden = false;
    setNickCheck("", false, "");
    var input = $("#nickname-change-input");
    if (input) input.focus({ preventScroll: true });
  }

  function hideEditRow() {
    if (editRow) editRow.hidden = true;
    if (myNickBtn) myNickBtn.style.display = "";
    setNickCheck("", false, "");
  }

  if (myNickBtn) {
    myNickBtn.addEventListener("click", showEditRow);
  }

  var cancelBtn = $("#nickname-change-cancel-btn");
  if (cancelBtn) {
    cancelBtn.addEventListener("click", hideEditRow);
  }

  var checkBtn = $("#nickname-change-check-btn");
  if (checkBtn) {
    checkBtn.addEventListener("click", function () {
      var input = $("#nickname-change-input");
      var nickname = input ? input.value.trim() : "";
      if (!nickname) { setNickCheck("닉네임을 입력한 뒤 중복조회를 눌러 주세요.", true, nickname); return; }
      var lengthMessage = nicknameLengthMessage(nickname);
      if (lengthMessage) { setNickCheck(lengthMessage, true, nickname); return; }
      setNickCheck("확인하는 중입니다…", false, nickname);
      api("/api/auth/nickname/check", { method: "POST", body: { nickname: nickname } })
        .then(function (data) {
          if (data && data.taken) setNickCheck("현재 사용중인 닉네임입니다.", true, nickname);
          else if (data && data.nickname && data.nickname !== nickname) setNickCheck("사용 가능한 닉네임입니다. 단, 일부 표현이 커피하우스 표현으로 바뀌어 저장됩니다.", false, nickname);
          else setNickCheck("사용 가능한 닉네임입니다.", false, nickname);
        })
        .catch(function (err) { setNickCheck(errorMessage(err), true, nickname); });
    });
  }

  var changeInput = $("#nickname-change-input");
  if (changeInput) {
    changeInput.addEventListener("input", function () {
      if (nickCheckState.checked && changeInput.value.trim() !== nickCheckState.nickname) {
        setNickCheck("", false, "");
      }
    });
  }

  if (!form) return;

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var input = $("#nickname-change-input");
    var error = $("#nickname-change-error");
    var status = $("#profile-status");
    var submitBtn = form.querySelector('button[type="submit"]');
    var nickname = input ? input.value.trim() : "";

    function fail(message) {
      if (error) error.textContent = message;
      if (status) status.textContent = "";
      if (input) input.focus();
    }

    if (!nickname) return fail("새 닉네임을 입력해 주세요.");
    var lengthMessage = nicknameLengthMessage(nickname);
    if (lengthMessage) return fail(lengthMessage);
    if (nickCheckState.checked && nickCheckState.taken && nickCheckState.nickname === nickname) {
      return fail("현재 사용중인 닉네임입니다. 중복조회 결과에 따라 저장이 불가능합니다.");
    }
    if (error) error.textContent = "";
    if (status) status.textContent = "";
    setBusy(submitBtn, true);

    api("/api/users/me/nickname", {
      method: "PATCH",
      body: { nickname: nickname }
    })
      .then(function (data) {
        setBusy(submitBtn, false);
        if (data && data.user) currentUser = data.user;
        else if (currentUser) currentUser.nickname = nickname;
        renderNavUser();
        renderHeroCta();
        renderProfile();
        if (input) {
          input.value = "";
          input.dispatchEvent(new Event("input"));
        }
        var notice = adjustedNotice(data);
        if (status) status.textContent = notice || "닉네임이 변경됐습니다.";
        setLandingStatus(notice);
        hideEditRow();
      })
      .catch(function (err) {
        setBusy(submitBtn, false);
        if (isAuthExpired(err)) {
          handleSessionExpired();
          return;
        }
        // 409 중복/쿨다운, 400 형식 등 서버 에러 문구를 그대로 inline으로 표시합니다.
        if (error) error.textContent = errorMessage(err);
        if (status) status.textContent = "";
      });
  });
}

// --------------------------------------------------------------------------
// 프로필 부가 기능: 논총 동의 철회/재동의, 회원 탈퇴 (CMP-R02/R05 해소)
// --------------------------------------------------------------------------
function loadNontongConsentState() {
  var toggle = $("#nontong-toggle");
  var text = $("#nontong-status-text");
  if (!currentUser) {
    if (toggle) toggle.checked = false;
    if (text) text.textContent = "";
    return;
  }
  // 최신 사용자 정보로 토글 상태를 맞춥니다.
  api("/api/auth/me")
    .then(function (data) {
      if (data && data.user) currentUser = data.user;
      var consent = !!(currentUser && currentUser.nontongConsent);
      if (toggle) toggle.checked = consent;
      if (text)
        text.textContent = consent
          ? "현재 동의 중입니다. 동의한 글은 월간 논총 발행 시 선별 대상이 됩니다. 철회하려면 체크를 해제하고 저장하세요."
          : "현재 동의하지 않은 상태입니다. 동의하지 않은 글은 논총에서 제외됩니다.";
    })
    .catch(function () {
      if (toggle) toggle.checked = !!(currentUser && currentUser.nontongConsent);
    });
}

function bindNontongConsent() {
  var btn = $("#nontong-save-btn");
  var error = $("#nontong-error");
  var status = $("#nontong-status");
  if (!btn) return;
  btn.addEventListener("click", function () {
    var toggle = $("#nontong-toggle");
    var consent = toggle ? toggle.checked : false;
    if (error) error.textContent = "";
    if (status) status.textContent = "저장하는 중입니다…";
    setBusy(btn, true);
    api("/api/users/me/nontong-consent", {
      method: "PATCH",
      body: { nontongConsent: consent }
    })
      .then(function (data) {
        setBusy(btn, false);
        if (data && data.user) currentUser = data.user;
        if (status)
          status.textContent = consent
            ? "논총 활용 동의가 저장됐습니다."
            : "논총 활용 동의가 철회됐습니다. 앞으로 발행되는 논총에서는 제외됩니다.";
        loadNontongConsentState();
      })
      .catch(function (err) {
        setBusy(btn, false);
        if (isAuthExpired(err)) {
          handleSessionExpired();
          return;
        }
        if (error) error.textContent = errorMessage(err);
        if (status) status.textContent = "";
      });
  });
}

function loadWithdrawalPosts() {
  var box = $("#withdraw-posts");
  if (!box) return;
  if (!currentUser) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = '<p class="field-hint">내 글을 불러오는 중입니다…</p>';
  api("/api/users/me/posts")
    .then(function (data) {
      var posts = data && Array.isArray(data.posts) ? data.posts : [];
      var replies = data && Array.isArray(data.replies) ? data.replies : [];
      if (!posts.length && !replies.length) {
        box.innerHTML = '<p class="field-hint">작성한 글이 없습니다. 바로 탈퇴할 수 있습니다.</p>';
        return;
      }
      var html = '<p class="field-hint">파기할 글을 체크하세요. 체크하지 않은 글은 익명("탈퇴한 회원")으로 보존됩니다.</p>';
      html += '<ul class="withdraw-list">';
      posts.forEach(function (post) {
        html +=
          '<li><label><input type="checkbox" data-destroy-post="' +
          esc(post.id) +
          '"> 사색 (' +
          esc(post.agendaKey) +
          ") " +
          esc(String(post.body || "").slice(0, 60)) +
          "…</label></li>";
      });
      replies.forEach(function (reply) {
        html +=
          '<li><label><input type="checkbox" data-destroy-reply="' +
          esc(reply.id) +
          '"> 대댓글: ' +
          esc(String(reply.body || "").slice(0, 60)) +
          "…</label></li>";
      });
      html += "</ul>";
      box.innerHTML = html;
    })
    .catch(function (err) {
      if (isAuthExpired(err)) {
        handleSessionExpired();
        return;
      }
      box.innerHTML =
        '<p class="form-error" role="alert">' + esc(errorMessage(err)) + "</p>";
    });
}

function bindWithdrawal() {
  var applyBtn = $("#withdraw-apply-btn");
  if (applyBtn) applyBtn.addEventListener("click", function () { showView("withdraw"); });
  var form = $("#withdraw-form");
  if (!form) return;
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var password = $("#withdraw-password").value;
    var error = $("#withdraw-error");
    var status = $("#withdraw-status");
    var submitBtn = form.querySelector('button[type="submit"]');
    if (!password) {
      if (error) error.textContent = "탈퇴하려면 현재 비밀번호를 입력해 주세요.";
      return;
    }
    var destroyPostIds = $$("[data-destroy-post]:checked").map(function (el) {
      return el.getAttribute("data-destroy-post");
    });
    var destroyReplyIds = $$("[data-destroy-reply]:checked").map(function (el) {
      return el.getAttribute("data-destroy-reply");
    });
    var confirmed = window.confirm(
      "정말 탈퇴하시겠습니까? 체크한 글은 삭제되고, 나머지는 익명으로 보존됩니다. 이 작업은 되돌릴 수 없습니다."
    );
    if (!confirmed) return;
    if (error) error.textContent = "";
    if (status) status.textContent = "탈퇴를 처리하는 중입니다…";
    setBusy(submitBtn, true);
    api("/api/users/me/withdraw", {
      method: "POST",
      body: {
        password: password,
        destroyPostIds: destroyPostIds,
        destroyReplyIds: destroyReplyIds
      }
    })
      .then(function (data) {
        setBusy(submitBtn, false);
        currentUser = null;
        agendaViews = {};
        renderNavUser();
        renderHeroCta();
        renderProfile();
        if (status)
          status.textContent =
            (data && data.message) || "탈퇴가 완료됐습니다. 이용해 주셔서 감사했습니다.";
        setLandingStatus(
          (data && data.message) || "탈퇴가 완료됐습니다. 이용해 주셔서 감사했습니다."
        );
        showView("landing");
      })
      .catch(function (err) {
        setBusy(submitBtn, false);
        if (status) status.textContent = "";
        if (isAuthExpired(err) && err.status === 401) {
          // 비밀번호 오류(401)와 세션 만료를 구분해 비밀번호 오류는 인라인으로 표시합니다.
          if (error) error.textContent = errorMessage(err);
          return;
        }
        if (error) error.textContent = errorMessage(err);
      });
  });
}

// --------------------------------------------------------------------------
// (구 모의 신청 폼은 제거됐습니다. 무료체험 신청은 MY 페이지의 bindTrial이 담당합니다.)
// --------------------------------------------------------------------------
function setApplyMessage(message) {
  var el = $("#trial-status");
  if (el) el.textContent = message || "";
}

function bindApply() {
  bindTrial();
}

// --------------------------------------------------------------------------
// 랜딩 네비게이션 바인딩
// --------------------------------------------------------------------------
function bindLanding() {
  shuffleAgendaRows();
  bindAgendaCategories();
  var moreBtn = $("#my-comments-more-btn");
  if (moreBtn) moreBtn.addEventListener("click", function () { showView("my-comments"); });
  $$("[data-show-view]").forEach(function (button) {
    if (button.closest("#view-agenda")) return;
    if (button.closest("#nav-user")) return;
    button.addEventListener("click", function () {
      var target = button.getAttribute("data-show-view");
      // 히어로 CTA는 로그인 상태에 따라 renderHeroCta가 속성을 바꾸므로,
      // 클릭 시점에 현재 상태를 다시 읽어 로그인 탭/가입 탭을 고릅니다.
      if (button.id === "hero-cta") {
        if (currentUser) {
          var section = document.getElementById("agenda-index");
          if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
          showAuthView("signup");
        }
        return;
      }
      showView(target);
    });
  });

  $$("[data-scroll-to]").forEach(function (button) {
    button.addEventListener("click", function () {
      var target = document.getElementById(button.getAttribute("data-scroll-to"));
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  $$("[data-open-agenda]").forEach(function (button) {
    button.addEventListener("click", function () {
      openAgenda(button.getAttribute("data-open-agenda"));
    });
  });
}

// --------------------------------------------------------------------------
// 초기화: 로그인 상태와 아젠다 목록을 서버에서 확인합니다.
// --------------------------------------------------------------------------
function init() {
  bindLanding();
  bindAuth();
  bindGuideNav();
  bindNicknameForm();
  bindNontongConsent();
  bindWithdrawal();
  bindApply();
  bindMaster();
  bindPropose();
  bindBirthdateFix();
  bindVerifyEmail();

  if (openVerifyEmailFromHash()) return;
  if (openResetConfirmFromUrl()) return;

  api("/api/auth/me")
    .then(function (data) {
      currentUser = data && data.user ? data.user : null;
    })
    .catch(function () {
      currentUser = null;
    })
    .then(function () {
      return refreshAgendas();
    })
    .catch(function (err) {
      if (!isAuthExpired(err)) setLandingError(errorMessage(err));
    })
    .then(function () {
      return refreshAgendaViews();
    })
    .then(function () {
      renderNavUser();
      renderProfile();
      renderLandingStatuses();
      showView("landing");
    });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
